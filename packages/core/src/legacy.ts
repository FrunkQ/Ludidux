// Legacy: the permanent log a legacy game keeps between games. It is a helper,
// not a mode: a legacy game is an ordinary pack whose rules record entries
// (a card destroyed, a sealed box opened, a sticker, a campaign counter).
//
// - Live: the `legacy` block applies the change at once and logs it (op
//   'legacy'), so it holds for the rest of this game.
// - Kept: at the end of a game the entries are read back from its log into the
//   campaign file (campaign.ts), a place of its own outside any one game.
// - Overlay: the next game starts with every entry replayed over the pack
//   before its flow runs, so every other helper (decks, boards, tiles, markets)
//   just sees components where they now start, with their changed props.
//
// Nothing is ever deleted: destroyed, retired and unopened components sit in
// zones, so component ids stay stable and conservation still holds.

import type { Json } from '@ludidux/graph';
import { key } from './evaluate.js';
import * as ops from './ops.js';
import { sideProps } from './component.js';
import { EngineError, type Runtime } from './runtime.js';
import type { CompId, Expr, GameState, LegacyEntry, LogEvent, SeatId, Stmt, ZoneId } from './types.js';

type LegacyBlock = Extract<Stmt, { k: 'legacy' }>;

/** Entry kinds that say where a component starts from now on. */
export const LEGACY_MOVES = ['destroy', 'retire', 'unlock', 'move'] as const;
const isMove = (op: string): op is (typeof LEGACY_MOVES)[number] => (LEGACY_MOVES as readonly string[]).includes(op);

function comps(v: Json): CompId[] {
  if (v === null || v === undefined) return [];
  return (Array.isArray(v) ? v : [v]) as CompId[];
}

/** Run a legacy block in play: apply the change now and log it for the permanent log. */
export function runLegacy(rt: Runtime, s: GameState, n: LegacyBlock, ev: (e: Expr) => Json, c: ops.Cause): void {
  if (isMove(n.op)) {
    if (!n.comps || !n.to) throw new EngineError(`legacy ${n.op}: needs components and a zone to go to`, c.block);
    const to = ev(n.to) as ZoneId;
    for (const comp of comps(ev(n.comps))) {
      const before = s.log.length;
      ops.moveComponent(rt, s, comp, to, 'top', c);
      if (s.log.length === before) continue; // the ruling skipped it
      // The entry is seen by whoever saw the move; the rest learn only that something went there.
      const moved = s.log[s.log.length - 1];
      ops.logLegacy(s, { op: n.op, comp, slot: s.components[comp].slot, to, where: moved.data.to }, moved.vis, c, ['op', 'where']);
    }
    return;
  }
  if (n.op === 'edit') {
    if (!n.comps || !n.name || (!n.value && !n.by)) throw new EngineError('legacy edit: needs components, a prop name and a value (or by)', c.block);
    const name = n.name;
    const by = n.by ? (ev(n.by) as number) : null;
    const fixed = n.value ? (ev(n.value) as number | string | null) : null;
    for (const comp of comps(ev(n.comps))) {
      const cur = s.components[comp]?.props[name];
      let value = fixed;
      if (by !== null) {
        if (cur !== undefined && typeof cur !== 'number') throw new EngineError(`legacy edit: ${name} on ${comp} is not a number, so it cannot go up by ${by}`, c.block);
        value = (cur ?? 0) + by;
      }
      if (value !== null && typeof value !== 'number' && typeof value !== 'string') throw new EngineError(`legacy edit: ${name} must be a number, a short code or null`, c.block);
      if (!ops.editComponent(rt, s, comp, name, value, c)) continue;
      ops.logLegacy(s, { op: 'edit', comp, slot: s.components[comp].slot, name, value, where: ops.zoneLabel(s, s.where[comp]) }, ops.faceVis(s, comp), c, ['op', 'where']);
    }
    return;
  }
  const seat = n.seat ? (ev(n.seat) as SeatId) : null;
  if (n.op === 'set') {
    if (!n.value || (!n.counter === !n.var)) throw new EngineError('legacy set: needs one counter or var, and a value', c.block);
    const value = ev(n.value);
    let vis: LogEvent['vis'] = 'all';
    if (n.counter) ops.setCounter(rt, s, key(n.counter, seat), value as number, c);
    else {
      const owner = seat && rt.varDefs.get(n.var!)?.visibility === 'owner' ? seat : null;
      ops.setVar(rt, s, key(n.var!, seat), value, owner, c);
      if (owner) vis = [owner];
    }
    const data: Record<string, Json> = { op: 'set', value };
    if (n.counter) data.counter = n.counter;
    else data.var = n.var!;
    if (seat) data.seat = seat;
    ops.logLegacy(s, data, vis, c, ['op', 'counter', 'var', 'seat']);
    return;
  }
  if (n.op === 'add') {
    if (!n.counter || !n.by) throw new EngineError('legacy add: needs a counter and by', c.block);
    const by = ev(n.by) as number;
    const k = key(n.counter, seat);
    ops.setCounter(rt, s, k, (s.counters[k] ?? 0) + by, c);
    const data: Record<string, Json> = { op: 'add', counter: n.counter, by };
    if (seat) data.seat = seat;
    ops.logLegacy(s, data, 'all', c, ['op', 'counter', 'seat', 'by']);
    return;
  }
  throw new EngineError(`legacy: unknown entry kind "${(n as { op: string }).op}"`, c.block);
}

/**
 * Lay the permanent log over a new game, before its flow runs: components
 * start where the entries put them, with their saved edits; counters and vars
 * start at their campaign values. Nothing is logged: this is how the game
 * starts, not something that happens in it. Entries for a seat that is not
 * at this table (a per-seat counter of seat 4 in a three-seat game) are
 * skipped; anything else that does not fit this pack is an error.
 */
export function applyLegacyStart(rt: Runtime, s: GameState, entries: readonly LegacyEntry[]): void {
  entries.forEach((e, i) => {
    const where = `legacy start entry ${i + 1} (${e.op})`;
    const comp = (id: CompId) => {
      const c = s.components[id];
      if (!c) throw new EngineError(`${where}: no component "${id}" in this pack`);
      return c;
    };
    switch (e.op) {
      case 'destroy':
      case 'retire':
      case 'unlock':
      case 'move': {
        comp(e.comp);
        if (!s.zones[e.to]) throw new EngineError(`${where}: no zone "${e.to}" in this game`);
        const from = s.zones[s.where[e.comp]];
        from.items.splice(from.items.lastIndexOf(e.comp), 1);
        s.zones[e.to].items.push(e.comp);
        s.where[e.comp] = e.to;
        delete s.pos[e.comp];
        return;
      }
      case 'edit': {
        const c = comp(e.comp);
        const edits = { ...(c.edits ?? {}) };
        if (e.value === null) delete edits[e.name];
        else edits[e.name] = e.value;
        if (Object.keys(edits).length) c.edits = edits;
        else delete c.edits;
        c.props = sideProps(rt.compDefs.get(c.slot)!, c.side, c.edits);
        return;
      }
      case 'set':
        if (e.seat && !s.seats.includes(e.seat)) return;
        if (e.counter) {
          if (!rt.counterDefs.has(e.counter)) throw new EngineError(`${where}: no counter "${e.counter}" in this pack`);
          if (!Number.isSafeInteger(e.value)) throw new EngineError(`${where}: counter ${e.counter} must be a whole number`);
          s.counters[key(e.counter, e.seat)] = e.value as number;
        } else if (e.var) {
          if (!rt.varDefs.has(e.var)) throw new EngineError(`${where}: no var "${e.var}" in this pack`);
          s.vars[key(e.var, e.seat)] = structuredClone(e.value);
        } else throw new EngineError(`${where}: names no counter or var`);
        return;
      case 'add': {
        if (e.seat && !s.seats.includes(e.seat)) return;
        if (!rt.counterDefs.has(e.counter)) throw new EngineError(`${where}: no counter "${e.counter}" in this pack`);
        const k = key(e.counter, e.seat);
        s.counters[k] = (s.counters[k] ?? 0) + e.by;
        return;
      }
      default:
        throw new EngineError(`${where}: unknown entry kind`);
    }
  });
}

/** A legacy entry read back from a game's log, with who saw it. */
export type RecordedEntry = LegacyEntry & { vis: LogEvent['vis'] };

/** The legacy entries a game recorded, in order (host side: read from the full log). */
export function recordedEntries(s: GameState): RecordedEntry[] {
  const out: RecordedEntry[] = [];
  for (const ev of s.log) {
    if (ev.op !== 'legacy') continue;
    const d = ev.data as Record<string, Json>;
    const base = ev.rule ? { rule: ev.rule } : {};
    const vis = ev.vis;
    const op = d.op as string;
    if (isMove(op)) out.push({ op, comp: d.comp as string, to: d.to as string, ...base, vis });
    else if (op === 'edit') out.push({ op, comp: d.comp as string, name: d.name as string, value: d.value as number | string | null, ...base, vis });
    else if (op === 'set') {
      const e: RecordedEntry = { op, value: d.value, ...base, vis };
      if (typeof d.counter === 'string') e.counter = d.counter;
      if (typeof d.var === 'string') e.var = d.var;
      if (typeof d.seat === 'string') e.seat = d.seat;
      out.push(e);
    } else if (op === 'add') {
      const e: RecordedEntry = { op, counter: d.counter as string, by: d.by as number, ...base, vis };
      if (typeof d.seat === 'string') e.seat = d.seat;
      out.push(e);
    }
  }
  return out;
}

/** True when a pack's rules record legacy entries anywhere (flow, card effects, triggers). */
export function usesLegacy(rt: Runtime): boolean {
  for (const b of rt.index.values()) if ((b as { k?: string }).k === 'legacy') return true;
  return false;
}
