// Triggered abilities: "when X happens, do Y" written on components in play.
//
// Rulebooks and cards say it many ways: when, whenever, each time, after, at
// the start of your turn, at the end of the round, as long as this is in play,
// while, ongoing, passive, persistent, permanent, continuous, a power, an
// ability, a reaction, a response, an interrupt, a trap, a combo, a chain, once
// per turn. They are all the same thing underneath: an event happens, every
// component sitting where its ability works (a tableau, a player board, a
// hand for reactions, a die on a card) checks whether it cares, and the ones
// that do resolve one by one.
//
// Nothing here looks at a component's type. A card, a tile, a die, a token, a
// building, a worker or a board section carries an ability the same way: the
// ability says which components carry it (`cards`: a test on props or type)
// and in which zones it works (`in`).
//
// What it gives a pack:
// - abilities.define({ zones, inPlay, abilities }) returns triggers, hooks and
//   vars to spread into the pack, plus the statements and values below.
// - A.fire(event, data): the rule says something happened (a card was gained,
//   a 6 was rolled, an opponent attacked). Same as emit(); every ability
//   listening for that event checks itself.
// - A.turnStart(seat), A.turnEnd(seat), A.roundStart(), A.roundEnd(): mark the
//   turn and round so "at the start of your turn", "once per turn" and "in
//   another player's turn" work.
// - A.useOne(seat) / A.useAny(seat): powers a player chooses to use on their
//   turn (on: 'action'): "once per turn you may...", tap/exhaust abilities.
// - A.total(seat, prop), A.inPlay(seat), A.counting(seat, where): ongoing
//   (static) effects with no event: "+1 hand size", "your buildings cost 1
//   less", "+2 points per red card in play".
//
// How several abilities on one event resolve (the usual rulebook order):
// - the abilities that fire are fixed when the event happens; one that comes
//   into play while they resolve does not join in;
// - players resolve theirs starting with the player whose turn it is, then
//   round the table clockwise;
// - a player with two or more chooses the order (order: 'choose', the
//   default), or they go in the order the abilities are listed (order: 'listed');
// - each one checks again just before it resolves: still in a zone where it
//   works, use limit not reached; "you may" abilities ask their owner first;
// - an ability that fires another event resolves that event's abilities at
//   once, before going on (a chain).

import type { Json } from '@ludidux/graph';
import type { HookApi, Stmt, TriggerDef, VarDef, ZoneDef } from '@ludidux/core';
import {
  $, and, any, cards, chooseOption, cond, count, distinct, emit, eq, field, filter, first, flat, forEach, gt, has, isNull, let_, list, lit, loop, brk,
  lt, map, mark, marksOf, ne, neg, nextSeat, not, or, ownersOf, prompt, prop, script, seats, seq, setVar, sum, typeOf, v, when, zone, zoneOf, zonesOf,
  type Bool, type Comp, type E, type List, type Num, type Seat,
} from '../builders.js';
import { helperHooks } from '../scripts.js';

/** What an ability's `when` and `do` get to work with. */
export interface AbilityIt {
  /** The component carrying the ability (the card in play, the tile, the die). */
  self: E<Comp>;
  /** Who it belongs to: the owner of the zone it sits in (the player whose turn it is for a table zone). */
  owner: E<Seat>;
  /** The player whose turn it is (set by turnStart). */
  turn: E<Seat>;
  /** A value from the event: event('seat'), event('card'), event('amount'). Null when the event has none. */
  event: <V = Json>(name: string) => E<V>;
}

export interface Ability {
  /** Stable id, used in prompts and as the name of its use counter (`used.<id>`). */
  id: string;
  /**
   * The event it listens for: any name the pack fires with A.fire (gain, play, roll, attack), the
   * helper's own turnStart, turnEnd, roundStart, roundEnd, or 'action' for a power the owner uses
   * on their turn with A.useOne / A.useAny.
   */
  on: string;
  /** Which components carry it: a test on props or type, e.g. c => eq(prop(c, 'plot'), 3). */
  cards: (c: E<Comp>) => E<Bool>;
  /** Zones where it works. Default: the define's inPlay zones. A hand here makes a reaction card. */
  in?: string[];
  /** Whose turn it works in: any (default), own, or others (a reaction in another player's turn). */
  whose?: 'any' | 'own' | 'others';
  /** Extra condition, checked when the event happens (it.event reads the event's data). */
  when?: (it: AbilityIt) => E<Bool>;
  /** "You may": the owner is asked whether to use it. */
  may?: boolean;
  /** Use limit: at most `times` (default 1) each turn, round or game, counted per component. */
  once?: 'turn' | 'round' | 'game';
  times?: number;
  /** What it does. self, owner and the event's values are bound. */
  do: (it: AbilityIt) => Stmt;
  /** Rule id this ability comes from. */
  rule?: string;
}

export interface AbilitiesConfig {
  /** The pack's zones (to know which are per player). */
  zones: ZoneDef[];
  /**
   * Zones where abilities work unless an ability names its own: the tableau, play area, player board.
   * A zone on a component (cards tucked under or attached to another) may be listed too: its cards
   * work, and count for total/counting, while their host sits in one of the other zones listed here.
   */
  inPlay: string[];
  abilities: Ability[];
  /** When one player has several abilities firing at once: they choose the order (default), or the listed order is used. */
  order?: 'choose' | 'listed';
  /** Most seats the pack allows (for turn order round the table). Default 8. */
  maxSeats?: number;
  /** Prefix for the hook, var and binding names, when a pack uses two sets. Default 'ab'. */
  name?: string;
}

const USED = (id: string) => `used.${id}`;
const HELPER_EVENTS = ['turnStart', 'turnEnd', 'roundStart', 'roundEnd'] as const;

export function define(cfg: AbilitiesConfig) {
  const P = cfg.name ?? 'ab';
  const hookName = `${P}.step`;
  const turnVar = `${P}Turn`;
  const order = cfg.order ?? 'choose';
  const maxSeats = cfg.maxSeats ?? 8;
  const zoneDefs = new Map(cfg.zones.map((z) => [z.name, z]));
  const ids = new Set<string>();
  for (const a of cfg.abilities) {
    if (ids.has(a.id)) throw new Error(`abilities: two abilities with id "${a.id}"`);
    ids.add(a.id);
    for (const z of a.in ?? cfg.inPlay) if (!zoneDefs.has(z)) throw new Error(`abilities: ability "${a.id}" works in zone "${z}", which the pack does not declare`);
  }

  const turnSeat = v<Seat>(turnVar);
  /** Seats from the player whose turn it is, round the table. */
  const fromTurn = (): E<List<Seat>> => {
    const start = cond<Seat>(isNull(turnSeat), first(seats()) as E<Seat>, turnSeat);
    const items: E<Seat>[] = [start];
    for (let i = 1; i < maxSeats; i++) items.push(nextSeat(items[i - 1]));
    return distinct(list(...items));
  };
  /** Everything in the inPlay zones that are not themselves on a component: what cards can be attached to. */
  const hosts = (): E<List<Comp>> => {
    const base = cfg.inPlay.filter((n) => !zoneDefs.get(n)?.on);
    return flat(list(...base.map(inZone)));
  };
  /** Everything in zones of this name, whoever owns them. */
  const inZone = (name: string): E<List<Comp>> => {
    const z = zoneDefs.get(name)!;
    // A zone on a component (cards tucked under or attached to one in play): what sits there while its host is in play.
    if (z.on) return flat(map(filter(hosts(), (h) => has(list(...z.on!.map((t) => lit(t))), typeOf(h))), (h) => cards(zone(name, { of: h }))));
    if (!z.perSeat) return cards(zone(name));
    return distinct(flat(map(seats(), (s) => flat(map(zonesOf(name, s), (zz) => cards(zz))))));
  };
  const zonesFor = (a: Ability) => a.in ?? cfg.inPlay;
  const carriers = (a: Ability): E<List<Comp>> => {
    const zs = zonesFor(a);
    return zs.length === 1 ? inZone(zs[0]) : flat(list(...zs.map(inZone)));
  };
  const ownerOf = (c: E<Comp>): E<Seat> => {
    const o = first(ownersOf(zoneOf(c))) as E<Seat>;
    return cond<Seat>(isNull(o), turnSeat, o);
  };
  const inWorkingZone = (a: Ability, c: E<Comp>): E<Bool> => {
    const zs = zonesFor(a);
    return or(...zs.map((z) => any(inZone(z), (x) => eq(x, c))));
  };
  const underLimit = (a: Ability, c: E<Comp>): E<Bool> => (a.once ? lt(marksOf(c, USED(a.id)), a.times ?? 1) : lit(true) as E<Bool>);
  const eventVal = <V = Json>(name: string): E<V> => field<V>($(`${P}Event`), name);
  const itFor = (c: E<Comp>, owner: E<Seat>): AbilityIt => ({ self: c, owner, turn: turnSeat, event: eventVal });
  const whoseOk = (a: Ability, owner: E<Seat>): E<Bool> =>
    a.whose === 'own' ? eq(owner, turnSeat) : a.whose === 'others' ? and(not(isNull(turnSeat)), ne(owner, turnSeat)) : (lit(true) as E<Bool>);

  /** [component, ability id] for every component where this ability fires now. */
  const firing = (a: Ability): E<List<List<Json>>> =>
    map(
      filter(carriers(a), (c) => {
        const owner = ownerOf(c);
        const tests: E<Bool>[] = [a.cards(c), not(isNull(owner)), whoseOk(a, owner), underLimit(a, c)];
        if (a.when) tests.push(a.when(itFor(c, owner)));
        return and(...tests);
      }),
      (c) => list<Json>(c as E<never>, lit(a.id)),
    ) as E<List<List<Json>>>;

  const byEvent = new Map<string, Ability[]>();
  for (const a of cfg.abilities) byEvent.set(a.on, [...(byEvent.get(a.on) ?? []), a]);

  const pick = $<List<Json>>(`${P}Pick`);
  const self = $<Comp>('self');
  const owner = $<Seat>(`${P}Owner`);

  /** Run the picked ability: ask first if it is a "you may", count the use, do it. */
  const runPicked = (list_: Ability[]): Stmt =>
    seq(
      let_('self', first(pick) as E<Comp>),
      ...list_.map((a) => {
        const body = seq(...(a.once ? [mark(self, USED(a.id), 1)] : []), a.do(itFor(self, owner)));
        const ruled = a.rule ? ({ ...body, rule: a.rule } as Stmt) : body;
        const run = a.may
          ? seq(prompt(owner, chooseOption(list(lit('use'), lit('skip'))), `${P}Use`, { label: `use ${a.id}?` }), when(eq($(`${P}Use`), 'use'), ruled))
          : ruled;
        return when(eq(nthId(pick), a.id), run);
      }),
    );

  /** Still allowed just before it resolves: in a zone where it works, under its limit. */
  const stillOk = (p: E<List<Json>>, list_: Ability[]): E<Bool> => {
    const c = first(p) as E<Comp>;
    return or(...list_.map((a) => and(eq(nthId(p), a.id), inWorkingZone(a, c), underLimit(a, c))));
  };

  /** One step of resolving an event: the next player in turn order picks one of theirs, it resolves, then the rest. */
  const steps = new Map<string, Stmt>();
  for (const [ev, list_] of byEvent) {
    if (ev === 'action') continue;
    const live = $<List<List<Json>>>(`${P}Live`);
    const seat = $<Seat>(`${P}Seat`);
    const mine = $<List<List<Json>>>(`${P}Mine`);
    steps.set(
      ev,
      seq(
        let_(`${P}Live`, filter($<List<List<Json>>>(`${P}Pend`), (p) => stillOk(p, list_))),
        when(
          gt(count(live), 0),
          seq(
            let_(`${P}Seat`, first(filter(fromTurn(), (s) => any(live, (p) => eq(ownerOf(first(p) as E<Comp>), s))))),
            let_(`${P}Owner`, seat),
            let_(`${P}Mine`, filter(live, (p) => eq(ownerOf(first(p) as E<Comp>), seat))),
            order === 'choose'
              ? when(gt(count(mine), 1), prompt(seat, chooseOption(mine), `${P}Pick`, { label: 'order' }), let_(`${P}Pick`, first(mine)))
              : let_(`${P}Pick`, first(mine)),
            runPicked(list_),
            script(hookName, filter(live, (p) => ne(p, pick)), $(`${P}Event`), lit(ev)),
          ),
        ),
      ),
    );
  }

  const hooks = helperHooks('abilities', {
    [hookName]: (_api: HookApi, pend: Json, data: Json, ev: Json): Stmt[] => {
      const step = steps.get(ev as string);
      if (!step || !Array.isArray(pend) || pend.length === 0) return [];
      return [let_(`${P}Pend`, lit(pend)), let_(`${P}Event`, lit(data)), step];
    },
  });

  const triggers: TriggerDef[] = [];
  for (const [ev, list_] of byEvent) {
    if (ev === 'action') continue;
    const all = list_.length === 1 ? firing(list_[0]) : (flat(list(...list_.map(firing))) as E<List<List<Json>>>);
    triggers.push({ on: ev, do: seq(let_(`${P}Event`, $('event')), script(hookName, all, $(`${P}Event`), lit(ev))) });
  }

  const vars: VarDef[] = [{ name: turnVar, initial: null }];

  /** Clear use counters of abilities limited per turn or round. */
  const reset = (per: 'turn' | 'round'): Stmt[] =>
    cfg.abilities
      .filter((a) => a.once === per)
      .map((a) => forEach(filter(carriers(a), (c) => gt(marksOf(c, USED(a.id)), 0)), (c) => mark(c, USED(a.id), neg(marksOf(c, USED(a.id))))));
  const fireIfHeard = (ev: string, data: Record<string, E<unknown>>): Stmt[] => (byEvent.has(ev) ? [emit(ev, data)] : []);

  // ------------------------------------------------------------ powers used on your turn
  const actions = cfg.abilities.filter((a) => a.on === 'action');
  /** [component, ability id] for every power this seat may use now. */
  const usable = (s: E<Seat>): E<List<List<Json>>> =>
    flat(
      list(
        ...actions.map((a) =>
          map(
            filter(carriers(a), (c) => {
              const tests: E<Bool>[] = [a.cards(c), eq(ownerOf(c), s), whoseOk(a, s), underLimit(a, c)];
              if (a.when) tests.push(a.when(itFor(c, s)));
              return and(...tests);
            }),
            (c) => list<Json>(c as E<never>, lit(a.id)),
          ),
        ),
      ),
    ) as E<List<List<Json>>>;

  const useParts = (s: E<Seat>, pass: boolean): Stmt[] => {
    const offer = pass ? (flat(list<List<Json>>(usable(s) as E<List<Json>>, list(lit('pass')) as E<List<Json>>)) as E<List<Json>>) : usable(s);
    return [
      let_(`${P}Event`, lit(null)),
      let_(`${P}Owner`, s),
      prompt(s, chooseOption(offer), `${P}Pick`, { label: 'use a power', ifNone: 'skip' }),
      when(and(not(isNull(pick)), ne(pick, lit('pass') as E<List<Json>>)), runPicked(actions)),
    ];
  };
  const useOne = (s: E<Seat>, opts: { pass?: boolean } = {}): Stmt => (actions.length ? seq(...useParts(s, opts.pass !== false)) : seq());

  return {
    triggers,
    hooks,
    vars,
    /** Something happened that abilities may listen for: the same as emit(event, data). */
    fire: (event: string, data: Record<string, E<unknown>> = {}): Stmt => emit(event, data),
    /** Start of a seat's turn: sets whose turn it is, clears once-per-turn counters, fires turnStart. */
    turnStart: (seat: E<Seat>): Stmt => seq(setVar(turnVar, null, seat), ...reset('turn'), ...fireIfHeard('turnStart', { seat })),
    /** End of a seat's turn: fires turnEnd. */
    turnEnd: (seat: E<Seat>): Stmt => seq(...fireIfHeard('turnEnd', { seat })),
    /** Start of a round: clears once-per-round counters, fires roundStart. */
    roundStart: (): Stmt => seq(...reset('round'), ...fireIfHeard('roundStart', {})),
    /** End of a round: fires roundEnd. */
    roundEnd: (): Stmt => seq(...fireIfHeard('roundEnd', {})),
    /** The powers (on: 'action') this seat may use now, as [component, ability id]. */
    usable,
    /** Offer one power to use now (with a pass option unless pass: false). Nothing is asked when none can be used and pass is false. */
    useOne,
    /** Offer powers one at a time until the seat passes or none are left. */
    useAny: (s: E<Seat>): Stmt =>
      actions.length
        ? loop(seq(when(eq(count(usable(s)), 0), brk(`${P}Use`)), ...useParts(s, true), when(eq(pick, lit('pass') as E<List<Json>>), brk(`${P}Use`))), { label: `${P}Use`, max: 100 })
        : seq(),
    /** Everything a seat has where abilities work (the inPlay zones). */
    inPlay: (s: E<Seat>): E<List<Comp>> => filter(flat(list(...cfg.inPlay.map(inZone))), (c) => eq(ownerOf(c), s)),
    /** Ongoing effect: the sum of a prop over a seat's components in play ("+1 hand size" cards: total(seat, 'handSize')). */
    total: (s: E<Seat>, propName: string): E<Num> =>
      sum(filter(flat(list(...cfg.inPlay.map(inZone))), (c) => eq(ownerOf(c), s)), (c) => cond<Num>(isNull(prop(c, propName)), 0, prop(c, propName))),
    /** Ongoing effect: how many of a seat's components in play pass a test ("+2 per red card": counting(seat, c => eq(prop(c, 'red'), 1))). */
    counting: (s: E<Seat>, where: (c: E<Comp>) => E<Bool>): E<Num> =>
      count(filter(flat(list(...cfg.inPlay.map(inZone))), (c) => and(eq(ownerOf(c), s), where(c)))),
    /** Who an ability's component belongs to (for use outside an ability). */
    ownerOf,
    /** Uses so far this turn, round or game of an ability on a component. */
    used: (c: E<Comp>, id: string): E<Num> => marksOf(c, USED(id)),
  };
}

/** The ability id of a picked [component, id] pair. */
function nthId(p: E<List<Json>>): E<string> {
  return { k: 'nth', list: p, i: { k: 'lit', v: 1 } } as E<string>;
}

export const EVENTS = HELPER_EVENTS;
