// @ludidux/library: public domain games that ship with Ludidux, each with our
// own drawn assets in the import tool's asset pack format (ludidux.assets/1),
// linked to a neutral rule pack by id. Only public domain games go here; the
// assets of published games stay private on the person's own device.

import { chess, chessSix } from './chess/index.js';
import { cardGames } from './cards/index.js';
import { draughts } from './draughts/index.js';
import type { BoxColour } from '@ludidux/core';
import type { BundledGame } from './types.js';

export type { BoardSpec, BundledGame, Example, ExampleStep, Learn, Lesson, Level, LevelPara, LevelSection, RulePoint, Placed, SpreadCell, SpreadSpec, Strategy } from './types.js';
export * from './box/index.js';
export { pieceSvg, boardSvg } from './chess/art.js';

/** Bundled games by rule pack id. */
export const library: Record<string, BundledGame> = {
  'ldx.chess': chess,
  'ldx.chess-six': chessSix,
  'ldx.draughts': draughts,
  ...cardGames,
};

/** The bundled game for a rule pack, if any. */
export const bundled = (packId: string): BundledGame | undefined => library[packId];

/** SVG markup for a component of a bundled game, in its player's colour where the game allows, or undefined to fall back to the generic drawing. */
export function faceSvg(packId: string, props: Record<string, unknown>, colour?: BoxColour): string | undefined {
  const g = library[packId];
  const tinted = colour && g?.tint?.(props, colour);
  if (tinted) return tinted;
  const k = g?.face?.(props);
  return k ? g.art[k] : undefined;
}
