// Action selection. Rulebooks say choose a role, pick a character, select an
// action, take an action tile, "each player secretly chooses one card and all
// reveal at the same time", "in order of the numbers on the chosen cards",
// "the player who chose the role does it first, then each other player may
// follow", "roles nobody took get a coin", "you may not choose the same action
// as last round", "the chosen card is locked until you take it back", a rondel
// ("move your marker up to three spaces for free, each extra space costs one").
//
// Underneath it is one thing: each seat picks one (or a few) of some components
// that stand for actions, either in turn (what is taken is gone for the others)
// or all at once in secret (revealed together), and then the picks are carried
// out in an order. Any component works as an action: role cards, character
// tiles, action tokens, plan cards in a hand, a die whose face names the action.
//
//   from     a shared zone of roles everyone picks from, or each seat's own zone
//            (its hand of action cards); secret picks need each seat's own
//   picked   a per-seat zone the picks sit in ("in front of you"); hidden from
//            the others until revealed
//   run      what a pick does for the seat that picked it (default runEffect)
//   follow   role selection: then every other seat, in turn from the picker,
//            does the follow version ("each other player may also ...")
//   order    the resolution order: a number on the pick, lowest first
//            (initiative, speed, the number in the corner); default: the order
//            picked (in turn) or turn order from the starter (secret)
//
// Design calls (made here, Alex may change them): ties in a resolution order go
// by seat order; a clash (two seats picked the same action, told apart by
// `clash.same`) can cancel both ('none') or let only the first act ('first');
// bonus coins on roles nobody picked are tallied as marks on the role and paid
// from the supply when the role is taken (by `transfer`), so the supply is
// counted only then; "not the same as last round" is a mark on the returned
// pick naming the seat, cleared at the next cleanup.

import type { Order, Stmt, ZoneDef } from '@ludidux/core';
import {
  $, add, allSeats, and, any, best, brk, cards, chooseComponent, chooseNumber, clockwise, cond, count, eachSeat, emit, eq, filter, first, forEach, gt,
  isNull, le, let_, neg, range, lit, loop, mark, marksOf, min, mod, move, ne, nextSeat, not, nth, or, prompt, reveal, runEffect, seats, seq, setVar, sub, transfer,
  v, when, zone,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Zone,
} from '../builders.js';
import { seatNo } from './workers.js';

const T = lit(true) as E<boolean>;
const DONE = 'picked', NO = 'pickNo', BONUS = 'bonus', LAST = 'lastBy';

export interface SelectionOpts {
  /** Prefix for vars and prompt labels (default 'pick'). */
  name?: string;
  /** Where the actions are: one shared zone (roles everyone picks from) or each seat's own zone (its hand of action cards). */
  from: E<Zone> | ((seat: E<Seat>) => E<Zone>);
  /** Per-seat zone name the picks sit in (default 'picked'); declared by zones(). */
  picked?: string;
  /** Which actions a seat may pick now (a requirement, a cost it can pay). */
  allowed?: (seat: E<Seat>, c: E<Comp>) => E<boolean>;
  /** What a pick does for the seat that picked it (default runEffect(c), with the seat in $('pickSeat')). */
  run?: (seat: E<Seat>, c: E<Comp>) => Stmt;
  /** Then each other seat, in turn from the next seat after the picker, does this (the follow action, a lesser version). */
  follow?: (seat: E<Seat>, c: E<Comp>, picker: E<Seat>) => Stmt;
  /** Resolution order: a number on the pick, lowest first (default: the order picked). */
  order?: (c: E<Comp>) => E<Num>;
  /** Two seats picked the same action (same value of `same`): 'none' = neither acts, 'first' = only the first in order acts. */
  clash?: { same: (c: E<Comp>) => E<Num>; rule: 'none' | 'first' };
  /** Roles nobody picked gain `each` (default 1) of a counter at cleanup; the next seat to pick one takes it all. */
  bonus?: { counter: string; each?: number };
  /** A seat may not pick what it picked last round (the pick came back to the same place). */
  noRepeat?: boolean;
  /** Where picks go at cleanup: 'back' (where they came from, default) or a zone (a discard pile, each seat's used pile: (seat) => zone('used', seat)). */
  after?: 'back' | E<Zone> | ((seat: E<Seat>) => E<Zone>);
}

export interface Selection {
  /** Zones to declare: the per-seat picked zone. */
  zones(): ZoneDef[];
  /** Vars to declare. */
  vars(): { name: string; perSeat: boolean; initial: number }[];
  /** The actions a seat may pick now. */
  options(seat: E<Seat>): E<List<Comp>>;
  /** A seat's picks (this round). */
  picks(seat: E<Seat>): E<List<Comp>>;
  /** Who picked a component (null when nobody has it). */
  pickedBy(c: E<Comp>): E<Maybe<Seat>>;
  /** One seat picks one action, in the open (now: carry it out at once, followers included). */
  pick(seat: E<Seat>, opts?: { now?: boolean }): Stmt;
  /** Each seat picks in turn, `laps` times round (default 1); now: each pick is carried out before the next seat picks. */
  pickInTurn(opts?: { order?: Order; laps?: number; now?: boolean }): Stmt;
  /** Everyone picks at the same time in secret, then all picks are revealed together (n each, default 1). */
  pickSecret(opts?: { starter?: E<Seat>; n?: number }): Stmt;
  /** Carry out every pick not yet carried out, in the resolution order. */
  resolve(): Stmt;
  /** Carry out one pick: run for its picker, then follow for the others, clashes checked. */
  act(seat: E<Seat>, c: E<Comp>): Stmt;
  /** End of round: bonus on roles nobody picked, picks go back (or stay, or to a zone). */
  cleanup(): Stmt;
  /** A whole round: pick (secret or in turn), resolve, clean up. */
  round(opts?: { secret?: boolean; order?: Order; starter?: E<Seat>; laps?: number; now?: boolean }): Stmt;
}

/** Action and role selection over any components: pick in turn or in secret, then carry out in order. */
export function define(opts: SelectionOpts): Selection {
  const name = opts.name ?? 'pick';
  const pickedName = opts.picked ?? 'picked';
  const shared = typeof opts.from !== 'function';
  const fromOf = (s: E<Seat>): E<Zone> => (typeof opts.from === 'function' ? opts.from(s) : opts.from);
  const picked = (s: E<Seat>) => zone(pickedName, s);
  const COUNT = `${name}Count`, C = `${name}C`, NS = `${name}NextSeat`, NC = `${name}NextCard`, PS = 'pickSeat';

  const allowed = (s: E<Seat>, c: E<Comp>): E<boolean> => and(
    ...(opts.allowed ? [opts.allowed(s, c)] : [T]),
    ...(opts.noRepeat ? [ne(marksOf(c, LAST), seatNo(s))] : []),
  );
  const options = (s: E<Seat>) => filter(cards(fromOf(s)), (c) => allowed(s, c));
  const picks = (s: E<Seat>) => cards(picked(s));
  const pickedBy = (c: E<Comp>): E<Maybe<Seat>> => first(filter(seats(), (s) => any(picks(s), (p) => eq(p, c)))) as E<Maybe<Seat>>;
  const nextNo = (c: E<Comp>): Stmt => seq(setVar(COUNT, null, add(v<Num>(COUNT) as E<Num>, 1)), mark(c, NO, v<Num>(COUNT) as E<Num>));

  /** Take the bonus on it, move it in front of the seat, number it. */
  const take = (s: E<Seat>, c: E<Comp>): Stmt => seq(
    ...(opts.bonus ? [when(gt(marksOf(c, BONUS), 0), transfer(marksOf(c, BONUS), opts.bonus.counter, 'supply', s, 'partial'))] : []),
    move(c, picked(s)),
  );

  const clashes = (s: E<Seat>, c: E<Comp>): E<boolean> => {
    if (!opts.clash) return lit(false) as E<boolean>;
    const { same, rule } = opts.clash;
    return any(filter(seats(), (o) => ne(o, s)), (o) => any(picks(o), (p) => and(
      eq(same(p), same(c)),
      ...(rule === 'first' ? [gt(marksOf(p, DONE), 0)] : []),
    )));
  };

  const act: Selection['act'] = (s, c) => seq(
    mark(c, DONE, 1),
    when(not(clashes(s, c)), seq(
      emit('actionChosen', { seat: s as never }),
      opts.run ? opts.run(s, c) : seq(let_(PS, s), runEffect(c)),
      ...(opts.follow ? [eachSeat(clockwise(nextSeat(s)), (o) => when(ne(o, s), opts.follow!(o, c, s)))] : []),
    )),
  );

  const pick: Selection['pick'] = (s, o = {}) => seq(
    prompt(s, chooseComponent(options(s)), C, { ifNone: 'skip', label: `${name}-choose` }),
    when(not(isNull($<Maybe<Comp>>(C))), seq(
      take(s, $<Comp>(C)),
      reveal($<Comp>(C)),
      nextNo($<Comp>(C)),
      ...(o.now ? [act(s, $<Comp>(C))] : []),
    )),
  );

  const pickInTurn: Selection['pickInTurn'] = (o = {}) => {
    const lap = eachSeat(o.order ?? clockwise(), (s) => pick(s, { now: o.now }));
    const laps = o.laps ?? 1;
    return laps === 1 ? lap : seq(...Array.from({ length: laps }, () => lap));
  };

  const pickSecret: Selection['pickSecret'] = (o = {}) => {
    if (shared) throw new Error(`selection ${name}: secret picks need each seat's own zone (from: (seat) => zone('hand', seat)); a shared zone cannot be picked from at the same time`);
    const n = o.n ?? 1;
    return seq(
      allSeats((s) => seq(
        // One to n of them (n when it has that many); a seat with nothing it may pick skips.
        prompt(s, chooseComponent(options(s), { min: 1, max: n }), C, { ifNone: 'skip', label: `${name}-choose-secretly` }),
        when(not(isNull($<Maybe<Comp>>(C))), move($<List<Comp>>(C), picked(s))),
      )),
      // Reveal together; number the picks in turn order from the starter.
      eachSeat(clockwise(o.starter), (s) => seq(reveal(picks(s)), forEach(picks(s), (c) => nextNo(c)))),
      emit('picksRevealed'),
    );
  };

  const key = (c: E<Comp>): E<Num> => (opts.order ? opts.order(c) : marksOf(c, NO));
  const waiting = (s: E<Seat>) => filter(picks(s), (c) => eq(marksOf(c, DONE), 0));
  const resolve: Selection['resolve'] = () => loop(seq(
    let_(NS, first(best(filter(seats(), (s) => gt(count(waiting(s)), 0)), (s) => min(waiting(s), key) as E<Num>, { lowest: true }))),
    when(isNull($<Maybe<Seat>>(NS)), brk(`${name}-resolve`)),
    let_(NC, first(best(waiting($<Seat>(NS)), key, { lowest: true }))),
    act($<Seat>(NS), $<Comp>(NC)),
  ), { label: `${name}-resolve`, max: 200 });

  const cleanup: Selection['cleanup'] = () => {
    const after = opts.after ?? 'back';
    const dest = (s: E<Seat>): E<Zone> => (after === 'back' ? fromOf(s) : typeof after === 'function' ? after(s) : after);
    return seq(
      // Last round's "may not pick again" marks come off first.
      ...(opts.noRepeat ? [forEach(seats(), (s) => forEach(cards(fromOf(s)), (c) => mark(c, LAST, neg(marksOf(c, LAST)))))] : []),
      ...(opts.bonus && shared ? [forEach(cards(fromOf(first(seats()) as unknown as E<Seat>)), (c) => mark(c, BONUS, opts.bonus!.each ?? 1))] : []),
      forEach(seats(), (s) => forEach(picks(s), (c) => seq(move(c, dest(s)), ...(opts.noRepeat ? [mark(c, LAST, seatNo(s))] : [])))),
      setVar(COUNT, null, 0),
    );
  };

  return {
    zones: () => [{ name: pickedName, shape: 'row', visibility: 'owner', perSeat: true } as ZoneDef],
    vars: () => [{ name: COUNT, perSeat: false, initial: 0 }],
    options, picks, pickedBy, pick, pickInTurn, pickSecret, resolve, act, cleanup,
    round: (o = {}) => seq(
      o.secret ? pickSecret({ starter: o.starter }) : pickInTurn({ order: o.order ?? clockwise(o.starter), laps: o.laps, now: o.now }),
      ...(o.now ? [] : [resolve()]),
      cleanup(),
    ),
  };
}

// ------------------------------------------------------------------ rondel

export interface RondelOpts {
  /** Prefix for vars and prompt labels (default 'rondel'). */
  name?: string;
  /** The spaces round the wheel, in order (a row of components; the last joins the first). */
  spaces: E<Zone>;
  /** Steps a seat may move for free (default 3). */
  free?: number;
  /** Most steps in one move (default: once round less one). */
  most?: number;
  /** Payment for steps beyond the free ones (extra = how many); use transfer or the resources helper. */
  pay?: (seat: E<Seat>, extra: E<Num>) => Stmt;
  /** Whether a seat can pay for that many extra steps (default: none can, so moves stop at free). */
  canPay?: (seat: E<Seat>, extra: E<Num>) => E<boolean>;
  /** What landing on a space does (default runEffect(space), with the seat in $('pickSeat')). */
  run?: (seat: E<Seat>, space: E<Comp>) => Stmt;
}

export interface Rondel {
  vars(): { name: string; perSeat: boolean; initial: number }[];
  /** Where a seat's marker is: 1 = the first space, 0 = not on the wheel yet. */
  at(seat: E<Seat>): E<Num>;
  /** The space a seat's marker is on (null before its first move). */
  space(seat: E<Seat>): E<Maybe<Comp>>;
  /** One turn: choose how far to move (the first time: any space), pay for extra steps, carry out the space. */
  turn(seat: E<Seat>): Stmt;
}

/** A rondel: markers move round a wheel of action spaces, a few steps free, more for a price; the space landed on is the action. */
export function rondel(opts: RondelOpts): Rondel {
  const name = opts.name ?? 'rondel';
  const POS = `${name}At`, ST = `${name}Steps`, PS = 'pickSeat';
  const free = opts.free ?? 3;
  const n = count(cards(opts.spaces));
  const at = (s: E<Seat>) => v<Num>(POS, s) as E<Num>;
  const spaceAt = (k: E<Num>) => nth(cards(opts.spaces), sub(k, 1));
  const most = opts.most !== undefined ? (lit(opts.most) as unknown as E<Num>) : sub(n, 1);
  const extra = (steps: E<Num>) => cond<Num>(gt(steps, free), sub(steps, free), 0);
  const affordable = (s: E<Seat>, steps: E<Num>): E<boolean> =>
    or(le(steps, free), opts.canPay ? opts.canPay(s, extra(steps)) : (lit(false) as E<boolean>));
  // Highest affordable step count, found by counting the affordable ones (costs rise with steps).
  const reach = (s: E<Seat>) => count(filter(range(1, most), (k) => affordable(s, k)));
  const land = (s: E<Seat>) => seq(
    let_(`${name}Space`, spaceAt(at(s))),
    opts.run ? opts.run(s, $<Comp>(`${name}Space`)) : seq(let_(PS, s), runEffect($<Comp>(`${name}Space`))),
  );
  return {
    vars: () => [{ name: POS, perSeat: true, initial: 0 }],
    at,
    space: (s) => cond<Maybe<Comp>>(eq(at(s), 0), lit(null) as unknown as E<Maybe<Comp>>, spaceAt(at(s))),
    turn: (s) => when(eq(at(s), 0),
      // First move: start on any space.
      seq(prompt(s, chooseNumber(1, n), ST, { label: `${name}-start` }), setVar(POS, s, $<Num>(ST)), land(s)),
      seq(
        prompt(s, chooseNumber(1, cond<Num>(lt1(reach(s)), 1, reach(s))), ST, { label: `${name}-steps` }),
        ...(opts.pay ? [when(gt($<Num>(ST), free), opts.pay(s, extra($<Num>(ST))))] : []),
        setVar(POS, s, add(mod(sub(add(at(s), $<Num>(ST)), 1), n), 1)),
        land(s),
      )),
  };
}

const lt1 = (e: E<Num>) => le(e, 0);
