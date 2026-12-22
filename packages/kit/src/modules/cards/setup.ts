// Deck setup: building the starting decks and stacks before play. Components that only go in
// at some player counts, decks trimmed to a size, dealing, starting decks per
// seat or faction, stacked decks (split into piles, one special card in each,
// each pile shuffled, piles stacked), tiered decks, and a few cards picked at
// random. Nothing here asks what a component is: tiles, player boards and
// dice go through the same steps.

import type { Stmt } from '@ludidux/core';
import {
  add, cards, cond, count, div, eq, filter, forEach, gt, isNull, let_, lt, mod, move, moveAll, moveAt, mul, nth, prop, range, seatCount, seats,
  seq, shuffle, sub, top, zone, $,
  type Comp, type E, type List, type Num, type Seat, type Val, type Zone,
} from '../../builders.js';
import { bottomN, topN } from './order.js';

const n = (v: Val<Num>): E<Num> => (typeof v === 'number' ? ({ k: 'lit', v } as E<Num>) : v);

/**
 * Take out the cards that are not used at this player count: those whose prop
 * (default `players`, the least number of players the card is used with) is
 * above the number of seats. Cards without the prop always stay.
 */
export function removeForPlayers(from: E<Zone>, to: E<Zone>, propName = 'players'): Stmt {
  return move(filter(cards(from), (c) => cond(isNull(prop(c, propName)), false, gt(prop(c, propName), seatCount())) as E<boolean>), to);
}

/** Keep only the top n of a deck; the rest go to `to` (shuffle first for a random trim). */
export function trimTo(deck: E<Zone>, k: Val<Num>, to: E<Zone>): Stmt {
  return move(bottomN(deck, sub(count(cards(deck)), n(k))), to);
}

/** Pick n at random from a pile into another zone (the guild cards: players + 2 of them). */
export function pickRandom(from: E<Zone>, to: E<Zone>, k: Val<Num>): Stmt {
  return seq(shuffle(from), move(topN(from, k), to));
}

/** Deal n to each seat's zone of this name, one at a time round the table (default from the first seat; or the seats given). */
export function deal(from: E<Zone>, zoneName: string, k: Val<Num>, opts: { seats?: E<List<Seat>> } = {}): Stmt {
  return forEach(range(1, k), () => forEach(opts.seats ?? seats(), (s) => move(top(from), zone(zoneName, s as E<Seat>))));
}

/**
 * Give each seat the components whose prop names its seat number (1 = the
 * first seat): followers of a colour, an asymmetric starting deck. `where`
 * narrows which components count (by type or another prop).
 */
export function dealByOwner(from: E<Zone>, zoneName: string, propName = 'owner', where?: (c: E<Comp>) => E<boolean>): Stmt {
  return forEach(seats(), (s) => move(
    filter(cards(from), (c) => {
      const mine = cond(isNull(prop(c, propName)), false, eq(nth(seats(), sub(prop(c, propName), 1)), s as E<Seat>)) as E<boolean>;
      return where ? (cond(where(c), mine, false) as E<boolean>) : mine;
    }),
    zone(zoneName, s as E<Seat>),
  ));
}

/** Move every component that matches into a zone (a faction's starting deck, the cards of a chosen colour). */
export function takeMatching(from: E<Zone>, to: E<Zone>, where: (c: E<Comp>) => E<boolean>): Stmt {
  return move(filter(cards(from), where), to);
}

/**
 * A stacked deck: split the deck into `piles` piles as even as they can be
 * (larger piles on top), put one card from the top of `seeds` into each,
 * shuffle each pile on its own and stack them, in place. The epidemic pattern.
 */
export function stacked(deck: E<Zone>, seeds: E<Zone>, piles: Val<Num>, opts: { bind?: string } = {}): Stmt {
  const b = opts.bind ?? 'stack';
  const total = $<Num>(`${b}Size`), base = $<Num>(`${b}Base`), extra = $<Num>(`${b}Extra`);
  return seq(
    let_(`${b}Size`, count(cards(deck))),
    let_(`${b}Base`, div(total, n(piles))),
    let_(`${b}Extra`, mod(total, n(piles))),
    forEach(range(0, sub(n(piles), 1)), (i) => {
      const ii = i as E<Num>;
      // Cards above pile i: the piles before it, each with its seed.
      const before = add(mul(ii, base), cond(lt(ii, extra), ii, extra), ii);
      const pileSize = add(base, cond(lt(ii, extra), 1, 0), 1);
      return seq(moveAt(top(seeds), deck, before), shuffle(deck, { skip: before, top: pileSize }));
    }),
  );
}

/**
 * A tiered deck: the components with each value of a prop shuffled on their
 * own, then stacked with the first value listed on top (stage I over II over
 * III). Components with other values stay below.
 */
export function tiers(deck: E<Zone>, propName: string, topFirst: (number | string)[]): Stmt {
  const steps: Stmt[] = [];
  for (const v of [...topFirst].reverse()) {
    const tier = filter(cards(deck), (c) => eq(prop(c, propName) as E<number | string>, v));
    steps.push(seq(let_(`tier${String(v)}`, count(tier)), move(tier, deck), shuffle(deck, { top: $<Num>(`tier${String(v)}`) })));
  }
  return seq(...steps);
}

/** Separate piles, each shuffled on its own, stacked onto a deck with the first pile listed on top. */
export function stackPiles(topFirst: E<Zone>[], deck: E<Zone>): Stmt {
  return seq(...[...topFirst].reverse().flatMap((p) => [shuffle(p), moveAll(p, deck)]));
}
