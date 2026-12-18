// Board helper: SPACES. The shape of a board and how its cells connect. Every
// board game starts here: square grids, hex grids, and boards of named points
// joined by lines or one-way links (tracks, rivers, morris boards, maps of
// numbered spaces). Also distance and reach: "up to n spaces", roll-and-move.
//
//   square(w, h)          cells named a1.. (file letter, rank from 1); position [x, y];
//                         y grows towards side 2. Directions n ne e se s sw w nw.
//   hex(radius)           axial [q, r] cells named "q,r"; directions e ne nw w sw se.
//   graph(points, links)  named points; each link [a, b, dir, back?] runs a->b along
//                         dir and back along the opposite (n/s, e/w, ...); back '' = one way.
//                         A fifth item { kind, cost } types the link (road, river, ladder).
//   withProps(g, props)   integer props on spaces (terrain, height), read with g.props(cell).
//   neighbours(g, cell)   reach(g, cells, from, { max, min?, dirs?, cost?, canEnter?, passThrough? })
//                         the allowance (max) always comes from the pack: a die, a card, actions.
//
// Cells are numbered 0..size-1; a board's contents are a list `cells` of Piece or
// null, so every board helper (pieces, lines, game) reads the same thing.

import type { Piece } from './pieces.js';

// ------------------------------------------------------------------ geometry

export type Vec = readonly number[];
export type Compass = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export interface Geometry {
  readonly kind: 'square' | 'hex' | 'graph';
  /** Number of cells; cells are numbered 0..size-1. */
  readonly size: number;
  readonly w: number;
  readonly h: number;
  /** Direction names the board knows (for 'all'). */
  readonly dirNames: readonly string[];
  name(cell: number): string;
  cellOf(name: string): number;
  /** The position stored in the grid zone for a cell. */
  pos(cell: number): number[];
  cellAtPos(pos: readonly number[]): number;
  /** The next cell along a named direction or a board vector, or -1 off the board. */
  go(cell: number, dir: string | Vec): number;
  /** The link leaving a cell along a direction: its kind (road, river, ladder...) and cost. */
  link?(cell: number, dir: string): Link | undefined;
  /** A space's own integer props (terrain, height, feature), if the board has any. */
  props?(cell: number): Readonly<Record<string, number>>;
}

/** What a link is: a kind name and a movement cost (default 1). */
export interface Link {
  kind?: string;
  cost?: number;
}

/** The same board with props on its spaces (terrain, height, a feature), by cell name. */
export function withProps(g: Geometry, props: Record<string, Record<string, number>>): Geometry {
  const byCell = new Map(Object.entries(props).map(([n, p]) => [g.cellOf(n), p]));
  return { ...g, props: (c) => byCell.get(c) ?? {} };
}

export const COMPASS: Compass[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
export const COMPASS_VEC: Record<Compass, Vec> = { n: [0, 1], ne: [1, 1], e: [1, 0], se: [1, -1], s: [0, -1], sw: [-1, -1], w: [-1, 0], nw: [-1, 1] };
export const RELATIVE = ['f', 'fr', 'r', 'br', 'b', 'bl', 'l', 'fl'];
export const OPPOSITE: Record<string, string> = { n: 's', s: 'n', e: 'w', w: 'e', ne: 'sw', sw: 'ne', nw: 'se', se: 'nw', up: 'down', down: 'up', in: 'out', out: 'in' };
export const FILES = 'abcdefghijklmnopqrstuvwxyz';

/** A w x h board of squares. Cell = x + y * w; names a1 (file letter, rank from 1). */
export function square(w: number, h: number): Geometry {
  return {
    kind: 'square', size: w * h, w, h, dirNames: COMPASS,
    name: (c) => `${FILES[c % w]}${Math.floor(c / w) + 1}`,
    cellOf: (name) => {
      const x = FILES.indexOf(name[0]), y = Number(name.slice(1)) - 1;
      return x >= 0 && x < w && y >= 0 && y < h ? x + y * w : -1;
    },
    pos: (c) => [c % w, Math.floor(c / w)],
    cellAtPos: (p) => (p[0] >= 0 && p[0] < w && p[1] >= 0 && p[1] < h ? p[0] + p[1] * w : -1),
    go(c, dir) {
      const d = typeof dir === 'string' ? COMPASS_VEC[dir as Compass] : dir;
      if (!d) return -1;
      const x = (c % w) + d[0], y = Math.floor(c / w) + d[1];
      return x >= 0 && x < w && y >= 0 && y < h ? x + y * w : -1;
    },
  };
}

const HEX_VEC: Record<string, Vec> = { e: [1, 0], ne: [1, -1], nw: [0, -1], w: [-1, 0], sw: [-1, 1], se: [0, 1] };
/** A hexagon-shaped board of hexes, `radius` rings round the centre. Axial [q, r]; names "q,r". */
export function hex(radius: number): Geometry {
  const cells: [number, number][] = [];
  for (let r = -radius; r <= radius; r++) for (let q = -radius; q <= radius; q++) if (Math.abs(q + r) <= radius) cells.push([q, r]);
  const index = new Map(cells.map(([q, r], i) => [`${q},${r}`, i]));
  const at = (q: number, r: number) => index.get(`${q},${r}`) ?? -1;
  return {
    kind: 'hex', size: cells.length, w: 2 * radius + 1, h: 2 * radius + 1, dirNames: Object.keys(HEX_VEC),
    name: (c) => `${cells[c][0]},${cells[c][1]}`,
    cellOf: (name) => index.get(name) ?? -1,
    pos: (c) => [...cells[c]],
    cellAtPos: (p) => at(p[0], p[1]),
    go(c, dir) {
      const d = typeof dir === 'string' ? HEX_VEC[dir] : dir;
      return d ? at(cells[c][0] + d[0], cells[c][1] + d[1]) : -1;
    },
  };
}

/**
 * Named points joined by lines. Each link [a, b, dir] goes from a to b in
 * direction dir, and back from b to a in the opposite direction (n/s, e/w,
 * ne/sw, nw/se, up/down, in/out) or in the fourth item if given. A fourth
 * item of '' makes the link one way (a river, a one-way track).
 */
export function graph(points: readonly string[], links: readonly (readonly [string, string, string, string?, Link?])[]): Geometry {
  const index = new Map(points.map((p, i) => [p, i]));
  const next: Record<string, number>[] = points.map(() => ({}));
  const info: Record<string, Link>[] = points.map(() => ({}));
  const names = new Set<string>();
  for (const [a, b, d, back, lk] of links) {
    const ia = index.get(a), ib = index.get(b);
    if (ia === undefined || ib === undefined) throw new Error(`board.graph: unknown point in link ${a}-${b}`);
    next[ia][d] = ib;
    if (lk) info[ia][d] = lk;
    names.add(d);
    const bd = back ?? OPPOSITE[d];
    if (bd) {
      next[ib][bd] = ia;
      if (lk) info[ib][bd] = lk;
      names.add(bd);
    }
  }
  return {
    kind: 'graph', size: points.length, w: points.length, h: 1, dirNames: [...names].sort(),
    name: (c) => points[c],
    cellOf: (name) => index.get(name) ?? -1,
    pos: (c) => [c],
    cellAtPos: (p) => (p[0] >= 0 && p[0] < points.length ? p[0] : -1),
    go: (c, dir) => (typeof dir === 'string' ? next[c][dir] ?? -1 : -1),
    link: (c, dir) => (next[c][dir] === undefined ? undefined : info[c][dir] ?? {}),
  };
}

/** Every cell next to a cell (along every direction the board knows). */
export const neighbours = (g: Geometry, cell: number) => g.dirNames.map((d) => g.go(cell, d)).filter((c) => c >= 0);

/** The knight's eight L-shaped leaps. */
export const KNIGHT: Vec[] = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

// ------------------------------------------------------------------ distance and reach

/**
 * Cells reachable from `from` within an allowance the pack hands in (a die roll,
 * a card, action points): min..max of movement cost along `dirs` (default every
 * direction). Each step costs the link's cost (default 1) or `cost(from, dir, to)`.
 * Never passes through an occupied cell unless `passThrough`, never ends on one
 * unless `endOnOccupied`, and never enters a cell `canEnter` refuses (terrain).
 * Returns cell -> cheapest cost. For roll-and-move, "up to n spaces", route finding.
 */
export function reach(
  g: Geometry, cells: readonly (Piece | null)[], from: number,
  o: { min?: number; max: number; dirs?: readonly string[]; passThrough?: boolean; endOnOccupied?: boolean; cost?: (from: number, dir: string, to: number) => number; canEnter?: (cell: number) => boolean },
): Map<number, number> {
  const ds = o.dirs ?? g.dirNames;
  const best = new Map<number, number>([[from, 0]]);
  // Cheapest-first search; boards are small, so a sorted frontier is enough.
  let frontier: [number, number][] = [[from, 0]];
  while (frontier.length) {
    frontier.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const [c, k] = frontier.shift()!;
    if (k > (best.get(c) ?? Infinity)) continue;
    if (c !== from && cells[c] && !o.passThrough) continue;
    for (const d of ds) {
      const n = g.go(c, d);
      if (n < 0 || (o.canEnter && !o.canEnter(n))) continue;
      const step = o.cost ? o.cost(c, d, n) : g.link?.(c, d)?.cost ?? 1;
      const nk = k + step;
      if (nk > o.max || nk >= (best.get(n) ?? Infinity)) continue;
      best.set(n, nk);
      frontier.push([n, nk]);
    }
  }
  const out = new Map<number, number>();
  for (const [c, k] of best) if (c !== from && k >= (o.min ?? 1) && (o.endOnOccupied || !cells[c])) out.set(c, k);
  return out;
}

