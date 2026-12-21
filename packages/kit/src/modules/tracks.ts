// Tracks: a marker moving along a row of numbered spaces, with something that
// happens at some spaces. Rulebooks call these a score track, victory point
// track, reputation, fame, favour, influence, faith, tech or research track,
// ladder, level, temperature, oxygen, threat, doom, fear, morale, sanity,
// heat, a race track, a time track, a power or income track, a turn order
// track; "advance N spaces", "move your marker up", "go up a level",
// "raise the temperature", "when you reach or pass", "the first player to
// reach", "each step past the end", "for every 5 spaces".
//
// One shared step underneath: a track is a whole number (a position) per seat
// or for the whole game. Moving it works out where it was, where it ends up
// (stopping at the last space, or going round again), then hands out what the
// spaces it crossed give: once per seat when first reached, every time it is
// passed, only when landed on exactly, when it drops below a space, or only to
// the first seat to get there. The marker on the board is just a picture of
// that number, so the same helper serves a cube, disc, pawn, token, die, a
// card slid along a strip, or a dial.
//
//   const heat = tracks.define({ name: 'heat', last: 20, perSeat: false,
//     spaces: [{ at: 8, then: (s) => transfer(1, 'vp', 'nowhere', s) }],
//     eachStep: (s, steps) => transfer(steps, 'vp', 'nowhere', s) });
//   counters: [...heat.counters()], vars: [...heat.vars()]
//   heat.advance(me, 2)       raise it 2; whoever raised it gets the bonuses
//   heat.atEnd()              maxed out: feed it to ending.triggerWhen
//
//   const fame = tracks.define({ name: 'fame', last: 10,
//     spaces: [{ at: 5, first: 'only', then: (s) => ..., later: (s) => ... }],
//     past: (s, extra) => transfer(extra, 'vp', 'nowhere', s) });
//   fame.order({ ties: 'last arrived first' })   turn order by position
//
// A score track is the score itself: pass `counter: 'vp', quantity: true` and
// every step moves through transfer (from nowhere by default), so each point
// still says where it came from.
//
// Design calls (made here, Alex may change them): bonuses default to 'reach'
// (each seat once, the first time it reaches or passes the space; dropping back
// and returning gives nothing again). A shared (perSeat: false) track gives
// its bonuses to whoever moved it. Bonuses are handed out in space order, low
// to high going up and high to low going down, after the marker has moved.
// Ties in turn order default to 'first arrived first'.

import type { CounterDef, Stmt, VarDef } from '@ludidux/core';
import {
  $, add, and, cond, counter, div, emit, eq, forEach, ge, gt, isNull, le, let_, list, lit, lt, mod, mul, nil, nth, range, seats, seq, setVar, setCounter, sortBy,
  sub, transfer, v, when, best,
  type E, type List, type Num, type Seat, type Val, type TransferPlace,
} from '../builders.js';

/** When a space gives its bonus. */
export type BonusWhen =
  /** Each seat once, the first time its marker reaches or passes the space (the default). On a shared track: the first time the track gets there. */
  | 'reach'
  /** Every time the marker moves up onto or past the space (laps of a score track, a space reached again after dropping back). */
  | 'each pass'
  /** Only when a move up ends exactly on the space. */
  | 'land'
  /** When the marker moves down from the space or above to below it (losing a level, falling under a threshold). */
  | 'drop below';

export interface SpaceBonus {
  /** The space (a number on the track). Give `at` or `every`. */
  at?: number;
  /** Every Nth space instead: 5, 10, 15... (counted from 0; for tracks that start at 0 or above). */
  every?: number;
  when?: BonusWhen;
  /**
   * 'only': only the first seat to get there takes `then` (a claimed bonus, the first to reach); later seats take
   * `later` if given. Leave out: every seat that gets there takes `then`.
   */
  first?: 'only';
  /** What the seat that got there gets or does: transfer points, gain resources, a choice, unlock an ability. */
  then: (seat: E<Seat>) => Stmt;
  /** With first: 'only', what later seats get (the smaller bonus). */
  later?: (seat: E<Seat>) => Stmt;
  /** A short name for the bonus, shown in the log (event trackBonus). */
  label?: string;
}

export interface TrackSpec {
  /** Track name; also the bookkeeping counter that holds the position, unless `counter` is given. */
  name: string;
  /** The first space (default 0). */
  first?: number;
  /** The last space. With end: 'loop' it is the last space before the marker goes round again. */
  last: number;
  /** Where markers start (default the first space). */
  start?: number;
  /** One marker per seat (default true), or one marker for the whole game (temperature, threat, doom, round). */
  perSeat?: boolean;
  /** At the last space: stop there (default), or go round again (a score track of 50 or 100 spaces). */
  end?: 'stop' | 'loop';
  /** Bonuses and effects at spaces and thresholds. */
  spaces?: SpaceBonus[];
  /** Once per move, with the steps actually moved (1 point per step you raise the temperature). Not called for 0 steps. */
  eachStep?: (seat: E<Seat>, steps: E<Num>) => Stmt;
  /** Steps that would go past the last space (end: 'stop'): "each step past the end scores 1 point". Called only when there are some. */
  past?: (seat: E<Seat>, extra: E<Num>) => Stmt;
  /** A number printed on each space, from the first: income, hand size, points at game end. T.value(seat) reads it. */
  values?: number[];
  /** Keep the position in this counter instead of one of the helper's own (the score itself for a score track). */
  counter?: string;
  /** That counter is a quantity (points, money): moves go through transfer. */
  quantity?: boolean;
  /** Quantity tracks: where steps up come from and steps down go (default 'nowhere': the rule creates or destroys them). */
  from?: TransferPlace;
  to?: TransferPlace;
}

let calls = 0;

/** Build one track. Declare counters: [...T.counters()] and vars: [...T.vars()] in the pack. */
export function define(spec: TrackSpec) {
  const name = spec.name;
  const lo = spec.first ?? 0;
  const hi = spec.last;
  if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi) || hi <= lo) throw new Error(`track ${name}: last must be a whole number above first`);
  const start = spec.start ?? lo;
  const perSeat = spec.perSeat ?? true;
  const looping = spec.end === 'loop';
  const ctr = spec.counter ?? name;
  const bonuses = spec.spaces ?? [];
  for (const b of bonuses) {
    if ((b.at === undefined) === (b.every === undefined)) throw new Error(`track ${name}: a space bonus needs at or every, not both`);
    if (b.every !== undefined && b.every <= 0) throw new Error(`track ${name}: every must be 1 or more`);
    if (b.later && b.first !== 'only') throw new Error(`track ${name}: later is only for first: 'only' bonuses`);
    if (b.first === 'only' && b.every !== undefined) throw new Error(`track ${name}: first: 'only' needs a single space (at)`);
  }
  const V = { best: `${name}Best`, arrived: `${name}Arrived`, clock: `${name}Clock`, claim: (i: number) => `${name}Claim${i}` };
  const who = (seat: E<Seat> | null | undefined): E<Seat> | undefined => (perSeat ? (seat ?? undefined) : undefined);
  const num = (x: Val<Num>): E<Num> => (typeof x === 'number' ? (lit(x) as E<Num>) : x);
  const max2 = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(ge(a, b), a, b);
  const min2 = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(le(a, b), a, b);
  const max0 = (a: E<Num>): E<Num> => max2(a, lit(0) as E<Num>);

  /** Position of a seat's marker (or the shared marker). On a looping track this is the running total; space() is where it sits. */
  const pos = (seat?: E<Seat> | null): E<Num> => counter(ctr, who(seat));
  /** The space the marker sits on (the same as pos unless the track loops). */
  const space = (seat?: E<Seat> | null): E<Num> => (looping ? add(lo, mod(sub(pos(seat), lo), hi - lo + 1)) : pos(seat));
  /** Times round a looping track (0 on the first lap). */
  const laps = (seat?: E<Seat> | null): E<Num> => (looping ? div(sub(pos(seat), lo), hi - lo + 1) : (lit(0) as E<Num>));
  /** The marker is on this space or beyond ("level 3 or higher", "if your reputation is at least 5"). */
  const atLeast = (seat: E<Seat> | null | undefined, k: Val<Num>): E<boolean> => ge(pos(seat), num(k));
  /** The marker is on the last space (maxed out: no more raising, often an end trigger). */
  const atEnd = (seat?: E<Seat> | null): E<boolean> => ge(pos(seat), hi);
  /** The number printed on the space the marker sits on (values), or 0 off the table. */
  const value = (seat?: E<Seat> | null): E<Num> => {
    if (!spec.values) throw new Error(`track ${name}: value() needs values`);
    const got = nth(list<Num>(...spec.values), sub(space(seat), lo));
    return cond<Num>(isNull(got), 0, got as E<Num>);
  };
  /** Seats furthest along (all tied seats); lowest: true for the furthest back. */
  const leaders = (opts: { lowest?: boolean } = {}): E<List<Seat>> => best(seats('notOut'), (s) => pos(s), opts);
  /**
   * Seats in order of their markers: furthest along first (lowest: true for furthest back first, as on a time
   * track). Ties: 'first arrived first' (default: the marker that got there first goes first, as when the later one
   * is stacked underneath) or 'last arrived first' (stacked on top goes first). Use with seatOrder(...).
   */
  const order = (opts: { lowest?: boolean; ties?: 'first arrived first' | 'last arrived first' } = {}): E<List<Seat>> => {
    const byArrival = sortBy(seats('notOut'), (s) => v<number>(V.arrived, s), { desc: opts.ties === 'last arrived first' });
    return sortBy(byArrival, (s) => pos(s), { desc: !opts.lowest });
  };

  /** Declare these in the pack (none when the position is kept in a counter of your own). */
  function counters(): CounterDef[] {
    if (spec.counter) return [];
    return [{ name: ctr, perSeat, initial: start, min: lo, max: looping ? 1_000_000 : hi, kind: 'bookkeeping' }];
  }
  /** Declare these in the pack. */
  function vars(): VarDef[] {
    const out: VarDef[] = [{ name: V.best, perSeat, initial: start }];
    if (perSeat) out.push({ name: V.arrived, perSeat: true, initial: 0 }, { name: V.clock, initial: 0 });
    bonuses.forEach((b, i) => { if (b.first === 'only') out.push({ name: V.claim(i), initial: null }); });
    return out;
  }

  const need = (seat: E<Seat> | null | undefined): E<Seat> | undefined => {
    if (perSeat && !seat) throw new Error(`track ${name}: each seat has its own marker, so say whose marker moves`);
    return seat ?? undefined;
  };

  const change = (seat: E<Seat> | null | undefined, by: E<Num>, up: boolean): Stmt => {
    if (spec.counter && spec.quantity) {
      const s = who(seat);
      if (!s) throw new Error(`track ${name}: a quantity counter needs a seat`);
      return up ? transfer(by, ctr, spec.from ?? 'nowhere', s) : transfer(by, ctr, s, spec.to ?? 'nowhere', 'partial');
    }
    return setCounter(ctr, who(seat) ?? null, add(pos(seat), up ? by : sub(0, by)));
  };

  const bonusEvent = (b: SpaceBonus, seat: E<Seat> | undefined, at: E<Num>): Stmt =>
    emit('trackBonus', { track: lit(name), seat: seat ?? nil, at, ...(b.label ? { bonus: lit(b.label) } : {}) });

  const give = (b: SpaceBonus, i: number, seat: E<Seat> | undefined, at: E<Num>): Stmt => {
    const s = (seat ?? nil) as E<Seat>;
    if (b.first !== 'only') return seq(bonusEvent(b, seat, at), b.then(s));
    return when(isNull(v(V.claim(i))),
      seq(setVar(V.claim(i), null, s), bonusEvent(b, seat, at), b.then(s)),
      b.later ? seq(bonusEvent(b, seat, at), b.later(s)) : undefined);
  };

  /**
   * Fire the bonuses for a move from `from` to `to` (positions), with `bestBefore` the furthest this marker had been.
   * Spaces in order of travel.
   */
  const fire = (seat: E<Seat> | undefined, from: E<Num>, to: E<Num>, bestBefore: E<Num>, up: boolean, tag: string): Stmt[] => {
    const at = (b: SpaceBonus) => b.at ?? 0;
    const sorted = bonuses.map((b, i) => ({ b, i })).sort((x, y) => (up ? at(x.b) - at(y.b) : at(y.b) - at(x.b)));
    const out: Stmt[] = [];
    for (const { b, i } of sorted) {
      const w = b.when ?? 'reach';
      if (up === (w === 'drop below')) continue;
      if (b.at !== undefined) {
        const a = b.at;
        const c =
          w === 'reach' ? and(lt(bestBefore, a), ge(to, a))
          : w === 'each pass' ? and(lt(from, a), ge(to, a))
          : w === 'land' ? and(lt(from, a), eq(to, a))
          : and(ge(from, a), lt(to, a));
        out.push(when(c, give(b, i, seat, lit(a) as E<Num>)));
        continue;
      }
      // every Nth space: the multiples crossed, each one handed out in turn.
      const N = b.every!;
      const k = `${tag}e${i}`;
      const mult = (p: E<Num>) => div(p, N);
      if (w === 'land') {
        out.push(when(and(lt(from, to), eq(mod(to, N), 0)), give(b, i, seat, to)));
        continue;
      }
      const [loM, hiM] =
        w === 'reach' ? [add(mult(max2(bestBefore, from)), 1), mult(to)]
        : w === 'each pass' ? [add(mult(from), 1), mult(to)]
        : [add(mult(to), 1), mult(from)];
      const ms = range(loM, hiM);
      const list_ = up ? ms : sortBy(ms, (m) => m, { desc: true });
      out.push(seq(let_(k, list_), forEach($<List<Num>>(k), (m) => give(b, i, seat, mul(m, N)))));
    }
    return out;
  };

  /**
   * Move a marker up (forward) by n spaces: advance, raise, climb, go up, gain levels. Stops at the last space
   * (steps beyond go to `past`) unless the track loops. Then hands out every bonus crossed, `eachStep`, and logs
   * the move (event trackMoved). On a shared track, pass the seat that moved it: it takes the bonuses.
   */
  function advance(seat: E<Seat> | null | undefined, n: Val<Num>): Stmt {
    const tag = `trk_${name}_${calls++}_`;
    const s = need(seat);
    const from = $<Num>(`${tag}from`), to = $<Num>(`${tag}to`), steps = $<Num>(`${tag}steps`), extra = $<Num>(`${tag}extra`), bestBefore = $<Num>(`${tag}best`);
    const ask = max0(num(n));
    return seq(
      let_(`${tag}from`, pos(s)),
      let_(`${tag}steps`, looping ? ask : min2(ask, max0(sub(hi, from)))),
      let_(`${tag}extra`, sub(ask, steps)),
      when(gt(steps, 0), seq(
        change(s, steps, true),
        let_(`${tag}to`, pos(s)),
        let_(`${tag}best`, v<number>(V.best, who(s))),
        setVar(V.best, who(s) ?? null, max2(bestBefore, to)),
        ...(perSeat ? [setVar(V.clock, null, add(v<number>(V.clock), 1)), setVar(V.arrived, s!, v<number>(V.clock))] : []),
        emit('trackMoved', { track: lit(name), seat: s ?? nil, from, to }),
        ...fire(s, from, to, bestBefore, true, tag),
        ...(spec.eachStep ? [spec.eachStep((s ?? nil) as E<Seat>, steps)] : []),
      )),
      ...(spec.past && !looping ? [when(gt(extra, 0), spec.past((s ?? nil) as E<Seat>, extra))] : []),
    );
  }

  /** Move a marker down (back) by n spaces: lose, drop, fall, go down a level. Stops at the first space. */
  function retreat(seat: E<Seat> | null | undefined, n: Val<Num>): Stmt {
    const tag = `trk_${name}_${calls++}_`;
    const s = need(seat);
    const from = $<Num>(`${tag}from`), to = $<Num>(`${tag}to`), steps = $<Num>(`${tag}steps`);
    return seq(
      let_(`${tag}from`, pos(s)),
      let_(`${tag}steps`, min2(max0(num(n)), max0(sub(from, lo)))),
      when(gt(steps, 0), seq(
        change(s, steps, false),
        let_(`${tag}to`, pos(s)),
        ...(perSeat ? [setVar(V.clock, null, add(v<number>(V.clock), 1)), setVar(V.arrived, s!, v<number>(V.clock))] : []),
        emit('trackMoved', { track: lit(name), seat: s ?? nil, from, to }),
        ...fire(s, from, to, from, false, tag),
      )),
    );
  }

  /** Move a marker to a space ("set your marker to 3", "move to the space of the player ahead"), up or down. */
  function moveTo(seat: E<Seat> | null | undefined, target: Val<Num>): Stmt {
    const t = num(target);
    return when(gt(t, pos(seat)), advance(seat, sub(t, pos(seat))), when(lt(t, pos(seat)), retreat(seat, sub(pos(seat), t))));
  }

  return { name, counter: ctr, perSeat, first: lo, last: hi, counters, vars, pos, space, laps, atLeast, atEnd, value, leaders, order, advance, retreat, moveTo };
}

export type Track = ReturnType<typeof define>;
