// Components getting in mid-game: gaining a card, tile or token into a deck,
// hand, bag or discard pile (yours or someone else's: status, wound or curse
// cards), adding cubes to a bag, banishing to the box, swapping an item for its
// upgraded version. They are all moves from a supply, whatever the component;
// these give them the usual words and the usual choice of where it lands.

import type { Stmt } from '@ludidux/core';
import { $, cards, count, filter, first, isNull, let_, move, not, seq, when, moveBetween, shuffle, zone, zoneOf, type Comp, type E, type List, type Maybe, type Zone } from '../../builders.js';

/** Where a gained component lands in its new zone. */
export type Landing = 'top' | 'bottom' | 'random' | 'shuffle';

/** Gain components into a zone: on top (default), at the bottom, at a random position, or shuffled in (the whole zone shuffled). */
export function gain(comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, to: E<Zone>, at: Landing = 'top'): Stmt {
  if (at === 'random') return moveBetween(comps, to, 0, count(cards(to)));
  if (at === 'shuffle') return { k: 'seq', body: [move(comps, to), shuffle(to)] };
  return move(comps, to, at);
}

/** Gain the first matching component from a supply (a wound into another player's discard pile). Nothing happens when the supply has none. */
export function gainFrom(supply: E<Zone>, where: (c: E<Comp>) => E<boolean>, to: E<Zone>, at: Landing = 'top'): Stmt {
  return gain(first(filter(cards(supply), where)), to, at);
}

/** Banish: take a component out of the game (to the box, or another zone). */
export function banish(comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, to: E<Zone> = zone('box')): Stmt {
  return move(comps, to);
}

/**
 * Swap a component for another (its upgraded version): the first match from
 * the supply goes where the old one is (on top of that zone), the old one goes
 * to `to` (default back to the supply). Nothing happens when the supply has none.
 */
export function upgrade(old: E<Comp> | E<Maybe<Comp>>, supply: E<Zone>, where: (c: E<Comp>) => E<boolean>, to?: E<Zone>, opts: { bind?: string } = {}): Stmt {
  // Both are pinned first: "the top card of a hand" would be the new card once it arrives.
  const b = opts.bind ?? 'upgrade';
  const was = $<Comp>(`${b}Old`), next = $<Maybe<Comp>>(`${b}New`);
  return seq(
    let_(`${b}Old`, old),
    let_(`${b}New`, first(filter(cards(supply), where))),
    when(not(isNull(next)), seq(move(next, zoneOf(was)), move(was, to ?? supply))),
  );
}
