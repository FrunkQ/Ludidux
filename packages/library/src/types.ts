import type { AssetPack } from '@ludidux/intake';

/** A square board drawn under the pieces, with click-to-move from prompt answers. */
export interface BoardSpec {
  /** The rule pack's grid zone that holds the pieces. */
  zone: string;
  w: number;
  h: number;
  /** Art key of the empty board picture. */
  art: string;
  /** Seats that see the board turned round, and the picture they see (labels the right way up). */
  flipFor?: string[];
  artFlipped?: string;
  /** Reads a prompt answer as a move between squares, [x, y] from the bottom-left. */
  moveSquares?: (choice: unknown) => { from: [number, number]; to: [number, number]; extra?: string } | undefined;
  /** Plain words for a move's extra letter (e.g. "q" is "queen"). */
  extraName?: (extra: string) => string;
}

/** One place in a card spread. */
export interface SpreadCell {
  zone: string;
  label?: string;
  /** top: only the top card (a pile); fan: every card, overlapping downward (a column). */
  show: 'top' | 'fan';
  /** A hidden zone drawn as face-down cards under this one (a column's face-down part). */
  under?: string;
}

/** A card table laid out as a spread (patience), with tap-to-move. */
export interface SpreadSpec {
  rows: SpreadCell[][];
  /** The answer for moving the card at `index` of zone `from` (and those on it) to zone `to`, if any. */
  tap: (from: { zone: string; index: number }, to: string) => string | undefined;
  /** The answers a single tap on a zone may mean (e.g. the stock: draw or turn over), first legal one wins. */
  tapOne?: (zone: string) => string[];
}

/** A public domain game that ships with Ludidux: its own drawn assets, linked to a rule pack. */
export interface BundledGame {
  /** The game's common name (public domain games only). */
  title: string;
  assets: AssetPack;
  /** SVG documents by art key (the asset pack's ImageRef keys). */
  art: Record<string, string>;
  /** Art key for a component, from its rule pack props (none: the table's own drawing, e.g. standard cards). */
  face?: (props: Record<string, unknown>) => string | undefined;
  /** Size of a drawn face in rem, [width, height] (default a small square piece). */
  faceSize?: (props: Record<string, unknown>) => [number, number] | undefined;
  /** Plain words for a prompt answer the table would otherwise show raw (e.g. "s2:7" is "Ask Ben for sevens"). */
  optionLabel?: (option: unknown, seatName: (seat: string) => string, compName: (id: string) => string) => string | undefined;
  /** Plain words for a component, from its props (e.g. "black knight"). */
  name?: (props: Record<string, unknown>) => string | undefined;
  board?: BoardSpec;
  /** Card table drawn as a spread instead of zone boxes. */
  spread?: SpreadSpec;
  /** Zones left out while empty (e.g. eighteen meld places, most unused). */
  hideWhenEmpty?: string[];
  /** Zones the table need not draw (spare pieces, the box), shown folded instead. */
  quietZones?: string[];
  learn?: Learn;
}

/** A piece on a square for a teaching diagram: [art key, square like "e4"]. */
export type Placed = [string, string];

/** One small lesson: a position, squares to light up, and what it shows. */
export interface Lesson {
  title: string;
  /** The idea in one line. */
  idea: string;
  /** Board games: pieces on squares. */
  position?: Placed[];
  /** Squares to light up (where the piece can go, a threat). */
  marks?: string[];
  /** Card games: cards by standard slot ("8s", "Qh"), in labelled rows; `lit` lists the cards to light up. */
  cards?: { label: string; slots: string[] }[];
  lit?: string[];
  /** Plain words, a short paragraph. */
  text: string;
}

/** Strategy in Alex's three layers, plus mistakes, in our own words. */
export interface Strategy {
  /** Where this comes from (always our own general write-up for now). */
  source: string;
  longTerm: string[];
  mediumTerm: string[];
  eachTurn: string[];
  mistakes: string[];
}

/** Learn to play: rules in plain words at two levels, lessons and strategy. */
export interface Learn {
  /** One paragraph: what the game is and how you win. */
  quick: string;
  /** The full rules, by section. Section names match the rule pack's rule refs where possible. */
  rules: { heading: string; lines: string[] }[];
  lessons: Lesson[];
  strategy: Strategy;
}
