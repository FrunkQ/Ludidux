// Resources and costs: what a player has, what something costs, paying it,
// gaining, trading at a rate, storage limits and a general supply that runs
// out. Rulebooks call these resources, goods, materials, money, coins, gems,
// energy, food, ingredients, cubes or tokens; costs are prices, fees, upkeep,
// requirements or "spend". It is all the same thing underneath.
//
// One shared step underneath: a kind of resource is either a number a seat
// holds (a counter, moved only by transfer, so every point says where it came
// from and where it went) or components a seat holds (cards of one colour in a
// hand, gem tokens, dice showing a face, cubes), found by their props. Every
// entry point works on both, so paying with cards, with dice or with coins is
// the same call:
//
//   const R = resources.define({ kinds: ['wood', 'brick', 'ore'], wild: 'gold', cap: { total: 7 } });
//   counters: [...R.counters()]
//   R.has(me, { wood: 1, brick: 1 })          can afford it ("must have the resources to play")
//   R.pay(me, { wood: 1, brick: 1, any: 2 })  pay; wild covers what is missing; 'any' = payer's choice
//   R.gain(me, { ore: 2 })                    from the general supply, which may run out
//   R.trade(me, { rate: 4 })                  trade with the bank at a rate (ports, markets, exchange)
//   R.exchange(me, { wheat: 2 }, { vp: 1 })   convert, craft, cook, upgrade: pay then gain
//   R.discardDownTo(me)                       storage or hand limit: the seat picks what goes
//   R.shareOut('ore', seatList, s => 2)       everyone gains at once from a supply that may be short
//   R.costOf(card), R.affordable(me, cards, R.costOf)   costs printed on cards, tiles, spaces
//
// A wild is the case where a kind stands for every other. `standsFor` says it for
// any kind: { hybrid: { as: ['wood', 'brick'] }, gold: { as: 'any' }, stone:
// { as: ['wood'], when: (s) => ... } } (the same idea as the standsFor helper has
// for components whose printed kinds differ).
//
// Design calls (made here, Alex may change them): a wild stands in for one unit
// of any kind; by default it only covers what is missing (wilds: 'choose' lets
// the payer spend wilds even when they hold the real thing). 'any' is paid
// after the named kinds, the payer choosing how many of each. Gains past a
// per-kind limit stay in the supply; a total limit is checked where the rules
// say (discardDownTo), unless cap.totalWhen is 'gain'.

import type { CounterDef, Stmt } from '@ludidux/core';
import {
  $, and, cards, chooseNumber, chooseOption, cond, count, eq, filter, forEach, ge, gt, isNull, last, le, let_, list, lit, loop, move, nil, not, orElse, prompt, range,
  prop, seq, sub, add, first, transfer, when, zone, counter, brk, chooseComponent, isEmpty, or, sum,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Str, type Val, type Zone, type TransferPlace,
} from '../builders.js';

/** How one kind of resource is held. A plain string is a counter of that name. */
export interface KindDef {
  /** Counter name, or (for components) the word the rules use for this kind. */
  name: string;
  /** Each seat starts with this many (counters only; from a limited supply, gain them in setup instead). */
  initial?: number;
  /** A limited general supply of this size (counters): a global counter `<name>-supply`. Leave out for an unlimited supply. */
  supply?: number;
  /** Held as components rather than a number: the per-seat zone they sit in (hand, pool, tableau, player board). */
  zone?: string;
  /** Props a component must have to count as this kind (colour: 3; a die's face: pips: 6). Leave out: everything in the zone. */
  where?: Record<string, number>;
  /** Components: the zone (not per seat) they go to when paid and come from when gained (discard pile, bank, general supply). */
  supplyZone?: string;
}

export interface ResourceSpec {
  kinds: (string | KindDef)[];
  /** One kind that stands in for any other (gold, wild card, joker, locomotive, any-colour gem). */
  wild?: string | KindDef;
  /**
   * Kinds that may also pay for others: some ('as' names them) or 'any', always or while `when` holds for the payer.
   * Each unit pays once. The payer is asked which to use when there is a choice.
   */
  standsFor?: Record<string, { as: string[] | 'any'; when?: (seat: E<Seat>) => E<boolean> }>;
  /**
   * Limits on what a seat may hold. each: per kind (wilds included); of: per named kind; total: all kinds together.
   * Gains past a per-kind limit stay in the supply. A total limit is checked by discardDownTo where the rules say,
   * or also on every gain with totalWhen: 'gain'.
   */
  cap?: { each?: number; of?: Record<string, number>; total?: number; totalWhen?: 'check' | 'gain' };
}

/** A cost or a bundle: amounts per kind name, and 'any' for units of the payer's choice. */
export type Cost = Record<string, Val<Num>>;

/** Where a payment goes or a gain comes from: the supply (default), nowhere (the rule destroys or creates it), or a seat. */
export type Place = TransferPlace;

const num = (v: Val<Num>): E<Num> => (typeof v === 'number' ? (lit(v) as E<Num>) : v);
const orZero = (e: E<Num> | E<Maybe<Num>>): E<Num> => cond<Num>(isNull(e), 0, e as E<Num>);
const max0 = (e: E<Num>): E<Num> => cond<Num>(gt(e, 0), e, 0);
const min2 = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(le(a, b), a, b);
const isPlace = (p: Place, w: 'supply' | 'nowhere') => p === w;

/**
 * Can these needs all be met at once, each unit by a different thing? True when, for every group of kinds, the things
 * that could go to that group are at least as many as the group needs. `supply(group)` is that number.
 */
function coverable(needs: { kind: string; n: E<Num> }[], supply: (group: string[]) => E<Num>): E<boolean> {
  if (needs.length > 8) throw new Error('resources: standsFor takes costs of at most 8 different kinds');
  const tests: E<boolean>[] = [];
  for (let bits = 1; bits < 1 << needs.length; bits++) {
    const group = needs.filter((_, i) => bits & (1 << i));
    tests.push(le(add(0, ...group.map((g) => g.n)), supply(group.map((g) => g.kind))));
  }
  return tests.length ? and(...tests) : (lit(true) as E<boolean>);
}

export function define(spec: ResourceSpec) {
  const norm = (k: string | KindDef): KindDef => (typeof k === 'string' ? { name: k } : k);
  const kinds = spec.kinds.map(norm);
  const wild = spec.wild ? norm(spec.wild) : null;
  const all = wild ? [...kinds, wild] : kinds;
  const byName = new Map(all.map((k) => [k.name, k]));
  if (byName.size !== all.length) throw new Error('resources.define: two kinds share a name');
  for (const k of all) if (k.zone && !k.supplyZone) throw new Error(`resources.define: kind "${k.name}" is held as components in "${k.zone}" and needs a supplyZone (where paid ones go and gained ones come from)`);
  const kind = (name: string): KindDef => {
    const k = byName.get(name);
    if (!k) throw new Error(`resources: no kind "${name}"; the kinds are ${[...byName.keys()].join(', ')}${wild ? ' (wild: ' + wild.name + ')' : ''}, and "any" in a cost`);
    return k;
  };
  const named = (c: Cost) => Object.keys(c).filter((n) => n !== 'any').map(kind).filter((k) => k !== wild);
  // Every kind that may pay for others, the wild included. Only used when standsFor is given; a wild alone keeps the simpler sums below.
  const stands: ResourceSpec['standsFor'] | null = spec.standsFor ? { ...(wild ? { [wild.name]: { as: 'any' as const } } : {}), ...spec.standsFor } : null;
  for (const [k, d] of Object.entries(stands ?? {})) for (const n of [k, ...(d.as === 'any' ? [] : d.as)]) kind(n);
  const paysFor = (from: KindDef, to: KindDef): boolean => {
    const d = stands?.[from.name];
    return from !== to && !!d && (d.as === 'any' || d.as.includes(to.name));
  };
  const capOf = (k: KindDef): number | undefined => spec.cap?.of?.[k.name] ?? spec.cap?.each;

  // ------------------------------------------------------------ reading

  /** The components of a kind a seat holds (component kinds only). */
  const matching = (l: E<List<Comp>>, k: KindDef): E<List<Comp>> => {
    const where = Object.entries(k.where ?? {});
    return where.length ? filter(l, (c) => and(...where.map(([p, v]) => eq(prop(c, p), v)))) : l;
  };
  const held = (seat: E<Seat>, k: KindDef): E<List<Comp>> => matching(cards(zone(k.zone!, seat)), k);
  /** How many of a kind a seat has. */
  const have = (seat: E<Seat>, name: string): E<Num> => {
    const k = kind(name);
    return k.zone ? count(held(seat, k)) : counter(k.name, seat);
  };
  /** Everything a seat holds, wilds included (for total limits and 'any' costs). */
  const total = (seat: E<Seat>): E<Num> => add(...all.map((k) => have(seat, k.name)));
  /** How many a seat is short of a cost after its own resources, before wilds. */
  const shortfall = (seat: E<Seat>, c: Cost): E<Num> => add(0, ...named(c).map((k) => max0(sub(num(c[k.name]), have(seat, k.name)))));
  /** Sum of the named parts of a cost (not 'any'). */
  const namedTotal = (c: Cost): E<Num> => add(0, ...named(c).map((k) => num(c[k.name])), ...(wild && c[wild.name] !== undefined ? [num(c[wild.name])] : []));

  /**
   * Units that could go to any of a group of kinds, with standsFor. `spent`: kinds already asked about for one kind
   * of the cost, which no longer count towards it.
   */
  const supplyFor = (seat: E<Seat>, spent?: { kind: KindDef; from: KindDef[] }) => (group: string[]): E<Num> =>
    add(0, ...all.map((k): E<Num> => {
      const reach = group.filter((g) => !(spent && spent.kind.name === g && spent.from.includes(k)));
      if (reach.includes(k.name)) return have(seat, k.name);
      if (!reach.some((g) => paysFor(k, kind(g)))) return lit(0) as E<Num>;
      const on = stands![k.name].when;
      return on ? cond<Num>(on(seat), have(seat, k.name), 0) : have(seat, k.name);
    }));
  /** The named kinds of a cost, a wild asked for by name included. */
  const allNamed = (c: Cost): KindDef[] => Object.keys(c).filter((n) => n !== 'any').map(kind);

  /**
   * Can the seat pay this cost? Named kinds from what it holds, wilds covering what is missing, then 'any' from
   * whatever is left. Use it to offer only what a player can afford ("must have the resources to play").
   */
  const has = (seat: E<Seat>, c: Cost): E<boolean> => {
    if (stands) {
      const enough = coverable(allNamed(c).map((k) => ({ kind: k.name, n: num(c[k.name]) })), supplyFor(seat));
      return c.any === undefined ? enough : and(enough, ge(sub(total(seat), add(0, ...allNamed(c).map((k) => num(c[k.name])))), num(c.any)));
    }
    const tests: E<boolean>[] = [];
    const wildNeed = wild && c[wild.name] !== undefined ? num(c[wild.name]) : (lit(0) as E<Num>);
    const wildHave = wild ? have(seat, wild.name) : (lit(0) as E<Num>);
    tests.push(le(add(shortfall(seat, c), wildNeed), wildHave));
    if (c.any !== undefined) tests.push(ge(sub(total(seat), namedTotal(c)), num(c.any)));
    return tests.length === 1 ? tests[0] : and(...tests);
  };

  /** A cost printed on a component (card, tile, action space, building): props `<prefix><kind>`, missing props are 0. */
  const costOf = (c: E<Comp> | E<Maybe<Comp>>, prefix = 'cost_'): Cost => {
    const out: Cost = {};
    for (const k of all) out[k.name] = orZero(prop(c, prefix + k.name));
    out.any = orZero(prop(c, prefix + 'any'));
    return out;
  };
  /** The items of a list the seat can pay for (cards in a market, buildings, action spaces, upgrades). */
  const affordable = <V>(seat: E<Seat>, items: E<List<V>>, costFn: (it: E<V>) => Cost): E<List<V>> => filter(items, (it) => has(seat, costFn(it)));

  // ------------------------------------------------------------ moving one kind

  /** Room left under a seat's limits for a kind (a large number when there is none). */
  const room = (seat: E<Seat>, k: KindDef): E<Num> | null => {
    const parts: E<Num>[] = [];
    const cap = capOf(k);
    if (cap !== undefined) parts.push(max0(sub(cap, have(seat, k.name))));
    if (spec.cap?.total !== undefined && spec.cap.totalWhen === 'gain') parts.push(max0(sub(spec.cap.total, total(seat))));
    if (!parts.length) return null;
    return parts.reduce((a, b) => min2(a, b));
  };

  /**
   * A seat gives up `amount` of one kind. Counters go by transfer; components are picked by the seat one at a
   * time (so it chooses which card, die or token goes) and moved to the kind's supply zone, or to the receiving
   * seat's zone.
   */
  const payKind = (seat: E<Seat>, k: KindDef, amount: E<Num>, to: Place, label: string): Stmt => {
    if (!k.zone) return transfer(amount, k.name, seat, to, 'error');
    const dest = isPlace(to, 'supply') || isPlace(to, 'nowhere') ? zone(k.supplyZone!) : zone(k.zone, to as E<Seat>);
    const left = `${label}.left.${k.name}`, pick = `${label}.pick.${k.name}`, stop = `${label}.${k.name}`;
    // All of that kind must go: no question to ask.
    return when(eq(count(held(seat, k)), amount), move(held(seat, k), dest), seq(
      let_(left, sub(count(held(seat, k)), amount)),
      loop(seq(
        when(le(count(held(seat, k)), $<Num>(left)), brk(stop)),
        prompt(seat, chooseComponent(held(seat, k)), pick, { label: `${label}: ${k.name}` }),
        move($<Comp>(pick), dest),
      ), { label: stop }),
    ));
  };
  /** A seat receives `amount` of one kind. Counters by transfer; components from the top of the kind's supply zone. */
  const gainKind = (seat: E<Seat>, k: KindDef, amount: E<Num>, from: Place, short: 'skip' | 'partial', label: string): Stmt => {
    if (!k.zone) return transfer(amount, k.name, from, seat, short);
    const src = isPlace(from, 'supply') || isPlace(from, 'nowhere') ? null : (from as E<Seat>);
    const pool = src ? held(src, k) : matching(cards(zone(k.supplyZone!)), k);
    const goal = `${label}.goal.${k.name}`, stop = `${label}.in.${k.name}`;
    const takeOne = src ? prompt(src, chooseComponent(pool), `${label}.give.${k.name}`, { label: `${label}: ${k.name}` }) : null;
    return seq(
      let_(goal, add(count(held(seat, k)), amount)),
      ...(short === 'skip' ? [when(gt(amount, count(pool)), let_(goal, count(held(seat, k))))] : []),
      loop(seq(
        when(or(ge(count(held(seat, k)), $<Num>(goal)), isEmpty(pool)), brk(stop)),
        ...(takeOne ? [takeOne, move($<Comp>(`${label}.give.${k.name}`), zone(k.zone, seat))] : [move(first(pool), zone(k.zone, seat))]),
      ), { label: stop }),
    );
  };

  // ------------------------------------------------------------ paying

  /**
   * Pay a cost. Amounts are worked out once at the start (so "discard half your resources" stays half). Each named
   * kind is paid from what the seat holds, wilds covering what is missing; then 'any' is paid in kinds of the seat's
   * choosing. Guard it with has(): paying more than a seat holds stops the game as an error.
   * - to: 'supply' (default), 'nowhere' (destroyed), or a seat (paying another player: rent, tolls, tribute).
   * - wilds: 'shortfall' (default) uses wilds only for what is missing; 'choose' lets the seat spend wilds instead.
   */
  const pay = (seat: E<Seat>, c: Cost, opts: { to?: Place; wilds?: 'shortfall' | 'choose'; label?: string } = {}): Stmt => {
    const to = opts.to ?? 'supply', L = opts.label ?? 'pay';
    const ks = named(c);
    const n = (k: KindDef) => $<Num>(`${L}.n.${k.name}`);
    const w = (k: KindDef) => $<Num>(`${L}.w.${k.name}`);
    const body: Stmt[] = [];
    for (const k of ks) body.push(let_(`${L}.n.${k.name}`, num(c[k.name])));
    if (stands) return payStanding(seat, c, to, opts.wilds ?? 'shortfall', L);
    const wildPaid = wild && c[wild.name] !== undefined;
    if (wildPaid) body.push(let_(`${L}.n.${wild!.name}`, num(c[wild!.name])));
    if (c.any !== undefined) body.push(let_(`${L}.any`, num(c.any)));
    if (wildPaid) body.push(payKind(seat, wild!, $<Num>(`${L}.n.${wild!.name}`), to, L));
    ks.forEach((k, i) => {
      if (!wild) {
        body.push(payKind(seat, k, n(k), to, L));
        return;
      }
      const lo = max0(sub(n(k), have(seat, k.name)));
      if (opts.wilds === 'choose') {
        // Wilds the later kinds still need must stay in hand.
        const later = add(0, ...ks.slice(i + 1).map((k2) => max0(sub(n(k2), have(seat, k2.name)))));
        const hi = min2(n(k), sub(have(seat, wild.name), later));
        body.push(when(ge(lo, hi), let_(`${L}.w.${k.name}`, lo), prompt(seat, chooseNumber(lo, hi), `${L}.w.${k.name}`, { label: `${L}: how many ${wild.name} for ${k.name}` })));
      } else body.push(let_(`${L}.w.${k.name}`, lo));
      body.push(payKind(seat, k, sub(n(k), w(k)), to, L), payKind(seat, wild, w(k), to, L));
    });
    if (c.any !== undefined) body.push(payAny(seat, $<Num>(`${L}.any`), to, L));
    return seq(...body);
  };

  /**
   * Paying with standsFor: kind by kind, first from the kind itself, then from each kind that may stand for it, the
   * seat saying how many. Only amounts that leave the rest payable are offered, and one possible amount is not asked.
   */
  const payStanding = (seat: E<Seat>, c: Cost, to: Place, wilds: 'shortfall' | 'choose', L: string): Stmt => {
    const ks = allNamed(c), owed = (k: KindDef) => $<Num>(`${L}.n.${k.name}`);
    const body: Stmt[] = ks.map((k) => let_(`${L}.n.${k.name}`, num(c[k.name])));
    if (c.any !== undefined) body.push(let_(`${L}.any`, num(c.any)));
    ks.forEach((k, i) => {
      const sources = [k, ...all.filter((f) => paysFor(f, k))];
      const from = (f: KindDef) => `${L}.f.${k.name}.${f.name}`;
      sources.forEach((f, j) => {
        const paid = sources.slice(0, j).map((g) => $<Num>(from(g)));
        const left = sub(owed(k), add(0, ...paid));
        const on = f === k ? undefined : stands![f.name].when;
        const most = min2(left, on ? cond<Num>(on(seat), have(seat, f.name), 0) : have(seat, f.name));
        const later = ks.slice(i + 1).map((x) => ({ kind: x.name, n: owed(x) }));
        const spent = { kind: k, from: sources.slice(0, j + 1) };
        // Taking x here leaves x fewer of f for whatever else f could go to.
        const fits = (x: E<Num>) => coverable([{ kind: k.name, n: sub(left, x) }, ...later], (group) => {
          const reach = group.filter((g) => g !== k.name);
          const touches = reach.some((g) => g === f.name || paysFor(f, kind(g)));
          const s = supplyFor(seat, spent)(group);
          if (!touches) return s;
          return on && !reach.includes(f.name) ? sub(s, cond<Num>(on(seat), x, 0)) : sub(s, x);
        });
        const amounts = filter(range(0, most), fits);
        body.push(
          j === 0 && wilds === 'shortfall'
            ? let_(from(f), last(amounts))
            : when(gt(count(amounts), 1), prompt(seat, chooseOption(orElse(amounts, range(0, left))), from(f), { label: `${L}: how many ${f.name} for ${k.name}` }), let_(from(f), first(amounts))),
          payKind(seat, f, $<Num>(from(f)), to, L),
        );
      });
    });
    if (c.any !== undefined) body.push(payAny(seat, $<Num>(`${L}.any`), to, L));
    return seq(...body);
  };

  /** Pay `amount` units in kinds of the seat's choosing: it says how many of each kind, in kind order. */
  const payAny = (seat: E<Seat>, amount: E<Num>, to: Place, L: string): Stmt => {
    const body: Stmt[] = [];
    const chosen = (k: KindDef) => $<Num>(`${L}.a.${k.name}`);
    all.forEach((k, i) => {
      const done = add(0, ...all.slice(0, i).map(chosen));
      const left = sub(amount, done);
      const laterHave = add(0, ...all.slice(i + 1).map((k2) => have(seat, k2.name)));
      const lo = max0(sub(left, laterHave));
      const hi = min2(left, have(seat, k.name));
      const name = `${L}.a.${k.name}`;
      body.push(
        when(ge(lo, hi), let_(name, lo), prompt(seat, chooseNumber(lo, hi), name, { label: `${L}: how many ${k.name}` })),
        payKind(seat, k, chosen(k), to, L),
      );
    });
    return seq(...body);
  };

  // ------------------------------------------------------------ gaining

  /**
   * Gain a bundle. from: 'supply' (default; a limited supply may run out), 'nowhere' (the rule creates it), or a
   * seat (taking from another player). Per-kind limits are applied first: what does not fit stays where it was.
   * short: when the source has too little, 'partial' (default) takes what there is, 'skip' takes none of that kind.
   */
  const gain = (seat: E<Seat>, bundle: Cost, opts: { from?: Place; short?: 'skip' | 'partial'; label?: string } = {}): Stmt => {
    const from = opts.from ?? 'supply', L = opts.label ?? 'gain', short = opts.short ?? 'partial';
    const body: Stmt[] = [];
    for (const name of Object.keys(bundle)) {
      if (name === 'any') throw new Error("resources.gain: 'any' is for costs; to let a player pick what they gain, prompt with R.choice() first");
      const k = kind(name);
      const r = room(seat, k);
      const amount = r ? min2(num(bundle[name]), r) : num(bundle[name]);
      const pin = `${L}.n.${k.name}`;
      body.push(let_(pin, amount), gainKind(seat, k, $<Num>(pin), from, short, L));
    }
    return seq(...body);
  };

  /** Convert, craft, cook, upgrade, buy: pay a cost and gain a bundle, only when the seat can pay. */
  const exchange = (seat: E<Seat>, c: Cost, bundle: Cost, opts: { to?: Place; from?: Place; wilds?: 'shortfall' | 'choose'; label?: string } = {}): Stmt =>
    when(has(seat, c), seq(pay(seat, c, { to: opts.to, wilds: opts.wilds, label: `${opts.label ?? 'exchange'}.pay` }), gain(seat, bundle, { from: opts.from, label: `${opts.label ?? 'exchange'}.gain` })));

  /**
   * Everyone listed gains at once from a supply that may run short ("each player collects", production, income).
   * whenShort: 'inOrder' (default) seats take in list order until it runs out; 'none' nobody gets any of it;
   * 'noneUnlessOne' nobody gets any unless only one seat is owed, who takes what is left.
   */
  const shareOut = (name: string, who: E<List<Seat>>, amount: (seat: E<Seat>) => Val<Num>, opts: { whenShort?: 'inOrder' | 'none' | 'noneUnlessOne'; label?: string } = {}): Stmt => {
    const k = kind(name), L = opts.label ?? 'share';
    const each = (s: E<Seat>) => gain(s, { [name]: amount(s) }, { label: L });
    const supply: E<Num> | null = k.zone ? count(cards(zone(k.supplyZone!))) : k.supply !== undefined ? counter(`${k.name}-supply`) : null;
    const mode = opts.whenShort ?? 'inOrder';
    if (!supply || mode === 'inOrder') return forEach(who, each);
    const owed = filter(who, (s) => gt(num(amount(s)), 0));
    // Total owed, worked out before anyone takes.
    const total = `${L}.owed`;
    return seq(
      let_(total, sum(who, (s) => num(amount(s)))),
      when(le($<Num>(total), supply), forEach(who, each),
        mode === 'noneUnlessOne' ? when(eq(count(owed), 1), forEach(owed, each)) : undefined),
    );
  };

  // ------------------------------------------------------------ trading and limits

  /**
   * Trade with the bank or market at a rate, as often as the seat likes until it says done (or `times`). rate:
   * how many of a kind are given for one of another, the same for every kind or per kind and seat (ports, a
   * building that improves a rate). give/get: which kinds may be traded (default all named kinds).
   */
  const trade = (seat: E<Seat>, opts: { rate?: Val<Num> | ((kind: string, seat: E<Seat>) => Val<Num>); give?: string[]; get?: string[]; times?: number; label?: string } = {}): Stmt => {
    const L = opts.label ?? 'trade';
    const rateOf = (g: string) => num(typeof opts.rate === 'function' ? opts.rate(g, seat) : opts.rate ?? 4);
    const gives = (opts.give ?? kinds.map((k) => k.name)).map(kind), gets = (opts.get ?? kinds.map((k) => k.name)).map(kind);
    const pairs = gives.flatMap((g) => gets.filter((t) => t !== g).map((t) => ({ g, t, id: `${g.name}>${t.name}` })));
    const offered = filter(list<Str>(...pairs.map((p) => cond<Str>(and(ge(have(seat, p.g.name), rateOf(p.g.name)), canTake(p.t)), p.id, nil as unknown as E<Str>)), 'done'), (o) => not(isNull(o)));
    const pick = `${L}.pick`, stop = `${L}.loop`;
    return loop(seq(
      prompt(seat, chooseOption(offered), pick, { label: L }),
      when(eq($<Str>(pick), 'done'), brk(stop)),
      ...pairs.map((p) => when(eq($<Str>(pick), p.id), seq(payKind(seat, p.g, rateOf(p.g.name), 'supply', L), gainKind(seat, p.t, lit(1) as E<Num>, 'supply', 'partial', L)))),
    ), { label: stop, ...(opts.times !== undefined ? { max: opts.times } : {}) });
    function canTake(t: KindDef): E<boolean> {
      const tests: E<boolean>[] = [];
      if (t.zone) tests.push(not(isEmpty(cards(zone(t.supplyZone!)))));
      else if (t.supply !== undefined) tests.push(gt(counter(`${t.name}-supply`), 0));
      const r = room(seat, t);
      if (r) tests.push(gt(r, 0));
      return tests.length ? and(...tests) : (lit(true) as E<boolean>);
    }
  };

  /**
   * A storage, warehouse or hand limit on everything a seat holds: if over it, the seat discards down to it,
   * choosing what goes. limit defaults to cap.total. Run it where the rules check (end of turn, when a 7 is rolled).
   */
  const discardDownTo = (seat: E<Seat>, limit?: Val<Num>, opts: { to?: Place; label?: string } = {}): Stmt => {
    const lim = limit ?? spec.cap?.total;
    if (lim === undefined) throw new Error('resources.discardDownTo: give a limit or declare cap.total');
    const L = opts.label ?? 'limit';
    return when(gt(total(seat), num(lim)), seq(let_(`${L}.over`, sub(total(seat), num(lim))), payAny(seat, $<Num>(`${L}.over`), opts.to ?? 'supply', L)));
  };

  /** A prompt for a seat to pick one kind (gain one resource of your choice): binds the kind's name. */
  const choice = (seat: E<Seat>, bind: string, opts: { from?: string[]; label?: string } = {}): Stmt =>
    prompt(seat, chooseOption(list<Str>(...(opts.from ?? kinds.map((k) => k.name)))), bind, { label: opts.label ?? 'choose a resource' });
  /** Run a block for the kind a choice bound (gain one of the chosen kind: R.forChosen('pick', k => R.gain(me, { [k]: 1 }))). */
  const forChosen = (bind: string, body: (name: string) => Stmt, opts: { from?: string[] } = {}): Stmt =>
    seq(...(opts.from ?? kinds.map((k) => k.name)).map((name) => when(eq($<Str>(bind), name), body(name))));

  /** Counter definitions for the pack: one per-seat quantity per counter kind (wild included) and each limited supply. */
  const counters = (): CounterDef[] => {
    const out: CounterDef[] = [];
    for (const k of all) {
      if (k.zone) continue;
      const cap = capOf(k);
      out.push({ name: k.name, perSeat: true, min: 0, ...(k.initial ? { initial: k.initial } : {}), ...(cap !== undefined ? { max: cap } : {}), ...(k.supply !== undefined ? { supply: `${k.name}-supply` } : {}) });
      if (k.supply !== undefined) out.push({ name: `${k.name}-supply`, initial: k.supply, min: 0 });
    }
    return out;
  };

  return {
    kinds: kinds.map((k) => k.name), wild: wild?.name ?? null,
    counters, have, total, has, shortfall, costOf, affordable,
    pay, gain, exchange, shareOut, trade, discardDownTo, choice, forChosen,
  };
}

