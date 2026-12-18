import type { AssetPack } from '@ludidux/intake';

/** A square board drawn under the pieces, with click-to-move from prompt answers. */
export interface BoardSpec {
  /** The rule pack's grid zone that holds the pieces. */
  zone: string;
  w: number;
  h: number;
  /** Art key of the empty board picture. */
  art: string;
  /** Reads a prompt answer as a move between squares, [x, y] from the bottom-left. */
  moveSquares?: (choice: unknown) => { from: [number, number]; to: [number, number]; extra?: string } | undefined;
  /** Plain words for a move's extra letter (e.g. "q" is "queen"). */
  extraName?: (extra: string) => string;
}

/** A public domain game that ships with Ludidux: its own drawn assets, linked to a rule pack. */
export interface BundledGame {
  /** The game's common name (public domain games only). */
  title: string;
  assets: AssetPack;
  /** SVG documents by art key (the asset pack's ImageRef keys). */
  art: Record<string, string>;
  /** Art key for a component, from its rule pack props. */
  face: (props: Record<string, unknown>) => string | undefined;
  /** Plain words for a component, from its props (e.g. "black knight"). */
  name?: (props: Record<string, unknown>) => string | undefined;
  board?: BoardSpec;
}
