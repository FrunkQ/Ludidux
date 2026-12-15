// Primitive operations: the only way state changes. Every call goes through
// `effect`, the single effect point, which consults the ruling hook, applies
// the change and logs one event with its visibility.

import { hashOf, keyedInt, keyedPermutation, parseDice, rollDice, type Json } from '@ludidux/graph';
import { canSee, seatsSeeing } from './knowledge.js';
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

function markIrreversible(s: GameState): void {
  s.lastIrreversible = s.log.length - 1;
  s.irreversibleAtV = s.v;
}

function allowed(rt: Runtime, op: string, data: Record<string, unknown>): boolean {
  return !rt.options.ruling || rt.options.ruling({ op, data }) === 'accept';
}

export function moveComponent(rt: Runtime, s: GameState, comp: CompId, to: ZoneId, at: 'top' | 'bottom', cause: Cause, pos?: number[]): void {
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
  else toZone.items.unshift(comp);
  s.where[comp] = to;
  if (pos) s.pos[comp] = [...pos];
  else delete s.pos[comp];
  c.known = [];
  const after = seatsSeeing(s, comp);
  const tableAfter = canSee(s, 'table', comp);
  const everyone = tableBefore || tableAfter;
  const vis: LogEvent['vis'] = everyone ? 'all' : [...new Set([...before, ...after])].sort();
  const data: Record<string, Json> = { comp, slot: c.slot, from, to, at };
  if (pos) data.pos = [...pos];
  log(s, 'move', data, vis, cause, ['from', 'to', 'at', 'pos']);
  if (after.some((x) => !before.includes(x)) || (tableAfter && !tableBefore)) markIrreversible(s);
}

export function shuffleZone(rt: Runtime, s: GameState, zone: ZoneId, cause: Cause): void {
  const z = s.zones[zone];
  if (!z) throw new EngineError(`shuffle: no zone "${zone}"`, cause.block);
  if (!allowed(rt, 'shuffle', { zone })) return;
  if (rt.options.draws === 'content') {
    // Depends only on the slots being shuffled, so any encoding of the game deals alike.
    const sorted = [...z.items].sort((a, b) => (s.components[a].slot < s.components[b].slot ? -1 : s.components[a].slot > s.components[b].slot ? 1 : 0));
    const stream = `content.${hashOf(sorted.map((id) => s.components[id].slot)).slice(0, 16)}`;
    const n = s.draws[stream] ?? 0;
    s.draws[stream] = n + 1;
    const perm = keyedPermutation(s.seed, stream, n, sorted.length);
    z.items = perm.map((i) => sorted[i]);
  } else {
    const stream = `shuffle.${zone}`;
    const n = s.draws[stream] ?? 0;
    s.draws[stream] = n + 1;
    const perm = keyedPermutation(s.seed, stream, n, z.items.length);
    z.items = perm.map((i) => z.items[i]);
  }
  for (const id of z.items) s.components[id].known = [];
  log(s, 'shuffle', { zone, size: z.items.length }, 'all', cause);
  markIrreversible(s);
}

export function reveal(rt: Runtime, s: GameState, comp: CompId, cause: Cause): void {
  const c = s.components[comp];
  if (!allowed(rt, 'reveal', { comp })) return;
  if (c.known !== 'all' && !canSee(s, 'table', comp)) markIrreversible(s);
  c.known = 'all';
  log(s, 'reveal', { comp, slot: c.slot, zone: s.where[comp] }, 'all', cause);
}

export function peek(rt: Runtime, s: GameState, comp: CompId, seats: SeatId[], cause: Cause): void {
  const c = s.components[comp];
  if (!allowed(rt, 'peek', { comp, seats })) return;
  if (c.known === 'all') return;
  const before = seatsSeeing(s, comp);
  const added = seats.filter((x) => !before.includes(x));
  c.known = [...new Set([...c.known, ...seats])].sort();
  const vis = [...new Set([...before, ...seats])].sort();
  log(s, 'peek', { comp, slot: c.slot, zone: s.where[comp], seats }, vis, cause, ['zone', 'seats']);
  if (added.length) markIrreversible(s);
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
