// Per-seat views. The host builds each viewer's view from declared visibility,
// so a device never receives what its player may not see.

import { hashOf, type Json } from '@ludidux/graph';
import { canSee } from './knowledge.js';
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
}
/** A component the viewer cannot see: only its type, never its id or attributes. */
export interface HiddenView {
  hidden: true;
  type: string;
}
export interface ZoneView {
  name: string;
  shape: string;
  owner: SeatId | null;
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
  for (const z of Object.values(s.zones)) {
    const zv: ZoneView = { name: z.name, shape: z.shape, owner: z.owner, count: z.items.length };
    if (rt.zoneDefs.get(z.name)?.fixedOrder) zv.fixedOrder = true;
    // countOnly zones: other viewers get the size only (unless they know some item in it).
    const sizeOnly = z.visibility === 'countOnly' && viewer !== z.owner && !z.items.some((id) => canSee(s, viewer, id));
    if (!sizeOnly) {
      zv.items = z.items.map((id) => {
        if (!canSee(s, viewer, id)) return { hidden: true, type: s.components[id].type } as HiddenView;
        const c = s.components[id];
        const cv: CompView = { id, slot: c.slot, type: c.type, props: c.props };
        if (c.known === 'all') cv.faceUp = true;
        if (s.pos[id]) cv.at = [...s.pos[id]];
        return cv;
      });
    }
    zones[z.id] = zv;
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
