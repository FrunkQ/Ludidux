// Designer's Delight Box: ready-drawn parts for a new game, or for any pack with
// no pictures of its own. A row's `look` names a standard part and the table draws
// it; these helpers write the common rows. A game's own colours and symbols mean
// only what its rules say. The person's own pictures still come first.
//
// Number cards: props suit (1 to 10 in BOX_COLOURS order, 0 for no colour), and
// value or symbol. Slots: "n3-12" (green 12), "s0-star-1" (a star with no colour).
// Pieces: one row per seat, prop owner (1 = first seat), in that player's colour.

import { BOX_COLOURS, type BoxColour, type BoxPiece, type BoxSymbol, type ComponentDef, type LookDef } from '@ludidux/core';

export { BOX_COLOURS, BOX_PIECES, BOX_SYMBOLS } from '@ludidux/core';

export interface NumberDeckOptions {
  /** How many colours (the first n), or which. Up to ten. Default 4. */
  colours?: number | BoxColour[];
  /** Lowest and highest value in each colour (default 1 to 10). */
  values?: [number, number];
  /** Copies of each number card, the same for all or by value (default 1; 0 leaves it out). */
  copies?: number | ((value: number) => number);
  /** Symbol cards in every colour: { stop: 2 } is two in each. */
  symbols?: Partial<Record<BoxSymbol, number>>;
  /** Symbol cards with no colour: { star: 4 } is four in all. */
  plain?: Partial<Record<BoxSymbol, number>>;
  /** Starting zone (default "deck"). */
  zone?: string;
  /** Component type (default "card"). */
  type?: string;
}

const CARD: LookDef = { std: 'number-card' };

/** Number cards in up to ten colours, with symbol cards the game gives a meaning to. */
export function numberDeck(o: NumberDeckOptions = {}): ComponentDef[] {
  const zone = o.zone ?? 'deck', type = o.type ?? 'card';
  const [lo, hi] = o.values ?? [1, 10];
  const chosen = o.colours ?? 4;
  if (typeof chosen === 'number' && !(chosen >= 1 && chosen <= BOX_COLOURS.length)) throw new Error(`numberDeck: colours must be 1 to ${BOX_COLOURS.length}, not ${chosen}`);
  const suits = (typeof chosen === 'number' ? BOX_COLOURS.slice(0, chosen) : chosen).map((c) => {
    const n = BOX_COLOURS.indexOf(c) + 1;
    if (!n) throw new Error(`numberDeck: "${c}" is not a colour in the box (${BOX_COLOURS.join(', ')})`);
    return n;
  });
  const copies = (v: number) => (typeof o.copies === 'function' ? o.copies(v) : o.copies ?? 1);
  const out: ComponentDef[] = [];
  const add = (slot: string, count: number | undefined, props: Record<string, number | string>) => {
    if (count) out.push({ slot, type, count, props, zone, look: CARD });
  };
  for (const suit of suits) {
    for (let v = lo; v <= hi; v++) add(`n${suit}-${v}`, copies(v), { suit, value: v });
    for (const [symbol, n] of Object.entries(o.symbols ?? {})) add(`s${suit}-${symbol}`, n, { suit, symbol });
  }
  for (const [symbol, n] of Object.entries(o.plain ?? {})) add(`s0-${symbol}`, n, { suit: 0, symbol });
  return out;
}

/** One run of number cards with no colour, such as 1 to 100. */
export function numberRun(from: number, to: number, o: { zone?: string; type?: string } = {}): ComponentDef[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ slot: `n0-${from + i}`, type: o.type ?? 'card', count: 1, props: { suit: 0, value: from + i }, zone: o.zone ?? 'deck', look: CARD }));
}

export interface PiecesOptions {
  /** Most players the game takes: one row for each. */
  seats: number;
  perSeat: number;
  /** Starting zone (default "box"). deckSetup.dealByOwner(zone(...), 'supply', 'owner') hands them out. */
  zone?: string;
  /** Component type (default the piece's name). */
  type?: string;
  props?: Record<string, number | string>;
  mark?: BoxSymbol;
}

/** The same pieces for every player, each set in its player's own colour. */
export function pieces(std: BoxPiece, o: PiecesOptions): ComponentDef[] {
  const type = o.type ?? std;
  return Array.from({ length: o.seats }, (_, i) => ({
    slot: `${type}-${i + 1}`, type, count: o.perSeat, shape: 'piece' as const, props: { ...o.props, owner: i + 1 }, zone: o.zone ?? 'box',
    look: { std, colour: 'owner' as const, ...(o.mark ? { mark: o.mark } : {}) },
  }));
}
