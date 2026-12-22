// Primitive operations: the only way state changes. Every call goes through
// `effect`, the single effect point, which consults the ruling hook, applies
// the change and logs one event with its visibility.

import { hashOf, keyedInt, keyedPermutation, parseDice, rollDice, type Json } from '@ludidux/graph';
import { canSee, seatsSeeing } from './knowledge.js';
import { faceCount, shapeOf, sideProps, turnSteps } from './component.js';
import { EngineError, type Runtime } from './runtime.js';
import type { CompId, GameState, LogEvent, SeatId, SeatStatus, ZoneId } from './types.js';

export interface Cause {
  block?: string;
  rule?: string;
}

function log(s: GameState, op: string, data: Record<string, Json>, vis: LogEvent['vis'], cause: Cause, pub?: string[]): LogEvent {
  const e: LogEvent = { i: s.log.length, op, data, vis };
  if (pub) e.pub = pub;
  if (cause.block) e.block = cause.block;
  if (cause.rule) e.rule = cause.rule;
  s.log.push(e);
  return e;
}

/**
 * A zone as the log names it: a zone belonging to a component that not
 * everyone can see is named without that component ("under@?"), so the log
 * never carries a hidden id.
 */
function zoneLabel(s: GameState, zid: ZoneId): string {
  const at = zid.lastIndexOf('@');
  if (at < 0) return zid;
  const host = zid.slice(at + 1);
  if (!(host in s.components) || canSee(s, 'table', host)) return zid;
  return `${zid.slice(0, at)}@?`;
}

function markIrreversible(s: GameState): void {
  s.lastIrreversible = s.log.length - 1;
  s.irreversibleAtV = s.v;
}

function allowed(rt: Runtime, op: string, data: Record<string, unknown>): boolean {
  return !rt.options.ruling || rt.options.ruling({ op, data }) === 'accept';
}

/**
 * Move a component: on top, at the bottom, or at a depth counted from the top
 * (0 = on top; past the bottom = at the bottom).
 */
export function moveComponent(rt: Runtime, s: GameState, comp: CompId, to: ZoneId, at: 'top' | 'bottom' | number, cause: Cause, pos?: number[]): void {
  const c = s.components[comp];
  if (!c) throw new EngineError(`move: no component "${comp}"`, cause.block);
  const toZone = s.zones[to];
  if (!toZone) throw new EngineError(`move: no zone "${to}"`, cause.block);
  const from = s.where[comp];
  if (!allowed(rt, 'move', { comp, from, to })) return;
  const before = seatsSeeing(s, comp);
  const tableBefore = canSee(s, 'table', comp);
  const fromZone = s.zones[from];
  const idx = fromZone.items.lastIndexOf(comp);
  fromZone.items.splice(idx, 1);
  if (at === 'top') toZone.items.push(comp);
  else if (at === 'bottom') toZone.items.unshift(comp);
  else {
    if (!Number.isSafeInteger(at) || at < 0) throw new EngineError(`move: depth ${at} is not a whole number from 0`, cause.block);
    toZone.items.splice(Math.max(0, toZone.items.length - at), 0, comp);
  }
  s.where[comp] = to;
  if (pos) s.pos[comp] = [...pos];
  else delete s.pos[comp];
  // Moving to another zone, a component is straightened and its tokens come
  // off (a used card is discarded upright; damage goes when a unit dies),
  // unless the zone it enters keeps them. It keeps the side it shows, and
  // whatever sits in its own zones stays with it.
  if (from !== to) {
    const keep = rt.zoneDefs.get(toZone.name)?.keep ?? [];
    if (!keep.includes('turn')) delete c.turn;
    if (!keep.includes('marks')) delete c.marks;
    if (c.side && !keep.includes('side')) {
      const def = rt.compDefs.get(c.slot)!;
      if (def.resetsFace) {
        delete c.side;
        c.props = sideProps(def, 0, c.edits);
      }
    }
  }
  c.known = [];
  const after = seatsSeeing(s, comp);
  const tableAfter = canSee(s, 'table', comp);
  const everyone = tableBefore || tableAfter;
  const vis: LogEvent['vis'] = everyone ? 'all' : [...new Set([...before, ...after])].sort();
  const data: Record<string, Json> = { comp, slot: c.slot, from: zoneLabel(s, from), to: zoneLabel(s, to), at };
  if (pos) data.pos = [...pos];
  log(s, 'move', data, vis, cause, ['from', 'to', 'at', 'pos']);
  if (after.some((x) => !before.includes(x)) || (tableAfter && !tableBefore)) markIrreversible(s);
}

/**
 * Shuffle a zone, or part of it: `part.n` items starting `part.skip` items
 * down from the top (a stacked deck's pile, the top five, the bottom half).
 */
export function shuffleZone(rt: Runtime, s: GameState, zone: ZoneId, cause: Cause, part?: { skip: number; n: number }): void {
  const z = s.zones[zone];
  if (!z) throw new EngineError(`shuffle: no zone "${zone}"`, cause.block);
  if (!allowed(rt, 'shuffle', { zone })) return;
  const L = z.items.length;
  let lo = 0, hi = L;
  if (part) {
    if (!Number.isSafeInteger(part.skip) || !Number.isSafeInteger(part.n)) throw new EngineError('shuffle: part sizes must be whole numbers', cause.block);
    hi = Math.max(0, Math.min(L, L - part.skip));
    lo = Math.max(0, hi - Math.max(0, part.n));
  }
  const slice = z.items.slice(lo, hi);
  let shuffled: string[];
  if (rt.options.draws === 'content') {
    // Depends only on the slots being shuffled, so any encoding of the game deals alike.
    const sorted = [...slice].sort((a, b) => (s.components[a].slot < s.components[b].slot ? -1 : s.components[a].slot > s.components[b].slot ? 1 : 0));
    const stream = `content.${hashOf(sorted.map((id) => s.components[id].slot)).slice(0, 16)}`;
    const n = s.draws[stream] ?? 0;
    s.draws[stream] = n + 1;
    const perm = keyedPermutation(s.seed, stream, n, sorted.length);
    shuffled = perm.map((i) => sorted[i]);
  } else {
    const stream = `shuffle.${zone}`;
    const n = s.draws[stream] ?? 0;
    s.draws[stream] = n + 1;
    const perm = keyedPermutation(s.seed, stream, n, slice.length);
    shuffled = perm.map((i) => slice[i]);
  }
  z.items = [...z.items.slice(0, lo), ...shuffled, ...z.items.slice(hi)];
  for (const id of shuffled) s.components[id].known = [];
  const data: Record<string, Json> = { zone: zoneLabel(s, zone), size: shuffled.length };
  if (part) data.from = L - hi;
  log(s, 'shuffle', data, 'all', cause);
  markIrreversible(s);
}

/** A random depth from lo to hi inclusive (counted from the top), drawn from a keyed stream for the zone. */
export function randomDepth(rt: Runtime, s: GameState, zone: ZoneId, lo: number, hi: number, cause: Cause): number {
  if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi)) throw new EngineError('move: random depths must be whole numbers', cause.block);
  const a = Math.max(0, lo), b = Math.max(a, hi);
  const stream = rt.options.draws === 'content' ? `content.depth.${b - a + 1}` : `depth.${zone}`;
  const k = s.draws[stream] ?? 0;
  s.draws[stream] = k + 1;
  return a + keyedInt(s.seed, stream, k, b - a + 1);
}

export function reveal(rt: Runtime, s: GameState, comp: CompId, cause: Cause): void {
  const c = s.components[comp];
  if (!allowed(rt, 'reveal', { comp })) return;
  if (c.known !== 'all' && !canSee(s, 'table', comp)) markIrreversible(s);
  c.known = 'all';
  log(s, 'reveal', { comp, slot: c.slot, zone: zoneLabel(s, s.where[comp]) }, 'all', cause);
}

export function peek(rt: Runtime, s: GameState, comp: CompId, seats: SeatId[], cause: Cause): void {
  const c = s.components[comp];
  if (!allowed(rt, 'peek', { comp, seats })) return;
  if (c.known === 'all') return;
  const before = seatsSeeing(s, comp);
  const added = seats.filter((x) => !before.includes(x));
  c.known = [...new Set([...c.known, ...seats])].sort();
  const vis = [...new Set([...before, ...seats])].sort();
  log(s, 'peek', { comp, slot: c.slot, zone: zoneLabel(s, s.where[comp]), seats }, vis, cause, ['zone', 'seats']);
  if (added.length) markIrreversible(s);
}

/** Show a component's face: the one given, else a two-sided component's other side. */
export function flip(rt: Runtime, s: GameState, comp: CompId, side: number | null, cause: Cause): void {
  const c = s.components[comp];
  if (!c) throw new EngineError(`flip: no component "${comp}"`, cause.block);
  const def = rt.compDefs.get(c.slot)!;
  const n = faceCount(def);
  if (n < 2) throw new EngineError(`flip: ${c.slot} has one face (give it a back or faces to flip it)`, cause.block);
  if (side === null && n > 2) throw new EngineError(`flip: ${c.slot} has ${n} faces; say which face to show (or roll it)`, cause.block);
  const to = side === null ? (c.side ? 0 : 1) : side;
  if (!Number.isInteger(to) || to < 0 || to >= n) throw new EngineError(`flip: ${c.slot} has faces 0 to ${n - 1}, not ${side}`, cause.block);
  setFace(rt, s, comp, to, 'flip', cause);
}

function setFace(rt: Runtime, s: GameState, comp: CompId, to: number, op: string, cause: Cause): void {
  const c = s.components[comp];
  const def = rt.compDefs.get(c.slot)!;
  if (!allowed(rt, op, { comp, side: to })) return;
  if (to) c.side = to;
  else delete c.side;
  c.props = sideProps(def, to, c.edits);
  const vis = canSee(s, 'table', comp) ? 'all' : seatsSeeing(s, comp);
  log(s, op, { comp, slot: c.slot, zone: zoneLabel(s, s.where[comp]), side: to }, vis, cause, ['zone']);
}

/** Roll a component with faces (a die): it shows a random face, drawn from the keyed stream. */
export function rollFace(rt: Runtime, s: GameState, comp: CompId, cause: Cause): void {
  const c = s.components[comp];
  if (!c) throw new EngineError(`rollFace: no component "${comp}"`, cause.block);
  const n = faceCount(rt.compDefs.get(c.slot));
  if (n < 2) throw new EngineError(`rollFace: ${c.slot} has one face (give it faces to roll it)`, cause.block);
  const stream = rt.options.draws === 'content' ? `content.face.${n}` : `face.${n}`;
  const k = s.draws[stream] ?? 0;
  s.draws[stream] = k + 1;
  setFace(rt, s, comp, keyedInt(s.seed, stream, k, n), 'rollFace', cause);
  markIrreversible(s);
}

/** Turn a component to a turn, counted in steps of its shape and kept between 0 and a full turn. */
export function turnComponent(rt: Runtime, s: GameState, comp: CompId, turn: number, cause: Cause): void {
  const c = s.components[comp];
  if (!c) throw new EngineError(`turn: no component "${comp}"`, cause.block);
  if (!Number.isSafeInteger(turn)) throw new EngineError(`turn: ${turn} is not a whole number`, cause.block);
  const steps = turnSteps(shapeOf(rt.compDefs.get(c.slot)));
  const t = ((turn % steps) + steps) % steps;
  if (!allowed(rt, 'turn', { comp, turn: t })) return;
  if (t) c.turn = t;
  else delete c.turn;
  // How a component lies is visible even when its face is not; which one it is may not be.
  const vis = canSee(s, 'table', comp) ? 'all' : seatsSeeing(s, comp);
  log(s, 'turn', { comp, zone: zoneLabel(s, s.where[comp]), turn: t }, vis, cause, ['zone', 'turn']);
}

/** Put tokens of a kind on a component, or take them off. */
export function mark(rt: Runtime, s: GameState, comp: CompId, name: string, by: number, cause: Cause): void {
  const c = s.components[comp];
  if (!c) throw new EngineError(`mark: no component "${comp}"`, cause.block);
  if (!Number.isSafeInteger(by)) throw new EngineError(`mark ${name}: ${by} is not a whole number`, cause.block);
  const now = (c.marks?.[name] ?? 0) + by;
  if (now < 0) throw new EngineError(`mark ${name}: only ${c.marks?.[name] ?? 0} on ${comp}, cannot take ${-by}`, cause.block);
  if (!allowed(rt, 'mark', { comp, name, by })) return;
  const marks = { ...(c.marks ?? {}) };
  if (now) marks[name] = now;
  else delete marks[name];
  if (Object.keys(marks).length) c.marks = marks;
  else delete c.marks;
  const vis = canSee(s, 'table', comp) ? 'all' : seatsSeeing(s, comp);
  log(s, 'mark', { comp, zone: zoneLabel(s, s.where[comp]), name, to: now }, vis, cause, ['zone', 'name', 'to']);
}

export function setCounter(rt: Runtime, s: GameState, k: string, value: number, cause: Cause): void {
  if (!Number.isSafeInteger(value)) throw new EngineError(`counter ${k}: ${value} is not an integer`, cause.block);
  if (!allowed(rt, 'counter', { key: k, value })) return;
  const old = s.counters[k] ?? 0;
  s.counters[k] = value;
  log(s, 'counter', { key: k, from: old, to: value }, 'all', cause);
}

export function setVar(rt: Runtime, s: GameState, k: string, value: Json, ownerSeat: SeatId | null, cause: Cause): void {
  if (!allowed(rt, 'var', { key: k, value })) return;
  s.vars[k] = value;
  log(s, 'var', { key: k, value }, ownerSeat ? [ownerSeat] : 'all', cause, ['key']);
}

export function setStatus(rt: Runtime, s: GameState, seat: SeatId, status: SeatStatus, cause: Cause): void {
  if (!s.status[seat]) throw new EngineError(`no seat "${seat}"`, cause.block);
  if (!allowed(rt, 'status', { seat, status })) return;
  s.status[seat] = status;
  log(s, 'status', { seat, status }, 'all', cause);
}

export function emitEvent(rt: Runtime, s: GameState, event: string, data: Record<string, Json>, cause: Cause): void {
  log(s, 'event', { event, ...data }, 'all', cause);
}

export function roll(rt: Runtime, s: GameState, dice: string, streamIn: string, cause: Cause): number {
  const stream = rt.options.draws === 'content' ? `content.roll.${dice}` : streamIn;
  const expr = parseDice(dice);
  const { total, rolls } = rollDice(expr, (n) => {
    const c = s.draws[stream] ?? 0;
    s.draws[stream] = c + 1;
    return keyedInt(s.seed, stream, c, n);
  });
  log(s, 'roll', { dice, rolls, total }, 'all', cause);
  markIrreversible(s);
  return total;
}

/** Who may see a component's face: everyone, or the seats that see it. */
export function faceVis(s: GameState, comp: CompId): LogEvent['vis'] {
  return canSee(s, 'table', comp) ? 'all' : seatsSeeing(s, comp);
}

/**
 * Save a change to a component's prop (a sticker, writing on it): laid over
 * the printed props of whatever face shows. null takes the change off.
 * Logged by the legacy block that calls it, not here.
 */
export function editComponent(rt: Runtime, s: GameState, comp: CompId, name: string, value: number | string | null, cause: Cause): boolean {
  const c = s.components[comp];
  if (!c) throw new EngineError(`edit: no component "${comp}"`, cause.block);
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new EngineError(`edit ${name}: ${value} is not a whole number`, cause.block);
  if (!allowed(rt, 'edit', { comp, name, value })) return false;
  const edits = { ...(c.edits ?? {}) };
  if (value === null) delete edits[name];
  else edits[name] = value;
  if (Object.keys(edits).length) c.edits = edits;
  else delete c.edits;
  c.props = sideProps(rt.compDefs.get(c.slot)!, c.side, c.edits);
  return true;
}

/** Log a legacy entry (the permanent log between games reads these back from the game log). */
export function logLegacy(s: GameState, data: Record<string, Json>, vis: LogEvent['vis'], cause: Cause, pub: string[]): void {
  log(s, 'legacy', data, vis, cause, pub);
}

export { zoneLabel };
