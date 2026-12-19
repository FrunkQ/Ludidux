// Turn order over ACTORS: one order for players' figures and things no seat
// plays (monster groups, a boss, a timer, a city that acts), sorted by a key
// such as initiative. Each actor is a component. An actor with a seat number on
// it (prop `seat` by default, 1 = the first seat) is played by that seat; any
// other actor runs automatically.
//
//   round(actorList, { key, tieKeys, skip, seatTurn, autoTurn })
//
// The order is fixed when the round starts (sorted by key, then each tie key,
// then the order of the list). An actor that leaves play before its turn is
// passed over with `skip` (e.g. not in the figures zone any more). Actors that
// join mid-round wait for the next round; a game where they act at once can run
// a second round over the newcomers.

import { $, cond, filter, forEach, gt, isNull, let_, nth, not, prop, seats, sortBy, sub, when, seq, type Comp, type E, type List, type Maybe, type Num, type Seat, type Bool } from '../../builders.js';
import type { Stmt } from '@ludidux/core';

export interface RoundOptions {
  /** Sorting key per actor (lowest first unless desc), e.g. initiative. */
  key: (actor: E<Comp>) => E<Num>;
  /** Keys for ties, most important first (e.g. players before monsters, then a second card). */
  tieKeys?: ((actor: E<Comp>) => E<Num>)[];
  desc?: boolean;
  /** Pass an actor over when this is true at its turn (it was defeated, left the map). */
  skip?: (actor: E<Comp>) => E<Bool>;
  /** The turn of an actor a seat plays. */
  seatTurn: (seat: E<Seat>, actor: E<Comp>) => Stmt;
  /** The turn of an automatic actor. */
  autoTurn: (actor: E<Comp>) => Stmt;
  /** Prop holding the seat number (default 'seat'). 0 or missing = automatic. */
  seatProp?: string;
}

/** The seat that plays an actor, or null for an automatic one. */
export function seatOf(actor: E<Comp> | E<Maybe<Comp>>, seatProp = 'seat'): E<Maybe<Seat>> {
  const n = prop(actor, seatProp);
  return cond<Maybe<Seat>>(gt(n, 0), nth(seats(), sub(n, 1)) as E<Maybe<Seat>>, null as never);
}

/** The actors sorted for a round: by key, then each tie key, then list order. */
export function order(actors: E<List<Comp>>, o: Pick<RoundOptions, 'key' | 'tieKeys' | 'desc'>): E<List<Comp>> {
  // Sorting is stable, so sort by the least important key first.
  let l = actors;
  for (const k of [...(o.tieKeys ?? [])].reverse()) l = sortBy(l, k, { desc: o.desc });
  return sortBy(l, o.key, { desc: o.desc });
}

/** One round: every actor in order takes its turn, played by its seat or run automatically. */
export function round(actors: E<List<Comp>>, o: RoundOptions): Stmt {
  return forEach(order(actors, o), (a) => {
    const seat = seatOf(a, o.seatProp);
    const turn = seq(let_('actorSeat', seat), when(isNull($('actorSeat')), o.autoTurn(a), o.seatTurn($<Seat>('actorSeat'), a)));
    return o.skip ? when(not(o.skip(a)), turn) : turn;
  });
}

/** Actors in a list that a seat plays, and the automatic ones. */
export const playedBy = (actors: E<List<Comp>>, seatNumber: E<Num> | number, seatProp = 'seat') =>
  filter(actors, (a) => ({ k: 'op', op: '==', args: [prop(a, seatProp), typeof seatNumber === 'number' ? { k: 'lit', v: seatNumber } : seatNumber] }) as E<Bool>);
export const automatic = (actors: E<List<Comp>>, seatProp = 'seat') => filter(actors, (a) => not(gt(prop(a, seatProp), 0)));
