// Mechanism module: square tile laying with connected features (roads, walls,
// fields, rivers...). A tile lists its features; each edge feature owns some of
// the tile's 12 ports. Ports run clockwise from the north-west corner: north
// side 0 1 2, east 3 4 5, south 6 7 8, west 9 10 11; the middle port of a side
// is its centre (a road or river crossing), the outer two are its halves (field
// edges). A whole side of one kind (a wall) owns all three ports.
//
// Tiles sit in a grid zone with position [x, y, r]: y grows southwards, r is
// quarter turns clockwise. Two tiles fit when every port on the shared side
// meets a port of the same feature kind. This module gives the geometry and the
// feature graph; scoring stays in the pack (as script blocks), because it is
// game specific.

import type { GameState } from '@ludidux/core';

export interface FeatureDef {
  kind: string;
  /** Ports this feature touches (empty for an inner feature such as a cloister). */
  ports: number[];
  /** Integer attributes, e.g. { shield: 1 }. */
  props?: Record<string, number>;
  /** For fields: indices of the features on this tile they border (e.g. walls). */
  borders?: number[];
}

export interface TileDef {
  features: FeatureDef[];
}

export type TileSet = Record<string, TileDef>;

export interface Placed {
  id: string;
  slot: string;
  x: number;
  y: number;
  r: number;
}

/** Side offsets: north, east, south, west. */
export const SIDES: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** Where a tile-local port ends up after r quarter turns. */
export const rotatePort = (port: number, r: number) => (port + 3 * r) % 12;
/** The tile-local port that ends up at a board port after r quarter turns. */
export const unrotatePort = (port: number, r: number) => (port + 12 - ((3 * r) % 12)) % 12;
/** The port of the neighbouring tile that meets a board port. */
export const facingPort = (port: number) => {
  const side = Math.floor(port / 3), i = port % 3;
  return ((side + 2) % 4) * 3 + (2 - i);
};

/** Index of the feature that owns a board port on a placed tile, or -1. */
export function featureAt(tiles: TileSet, t: Placed, boardPort: number): number {
  const local = unrotatePort(boardPort, t.r);
  return tiles[t.slot].features.findIndex((f) => f.ports.includes(local));
}

export const key = (x: number, y: number) => `${x},${y}`;

/** The tiles on a grid zone, by "x,y". */
export function board(s: Readonly<GameState>, zone: string): Map<string, Placed> {
  const out = new Map<string, Placed>();
  for (const id of s.zones[zone]?.items ?? []) {
    const p = s.pos[id];
    if (!p) continue;
    out.set(key(p[0], p[1]), { id, slot: s.components[id].slot, x: p[0], y: p[1], r: p[2] ?? 0 });
  }
  return out;
}

/** Kind of feature at each board port of a tile placed with rotation r. */
function portKinds(tiles: TileSet, slot: string, r: number): string[] {
  const kinds: string[] = new Array(12).fill('');
  for (const f of tiles[slot].features) for (const p of f.ports) kinds[rotatePort(p, r)] = f.kind;
  return kinds;
}

/** Every legal [x, y, r] for a tile: next to at least one tile, and every shared side matches. */
export function placements(tiles: TileSet, b: Map<string, Placed>, slot: string): number[][] {
  const empty = new Set<string>();
  for (const t of b.values())
    for (const [dx, dy] of SIDES) {
      const k = key(t.x + dx, t.y + dy);
      if (!b.has(k)) empty.add(k);
    }
  const out: number[][] = [];
  const cells = [...empty].map((k) => k.split(',').map(Number)).sort((a, c) => a[1] - c[1] || a[0] - c[0]);
  for (const [x, y] of cells)
    for (let r = 0; r < 4; r++) {
      const mine = portKinds(tiles, slot, r);
      let ok = true;
      for (let side = 0; side < 4 && ok; side++) {
        const n = b.get(key(x + SIDES[side][0], y + SIDES[side][1]));
        if (!n) continue;
        const theirs = portKinds(tiles, n.slot, n.r);
        for (let i = 0; i < 3 && ok; i++) {
          const p = side * 3 + i;
          if (mine[p] !== theirs[facingPort(p)]) ok = false;
        }
      }
      if (ok) out.push([x, y, r]);
    }
  return out;
}

/** A feature on a placed tile: "x,y#index". */
export const fkey = (t: Placed, f: number) => `${t.x},${t.y}#${f}`;

export interface Region {
  kind: string;
  /** Feature keys in this region. */
  parts: string[];
  /** Distinct tiles the region covers. */
  tiles: Placed[];
  /** Ports on the region's edge with no tile beyond them. */
  open: number;
  /** Sum of each part's props. */
  props: Record<string, number>;
}

/** Connected regions of edge features over the whole board (inner features stay alone). */
export function regions(tiles: TileSet, b: Map<string, Placed>): Map<string, Region> {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(k, r);
    return r;
  };
  const union = (a: string, c: string) => parent.set(find(a), find(c));
  for (const t of b.values()) tiles[t.slot].features.forEach((_, i) => parent.set(fkey(t, i), fkey(t, i)));
  let openBy = new Map<string, number>();
  for (const t of b.values()) {
    tiles[t.slot].features.forEach((f, i) => {
      for (const local of f.ports) {
        const p = rotatePort(local, t.r);
        const side = Math.floor(p / 3);
        const n = b.get(key(t.x + SIDES[side][0], t.y + SIDES[side][1]));
        if (!n) {
          openBy.set(fkey(t, i), (openBy.get(fkey(t, i)) ?? 0) + 1);
          continue;
        }
        const j = featureAt(tiles, n, facingPort(p));
        if (j >= 0) union(fkey(t, i), fkey(n, j));
      }
    });
  }
  const out = new Map<string, Region>();
  for (const t of b.values()) {
    tiles[t.slot].features.forEach((f, i) => {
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
  openBy = new Map();
  return out;
}

/** The region holding a feature key. */
export function regionOf(rs: Map<string, Region>, k: string): Region | undefined {
  for (const r of rs.values()) if (r.parts.includes(k)) return r;
  return undefined;
}

/** Tiles in the 8 cells around a tile. */
export function surrounding(b: Map<string, Placed>, t: Placed): number {
  let n = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && b.has(key(t.x + dx, t.y + dy))) n++;
  return n;
}
