// Board helper: LINES AND GROUPS. Reading patterns of pieces already on a board.
// Use it for n-in-a-row (noughts and crosses, morris mills, connect games) and for
// connected groups and their liberties (Go-style capture, territory). Works on any
// board from SPACES, with or without PIECE MOVES.
//
//   run(g, cells, cell, dir)        same-side pieces in a line through cell along dir and back
//   longestRun(g, cells, cell)      the longest such line over the board's axes
//   group(g, cells, cell)           the connected same-side group holding cell
//   liberties(g, cells, group)      empty cells next to the group
//   deadGroups(g, cells, side?)     groups with no liberties left

import { OPPOSITE, type Geometry } from './spaces.js';
import type { Piece } from './pieces.js';

// ------------------------------------------------------------------ lines and groups

/** Pieces of the same side in an unbroken line through `cell` along d and its opposite (cell included). */
export function run(g: Geometry, cells: readonly (Piece | null)[], cell: number, d: string, back?: string): number {
  const pc = cells[cell];
  if (!pc) return 0;
  let n = 1;
  for (const dir of [d, back ?? OPPOSITE[d]]) {
    if (!dir) continue;
    for (let c = g.go(cell, dir); c >= 0 && cells[c]?.side === pc.side; c = g.go(c, dir)) n++;
  }
  return n;
}

/** The longest such line through `cell` over the given axes (default: n, e, ne, nw, or all graph directions). */
export function longestRun(g: Geometry, cells: readonly (Piece | null)[], cell: number, axes?: readonly string[]): number {
  const ax = axes ?? (g.kind === 'square' ? ['n', 'e', 'ne', 'nw'] : g.kind === 'hex' ? ['e', 'ne', 'nw'] : g.dirNames.filter((d) => !OPPOSITE[d] || d < OPPOSITE[d]));
  return Math.max(0, ...ax.map((d) => run(g, cells, cell, d)));
}

/** Cells of the connected group of same-side pieces containing `cell` (orthogonal neighbours on a square board). */
export function group(g: Geometry, cells: readonly (Piece | null)[], cell: number, dirsList?: readonly string[]): number[] {
  const pc = cells[cell];
  if (!pc) return [];
  const ds = dirsList ?? (g.kind === 'square' ? ['n', 'e', 's', 'w'] : g.dirNames);
  const seen = new Set([cell]);
  const todo = [cell];
  while (todo.length) {
    const c = todo.pop()!;
    for (const d of ds) {
      const n = g.go(c, d);
      if (n >= 0 && !seen.has(n) && cells[n]?.side === pc.side) {
        seen.add(n);
        todo.push(n);
      }
    }
  }
  return [...seen].sort((a, b) => a - b);
}

/** Empty cells next to a group. */
export function liberties(g: Geometry, cells: readonly (Piece | null)[], grp: readonly number[], dirsList?: readonly string[]): number[] {
  const ds = dirsList ?? (g.kind === 'square' ? ['n', 'e', 's', 'w'] : g.dirNames);
  const out = new Set<number>();
  for (const c of grp) for (const d of ds) {
    const n = g.go(c, d);
    if (n >= 0 && !cells[n]) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/** Groups of `side` (or of every side) that have no liberties left. */
export function deadGroups(g: Geometry, cells: readonly (Piece | null)[], side?: number, dirsList?: readonly string[]): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  for (let c = 0; c < g.size; c++) {
    const q = cells[c];
    if (!q || seen.has(c) || (side !== undefined && q.side !== side)) continue;
    const grp = group(g, cells, c, dirsList);
    grp.forEach((x) => seen.add(x));
    if (!liberties(g, cells, grp, dirsList).length) out.push(grp);
  }
  return out;
}

