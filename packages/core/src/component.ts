// What differs between components is data, never a separate kind: a tile is a
// thick card. These helpers read that data (shape, sides, edges) for the Core,
// the Kit helpers and the screen.

import type { ComponentDef, ComponentShape, EdgeDef, SideDef, SpaceDef } from './types.js';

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

/** How many faces a component has: its faces, else two with a back, else one. */
export function faceCount(def: ComponentDef | undefined): number {
  return def?.faces?.length ?? (def?.back ? 2 : 1);
}

/** The face definition showing, if any (a back counts as face 1). */
function face(def: ComponentDef, side: number | undefined): SideDef | undefined {
  if (def.faces) return def.faces[side ?? 0];
  return side ? def.back : undefined;
}

/** Props on the face showing: the base props, with that face's laid over them, and saved legacy edits over both. */
export function sideProps(def: ComponentDef, side: number | undefined, edits?: Record<string, number | string>): Record<string, number | string> {
  return { ...(def.props ?? {}), ...(face(def, side)?.props ?? {}), ...(edits ?? {}) };
}

/** Edges on the face showing. */
export function sideEdges(def: ComponentDef | undefined, side: number | undefined): EdgeDef[] {
  if (!def) return [];
  return face(def, side)?.edges ?? def.edges ?? [];
}

/** Spaces on the face showing (map tiles, rooms). */
export function sideSpaces(def: ComponentDef | undefined, side: number | undefined): SpaceDef[] {
  if (!def) return [];
  return face(def, side)?.spaces ?? def.spaces ?? [];
}
