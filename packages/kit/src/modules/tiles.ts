// Mechanism module: edge matching and connected features (roads, walls,
// fields, rivers, paths on cards). Cards and tiles are one kind of component:
// any component whose definition lists `edges` can be matched, whatever its
// shape (square, card, hex). A component's edges are data on the component
// (ComponentDef.edges, and back.edges for its other side), never in pack code.
//
// Edge points: three per side, clockwise from the start of the first side. On
// a square or card: north 0 1 2, east 3 4 5, south 6 7 8, west 9 10 11. On a
// pointy-top hex: north-east 0 1 2, east 3 4 5, south-east 6 7 8, south-west
// 9 10 11, west 12 13 14, north-west 15 16 17. The middle point of a side is
// its centre (a road or river crossing), the outer two are its halves (field
// edges). A whole side of one kind (a wall) owns all three points.
//
// Placed components sit in a grid zone at position [x, y] (squares and cards:
// y grows southwards; hexes: axial [q, r], as the board helper's hex spaces)
// and their rotation is their turn (`place(c, z, [x, y], { turn })`): quarter
// turns clockwise for squares and cards (a card may lie crosswise; a cell is a
// spot, not a size), sixths for hexes. Two components fit
// when every point on the shared side meets a point of the same kind. This
// module gives the geometry and the feature graph; scoring stays in the pack,
// because it is game specific.

import { shapeOf, sideEdges, portCount, sideCount, type ComponentShape, type EdgeDef, type GameState, type PackGraph } from '@ludidux/core';

/** What the helpers read: the state and the pack (a script block's api has both). */
export interface Source {
  readonly state: Readonly<GameState>;
  readonly pack: Readonly<PackGraph>;
}

export interface Placed {
  id: string;
  slot: string;
  x: number;
  y: number;
  /** Turn, in steps of the shape. */
  r: number;
  shape: ComponentShape;
  /** Edges on the side showing. */
  edges: EdgeDef[];
}

/** Neighbour offsets per side, clockwise from the first side. */
const SQUARE_SIDES: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const HEX_SIDES: [number, number][] = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]];

/** Side offsets for a shape: square and card north, east, south, west; hex north-east round to north-west. */
export function sidesOf(shape: ComponentShape): [number, number][] {
  const n = sideCount(shape);
  if (n === 4) return SQUARE_SIDES;
  if (n === 6) return HEX_SIDES;
  throw new Error(`tiles: edge matching on a ${shape} is not supported yet (square, card and hex are)`);
}

/** Where a component's own edge point ends up after r turns. */
export const rotatePort = (port: number, r: number, shape: ComponentShape = 'square') => {
  const n = portCount(shape);
  return (port + 3 * r) % n;
};
/** The component's own edge point that ends up at a board point after r turns. */
export const unrotatePort = (port: number, r: number, shape: ComponentShape = 'square') => {
  const n = portCount(shape);
  return (port + n - ((3 * r) % n)) % n;
};
/** The point of the neighbouring component that meets a board point. */
export const facingPort = (port: number, shape: ComponentShape = 'square') => {
  const n = sideCount(shape);
  const side = Math.floor(port / 3), i = port % 3;
  return ((side + n / 2) % n) * 3 + (2 - i);
};

/** Every turn a shape can take on a grid: four for cards and squares (a card may lie crosswise), six for hexes. */
export function turnsOnGrid(shape: ComponentShape): number[] {
  return Array.from({ length: sideCount(shape) }, (_, i) => i);
}

/** The edges showing on a component (its back's when flipped). */
export function edgesOf(src: Source, comp: string): EdgeDef[] {
  const c = src.state.components[comp];
  return sideEdges(src.pack.components.find((d) => d.slot === c.slot), c.side);
}

function defOf(src: Source, comp: string) {
  return src.pack.components.find((d) => d.slot === src.state.components[comp].slot);
}

/** Index of the edge that owns a board point on a placed component, or -1. */
export function featureAt(t: Placed, boardPort: number): number {
  const local = unrotatePort(boardPort, t.r, t.shape);
  return t.edges.findIndex((f) => f.ports.includes(local));
}

export const key = (x: number, y: number) => `${x},${y}`;

/** The components placed on a grid zone, by "x,y", with their turn and the edges they show. */
export function board(src: Source, zone: string): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const s = src.state;
  for (const id of s.zones[zone]?.items ?? []) {
    const p = s.pos[id];
    if (!p) continue;
    const c = s.components[id];
    out.set(key(p[0], p[1]), { id, slot: c.slot, x: p[0], y: p[1], r: c.turn ?? 0, shape: shapeOf(defOf(src, id)), edges: edgesOf(src, id) });
  }
  return out;
}

/** Kind of edge at each board point of a component placed with turn r. */
function portKinds(edges: EdgeDef[], shape: ComponentShape, r: number): string[] {
  const kinds: string[] = new Array(portCount(shape)).fill('');
  for (const f of edges) for (const p of f.ports) kinds[rotatePort(p, r, shape)] = f.kind;
  return kinds;
}

/**
 * Every legal [x, y, turn] for a component: next to at least one placed
 * component, and every shared side matches. Uses the side it shows now. Every
 * turn is tried unless the rules allow fewer: `{ turns: [0, 2] }` keeps cards
 * upright or upside down.
 */
export function placements(src: Source, b: Map<string, Placed>, comp: string, opts: { turns?: number[] } = {}): number[][] {
  const shape = shapeOf(defOf(src, comp));
  const edges = edgesOf(src, comp);
  const sides = sidesOf(shape);
  const empty = new Set<string>();
  for (const t of b.values())
    for (const [dx, dy] of sides) {
      const k = key(t.x + dx, t.y + dy);
      if (!b.has(k)) empty.add(k);
    }
  const out: number[][] = [];
  const cells = [...empty].map((k) => k.split(',').map(Number)).sort((a, c) => a[1] - c[1] || a[0] - c[0]);
  for (const [x, y] of cells)
    for (const r of opts.turns ?? turnsOnGrid(shape)) {
      const mine = portKinds(edges, shape, r);
      let ok = true;
      for (let side = 0; side < sides.length && ok; side++) {
        const n = b.get(key(x + sides[side][0], y + sides[side][1]));
        if (!n) continue;
        const theirs = portKinds(n.edges, n.shape, n.r);
        for (let i = 0; i < 3 && ok; i++) {
          const p = side * 3 + i;
          if (mine[p] !== theirs[facingPort(p, shape)]) ok = false;
        }
      }
      if (ok) out.push([x, y, r]);
    }
  return out;
}

/** An edge on a placed component: "x,y#index". */
export const fkey = (t: Placed, f: number) => `${t.x},${t.y}#${f}`;

export interface Region {
  kind: string;
  /** Feature keys in this region. */
  parts: string[];
  /** Distinct components the region covers. */
  tiles: Placed[];
  /** Points on the region's edge with nothing placed beyond them. */
  open: number;
  /** Sum of each part's props. */
  props: Record<string, number>;
}

/** Connected regions of edge features over the whole board (inner features stay alone). */
export function regions(b: Map<string, Placed>): Map<string, Region> {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(k, r);
    return r;
  };
  const union = (a: string, c: string) => parent.set(find(a), find(c));
  for (const t of b.values()) t.edges.forEach((_, i) => parent.set(fkey(t, i), fkey(t, i)));
  const openBy = new Map<string, number>();
  for (const t of b.values()) {
    const sides = sidesOf(t.shape);
    t.edges.forEach((f, i) => {
      for (const local of f.ports) {
        const p = rotatePort(local, t.r, t.shape);
        const side = Math.floor(p / 3);
        const n = b.get(key(t.x + sides[side][0], t.y + sides[side][1]));
        if (!n) {
          openBy.set(fkey(t, i), (openBy.get(fkey(t, i)) ?? 0) + 1);
          continue;
        }
        const j = featureAt(n, facingPort(p, t.shape));
        if (j >= 0) union(fkey(t, i), fkey(n, j));
      }
    });
  }
  const out = new Map<string, Region>();
  for (const t of b.values()) {
    t.edges.forEach((f, i) => {
      const k = fkey(t, i);
      const root = find(k);
      let reg = out.get(root);
      if (!reg) {
        reg = { kind: f.kind, parts: [], tiles: [], open: 0, props: {} };
        out.set(root, reg);
      }
      reg.parts.push(k);
      if (!reg.tiles.some((x) => x.id === t.id)) reg.tiles.push(t);
      reg.open += openBy.get(k) ?? 0;
      for (const [pk, pv] of Object.entries(f.props ?? {})) reg.props[pk] = (reg.props[pk] ?? 0) + pv;
    });
  }
  return out;
}

/** The region holding a feature key. */
export function regionOf(rs: Map<string, Region>, k: string): Region | undefined {
  for (const r of rs.values()) if (r.parts.includes(k)) return r;
  return undefined;
}

/** Placed components in the cells all round one (8 on a square grid, 6 on hexes). */
export function surrounding(b: Map<string, Placed>, t: Placed): number {
  if (sideCount(t.shape) === 6) return HEX_SIDES.filter(([dx, dy]) => b.has(key(t.x + dx, t.y + dy))).length;
  let n = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && b.has(key(t.x + dx, t.y + dy))) n++;
  return n;
}
