// Mechanism module: deck building. Each seat owns a draw deck, a hand, a
// discard pile and a play area. Drawing reshuffles the discard pile into the
// deck when the deck runs out; clean-up sweeps play and hand to the discard
// pile and draws a new hand. Packs use these instead of re-encoding the same
// bookkeeping (the "soft landing" library).

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  add, and, cards, forEach, isEmpty, loop, brk, move, moveAll, not, prop, range, seq, shuffle, sum, top, when, zone,
  type Comp, type E, type List, type Num, type Seat, type Val,
} from '../builders.js';

export interface DeckZones {
  deck: string;
  hand: string;
  discard: string;
  play: string;
}

export const DECK_ZONES: DeckZones = { deck: 'deck', hand: 'hand', discard: 'discard', play: 'play' };

/** Zone definitions for a seat's deck, hand, discard pile and play area. */
export function deckZones(names: DeckZones = DECK_ZONES): ZoneDef[] {
  return [
    { name: names.deck, shape: 'stack', visibility: 'hidden', perSeat: true },
    { name: names.hand, shape: 'set', visibility: 'owner', perSeat: true },
    { name: names.discard, shape: 'stack', visibility: 'topPublic', perSeat: true },
    { name: names.play, shape: 'row', visibility: 'public', perSeat: true },
  ];
}

/** Draw n cards into the seat's hand, reshuffling the discard pile into the deck when the deck is empty. */
export function drawCards(seat: E<Seat>, n: Val<Num>, names: DeckZones = DECK_ZONES): Stmt {
  const deck = zone(names.deck, seat), discard = zone(names.discard, seat);
  return forEach(range(1, n), () =>
    seq(
      when(and(isEmpty(cards(deck)), not(isEmpty(cards(discard)))), seq(moveAll(discard, deck), shuffle(deck))),
      move(top(deck), zone(names.hand, seat)),
    ),
  );
}

/** End of turn: play area and hand to the discard pile, then draw a new hand. */
export function cleanUp(seat: E<Seat>, handSize: Val<Num>, names: DeckZones = DECK_ZONES): Stmt {
  return seq(moveAll(zone(names.play, seat), zone(names.discard, seat)), moveAll(zone(names.hand, seat), zone(names.discard, seat)), drawCards(seat, handSize, names));
}

/** Every card a seat owns (deck, hand, discard pile and play area). */
export function ownedCards(seat: E<Seat>, names: DeckZones = DECK_ZONES): E<List<Comp>>[] {
  return [names.deck, names.hand, names.discard, names.play].map((z) => cards(zone(z, seat)));
}

/** Sum of a prop over every card a seat owns (victory points, for example). */
export function ownedTotal(seat: E<Seat>, propName: string, names: DeckZones = DECK_ZONES): E<Num> {
  return add(...ownedCards(seat, names).map((l) => sum(l, (c) => prop(c, propName))));
}

/** Repeat a body until a condition holds (checked before each pass). */
export function until(label: string, done: E<boolean>, body: Stmt): Stmt {
  return loop(seq(when(done, brk(label)), body), { label });
}
