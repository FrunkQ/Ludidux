// Drafting: take some, pass the rest on. One shared step underneath (a seat
// takes up to n components from a set into its own zone) with three familiar
// entry points on top, in the words rulebooks use:
//
//   passAround  "draw one per player, keep one, pass the rest to the left":
//               one set goes once round the table from a starting seat, each
//               seat keeps some and hands the rest on (an event card that
//               shares out quests, a pack opened and shared out).
//   takeInTurn  "lay out a row; in turn order each player takes one": an open
//               display everyone sees, seats taking in turn (the set never moves).
//   draftHands  "everyone picks one card from their hand and passes the rest
//               left": every seat at once, round after round, until hands run
//               down, with the direction, pick count and leftovers as options.
//
// Any component works: cards, tiles, dice, pieces, contracts. Directions:
// 1 = left (the next seat clockwise), -1 = right. A direction worked out in
// play (alternating by round: hands.alternating) may be an expression.

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  $, allSeats, any, brk, cards, count, chooseComponent, clockwise, counterClockwise, eachSeat, eq, gt, isEmpty, isNull, loop, moveAll, move, nextSeat, not,
  prompt, seats, seq, when, zone,
  type Comp, type E, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../../builders.js';
import { draw } from './order.js';
import { deal } from './setup.js';
import { passHands } from './hand.js';

type Dir = 1 | -1 | E<Num>;
/** Where taken components go: a per-seat zone name (kept, quests, tableau), or a zone worked out from the seat. */
type KeptTo = string | ((seat: E<Seat>) => E<Zone>);
/**
 * What happens to what nobody took: 'stay' where it is (default), 'keep' (the
 * last holder, or the starting seat for passAround, keeps it), or a zone it
 * goes to (discard, the bottom of the deck with at: 'bottom').
 */
export type Leftovers = 'stay' | 'keep' | { to: E<Zone>; at?: 'top' | 'bottom' };

const keptZone = (to: KeptTo, seat: E<Seat>): E<Zone> => (typeof to === 'string' ? zone(to, seat) : to(seat));

/**
 * The shared step: a seat takes up to `take` components, one at a time, from
 * a set into its own zone. Stops early when the set runs out (the prompt is
 * skipped when nothing is left).
 */
export function takeSome(seat: E<Seat>, from: E<Zone>, to: E<Zone>, opts: { take?: number; label?: string; bind?: string } = {}): Stmt {
  const take = opts.take ?? 1, label = opts.label ?? 'draft', bind = opts.bind ?? 'pick';
  const one = seq(
    prompt(seat, chooseComponent(cards(from)), bind, { label, ifNone: 'skip' }),
    when(not(isNull($<Maybe<Comp>>(bind))), move($<Comp>(bind), to)),
  );
  if (take === 1) return one;
  const stop = `${label}-taken`;
  return loop(seq(when(isEmpty(cards(from)), brk(stop)), one), { label: stop, max: take });
}

/** Seats from `starter` round the table in a direction (1 left, -1 right), the starter first. */
function roundFrom(starter: E<Seat>, dir: Dir, body: (seat: E<Seat>) => Stmt): Stmt {
  if (typeof dir === 'number') return eachSeat(dir === 1 ? clockwise(starter) : counterClockwise(starter), body);
  return when(eq(dir, 1), eachSeat(clockwise(starter), body), eachSeat(counterClockwise(starter), body));
}

/** Move a component zone from this seat to the next one in a direction. */
function handOn(name: string, seat: E<Seat>, dir: Dir): Stmt {
  const to = (d: 1 | -1) => moveAll(zone(name, seat), zone(name, nextSeat(seat, { dir: d })));
  return typeof dir === 'number' ? to(dir) : when(eq(dir, 1), to(1), to(-1));
}

/**
 * The per-seat zone a passed set sits in while a seat chooses from it
 * (declare it with the pack's zones). Hidden from the others by default (only
 * the holder sees it); open: true when the rules show the set to everyone.
 */
export function offerZone(name = 'offer', opts: { open?: boolean } = {}): ZoneDef {
  return { name, shape: 'set', visibility: opts.open ? 'public' : 'owner', perSeat: true };
}

/**
 * One set goes round the table from a starting seat: the starter takes
 * first, then hands the rest to the next seat, and so on. "Draw quests equal
 * to the number of players, keep one, pass the rest to the left, each player
 * takes one": passAround({ starter: active, draw: { from: questDeck, n: seatCount() }, kept: 'quests' }).
 *
 * - draw: fills the starter's offer zone first (n may be worked out in play).
 *   Without it, put the set in zone(offer, starter) yourself.
 * - take: how many each seat keeps (default 1).
 * - laps: 1 (default) once round; 'untilEmpty' keeps going round while any is left.
 * - leftovers: what nobody took once the set is back with the starter
 *   ('stay' in the starter's offer zone, 'keep' = the starter keeps them, or { to }).
 * - skipStarter: the starter hands the set on without taking (a seat that shares out a pack).
 */
export function passAround(opts: {
  starter: E<Seat>;
  kept: KeptTo;
  draw?: { from: E<Zone>; n: Val<Num> };
  take?: number;
  dir?: Dir;
  offer?: string;
  laps?: 1 | 'untilEmpty';
  leftovers?: Leftovers;
  skipStarter?: boolean;
  label?: string;
  bind?: string;
}): Stmt {
  const offer = opts.offer ?? 'offer', dir = opts.dir ?? 1, label = opts.label ?? 'draft';
  const lap = roundFrom(opts.starter, dir, (s) => seq(
    opts.skipStarter ? when(not(eq(s, opts.starter)), takeSome(s, zone(offer, s), keptZone(opts.kept, s), { take: opts.take, label, bind: opts.bind })) : takeSome(s, zone(offer, s), keptZone(opts.kept, s), { take: opts.take, label, bind: opts.bind }),
    handOn(offer, s, dir),
  ));
  const laps = opts.laps === 'untilEmpty'
    ? loop(seq(when(isEmpty(cards(zone(offer, opts.starter))), brk(`${label}-laps`)), lap), { label: `${label}-laps` })
    : lap;
  return seq(
    ...(opts.draw ? [draw(opts.draw.from, zone(offer, opts.starter), opts.draw.n)] : []),
    laps,
    leftoversFrom(zone(offer, opts.starter), opts.leftovers, keptZone(opts.kept, opts.starter)),
  );
}

/**
 * An open display everyone can see: seats take from it in turn from a
 * starting seat (default the first seat). The set never moves. laps:
 * 'untilEmpty' goes round until it is gone; leftovers as for passAround.
 */
export function takeInTurn(opts: {
  from: E<Zone>;
  kept: KeptTo;
  starter?: E<Seat>;
  take?: number;
  dir?: Dir;
  laps?: 1 | 'untilEmpty';
  leftovers?: Leftovers;
  label?: string;
  bind?: string;
}): Stmt {
  const dir = opts.dir ?? 1, label = opts.label ?? 'draft';
  const go = (body: (s: E<Seat>) => Stmt) => (opts.starter ? roundFrom(opts.starter, dir, body) : dir === -1 ? eachSeat(counterClockwise(), body) : eachSeat(clockwise(), body));
  const lap = go((s) => takeSome(s, opts.from, keptZone(opts.kept, s), { take: opts.take, label, bind: opts.bind }));
  const laps = opts.laps === 'untilEmpty'
    ? loop(seq(when(isEmpty(cards(opts.from)), brk(`${label}-laps`)), lap), { label: `${label}-laps` })
    : lap;
  return seq(laps, leftoversFrom(opts.from, opts.leftovers === 'keep' ? 'stay' : opts.leftovers));
}

/**
 * Hand drafting: every seat at once takes `pick` from its hand into `kept`,
 * then all hands pass on (needs hands.passZone() among the pack's zones).
 * Rounds go on while any hand holds more than `stopAt` (default 0: draft
 * until the hands are gone). Then leftovers: 'stay' in hand (default),
 * 'keep' (each seat keeps what it is left holding), or { to } (discarded).
 *
 * - deal: deals n to every hand first ("deal seven cards to each player").
 * - dir: 1 left, -1 right, or an expression (hands.alternating(round)).
 */
export function draftHands(opts: {
  kept: KeptTo;
  hand?: string;
  pick?: number;
  dir?: Dir;
  deal?: { from: E<Zone>; n: Val<Num> };
  stopAt?: number;
  leftovers?: Leftovers;
  via?: string;
  label?: string;
  bind?: string;
}): Stmt {
  const hand = opts.hand ?? 'hand', label = opts.label ?? 'draft', stopAt = opts.stopAt ?? 0;
  const stop = `${label}-rounds`;
  const anyOver = any(seats(), (s) => gt(count(cards(zone(hand, s as E<Seat>))), stopAt));
  return seq(
    ...(opts.deal ? [deal(opts.deal.from, hand, opts.deal.n)] : []),
    loop(seq(
      when(not(anyOver), brk(stop)),
      allSeats((s) => takeSome(s, zone(hand, s), keptZone(opts.kept, s), { take: opts.pick, label, bind: opts.bind })),
      passHands(hand, { dir: opts.dir, via: opts.via }),
    ), { label: stop }),
    allSeats((s) => leftoversFrom(zone(hand, s), opts.leftovers, keptZone(opts.kept, s))),
  );
}

/**
 * One pick of a hand draft: every seat at once takes `pick` from its hand,
 * then hands pass on. For a draft whose rounds the pack drives itself.
 */
export function draftPick(opts: { hand?: string; kept: KeptTo; pick?: number; dir?: Dir; via?: string; label?: string; bind?: string }): Stmt {
  const hand = opts.hand ?? 'hand';
  return seq(
    allSeats((s) => takeSome(s, zone(hand, s), keptZone(opts.kept, s), { take: opts.pick, label: opts.label, bind: opts.bind })),
    passHands(hand, { dir: opts.dir, via: opts.via }),
  );
}

function leftoversFrom(from: E<Zone>, what: Leftovers | undefined, keep?: E<Zone>): Stmt {
  if (!what || what === 'stay') return seq();
  if (what === 'keep') return keep ? moveAll(from, keep) : seq();
  return moveAll(from, what.to, what.at ?? 'top');
}
