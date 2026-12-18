// What differs between components is data, never a separate kind: a tile is a
// thick card. These helpers read that data (shape, sides, edges) for the Core,
// the Kit helpers and the screen.

import type { ComponentDef, ComponentShape, EdgeDef } from './types.js';

export function shapeOf(def: ComponentDef | undefined): ComponentShape {
  return def?.shape ?? 'card';
}

/** Number of sides an outline has, for edge points (0 when it has none to match). */
export function sideCount(shape: ComponentShape): number {
  switch (shape) {
    case 'card':
    case 'square':
      return 4;
    case 'hex':
      return 6;
    case 'triangle':
      return 3;
    default:
      return 0;
  }
}

/** How many turns bring a shape back upright: quarters for cards, squares and pieces, sixths for hexes, thirds for triangles. */
export function turnSteps(shape: ComponentShape): number {
  return shape === 'hex' ? 6 : shape === 'triangle' ? 3 : 4;
}

/** Edge points on a shape: three per side. */
export function portCount(shape: ComponentShape): number {
  return sideCount(shape) * 3;
}

/** Props on the side showing: the front's, with the back's laid over them when flipped. */
export function sideProps(def: ComponentDef, side: number | undefined): Record<string, number | string> {
  return side && def.back ? { ...(def.props ?? {}), ...(def.back.props ?? {}) } : { ...(def.props ?? {}) };
}

/** Edges on the side showing. */
export function sideEdges(def: ComponentDef | undefined, side: number | undefined): EdgeDef[] {
  if (!def) return [];
  return (side && def.back?.edges) || def.edges || [];
}
