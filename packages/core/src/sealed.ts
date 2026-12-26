// Sealed state: the engine state as one seat may hold it, so a phone can run
// the same Core as the table (local hints, previews, checking its view) without
// ever holding what its player may not see.
//
// seal() strips the secret seed, the log, coverage counters, other seats'
// owner-only vars and prompt options, and renames every component the seat
// cannot see to an opaque id (x1, x2, ... in table order) with its slot and
// props removed. Real ids would leak (ids follow catalogue order).
// unseal() refills the opaque components with a random assignment drawn from
// the catalogue that is consistent with what the seat sees, giving a runnable
// GameState: a determinization built on the phone.
//
// Known limit (checked by the referee where it can be): a flow that branches on
// a hidden value and then waits on another seat inside that branch shows the
// branch taken in the stack position. Packs should resolve hidden-dependent
// effects in one step, as both phase 1 packs do; the referee's sealed check
// compares seal() across determinizations to catch id leaks.

import { keyedPermutation, type Json } from '@ludidux/graph';
import { reopenPrompts } from './interpreter.js';
import { canSee } from './knowledge.js';
import { sideProps } from './component.js';
import type { Runtime } from './runtime.js';
import type { CompId, Component, GameState, SeatId, Viewer } from './types.js';

export interface SealedState {
  viewer: SeatId;
  state: GameState;
}

/** A string with its id renamed: a bare id, or the id after "@" in a component's own zone ("under@c12"). */
export function remapId(v: string, map: Map<string, string>): string {
  const m = map.get(v);
  if (m !== undefined) return m;
  const at = v.lastIndexOf('@');
  if (at > 0) {
    const r = map.get(v.slice(at + 1));
    if (r !== undefined) return `${v.slice(0, at + 1)}${r}`;
  }
  return v;
}

/** Replace every string found in `map` throughout a JSON value (component zones follow their component). */
export function remapIds<T>(value: T, map: Map<string, string>): T {
  if (map.size === 0) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return remapId(v, map);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

/** Rename the keys of a per-component record (or of the zones, whose component zones follow their component). */
export function remapKeys<T>(rec: Record<string, T>, map: Map<string, string>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(rec)) out[remapId(k, map)] = structuredClone(v);
  return out;
}

/** The component a zone belongs to ("under@c12" gives "c12"), or null for table and seat zones. */
export function hostOfZone(s: GameState, zid: string): CompId | null {
  const at = zid.lastIndexOf('@');
  if (at < 0) return null;
  const host = zid.slice(at + 1);
  return host in s.components ? host : null;
}

/**
 * Hidden components numbered in table order, using nothing the seat cannot
 * see: table and seat zones by id, then each zone belonging to a component
 * once that component has its public or opaque name, bottom to top.
 */
export function hiddenInOrder(s: GameState, seat: Viewer): Map<CompId, string> {
  const map = new Map<CompId, string>();
  const name = (id: CompId) => (canSee(s, seat, id) ? id : map.get(id));
  const take = (zid: string) => {
    for (const id of s.zones[zid].items) if (!canSee(s, seat, id)) map.set(id, `x${map.size + 1}`);
  };
  // Empty zones name nothing, and a pack with places on every card has hundreds of them.
  let left = Object.keys(s.zones).filter((z) => s.zones[z].items.length > 0).sort().map((z) => ({ z, host: hostOfZone(s, z) }));
  for (;;) {
    // Zones are ordered by the name the seat knows them by.
    const ready: { z: string; key: string }[] = [];
    const later: typeof left = [];
    for (const l of left) {
      const known = l.host === null ? null : name(l.host);
      if (known === undefined) later.push(l);
      else ready.push({ z: l.z, key: known === null ? l.z : `${l.z.slice(0, l.z.lastIndexOf('@'))}@${known}` });
    }
    if (!ready.length) break;
    ready.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const r of ready) take(r.z);
    left = later;
  }
  return map;
}

export function seal(rt: Runtime, s: GameState, seat: SeatId): SealedState {
  const map = hiddenInOrder(s, seat);
  const components: Record<CompId, Component> = {};
  for (const [id, c] of Object.entries(s.components)) {
    const nid = map.get(id);
    if (nid) {
      // How it lies and the tokens on it are in plain sight; its face and side are not.
      const o: Component = { id: nid, slot: '', type: c.type, props: {}, known: [] };
      if (c.turn) o.turn = c.turn;
      if (c.marks) o.marks = { ...c.marks };
      components[nid] = o;
    } else components[id] = structuredClone(c);
  }
  const zones = remapIds(remapKeys(s.zones, map), map);
  const where: Record<CompId, string> = {};
  for (const z of Object.values(zones)) for (const id of z.items) where[id] = z.id;
  const pos = remapKeys(s.pos, map);

  const vars: Record<string, Json> = {};
  for (const [k, v] of Object.entries(s.vars)) {
    const [name, owner] = k.split('@');
    const def = rt.varDefs.get(name);
    vars[k] = def?.visibility === 'owner' && owner && owner !== seat ? (def.initial ?? null) : remapIds(v, map);
  }
  const prompts = s.prompts.map((p) => (p.seat === seat ? remapIds(structuredClone(p), map) : { ...p, options: [] }));

  return {
    viewer: seat,
    state: {
      ...s,
      seed: '',
      components,
      zones,
      where,
      pos,
      vars,
      stack: remapIds(structuredClone(s.stack), map),
      prompts,
      log: [],
      steps: 0,
      fired: {},
    },
  };
}

/**
 * A runnable state consistent with what the sealed seat sees: opaque
 * components are filled from the catalogue (by type) in a keyed random order,
 * and other seats' prompts are asked again so they have options.
 */
export function unseal(rt: Runtime, sealed: SealedState, salt: string): GameState {
  const s = structuredClone(sealed.state);
  // The full catalogue, with the ids newGame gives it.
  const catalogue: Component[] = [];
  let n = 0;
  for (const def of rt.graph.components)
    for (let i = 0; i < def.count; i++) catalogue.push({ id: `c${++n}`, slot: def.slot, type: def.type, props: sideProps(def, 0), known: [] });
  const opaque = Object.keys(s.components).filter((id) => /^x\d+$/.test(id));
  const pool = catalogue.filter((c) => !(c.id in s.components));
  if (pool.length !== opaque.length) throw new Error(`unseal: ${opaque.length} hidden components but ${pool.length} unaccounted for in the catalogue`);
  const map = new Map<string, string>();
  for (const type of new Set(opaque.map((id) => s.components[id].type))) {
    const slots = opaque.filter((id) => s.components[id].type === type);
    const fill = pool.filter((c) => c.type === type);
    if (fill.length !== slots.length) throw new Error(`unseal: type ${type} has ${slots.length} hidden places but ${fill.length} unseen components`);
    const perm = keyedPermutation(salt, `unseal.${type}`, s.v, fill.length);
    slots.forEach((x, i) => map.set(x, fill[perm[i]].id));
  }
  for (const x of opaque) {
    const real = structuredClone(catalogue.find((c) => c.id === map.get(x))!);
    const was = s.components[x];
    if (was.turn) real.turn = was.turn;
    if (was.marks) real.marks = { ...was.marks };
    delete s.components[x];
    s.components[real.id] = real;
  }
  s.zones = remapIds(remapKeys(s.zones, map), map);
  s.where = {};
  for (const z of Object.values(s.zones)) for (const id of z.items) s.where[id] = z.id;
  s.pos = remapKeys(s.pos, map);
  s.stack = remapIds(s.stack, map);
  s.vars = remapIds(s.vars, map);
  s.seed = `${salt}:sealed:${sealed.viewer}:${s.v}`;
  const own = s.prompts.filter((p) => p.seat === sealed.viewer).map((p) => remapIds(p, map));
  if (s.prompts.some((p) => p.seat !== sealed.viewer)) {
    // Others' options were withheld: ask the open prompts again on this filled-in state.
    const next = s.nextPromptId;
    reopenPrompts(rt, s);
    // Keep this seat's own prompt ids as the table issued them, so answers match.
    // Asked prompts are recorded in the stack too, so rename them everywhere.
    const rename = new Map<string, string>();
    for (const p of s.prompts) {
      const mine = own.find((o) => o.seat === p.seat && o.block === p.block);
      if (mine) rename.set(p.id, mine.id);
    }
    s.prompts = remapIds(s.prompts, rename);
    s.stack = remapIds(s.stack, rename);
    s.nextPromptId = Math.max(s.nextPromptId, next);
  } else s.prompts = own;
  return s;
}
