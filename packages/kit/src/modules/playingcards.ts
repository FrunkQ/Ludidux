// Standard playing cards: the 52-card deck (plus optional jokers) shared by every
// traditional game. Game-family helpers live in their own modules (rummy.ts).
//
// Slots are the usual short names: rank A 2 3 4 5 6 7 8 9 T J Q K, then suit
// s c d h (for example "As", "Tc", "Qh"); jokers are "X1", "X2", ... Props:
// rank 1-13 (ace low; 0 for jokers), suit 0-3 in the order s c d h (4 for jokers).
// Traditional decks carry no rights, so the usual names are fine here.
//
// Card indices: suit * 13 + rank - 1 (the order OpenSpiel uses).

import type { ComponentDef } from '@ludidux/core';

export const RANKS = 'A23456789TJQK';
export const SUITS = 'scdh';

export interface DeckOptions {
  jokers?: number;
  /** Starting zone (default "deck"). */
  zone?: string;
  /** Component type (default "card"). */
  type?: string;
}

/** The 52 cards (and jokers), one row each, in index order (As, 2s ... Kh). */
export function standardDeck(opts: DeckOptions = {}): ComponentDef[] {
  const zone = opts.zone ?? 'deck';
  const type = opts.type ?? 'card';
  const out: ComponentDef[] = [];
  for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) out.push({ slot: slotOf(s * 13 + r - 1), type, count: 1, props: { rank: r, suit: s }, zone });
  for (let j = 1; j <= (opts.jokers ?? 0); j++) out.push({ slot: `X${j}`, type, count: 1, props: { rank: 0, suit: 4, joker: 1 }, zone });
  return out;
}

export const slotOf = (index: number): string => `${RANKS[index % 13]}${SUITS[Math.floor(index / 13)]}`;
export const indexOf = (slot: string): number => SUITS.indexOf(slot[1]) * 13 + RANKS.indexOf(slot[0]);
export const rankOf = (index: number): number => (index % 13) + 1;
export const suitOf = (index: number): number => Math.floor(index / 13);
