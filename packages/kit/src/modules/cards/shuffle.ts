// Shuffle types, kept apart from deck order because rulebooks treat them
// apart: the whole deck, part of a deck, one pile shuffled into another, one
// item shuffled in. Any stack works: cards, tiles, tokens. Every shuffle is a keyed draw, so a game replays exactly.
//
// A shuffled deck's order is unknown to everyone at the table. When a real
// deck stands in later, the table only has to honour that: nothing here reads
// the order a shuffle produced except by drawing.

import type { Stmt } from '@ludidux/core';
import { cards, count, move, moveAll, shuffle, sub, type Comp, type E, type List, type Maybe, type Num, type Val, type Zone } from '../../builders.js';

const n = (v: Val<Num>): E<Num> => (typeof v === 'number' ? ({ k: 'lit', v } as E<Num>) : v);

/** Shuffle the whole zone. */
export const all = (z: E<Zone>): Stmt => shuffle(z);

/** Shuffle only the top n (the rest stay where they are). */
export const topPart = (z: E<Zone>, k: Val<Num>): Stmt => shuffle(z, { top: k });

/** Shuffle only the bottom n. */
export const bottomPart = (z: E<Zone>, k: Val<Num>): Stmt => shuffle(z, { skip: sub(count(cards(z)), n(k)), top: k });

/** Shuffle n cards starting at a position from the top (1 = the top card): one pile of a stacked deck. */
export const slice = (z: E<Zone>, fromPos: Val<Num>, k: Val<Num>): Stmt => shuffle(z, { skip: sub(n(fromPos), 1), top: k });

/** Put components into a deck and shuffle the whole deck (a card shuffled back in). */
export const shuffleIn = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, deck: E<Zone>): Stmt => ({ k: 'seq', body: [move(comps, deck), shuffle(deck)] });

/** Shuffle one pile into another: all of it goes in, then the whole deck is shuffled. */
export const pileInto = (pile: E<Zone>, deck: E<Zone>): Stmt => ({ k: 'seq', body: [moveAll(pile, deck), shuffle(deck)] });

/** Shuffle a pile on its own and put it on top of a deck, the deck below untouched. */
export const pileOnTop = (pile: E<Zone>, deck: E<Zone>): Stmt => ({ k: 'seq', body: [shuffle(pile), moveAll(pile, deck)] });
