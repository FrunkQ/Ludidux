// Maps helper: LINE OF SIGHT AND RANGE. Can one space see another, and how far
// apart are they. Walls, closed doors, the edge of the map and spaces that block
// sight (a pillar, a figure in games where figures block) stop a line; open
// doors, doorways and windows let it through.
//
// A line is drawn between points of the two spaces: their centres (`from:
// 'centre'`, the usual square-grid rule) or any corner of one to any corner of
// the other (`from: 'corners'`, the usual hex dungeon rule; either space's centre
// counts too). A line that crosses a blocking side is blocked. A line that only
// touches one (runs along a wall, grazes a corner) passes unless `grazing:
// 'blocks'`.
//
// All geometry is in whole numbers (squares doubled, hexes on a skewed integer
// lattice that keeps every crossing test exact), so the answer never depends on
// rounding.
//
//   sight(map, opts)            a looker for one moment: sees(a, b) with the doors open now
//   steps(map, a, b, opts)      spaces between two cells: by the grid, or round walls
//   gridSteps(map, a, b)        straight grid distance, walls ignored

import { passes, sideTotal, type MapGraph } from './layout.js';

type Pt = [number, number];

/** Centre and corners of a cell in whole-number coordinates. */
function corners(m: MapGraph, cell: number): { centre: Pt; corners: Pt[] } {
  const [x, y] = m.spaces[cell].pos;
  if (m.grid === 'hex') {
    const cx = 4 * x + 2 * y, cy = 3 * y;
    const off: Pt[] = [[0, -2], [2, -1], [2, 1], [0, 2], [-2, 1], [-2, -1]];
    return { centre: [cx, cy], corners: off.map(([dx, dy]) => [cx + dx, cy + dy]) };
  }
  const ox = 2 * x, oy = 2 * y;
  return { centre: [ox + 1, oy + 1], corners: [[ox, oy], [ox + 2, oy], [ox + 2, oy + 2], [ox, oy + 2]] };
}

/** The two ends of a cell's side, in whole-number coordinates (side s runs from corner s to corner s + 1). */
function sideSegment(m: MapGraph, cell: number, side: number): [Pt, Pt] {
  const c = corners(m, cell).corners;
  return [c[side], c[(side + 1) % c.length]];
}

const orient = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const onSeg = (p: Pt, q: Pt, r: Pt) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);

/** 'cross' when the segments properly cross, 'touch' when they meet without crossing, null when apart. */
function meet(a: Pt, b: Pt, c: Pt, d: Pt): 'cross' | 'touch' | null {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return 'cross';
  if ((o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) || (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b))) return 'touch';
  return null;
}

export interface SightOptions {
  /** Points a line may join: 'centre' (default on squares) or 'corners' (default on hexes). */
  from?: 'centre' | 'corners';
  /** A line that only touches a blocking side: 'passes' (default) or 'blocks'. */
  grazing?: 'passes' | 'blocks';
  /** Doors open now (keys from the map). */
  open?: ReadonlySet<string>;
  /** Cells that block sight through them (a pillar, a figure where figures block). The two ends never block themselves. */
  blocks?: (cell: number) => boolean;
}

export interface Looker {
  /** Can cell a see cell b? A cell always sees itself. */
  sees(a: number, b: number): boolean;
}

/** A looker for the map as it is now. Build one per question set (per turn) and ask it many times. */
export function sight(m: MapGraph, o: SightOptions = {}): Looker {
  const n = sideTotal(m.grid);
  const from = o.from ?? (m.grid === 'hex' ? 'corners' : 'centre');
  // Blocking sides: [p, q, owner] where owner is a blocking cell (-1 = walls and closed doors).
  const segs: [Pt, Pt, number][] = [];
  for (const s of m.spaces)
    for (let side = 0; side < n; side++) {
      const other = m.across(s.cell, side);
      if (other >= 0 && other < s.cell) continue; // each shared side once
      if (!passes(m, s.cell, side, 'sight', o.open)) segs.push([...sideSegment(m, s.cell, side), -1]);
    }
  // A cell that blocks sight blocks through its middle too: its long diagonals catch a line that enters and leaves by its corners.
  const blocking = o.blocks ? m.spaces.filter((s) => o.blocks!(s.cell)).map((s) => s.cell) : [];
  for (const c of blocking) {
    const k = corners(m, c).corners;
    for (let side = 0; side < n; side++) segs.push([...sideSegment(m, c, side), c]);
    for (let i = 0; i < k.length / 2; i++) segs.push([k[i], k[i + k.length / 2], c]);
  }
  // Blocking sides meeting at each point, to tell a line slipping between two walls from one grazing a corner.
  const at = new Map<string, [Pt, number][]>();
  const pk = (p: Pt) => `${p[0]},${p[1]}`;
  for (const [s, t, owner] of segs) {
    at.set(pk(s), [...(at.get(pk(s)) ?? []), [t, owner]]);
    at.set(pk(t), [...(at.get(pk(t)) ?? []), [s, owner]]);
  }
  const points = (c: number) => {
    const k = corners(m, c);
    return from === 'centre' ? [k.centre] : [k.centre, ...k.corners];
  };
  const same = (x: Pt, y: Pt) => x[0] === y[0] && x[1] === y[1];
  const clear = (p: Pt, q: Pt, a: number, b: number) => {
    const minX = Math.min(p[0], q[0]), maxX = Math.max(p[0], q[0]), minY = Math.min(p[1], q[1]), maxY = Math.max(p[1], q[1]);
    const touched = new Map<string, Pt>();
    let graze = false;
    const touch = (v: Pt) => {
      if (!same(v, p) && !same(v, q)) touched.set(pk(v), v);
    };
    for (const [s, t, owner] of segs) {
      if (owner === a || owner === b) continue;
      if (Math.max(s[0], t[0]) < minX || Math.min(s[0], t[0]) > maxX || Math.max(s[1], t[1]) < minY || Math.min(s[1], t[1]) > maxY) continue;
      const o1 = orient(p, q, s), o2 = orient(p, q, t), o3 = orient(s, t, p), o4 = orient(s, t, q);
      if (o1 * o2 < 0 && o3 * o4 < 0) return false;
      if (o1 === 0 && o2 === 0) {
        // Along the same line: running along a wall is grazing; meeting it end to end is a touch at that point.
        const d: Pt = [q[0] - p[0], q[1] - p[1]];
        const dot = (r: Pt) => (r[0] - p[0]) * d[0] + (r[1] - p[1]) * d[1];
        const len = d[0] * d[0] + d[1] * d[1];
        const lo = Math.max(0, Math.min(dot(s), dot(t))), hi = Math.min(len, Math.max(dot(s), dot(t)));
        if (hi > lo) graze = true;
        else if (hi === lo) for (const v of [s, t]) if (dot(v) === lo) touch(v);
        continue;
      }
      if (o1 === 0 && onSeg(p, q, s)) touch(s);
      if (o2 === 0 && onSeg(p, q, t)) touch(t);
      // The line's own end on a blocking side (a corner on a wall) is neither crossing nor grazing.
    }
    for (const v of touched.values()) {
      let left = false, right = false;
      for (const [other, owner] of at.get(pk(v)) ?? []) {
        if (owner === a || owner === b) continue;
        const side = orient(p, q, other);
        if (side > 0) left = true;
        if (side < 0) right = true;
      }
      if (left && right) return false; // slips between walls meeting here: blocked
      graze = true;
    }
    return !(graze && o.grazing === 'blocks');
  };
  return {
    sees(a, b) {
      if (a === b) return true;
      if (a < 0 || b < 0) return false;
      for (const p of points(a)) for (const q of points(b)) if (clear(p, q, a, b)) return true;
      return false;
    },
  };
}

/** Straight grid distance between two cells, walls ignored (squares: steps along rows and columns, or king steps with diagonals). */
export function gridSteps(m: MapGraph, a: number, b: number): number {
  const [x1, y1] = m.spaces[a].pos, [x2, y2] = m.spaces[b].pos;
  const dx = x2 - x1, dy = y2 - y1;
  if (m.grid === 'hex') return (Math.abs(dx) + Math.abs(dy) + Math.abs(dx + dy)) / 2;
  return m.options.diagonal ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy);
}

/**
 * Spaces between two cells. through: 'walls' counts straight across the grid;
 * 'sight' (default) goes round walls and closed doors but ignores figures
 * (the usual way range is counted). Infinity when there is no way round.
 */
export function steps(m: MapGraph, a: number, b: number, o: { through?: 'walls' | 'sight'; open?: ReadonlySet<string> } = {}): number {
  if (a < 0 || b < 0) return Infinity;
  if (o.through === 'walls') return gridSteps(m, a, b);
  return distancesFrom(m, a, o.open).get(b) ?? Infinity;
}

/** Steps from a cell to every cell it can count to (round walls and closed doors, through figures). */
export function distancesFrom(m: MapGraph, from: number, open?: ReadonlySet<string>): Map<number, number> {
  const key = `dist|${from}|${open ? [...open].sort().join(';') : ''}`;
  const known = m.memo.get(key) as Map<number, number> | undefined;
  if (known) return known;
  if (m.memo.size > 5000) m.memo.clear();
  const n = sideTotal(m.grid);
  const out = new Map<number, number>([[from, 0]]);
  let ring = [from];
  for (let d = 1; ring.length; d++) {
    const next: number[] = [];
    for (const c of ring)
      for (let side = 0; side < n; side++) {
        const o = m.across(c, side);
        if (o < 0 || out.has(o) || !passes(m, c, side, 'sight', open)) continue;
        out.set(o, d);
        next.push(o);
      }
    ring = next;
  }
  m.memo.set(key, out);
  return out;
}
