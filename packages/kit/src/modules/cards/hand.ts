// Hands: who holds what, sets and pairs in a hand, hand limits, drawing up,
// passing hands round the table and drafting. A "hand" here is any zone a
// seat holds: a hand of cards, tiles held like cards, a rack of dice.
//
// Related Core options a builder should know: a hand that must stay as dealt
// (zone fixedOrder), a hand only the other players can see (visibility
// 'others'), clues about your own hidden cards (marks on them, with the hand
// zone keeping marks: keep: ['marks']).

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  any, cards, chooseComponent, cond, count, distinct, eq, filter, first, forEach, ge, isEmpty, isNull, le, map, mod, move, moveAll, nextSeat, not,
  prompt, prop, range, seats, seq, sub, when, zone, allSeats, brk, loop, $, nth, div, mul,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../../builders.js';
import { draw, type WhenEmpty } from './order.js';

const n = (v: Val<Num>): E<Num> => (typeof v === 'number' ? ({ k: 'lit', v } as E<Num>) : v);

/** The seats whose zone of this name (default their hand) holds a component that matches, in seat order. */
export function holders(where: (c: E<Comp>) => E<boolean>, handName = 'hand', from: 'all' | 'active' | 'notOut' = 'all'): E<List<Seat>> {
  return filter(seats(from), (s) => any(cards(zone(handName, s as E<Seat>)), where));
}

/** The first seat holding a matching component, or `otherwise` (default the first seat) when nobody does. */
export function holder(where: (c: E<Comp>) => E<boolean>, handName = 'hand', otherwise?: E<Seat>): E<Seat> {
  const all = holders(where, handName);
  return cond(eq(count(all), 0), otherwise ?? (first(seats()) as E<Seat>), first(all) as E<Seat>) as E<Seat>;
}

/** The first matching component in any seat's zone of this name (default hands), or null. */
export function findHeld(where: (c: E<Comp>) => E<boolean>, handName = 'hand'): E<Maybe<Comp>> {
  return first(filter(map(seats(), (s) => first(filter(cards(zone(handName, s as E<Seat>)), where))), (c) => not(isNull(c)))) as E<Maybe<Comp>>;
}

/** The components in a zone with a given value of a prop. */
export function withProp(z: E<Zone>, propName: string, value: E<number | string> | number | string): E<List<Comp>> {
  return filter(cards(z), (c) => eq(prop(c, propName) as E<number | string>, value as never));
}

/** The values of a prop that at least `size` components in a zone share (ranks of which a seat holds four), in the order first held. */
export function sets(z: E<Zone>, propName: string, size: Val<Num>): E<List<number>> {
  return filter(distinct(map(cards(z), (c) => prop(c, propName))), (v) => ge(count(withProp(z, propName, v as E<number>)), n(size))) as E<List<number>>;
}

/**
 * Lay down every complete set of `size` components sharing a prop value
 * (pairs: size 2; books of four: size 4). Three of a kind with size 2 lays
 * one pair and keeps one. `each` runs once per value laid, with the value.
 */
export function collectSets(z: E<Zone>, to: E<Zone>, propName: string, size: Val<Num>, each?: (value: E<number>) => Stmt): Stmt {
  return forEach(sets(z, propName, size), (v) => {
    const group = withProp(z, propName, v as E<number>);
    const k = mul(div(count(group), n(size)), n(size));
    const firstK = filter(map(range(0, sub(k, 1)), (i) => nth(group, i as E<Num>)), (c) => not(isNull(c)));
    return seq(move(firstK as unknown as E<List<Comp>>, to), ...(each ? [each(v as E<number>)] : []));
  });
}

/** Discard down to a limit: the seat chooses one at a time while it holds more than `max`. */
export function limit(seat: E<Seat>, hand: E<Zone>, max: Val<Num>, to: E<Zone>, opts: { label?: string; bind?: string } = {}): Stmt {
  const label = opts.label ?? 'hand-limit', bind = opts.bind ?? 'over';
  return loop(seq(
    when(le(count(cards(hand)), n(max)), brk(label)),
    prompt(seat, chooseComponent(cards(hand)), bind, { label }),
    move($<Comp>(bind), to),
  ), { label });
}

/** Draw until the hand holds n (nothing when it already does), saying what happens if the deck runs out. */
export function drawUpTo(hand: E<Zone>, deck: E<Zone>, k: Val<Num>, whenEmpty: WhenEmpty = 'stop'): Stmt {
  return draw(deck, hand, sub(n(k), count(cards(hand))), whenEmpty);
}

/** The zone a hand passes through on its way to the next seat (declare it with the pack's zones). */
export function passZone(name = 'passing'): ZoneDef {
  return { name, shape: 'set', visibility: 'owner', perSeat: true };
}

/**
 * Pass every seat's whole hand to the next seat at once: left (1, the next
 * seat clockwise) or right (-1). Needs a passZone. Direction may be a number
 * worked out in play (alternating by round): pass `dir` as an expression.
 */
export function passHands(handName = 'hand', opts: { dir?: 1 | -1 | E<Num>; via?: string } = {}): Stmt {
  const via = opts.via ?? 'passing';
  const dir = opts.dir ?? 1;
  const step = (d: 1 | -1) => forEach(seats(), (s) => moveAll(zone(handName, s as E<Seat>), zone(via, nextSeat(s as E<Seat>, { dir: d }))));
  const send = typeof dir === 'number' ? step(dir) : when(eq(dir, 1), step(1), step(-1));
  return seq(send, forEach(seats(), (s) => moveAll(zone(via, s as E<Seat>), zone(handName, s as E<Seat>))));
}

/** Pass a direction that changes by round: left, right, left... (round counted from 1). Use as passHands' dir. */
export const alternating = (round: E<Num>): E<Num> => cond(eq(mod(round, 2), 1), 1, -1) as E<Num>;

/**
 * One drafting pick: every seat at once keeps one component from its hand in
 * `kept`, then the hands pass on. Repeat while hands hold cards.
 */
export function draftPick(opts: { hand?: string; kept: string; dir?: 1 | -1 | E<Num>; via?: string; label?: string; bind?: string }): Stmt {
  const hand = opts.hand ?? 'hand', bind = opts.bind ?? 'pick';
  return seq(
    allSeats((s) => seq(
      prompt(s, chooseComponent(cards(zone(hand, s))), bind, { label: opts.label ?? 'draft', ifNone: 'skip' }),
      when(not(isNull($<Maybe<Comp>>(bind))), move($<Comp>(bind), zone(opts.kept, s))),
    )),
    passHands(hand, { dir: opts.dir, via: opts.via }),
  );
}

/** True when a seat's zone holds nothing. */
export const emptyHand = (seat: E<Seat>, handName = 'hand') => isEmpty(cards(zone(handName, seat)));
