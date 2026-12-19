// Maps helper: FIGURES THAT MOVE AND HUNT. Figures standing on map spaces:
// where one can move with an allowance (walls, closed doors, obstacles, costly
// terrain, friends you may pass, enemies you may not), and for automatic
// opponents a first focus-and-path rule: pick the target you can attack after
// the fewest moves, then move towards the spot you would attack it from.
//
// Teams: a figure's side (an integer prop, `side` by default). Figures of the
// same side are friends.
//
//   moves(map, figures, from, opts)        cell -> cost for every cell a figure can end on
//   focus(map, figures, from, targets, attack, opts)  which target, from which spot, how far
//   approach(map, figures, from, targets, attack, opts) the cell to move to this turn
//
// The focus rule here is the common core of dungeon games' monster rules (fewest
// moves to an attack spot, then nearest, then the order the targets are given
// in). Games with more rules (avoid traps, ranged figures keep their distance)
// add them as script around it; the helper menu row says what is still missing.

import { passes, crossCost, sideTotal, SQUARE_DIAGONALS, type MapGraph } from './layout.js';
import { sight, steps, type Looker, type SightOptions } from './sight.js';

export interface Figure {
  id: string;
  cell: number;
  side: number;
}

export interface MoveOptions {
  /** Movement allowance (default no limit). */
  max?: number;
  /** Doors open now. */
  open?: ReadonlySet<string>;
  /** May move through friends' spaces (never end there). Default true. */
  passFriends?: boolean;
  /** Jumping or flying: passes over figures and spaces it may not enter, every space costs 1 (it must still end on a free space it may enter). */
  over?: boolean;
  /** Movement to enter a cell (default 1; costly terrain more). */
  cost?: (cell: number) => number;
  /** May the figure stand on (and walk through) this cell? Default every cell (obstacles say no). */
  canEnter?: (cell: number) => boolean;
}

/** Each neighbour of a cell and the side used: orthogonal sides, and diagonals on squares when the map allows them. */
function* steps1(m: MapGraph, c: number, open?: ReadonlySet<string>): Generator<[number, number]> {
  const n = sideTotal(m.grid);
  for (let side = 0; side < n; side++) {
    const o = m.across(c, side);
    if (o >= 0 && passes(m, c, side, 'move', open)) yield [o, crossCost(m, c, side)];
  }
  if (m.grid === 'square' && m.options.diagonal)
    for (const d of SQUARE_DIAGONALS) {
      const p = m.spaces[c].pos;
      const o = m.cellAt([p[0] + d.v[0], p[1] + d.v[1]]);
      if (o < 0) continue;
      const a = m.across(c, d.via[0]), b = m.across(c, d.via[1]);
      if (a < 0 || b < 0) continue;
      if (passes(m, c, d.via[0], 'move', open) && passes(m, a, d.via[1], 'move', open) && passes(m, c, d.via[1], 'move', open) && passes(m, b, d.via[0], 'move', open)) yield [o, 0];
    }
}

/** Cells a figure can end its move on, with what each costs (its own cell at 0 included). */
export function moves(m: MapGraph, figures: readonly Figure[], from: number, o: MoveOptions = {}): Map<number, number> {
  const max = o.max ?? Infinity;
  const me = figures.find((f) => f.cell === from);
  const who = new Map(figures.map((f) => [f.cell, f]));
  const best = new Map<number, number>([[from, 0]]);
  const frontier: [number, number][] = [[from, 0]];
  while (frontier.length) {
    frontier.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const [c, k] = frontier.shift()!;
    if (k > (best.get(c) ?? Infinity)) continue;
    for (const [nb, extra] of steps1(m, c, o.open)) {
      const f = who.get(nb);
      if (!o.over) {
        if (f && f !== me && (f.side !== me?.side || o.passFriends === false)) continue;
        if (o.canEnter && !o.canEnter(nb)) continue;
      }
      const nk = k + (o.over ? 1 : (o.cost?.(nb) ?? 1) + extra);
      if (nk > max || nk >= (best.get(nb) ?? Infinity)) continue;
      best.set(nb, nk);
      frontier.push([nb, nk]);
    }
  }
  const out = new Map<number, number>();
  for (const [c, k] of best) {
    if (c !== from && (who.has(c) || (o.canEnter && !o.canEnter(c)))) continue;
    out.set(c, k);
  }
  return out;
}

/** How a figure attacks: within `range` spaces (1 = next to it, not through a wall), needing sight when `sight` (default: ranged attacks do). */
export interface AttackSpec {
  range?: number;
  sight?: boolean;
}

/** Can a figure standing on `from` attack `target` now? */
export function canAttack(m: MapGraph, looker: Looker, from: number, target: number, a: AttackSpec, open?: ReadonlySet<string>): boolean {
  const range = a.range ?? 1;
  const d = steps(m, from, target, { open });
  if (d > range || d === 0) return false;
  return (a.sight ?? range > 1) ? looker.sees(from, target) : true;
}

export interface Focus {
  /** Index of the chosen target in the list given. */
  target: number;
  /** Cell to attack it from. */
  goal: number;
  /** Movement needed to get there. */
  travel: number;
}

export interface HuntOptions extends MoveOptions {
  /** How lines of sight are drawn (see sight.ts), or a looker already made for this moment. */
  sight?: Omit<SightOptions, 'open'>;
  looker?: Looker;
}

/**
 * The target a figure goes for: the one it can attack after the fewest moves,
 * then the one fewest spaces away, then the first in the order given. Null when
 * no target can be reached at all.
 */
export function focus(m: MapGraph, figures: readonly Figure[], from: number, targets: readonly number[], a: AttackSpec, o: HuntOptions = {}): Focus | null {
  const reach = moves(m, figures, from, { ...o, max: undefined });
  const looker = o.looker ?? sight(m, { ...o.sight, open: o.open });
  let best: (Focus & { near: number }) | null = null;
  const cells = [...reach.keys()].sort((x, y) => x - y);
  targets.forEach((t, ti) => {
    if (t < 0) return;
    for (const c of cells) {
      if (!canAttack(m, looker, c, t, a, o.open)) continue;
      const travel = reach.get(c)!, near = steps(m, c, t, { open: o.open });
      if (!best || travel < best.travel || (travel === best.travel && (near < best.near || (near === best.near && ti < best.target)))) best = { target: ti, goal: c, travel, near };
    }
  });
  if (!best) return null;
  const { target, goal, travel } = best as Focus & { near: number };
  return { target, goal, travel };
}

/**
 * Where a figure moves this turn to go for its focus: straight to the attack
 * spot when the allowance reaches it, otherwise as close to it as the allowance
 * gets (fewest moves among equally close cells). Stays put when it has no focus
 * or cannot get closer.
 */
export function approach(m: MapGraph, figures: readonly Figure[], from: number, targets: readonly number[], a: AttackSpec, o: HuntOptions & { max: number }): { cell: number; focus: Focus | null } {
  const f = focus(m, figures, from, targets, a, o);
  if (!f) return { cell: from, focus: null };
  if (f.travel <= o.max) return { cell: f.goal, focus: f };
  // How far each cell is from the goal, walking as this figure walks (it may not pass its enemies).
  const me = figures.find((x) => x.cell === from);
  const others = figures.filter((x) => x.cell !== from);
  const back = moves(m, [...others, { id: '', cell: f.goal, side: me?.side ?? 0 }], f.goal, { ...o, max: undefined });
  const near = moves(m, figures, from, o);
  let cell = from, left = back.get(from) ?? Infinity, used = 0;
  for (const [c, k] of [...near].sort((x, y) => x[0] - y[0])) {
    const g = back.get(c) ?? Infinity;
    if (g < left || (g === left && g < Infinity && k < used)) [cell, left, used] = [c, g, k];
  }
  return { cell, focus: f };
}
