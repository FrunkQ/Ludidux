// How a component looks when nobody has drawn it: a standard part from the
// Designer's Delight Box, named by the rule pack as neutral data ("a disc in its
// owner's colour"). The rules never read it, it is not part of the pack's hash,
// and the drawing itself lives in packages/library/src/box.

/** The ten colours of the box: the rainbow, then black, white and brown. A number card's `suit` prop counts from 1 in this order. */
export const BOX_COLOURS = ['red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet', 'black', 'white', 'brown'] as const;
export type BoxColour = (typeof BOX_COLOURS)[number];

/** Pieces in the box: six plain ones, then more meeple outlines. */
export const BOX_PIECES = ['pawn', 'cube', 'disc', 'cylinder', 'house', 'meeple', 'wizard', 'guard', 'robot', 'cat', 'sheep', 'ship', 'tower', 'tree'] as const;
export type BoxPiece = (typeof BOX_PIECES)[number];

/** Symbols for cards and piece tops. A game gives each its meaning. */
export const BOX_SYMBOLS = ['arrow', 'reverse', 'stop', 'plus', 'minus', 'swap', 'star', 'bolt', 'eye', 'shield', 'lock', 'crown'] as const;
export type BoxSymbol = (typeof BOX_SYMBOLS)[number];

export interface LookDef {
  /** A piece, or "number-card": drawn from the props suit (1 to 10, 0 for none), value and symbol. */
  std: BoxPiece | 'number-card';
  /**
   * A piece's colour: "owner" follows the colour its player picked, a colour name
   * is fixed, none is plain wood. The owner is the seat number (1 = first seat) in
   * the prop owner, seat or side, else whoever placed it (worker helper), else the
   * owner of the zone it is in.
   */
  colour?: 'owner' | BoxColour;
  /** A symbol on a piece instead of its colour's icon (a crown on a king). */
  mark?: BoxSymbol;
}

/** What is wrong with a look, in words for a pack author (nothing when it is fine). */
export function lookProblems(look: LookDef): string[] {
  const out: string[] = [];
  const known = (list: readonly string[], v: string) => list.includes(v);
  if (look.std !== 'number-card' && !known(BOX_PIECES, look.std)) out.push(`look.std "${look.std}" is not in the box; use number-card or one of ${BOX_PIECES.join(', ')}`);
  if (look.colour !== undefined && look.colour !== 'owner' && !known(BOX_COLOURS, look.colour)) out.push(`look.colour "${look.colour}" is not "owner" or one of ${BOX_COLOURS.join(', ')}`);
  if (look.mark !== undefined && !known(BOX_SYMBOLS, look.mark)) out.push(`look.mark "${look.mark}" is not one of ${BOX_SYMBOLS.join(', ')}`);
  if (look.std === 'number-card' && (look.colour || look.mark)) out.push('a number-card takes its colour and symbol from the props suit and symbol, not from look');
  return out;
}

/** The seat a component belongs to, as `look.colour: 'owner'` reads it. */
export function ownerSeat(c: { props: Record<string, number | string>; marks?: Record<string, number> }, zoneOwner: string | null, seats: string[]): string | undefined {
  for (const n of [c.props.owner, c.props.seat, c.props.side, c.marks?.by]) if (typeof n === 'number' && seats[n - 1]) return seats[n - 1];
  return zoneOwner ?? undefined;
}
