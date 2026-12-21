// Turn order and the first player. Rulebooks call this "first player",
// "start player", "starting player marker", "the player to the left of the
// dealer starts", "pass the first player token to the left", "turn order",
// "play proceeds clockwise", "reverse turn order", "play changes direction",
// "skip the next player", "lose your next turn", "take another turn", "go
// again", "pass", "once you pass you are out of the round", "the first player
// to pass starts the next round", "turn order is set by the track", "the
// highest bidder goes first", "the player in last place goes first".
//
// What it keeps (all public: everyone knows whose turn is next):
// - the turn order for the round, a list of seats (set from the first player
//   around the table, or by any key: a track or score position, a bid, the
//   order players passed in, the previous round's result);
// - the first player (who holds the marker, if the game has one; the marker
//   can be any component: a token, a card, a die, a big wooden pawn);
// - the direction of play (clockwise or back the other way);
// - per seat: turns to skip, extra turns owed, and when the seat passed.
//
// Two ways to play turns, use whichever the rulebook reads like:
// - rounds: everyone takes a turn in this round's order (T.round, or T.order()
//   given to eachSeat, ending.rounds or workers.rounds), or keeps taking turns
//   until everyone has passed (T.untilAllPass). Changes to the order made during
//   a round count from the next round.
// - continuous play: one turn after another round the table, where a turn can
//   reverse direction, skip the next player or name who goes next (T.play).
// In both, T.turn(seat, body) is one seat's turn with skips and extra turns.

import type { Order, Stmt, VarDef, ZoneDef } from '@ludidux/core';
import {
  $, add, allSeats, and, brk, cards, chooseNumber, cond, count, eachSeat, emit, eq, filter, first, forEach, gt, isNull, last, let_, lit, loop, move,
  mod, mul, ne, not, nth, or, prompt, range, roll, seatCount, seatOrder, seats, seq, setStatus, setVar, sortBy, status, sub, v, when, zone,
  type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../builders.js';

const n = (x: Val<Num>): E<Num> => (typeof x === 'number' ? (lit(x) as E<Num>) : x);

/** Seat number of a seat (1 = the first seat at the table). */
export const seatNo = (seat: E<Seat>): E<Num> =>
  first(filter(range(1, seatCount()), (k) => eq(nth(seats(), sub(k, 1)), seat))) as unknown as E<Num>;

/** Where a seat stands in a list of seats, from 1 (null when it is not in the list). */
export const positionIn = (l: E<List<Seat>>, seat: E<Seat>): E<Num> =>
  first(filter(range(1, count(l)), (k) => eq(nth(l, sub(k, 1)), seat))) as unknown as E<Num>;

/** How ties are settled when the order is set by a key. */
export type Ties =
  /** Tied seats keep the order they had (the usual rule: "ties keep their relative order"). */
  | 'previous'
  /** Tied seats swap round: the one later in the old order goes first. */
  | 'reverse'
  /** Tied seats go in table order from the first player. */
  | 'table';

export interface TurnOrderOpts {
  /** Prefix of the vars this helper keeps (default 'turn'). Two turn orders in one game need two names. */
  name?: string;
  /**
   * A first player marker that is a component (a token, card, die, pawn). Name a
   * per-seat zone (default 'firstPlayer'): T.zones() declares it and the marker
   * moves to the first player's zone whenever the first player changes.
   */
  marker?: { zone?: string } | true;
  /** Direction of play at the start: 1 clockwise (to the left, the default), -1 counterclockwise. */
  direction?: 1 | -1;
}

export interface TurnOrder {
  readonly name: string;
  /** Declare in the pack: vars: [...T.vars()]. */
  vars(): VarDef[];
  /** Declare in the pack: zones: [...T.zones()] (the marker zone, if there is a marker). */
  zones(): ZoneDef[];

  // ------------------------------------------------ reading
  /** This round's turn order as a list of seats (table order before start()). */
  list(): E<List<Seat>>;
  /** This round's turn order, for eachSeat, ending.rounds({ order }) or workers.rounds({ order }). */
  order(): Order;
  /** The first player (who holds the marker). */
  first(): E<Seat>;
  /** The last player in this round's order. */
  last(): E<Seat>;
  /** Where a seat is in this round's order, from 1 (a key for tie-breaks: "later in turn order"). */
  position(seat: E<Seat>): E<Num>;
  /** Direction of play: 1 clockwise, -1 counterclockwise. */
  direction(): E<Num>;
  /** The next seat round the table in the direction of play, missing seats that are out (and, by default, seats that passed). */
  next(seat: E<Seat>, opts?: { andPassed?: boolean }): E<Maybe<Seat>>;
  /** Every other seat in the direction of play, starting after `seat` (for "each other player in turn"). */
  around(seat: E<Seat>, opts?: { andSelf?: boolean }): E<List<Seat>>;
  /** Whose turn it is in continuous play (T.play). */
  current(): E<Seat>;
  /** The seat has passed this round. */
  passed(seat: E<Seat>): E<boolean>;
  /** When the seat passed this round: 1 = passed first, 0 = has not passed. */
  passedAt(seat: E<Seat>): E<Num>;
  /** The seat that passed first this round, or null. */
  firstToPass(): E<Maybe<Seat>>;
  /** Seats still in the round (not passed, not out). */
  stillIn(): E<List<Seat>>;
  /** The seat's bid from the last T.bid, once everyone has bid. */
  bidOf(seat: E<Seat>): E<Num>;

  // ------------------------------------------------ first player
  /**
   * Start of the game: the first player (default the first seat; 'random' picks
   * one with a keyed roll), the order round the table from them, and the
   * marker taken from `markerFrom` if the marker starts off the seats.
   */
  start(firstSeat?: E<Seat> | 'random', opts?: { markerFrom?: E<Zone> }): Stmt;
  /** A seat takes the first player marker ("take the start player token"); the order runs round the table from them. */
  setFirst(seat: E<Seat>): Stmt;
  /**
   * Pass the first player marker on: 'next' (in the direction of play; "to the
   * left"), 'back' (the other way; "to the right"), 'last' (to the last player of
   * this round). The order then runs round the table from the new first player.
   */
  passMarker(to?: 'next' | 'back' | 'last'): Stmt;

  // ------------------------------------------------ setting the order
  /**
   * Set the order by a key: highest first with desc (most points, highest bid,
   * furthest on the track), else lowest first (last place goes first, the
   * earliest to pass). The new first player takes the marker. Ties default to
   * 'previous' (they keep the order they had).
   */
  setBy(key: (seat: E<Seat>) => E<Num>, opts?: { desc?: boolean; ties?: Ties }): Stmt;
  /** Set the order to a list of seats worked out elsewhere (a track helper's order, picked turn order spaces). */
  setTo(l: E<List<Seat>>): Stmt;
  /** The order of the round runs backwards: last becomes first ("snake order", "reverse turn order next round"). */
  reverseOrder(): Stmt;
  /**
   * Everyone bids a number for turn order, highest first; ties as setBy. Open
   * bids are made one by one in this round's order and seen by all; sealed bids
   * are made at the same time and shown together. pay runs for each seat after
   * the order is set (seat, amount, place in the new order from 1).
   */
  bid(opts: { min?: Val<Num>; max: Val<Num> | ((seat: E<Seat>) => E<Num>); sealed?: boolean; ties?: Ties; pay?: (seat: E<Seat>, amount: E<Num>, place: E<Num>) => Stmt }): Stmt;

  // ------------------------------------------------ during play
  /** Play changes direction ("reverse", "play now goes to the right"). */
  reverse(): Stmt;
  /** A seat misses its next turn(s) ("skip", "lose a turn", "miss a go"). T.skip(T.next(seat)) skips the next player; no seat, no effect. */
  skip(seat: E<Seat> | E<Maybe<Seat>>, turns?: Val<Num>): Stmt;
  /** A seat takes another turn after this one ("take an extra turn", "go again", "roll again"). */
  extraTurn(seat: E<Seat> | E<Maybe<Seat>>, turns?: Val<Num>): Stmt;
  /** In continuous play, this seat plays next instead of the next seat round the table ("choose who goes next"). */
  nextIs(seat: E<Seat>): Stmt;
  /** The seat passes: out of the round until everyone has passed (status 'passed'), and its place in the passing order is kept. */
  pass(seat: E<Seat>): Stmt;

  // ------------------------------------------------ turns
  /** One seat's turn: a turn to skip is used up instead, and extra turns follow straight after. */
  turn(seat: E<Seat>, body: (seat: E<Seat>) => Stmt): Stmt;
  /** One round: every seat takes a turn in this round's order (seats that are out are left out). */
  round(body: (seat: E<Seat>) => Stmt): Stmt;
  /**
   * Turns in this round's order, again and again, until every seat has passed
   * (the body calls T.pass). Seats that passed are left out. Starts by bringing
   * every seat back in (passing order cleared); afterwards every seat is back in.
   * Optional max: at most this many go-rounds (a safety net for bots).
   */
  untilAllPass(body: (seat: E<Seat>) => Stmt, opts?: { max?: number }): Stmt;
  /**
   * Continuous play from the current seat (the first player at the start): a
   * turn, then the next seat in the direction of play (or the one named by
   * nextIs), until `until` holds. max is a safety net on the number of turns.
   */
  play(body: (seat: E<Seat>) => Stmt, opts: { until: E<boolean>; max?: number; label?: string }): Stmt;
}

/** Make a turn order helper. Declare T.vars() (and T.zones() with a marker) in the pack. */
export function define(o: TurnOrderOpts = {}): TurnOrder {
  const name = o.name ?? 'turn';
  const V = {
    order: `${name}Order`, first: `${name}First`, dir: `${name}Dir`, current: `${name}Current`, chosen: `${name}NextChosen`,
    skip: `${name}Skip`, extra: `${name}Extra`, passedAt: `${name}PassedAt`, passes: `${name}Passes`,
    bidSecret: `${name}BidSealed`, bid: `${name}Bid`, roll: `${name}Roll`, seat: `${name}Seat`,
  };
  const markerZone = o.marker ? (o.marker === true ? 'firstPlayer' : (o.marker.zone ?? 'firstPlayer')) : null;

  const vars = (): VarDef[] => [
    { name: V.order, initial: null },
    { name: V.first, initial: null },
    { name: V.dir, initial: o.direction ?? 1 },
    { name: V.current, initial: null },
    { name: V.chosen, initial: null },
    { name: V.passes, initial: 0 },
    { name: V.skip, perSeat: true, initial: 0 },
    { name: V.extra, perSeat: true, initial: 0 },
    { name: V.passedAt, perSeat: true, initial: 0 },
    { name: V.bidSecret, perSeat: true, initial: 0, visibility: 'owner' },
    { name: V.bid, perSeat: true, initial: 0 },
  ];
  const zones = (): ZoneDef[] => (markerZone ? [{ name: markerZone, perSeat: true, shape: 'set', visibility: 'public' }] : []);

  const list = (): E<List<Seat>> => cond<List<Seat>>(isNull(v(V.order)), seats(), v<List<Seat>>(V.order));
  const firstSeat = (): E<Seat> => cond<Seat>(isNull(v(V.first)), first(list()) as unknown as E<Seat>, v<Seat>(V.first));
  const dir = (): E<Num> => v<Num>(V.dir);
  const position = (seat: E<Seat>) => positionIn(list(), seat);

  /** Steps from `from` to `s` in the direction of play: 0 for `from`, then 1, 2, ... */
  const steps = (from: E<Seat>, s: E<Seat>): E<Num> => mod(add(mul(dir(), sub(seatNo(s), seatNo(from))), seatCount()), seatCount());
  const tableFrom = (from: E<Seat>): E<List<Seat>> => sortBy(seats(), (s) => steps(from, s));
  const around = (seat: E<Seat>, opts: { andSelf?: boolean } = {}) =>
    filter(tableFrom(seat), (s) => (opts.andSelf ? ne(status(s), 'out') : and(ne(s, seat), ne(status(s), 'out'))));
  const next = (seat: E<Seat>, opts: { andPassed?: boolean } = {}): E<Maybe<Seat>> =>
    first(filter(tableFrom(seat), (s) => and(ne(s, seat), opts.andPassed ? ne(status(s), 'out') : eq(status(s), 'active'))));

  const moveMarker = (to: E<Seat>): Stmt =>
    markerZone ? forEach(seats(), (s) => when(ne(s, to), move(cards(zone(markerZone, s)), zone(markerZone, to)))) : seq();
  /** The first player changes: marker moves, everyone is told. */
  const becomeFirst = (seat: E<Seat>): Stmt =>
    seq(let_(V.seat, seat), setVar(V.first, null, $<Seat>(V.seat)), moveMarker($<Seat>(V.seat)), emit('firstPlayer', { seat: $<Seat>(V.seat) }));
  const setFirst = (seat: E<Seat>): Stmt =>
    seq(let_(`${V.seat}New`, seat), becomeFirst($<Seat>(`${V.seat}New`)), setVar(V.order, null, tableFrom($<Seat>(`${V.seat}New`))), emit('turnOrder', { order: v(V.order) }));

  const start: TurnOrder['start'] = (fs, opts = {}) => {
    const pick =
      fs === 'random'
        ? seq(...range1(2, 12).map((k) => when(eq(seatCount(), k), seq(roll(`1d${k}`, V.roll, `${name}.first`), setVar(V.first, null, nth(seats(), sub($<Num>(V.roll), 1)))))))
        : setVar(V.first, null, (fs ?? (first(seats()) as unknown as E<Seat>)) as E<Seat>);
    return seq(
      setVar(V.dir, null, o.direction ?? 1),
      when(eq(seatCount(), 1), setVar(V.first, null, first(seats()))),
      pick,
      when(isNull(v(V.first)), setVar(V.first, null, first(seats()))),
      ...(opts.markerFrom && markerZone ? [move(cards(opts.markerFrom), zone(markerZone, v<Seat>(V.first)))] : []),
      setFirst(v<Seat>(V.first)),
      setVar(V.current, null, v<Seat>(V.first)),
    );
  };

  const passMarker: TurnOrder['passMarker'] = (to = 'next') =>
    to === 'last'
      ? setFirst(last1(list()))
      : to === 'next'
      ? setFirst(first(filter(tableFrom(firstSeat()), (s) => and(ne(s, firstSeat()), ne(status(s), 'out')))) as unknown as E<Seat>)
      : setFirst(first(filter(sortBy(seats(), (s) => sub(seatCount(), steps(firstSeat(), s))), (s) => and(ne(s, firstSeat()), ne(status(s), 'out')))) as unknown as E<Seat>);

  const setTo = (l: E<List<Seat>>): Stmt =>
    seq(setVar(V.order, null, l), becomeFirst(first(v<List<Seat>>(V.order)) as unknown as E<Seat>), emit('turnOrder', { order: v(V.order) }));

  const setBy: TurnOrder['setBy'] = (key, opts = {}) => {
    const ties = opts.ties ?? 'previous';
    const base = ties === 'table' ? tableFrom(firstSeat()) : ties === 'reverse' ? sortBy(list(), (s) => position(s), { desc: true }) : list();
    return setTo(sortBy(base, key, { desc: opts.desc }));
  };

  const reverseOrder = (): Stmt => setTo(sortBy(list(), (s) => position(s), { desc: true }));

  const bid: TurnOrder['bid'] = (b) => {
    const lo = n(b.min ?? 0);
    const hi = (s: E<Seat>) => (typeof b.max === 'function' ? b.max(s) : n(b.max));
    const ask = (s: E<Seat>, store: string) => seq(prompt(s, chooseNumber(lo, hi(s)), `${name}BidAnswer`, { label: 'turn order bid' }), setVar(store, s, $<Num>(`${name}BidAnswer`)));
    return seq(
      forEach(seats(), (s) => setVar(V.bid, s, 0)),
      b.sealed
        ? seq(allSeats((s) => ask(s, V.bidSecret)), forEach(seats(), (s) => seq(setVar(V.bid, s, v<Num>(V.bidSecret, s)), setVar(V.bidSecret, s, 0))))
        : eachSeat(seatOrder1(list()), (s) => ask(s, V.bid)),
      emit('bids', { order: list() }),
      setBy((s) => v<Num>(V.bid, s), { desc: true, ties: b.ties }),
      ...(b.pay ? [eachSeat(seatOrder1(list()), (s) => b.pay!(s, v<Num>(V.bid, s), position(s)))] : []),
    );
  };

  const reverse = (): Stmt => seq(setVar(V.dir, null, mul(dir(), -1)), emit('direction', { dir: dir() }));
  // Both do nothing when there is no seat (T.next(seat) when everyone else has passed or is out).
  const skip = (seat: E<Seat> | E<Maybe<Seat>>, turns: Val<Num> = 1): Stmt =>
    when(not(isNull(seat)), setVar(V.skip, seat as E<Seat>, add(v<Num>(V.skip, seat as E<Seat>), n(turns))));
  const extraTurn = (seat: E<Seat> | E<Maybe<Seat>>, turns: Val<Num> = 1): Stmt =>
    when(not(isNull(seat)), setVar(V.extra, seat as E<Seat>, add(v<Num>(V.extra, seat as E<Seat>), n(turns))));
  const nextIs = (seat: E<Seat>): Stmt => setVar(V.chosen, null, seat);
  const pass = (seat: E<Seat>): Stmt =>
    when(eq(status(seat), 'active'), seq(
      setVar(V.passes, null, add(v<Num>(V.passes), 1)),
      setVar(V.passedAt, seat, v<Num>(V.passes)),
      setStatus(seat, 'passed'),
      emit('passed', { seat, at: v<Num>(V.passes) }),
    ));

  let turnNo = 0;
  const turn: TurnOrder['turn'] = (seat, body) => {
    const label = `${name}-extra-${++turnNo}`;
    return when(gt(v<Num>(V.skip, seat), 0),
      seq(setVar(V.skip, seat, sub(v<Num>(V.skip, seat), 1)), emit('turnSkipped', { seat })),
      seq(
        body(seat),
        loop(seq(
          // An extra turn is lost if the seat has passed or gone out meanwhile.
          when(or(eq(v<Num>(V.extra, seat), 0), ne(status(seat), 'active')), seq(setVar(V.extra, seat, 0), brk(label))),
          setVar(V.extra, seat, sub(v<Num>(V.extra, seat), 1)),
          emit('extraTurn', { seat }),
          body(seat),
        ), { label, max: 100 }),
      ));
  };

  const round: TurnOrder['round'] = (body) => eachSeat(seatOrder1(list()), (s) => turn(s, body));

  const backIn = (): Stmt =>
    seq(setVar(V.passes, null, 0), forEach(seats(), (s) => seq(setVar(V.passedAt, s, 0), when(eq(status(s), 'passed'), setStatus(s, 'active')))));
  const untilAllPass: TurnOrder['untilAllPass'] = (body, opts = {}) => {
    const label = `${name}-pass-${++turnNo}`;
    return seq(
      backIn(),
      loop(seq(
        when(eq(count(filter(seats(), (s) => eq(status(s), 'active'))), 0), brk(label)),
        eachSeat(seatOrder1(list()), (s) => turn(s, body), { skip: ['out', 'passed'] }),
      ), { label, max: opts.max ?? 1000 }),
      // Seats are back in for whatever comes next; passedAt is kept until the next untilAllPass (for "first to pass starts next round").
      forEach(seats(), (s) => when(eq(status(s), 'passed'), setStatus(s, 'active'))),
    );
  };

  const play: TurnOrder['play'] = (body, opts) => {
    const label = opts.label ?? `${name}-play`;
    const cur = v<Seat>(V.current);
    return seq(
      when(isNull(cur), setVar(V.current, null, firstSeat())),
      loop(seq(
        when(opts.until, brk(label)),
        when(eq(status(cur), 'active'), seq(let_(V.seat + 'Now', cur), turn($<Seat>(V.seat + 'Now'), body))),
        when(opts.until, brk(label)),
        let_(`${V.seat}After`, cond<Maybe<Seat>>(isNull(v(V.chosen)), next(cur), v<Maybe<Seat>>(V.chosen))),
        setVar(V.chosen, null, null),
        // Nobody else can play: stay with the same seat if it is still in, else stop.
        when(isNull($(`${V.seat}After`)), when(ne(status(cur), 'active'), brk(label)), setVar(V.current, null, $<Seat>(`${V.seat}After`))),
      ), { label, max: opts.max ?? 10000 }),
    );
  };

  return {
    name,
    vars, zones,
    list, order: () => seatOrder1(list()), first: firstSeat, last: () => last1(list()), position, direction: dir, next, around,
    current: () => cond<Seat>(isNull(v(V.current)), firstSeat(), v<Seat>(V.current)),
    passed: (s) => eq(status(s), 'passed'),
    passedAt: (s) => v<Num>(V.passedAt, s),
    firstToPass: () => first(filter(seats(), (s) => eq(v<Num>(V.passedAt, s), 1))),
    stillIn: () => filter(list(), (s) => eq(status(s), 'active')),
    bidOf: (s) => v<Num>(V.bid, s),
    start, setFirst, passMarker, setBy, setTo, reverseOrder, bid,
    reverse, skip, extraTurn, nextIs, pass,
    turn, round, untilAllPass, play,
  };
}

const range1 = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const seatOrder1 = seatOrder;
const last1 = (l: E<List<Seat>>): E<Seat> => last(l) as unknown as E<Seat>;
