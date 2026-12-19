// Maps helper: MAP TILES. Map tiles, rooms and board sections that carry their
// own spaces, laid out on a table and stitched into one map where their sides
// allow it (doorways). For dungeon crawlers and any modular board: a scenario's
// tiles placed at whole-number positions, turned, flipped, and then read as one
// board that movement, line of sight and the board helpers understand.
//
// A tile is any component whose definition lists `spaces` (ComponentDef.spaces,
// and back.spaces for its other side). Each space sits on the tile's own grid
// at `at` and may name what is on each of its sides: 'wall', 'door', 'doorway',
// or any kind the pack names ('window', 'rubble'). Inside a tile, unlisted sides
// between two spaces are open; unlisted sides on the tile's border are plain
// edge. Two tiles join where facing sides allow it: a doorway or door on either
// side joins them (unless the other side is a wall); two plain edges join only
// when the map says `border: 'open'` (tiles that join along their whole length).
//
// Grids: squares [x, y] with y growing towards the bottom of the table, sides
// 0 n, 1 e, 2 s, 3 w; hexes axial [q, r] (pointy top), sides 0 ne, 1 e, 2 se,
// 3 sw, 4 w, 5 nw (the same as the tiles helper). A tile placed at [X, Y] with
// turn t puts its space `at` at [X, Y] + `at` turned t steps clockwise.
//
//   stitch(placed, opts)       the map from a list of placed tiles (no game needed:
//                              the layout editor uses it)
//   fromState(src, zone, opts) the map from the tiles placed in a grid zone of a game
//   check(map)                 overlaps, doorways leading nowhere, spaces that cannot be reached
//   passes(map, cell, side, 'move' | 'sight', open)  can you cross this side now?

import { sideSpaces, type ComponentDef, type GameState, type PackGraph } from '@ludidux/core';

export type Grid = 'square' | 'hex';

/** Unit steps across each side, by side number. */
export const SQUARE_SIDES: readonly [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const HEX_SIDES: readonly [number, number][] = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]];
export const SQUARE_DIRS = ['n', 'e', 's', 'w'];
export const HEX_DIRS = ['ne', 'e', 'se', 'sw', 'w', 'nw'];
/** Diagonal steps on squares (only with `diagonal: true`), with the two sides they pass between. */
export const SQUARE_DIAGONALS: readonly { dir: string; v: [number, number]; via: [number, number] }[] = [
  { dir: 'ne', v: [1, -1], via: [0, 1] },
  { dir: 'se', v: [1, 1], via: [1, 2] },
  { dir: 'sw', v: [-1, 1], via: [2, 3] },
  { dir: 'nw', v: [-1, -1], via: [3, 0] },
];

export const sidesOf = (grid: Grid) => (grid === 'hex' ? HEX_SIDES : SQUARE_SIDES);
export const sideTotal = (grid: Grid) => (grid === 'hex' ? 6 : 4);
export const opposite = (grid: Grid, side: number) => (side + sideTotal(grid) / 2) % sideTotal(grid);

/** A cell on a tile's own grid turned t steps clockwise about the tile's origin. */
export function turnCell(grid: Grid, at: readonly number[], turn: number): [number, number] {
  let [x, y] = [at[0], at[1]];
  const n = ((turn % sideTotal(grid)) + sideTotal(grid)) % sideTotal(grid);
  for (let i = 0; i < n; i++) [x, y] = grid === 'hex' ? [-y, x + y] : [-y, x];
  return [x + 0, y + 0];
}

/**
 * What a side does. move / sight: true passes, false blocks, 'open' passes only
 * while that door is open. cost: extra movement to cross it (default 0).
 */
export interface KindRule {
  move?: boolean | 'open';
  sight?: boolean | 'open';
  cost?: number;
}

/** Side kinds every map knows. A pack adds its own (window, curtain, rubble) in `kinds`. */
export const KINDS: Record<string, KindRule> = {
  open: { move: true, sight: true },
  doorway: { move: true, sight: true },
  door: { move: 'open', sight: 'open' },
  wall: { move: false, sight: false },
  window: { move: false, sight: true },
};

export interface MapOptions {
  /** Plain tile edges facing each other: 'wall' (default, tiles join only at doorways) or 'open' (tiles join along their whole length). */
  border?: 'wall' | 'open';
  /** Extra side kinds, or changes to the standard ones (door: { move: true, sight: true } for doors that start open). */
  kinds?: Record<string, KindRule>;
  /** Squares only: allow diagonal steps (never past a corner where either side is closed). */
  diagonal?: boolean;
}

/** A tile on the table: which component, where its origin sits, its turn and the side showing. */
export interface PlacedTile {
  id: string;
  slot: string;
  def: ComponentDef;
  at: readonly number[];
  turn: number;
  side: number;
}

export interface MapSpace {
  /** Index in the map (0..size-1). */
  cell: number;
  pos: [number, number];
  /** "x,y" (or "q,r"). */
  name: string;
  /** The tile it is printed on (component id) and its index in that tile's spaces. */
  tile: string;
  index: number;
  /** The space's printed props (overlays are added on top by the reader that knows them). */
  props: Record<string, number>;
  /** Kind of each side as placed, by board side number. */
  sides: string[];
}

export interface MapGraph {
  readonly grid: Grid;
  readonly spaces: readonly MapSpace[];
  readonly tiles: readonly PlacedTile[];
  readonly options: MapOptions;
  /** The cell at a position, or -1. */
  cellAt(pos: readonly number[]): number;
  /** The cell across a side, or -1 when there is no space there. */
  across(cell: number, side: number): number;
  /** The kind of the link across a side once both spaces' sides are combined: 'wall', 'door', 'open'... ('edge' facing nothing). */
  link(cell: number, side: number): string;
  /** Door key ("x,y|x,y", the two cell names in order) of the link across a side. */
  doorKey(cell: number, side: number): string;
  /** Every link whose kind can be opened ('open' rules), once each. */
  readonly doors: readonly { key: string; a: number; b: number; side: number; kind: string }[];
  /** Layout problems found while stitching (overlapping tiles). */
  readonly problems: readonly string[];
  /** Answers worked out on this map, kept with it (a map never changes once stitched). */
  readonly memo: Map<string, unknown>;
}

const RANK = (k: string) => (k === 'wall' ? 0 : k === 'door' ? 2 : k === 'doorway' ? 3 : k === 'open' ? 4 : k === 'edge' ? 5 : 1);

/** The kind of a link from the two facing sides. Across tiles a doorway wins over plain edge; two plain edges follow `border`. */
function combine(a: string, b: string, sameTile: boolean, border: 'wall' | 'open'): string {
  if (a === 'edge' && b === 'edge') return sameTile || border === 'open' ? 'open' : 'wall';
  return RANK(a) <= RANK(b) ? a : b;
}

/** The rule for a side kind (pack kinds first). Unknown kinds block nothing. */
export function kindRule(o: MapOptions, kind: string): KindRule {
  return o.kinds?.[kind] ?? KINDS[kind] ?? (kind === 'edge' ? { move: false, sight: false } : { move: true, sight: true });
}

/** The map from a list of placed tiles, in stacking order (a later tile covers an earlier one where they overlap, and that is reported). */
export function stitch(placed: readonly PlacedTile[], opts: MapOptions = {}): MapGraph {
  const grid: Grid = placed.find((t) => t.def.grid)?.def.grid ?? 'square';
  const n = sideTotal(grid);
  const sides = sidesOf(grid);
  const problems: string[] = [];
  const byPos = new Map<string, MapSpace>();
  for (const t of placed) {
    const list = sideSpaces(t.def, t.side);
    const own = new Set(list.map((s) => `${s.at[0]},${s.at[1]}`));
    list.forEach((s, index) => {
      const local = turnCell(grid, s.at, t.turn);
      const pos: [number, number] = [t.at[0] + local[0], t.at[1] + local[1]];
      const name = `${pos[0]},${pos[1]}`;
      const sideKinds: string[] = [];
      for (let b = 0; b < n; b++) {
        const l = (((b - t.turn) % n) + n) % n; // the tile's own side that faces board side b
        const printed = s.sides?.[l];
        if (printed) sideKinds.push(printed);
        else {
          const nb = [s.at[0] + sides[l][0], s.at[1] + sides[l][1]];
          sideKinds.push(own.has(`${nb[0]},${nb[1]}`) ? 'open' : 'edge');
        }
      }
      const prev = byPos.get(name);
      if (prev) problems.push(`tiles ${prev.tile} and ${t.id} overlap at ${name}`);
      byPos.set(name, { cell: -1, pos, name, tile: t.id, index, props: { ...(s.props ?? {}) }, sides: sideKinds });
    });
  }
  // Cells in reading order (top row first, then left to right), so a map's cell numbers never depend on placing order.
  const spaces = [...byPos.values()].sort((a, b) => a.pos[1] - b.pos[1] || a.pos[0] - b.pos[0]);
  spaces.forEach((s, i) => (s.cell = i));
  const index = new Map(spaces.map((s) => [s.name, s.cell]));
  const cellAt = (p: readonly number[]) => index.get(`${p[0]},${p[1]}`) ?? -1;
  const border = opts.border ?? 'wall';
  // Neighbours and link kinds worked out once: rules ask for them many times a step.
  const nb = new Int32Array(spaces.length * n);
  const kinds: string[] = new Array(spaces.length * n);
  for (const sp of spaces)
    for (let side = 0; side < n; side++) {
      const o = cellAt([sp.pos[0] + sides[side][0], sp.pos[1] + sides[side][1]]);
      nb[sp.cell * n + side] = o;
      const mine = sp.sides[side];
      kinds[sp.cell * n + side] = o < 0 ? (mine === 'open' ? 'edge' : mine) : combine(mine, spaces[o].sides[opposite(grid, side)], spaces[o].tile === sp.tile, border);
    }
  const across = (c: number, side: number) => nb[c * n + side];
  const link = (c: number, side: number) => kinds[c * n + side];
  const doorKey = (c: number, side: number) => {
    const o = across(c, side);
    const a = spaces[c].name, b = o < 0 ? `out:${side}` : spaces[o].name;
    return o >= 0 && o < c ? `${b}|${a}` : `${a}|${b}`;
  };
  const doors: MapGraph['doors'][number][] = [];
  for (const s of spaces)
    for (let side = 0; side < n; side++) {
      const o = across(s.cell, side);
      if (o >= 0 && o < s.cell) continue;
      const kind = link(s.cell, side);
      const r = kindRule(opts, kind);
      if (r.move === 'open' || r.sight === 'open') doors.push({ key: doorKey(s.cell, side), a: s.cell, b: o, side, kind });
    }
  return { grid, spaces, tiles: placed, options: opts, cellAt, across, link, doorKey, doors, problems, memo: new Map() };
}

/** Can you cross a side now, for movement or for sight? `open` holds the door keys that are open. */
export function passes(m: MapGraph, cell: number, side: number, what: 'move' | 'sight', open?: ReadonlySet<string>): boolean {
  if (m.across(cell, side) < 0) return false;
  const r = kindRule(m.options, m.link(cell, side))[what];
  return r === 'open' ? !!open?.has(m.doorKey(cell, side)) : r !== false;
}

/** Extra cost to cross a side (its kind's cost). */
export const crossCost = (m: MapGraph, cell: number, side: number) => kindRule(m.options, m.link(cell, side)).cost ?? 0;

/** What the helpers read from a game: the state and the pack (a script block's api has both). */
export interface Source {
  readonly state: Readonly<GameState>;
  readonly pack: Readonly<PackGraph>;
}

/** The tiles placed in a grid zone of a game (components that have spaces), in the zone's order. */
export function tilesIn(src: Source, zone: string): PlacedTile[] {
  const s = src.state;
  const out: PlacedTile[] = [];
  for (const id of s.zones[zone]?.items ?? []) {
    const c = s.components[id];
    const def = src.pack.components.find((d) => d.slot === c.slot);
    const p = s.pos[id];
    if (!def || !p || !sideSpaces(def, c.side).length) continue;
    out.push({ id, slot: c.slot, def, at: p, turn: c.turn ?? 0, side: c.side ?? 0 });
  }
  return out;
}

/** The map from the tiles placed in a grid zone of a game. */
export const fromState = (src: Source, zone: string, opts: MapOptions = {}) => stitch(tilesIn(src, zone), opts);

export interface MapCheck {
  /** Tiles overlapping. */
  overlaps: string[];
  /** Doorways and doors with no space beyond them ("x,y e"). Fine for an exit; a mistake otherwise. */
  nowhere: string[];
  /** Spaces that cannot be reached from the first space, with every door open. */
  unreachable: string[];
  /** Doorways that meet a wall on the other tile. */
  blocked: string[];
}

/** What is wrong with a layout: overlapping tiles, doorways to nowhere or into a wall, spaces cut off. */
export function check(m: MapGraph): MapCheck {
  const n = sideTotal(m.grid);
  const dirs = m.grid === 'hex' ? HEX_DIRS : SQUARE_DIRS;
  const nowhere: string[] = [], blocked: string[] = [];
  for (const s of m.spaces)
    for (let side = 0; side < n; side++) {
      const k = s.sides[side];
      if (k === 'open' || k === 'edge' || k === 'wall') continue;
      const o = m.across(s.cell, side);
      if (o < 0) nowhere.push(`${s.name} ${dirs[side]}`);
      else if (m.link(s.cell, side) === 'wall' && m.spaces[o].tile !== s.tile) blocked.push(`${s.name} ${dirs[side]}`);
    }
  const allOpen = new Set(m.doors.map((d) => d.key));
  const seen = new Set<number>();
  if (m.spaces.length) {
    const todo = [0];
    seen.add(0);
    while (todo.length) {
      const c = todo.pop()!;
      for (let side = 0; side < n; side++) {
        const o = m.across(c, side);
        if (o >= 0 && !seen.has(o) && passes(m, c, side, 'move', allOpen)) {
          seen.add(o);
          todo.push(o);
        }
      }
    }
  }
  return { overlaps: [...m.problems], nowhere, blocked, unreachable: m.spaces.filter((s) => !seen.has(s.cell)).map((s) => s.name) };
}
