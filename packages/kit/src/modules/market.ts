// Mechanism module: a market of supply piles. Each pile is a public stack of
// identical components; buying or gaining takes the top of a pile. Costs come
// from a component prop ("cost" by default).

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  and, cards, filter, ge, isEmpty, le, list, map, move, not, prop, top, zone,
  type Comp, type E, type List, type Maybe, type Num, type Val, type Zone,
} from '../builders.js';

/** Supply pile zone name for a component slot. */
export const pileName = (slot: string) => `pile-${slot}`;

/** One public stack per slot. */
export function supplyZones(slots: string[]): ZoneDef[] {
  return slots.map((slot) => ({ name: pileName(slot), shape: 'stack' as const, visibility: 'public' as const }));
}

export const piles = (slots: string[]): E<List<Zone>> => list<Zone>(...slots.map((s) => zone(pileName(s))));

/** Piles with a top card whose cost is within the bounds (and that passes an optional test). */
export function pilesWithin(slots: string[], opts: { max?: Val<Num>; min?: Val<Num>; costProp?: string; where?: (top: E<Maybe<Comp>>) => E<boolean> } = {}): E<List<Zone>> {
  const cost = (z: E<Zone>) => prop(top(z), opts.costProp ?? 'cost');
  return filter(piles(slots), (z) => {
    const tests: E<boolean>[] = [not(isEmpty(cards(z)))];
    if (opts.max !== undefined) tests.push(le(cost(z), opts.max));
    if (opts.min !== undefined) tests.push(ge(cost(z), opts.min));
    if (opts.where) tests.push(opts.where(top(z)));
    return and(...tests);
  });
}

/** Top cards of the given piles, for a chooseComponent prompt. */
export const topsOf = (pileList: E<List<Zone>>): E<List<Comp>> => map(pileList, (z) => top(z)) as unknown as E<List<Comp>>;

/** Gain: take the top of the chosen card's pile to a zone. */
export const gain = (card: E<Comp> | E<Maybe<Comp>>, to: E<Zone>): Stmt => move(card, to);

/** Number of empty piles among the given slots. */
export const emptyPiles = (slots: string[]): E<List<Zone>> => filter(piles(slots), (z) => isEmpty(cards(z)));

export * from './marketrow.js';
