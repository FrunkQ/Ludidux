// Per-seat views. The host builds each viewer's view from declared visibility,
// so a device never receives what its player may not see.

import { hashOf, type Json } from '@ludidux/graph';
import { canSee } from './knowledge.js';
import { hiddenInOrder, hostOfZone, remapId } from './sealed.js';
import type { LookDef } from './look.js';
import type { Runtime } from './runtime.js';
import { TABLE, type GameResult, type GameState, type LogEvent, type Prompt, type SeatId, type SeatStatus, type Viewer } from './types.js';

export interface CompView {
  id: string;
  slot: string;
  type: string;
  props: Record<string, number | string>;
  faceUp?: true;
  /** Position on a grid-like zone. */
  at?: number[];
  /** Outline, when not a plain card. */
  shape?: string;
  /** The standard part to draw it as, when there is no picture. */
  look?: LookDef;
  /** The face showing when not the first (1 = its back). */
  side?: number;
  /** Turns from upright, in steps of its shape. */
  turn?: number;
  /** Tokens on it, by kind. */
  marks?: Record<string, number>;
  /** Saved legacy changes to its props (stickers), already included in props. */
  edits?: Record<string, number | string>;
}
/** A component the viewer cannot see: only its type and how it lies, never its id or attributes. */
export interface HiddenView {
  hidden: true;
  type: string;
  turn?: number;
  marks?: Record<string, number>;
}
export interface ZoneView {
  name: string;
  shape: string;
  owner: SeatId | null;
  /** Seats sharing the zone, for a zone shared by a set of seats. */
  owners?: SeatId[];
  count: number;
  /** The rules fix this zone's order, so its owner may not rearrange it on screen. */
  fixedOrder?: true;
  /** Omitted when the viewer may only see the count. */
  items?: (CompView | HiddenView)[];
}
export interface EventView {
  i: number;
  op: string;
  data: Record<string, Json>;
  redacted?: true;
}
export interface SeatView {
  pack: string;
  v: number;
  viewer: Viewer;
  seats: SeatId[];
  status: Record<SeatId, SeatStatus>;
  zones: Record<string, ZoneView>;
  counters: Record<string, number>;
  vars: Record<string, Json>;
  /** Seats the game is waiting on (public). */
  waiting: SeatId[];
  /** Open prompts for this viewer only, with their legal options. */
  prompts: Prompt[];
  log: EventView[];
  result: GameResult | null;
}

export function viewEvent(e: LogEvent, viewer: Viewer): EventView {
  if (e.vis === 'all' || (viewer !== TABLE && e.vis.includes(viewer))) return { i: e.i, op: e.op, data: e.data };
  const data: Record<string, Json> = {};
  for (const k of e.pub ?? []) if (k in e.data) data[k] = e.data[k];
  return { i: e.i, op: e.op, data, redacted: true };
}

export function view(rt: Runtime, s: GameState, viewer: Viewer, opts: { logFrom?: number } = {}): SeatView {
  const zones: Record<string, ZoneView> = {};
  // A zone belonging to a component the viewer cannot see is named after the
  // place that component is in, never after its id (x1, x2... as in a sealed copy).
  let opaque: Map<string, string> | null = null;
  const zoneKey = (zid: string) => {
    const host = hostOfZone(s, zid);
    if (host === null || canSee(s, viewer, host)) return zid;
    opaque ??= hiddenInOrder(s, viewer);
    return remapId(zid, opaque);
  };
  for (const z of Object.values(s.zones)) {
    const zv: ZoneView = { name: z.name, shape: z.shape, owner: z.owner, count: z.items.length };
    if (z.owners) zv.owners = [...z.owners];
    const owns = viewer === z.owner || (viewer !== TABLE && (z.owners?.includes(viewer) ?? false));
    if (rt.zoneDefs.get(z.name)?.fixedOrder) zv.fixedOrder = true;
    // countOnly zones: other viewers get the size only (unless they know some item in it).
    const sizeOnly = z.visibility === 'countOnly' && !owns && !z.items.some((id) => canSee(s, viewer, id));
    if (!sizeOnly) {
      zv.items = z.items.map((id) => {
        const c = s.components[id];
        if (!canSee(s, viewer, id)) {
          const hv: HiddenView = { hidden: true, type: c.type };
          if (c.turn) hv.turn = c.turn;
          if (c.marks) hv.marks = { ...c.marks };
          return hv;
        }
        const cv: CompView = { id, slot: c.slot, type: c.type, props: c.props };
        if (c.known === 'all') cv.faceUp = true;
        if (s.pos[id]) cv.at = [...s.pos[id]];
        const def = rt.compDefs.get(c.slot);
        if (def?.shape && def.shape !== 'card') cv.shape = def.shape;
        if (def?.look) cv.look = def.look;
        if (c.side) cv.side = c.side;
        if (c.turn) cv.turn = c.turn;
        if (c.marks) cv.marks = { ...c.marks };
        if (c.edits) cv.edits = { ...c.edits };
        return cv;
      });
    }
    zones[zoneKey(z.id)] = zv;
  }
  const vars: Record<string, Json> = {};
  for (const [k, v] of Object.entries(s.vars)) {
    const [name, seat] = k.split('@');
    const def = rt.varDefs.get(name);
    if (def?.visibility === 'owner' && seat && seat !== viewer) continue;
    vars[k] = v;
  }
  return {
    pack: s.pack,
    v: s.v,
    viewer,
    seats: [...s.seats],
    status: { ...s.status },
    zones,
    counters: { ...s.counters },
    vars,
    waiting: [...new Set(s.prompts.map((p) => p.seat))],
    prompts: viewer === TABLE ? [] : s.prompts.filter((p) => p.seat === viewer),
    log: s.log.slice(opts.logFrom ?? 0).map((e) => viewEvent(e, viewer)),
    result: s.result,
  };
}

/** Hash of a view, so a device can detect it has drifted from the host. */
export function viewHash(v: SeatView): string {
  return hashOf(v);
}
