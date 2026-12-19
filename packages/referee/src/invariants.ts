// Referee invariants: generic checks run on every step of every simulated game.
// None are written per game. The secrecy check deliberately re-derives the
// knowledge model here instead of calling the Core's, so a bug in one is
// caught by the other.

import { canonical, type Json } from '@ludidux/graph';
import { TABLE, determinize, hiddenInOrder, hostOfZone, seal, unseal, view, type GameState, type Runtime, type SeatId, type Viewer } from '@ludidux/core';

export type InvariantName =
  | 'conservation' | 'bounds' | 'progress' | 'termination' | 'secrecy' | 'determinism' | 'legality' | 'ending' | 'engine' | 'phone-copy' | 'campaign';

export interface Violation {
  invariant: InvariantName;
  message: string;
}

/** Independent statement of who may see a component (mirrors the design doc, not the Core code). */
function mayKnow(s: GameState, viewer: Viewer, id: string): boolean {
  const c = s.components[id];
  if (c.known === 'all') return true;
  if (viewer !== TABLE && Array.isArray(c.known) && c.known.includes(viewer)) return true;
  const zone = s.zones[s.where[id]];
  if (zone.visibility === 'public') return true;
  if (zone.visibility === 'topPublic') return zone.items[zone.items.length - 1] === id;
  if (zone.visibility === 'owner' || zone.visibility === 'countOnly') return viewer !== TABLE && (zone.owner === viewer || (zone.owners ?? []).includes(viewer));
  if (zone.visibility === 'others') return viewer !== TABLE && zone.owner !== viewer && !(zone.owners ?? []).includes(viewer);
  return false;
}

export function checkConservation(rt: Runtime, s: GameState): Violation[] {
  const out: Violation[] = [];
  const expected = rt.graph.components.reduce((n, c) => n + c.count, 0);
  const seen = new Map<string, string>();
  for (const z of Object.values(s.zones)) {
    for (const id of z.items) {
      if (seen.has(id)) out.push({ invariant: 'conservation', message: `component ${id} is in both ${seen.get(id)} and ${z.id}` });
      seen.set(id, z.id);
      if (s.where[id] !== z.id) out.push({ invariant: 'conservation', message: `component ${id} is in ${z.id} but indexed in ${s.where[id]}` });
    }
  }
  if (seen.size !== expected || Object.keys(s.components).length !== expected) {
    out.push({ invariant: 'conservation', message: `expected ${expected} components, found ${seen.size} placed and ${Object.keys(s.components).length} defined` });
  }
  return out;
}

export function checkBounds(rt: Runtime, s: GameState): Violation[] {
  const out: Violation[] = [];
  for (const [k, value] of Object.entries(s.counters)) {
    const def = rt.counterDefs.get(k.split('@')[0]);
    if (!def) continue;
    if (def.min !== undefined && value < def.min) out.push({ invariant: 'bounds', message: `counter ${k} = ${value} is below its minimum ${def.min}` });
    if (def.max !== undefined && value > def.max) out.push({ invariant: 'bounds', message: `counter ${k} = ${value} is above its maximum ${def.max}` });
  }
  return out;
}

export function checkProgress(s: GameState): Violation[] {
  if (s.result) return [];
  if (s.prompts.length === 0) return [{ invariant: 'progress', message: 'the game is not over but nobody has a prompt' }];
  const empty = s.prompts.filter((p) => p.options.length === 0);
  return empty.map((p) => ({ invariant: 'progress' as const, message: `prompt ${p.id} for ${p.seat} has no legal choice (block ${p.block})` }));
}

export function checkEnding(s: GameState, cooperative = false): Violation[] {
  if (!s.result) return [];
  const out: Violation[] = [];
  const { winners, scores } = s.result;
  // A one-player game (patience) may simply be lost, and so may a co-operative one (everyone loses together);
  // otherwise someone wins or all tie.
  if (!winners.length && s.seats.length > 1 && !cooperative) out.push({ invariant: 'ending', message: 'the game ended with no winner and no declared tie' });
  for (const w of winners) if (!s.seats.includes(w)) out.push({ invariant: 'ending', message: `winner ${w} is not a seat` });
  for (const seat of s.seats) if (typeof scores[seat] !== 'number') out.push({ invariant: 'ending', message: `no final score for ${seat}` });
  return out;
}

/**
 * Secrecy: build every viewer's view and check it reveals nothing the knowledge
 * model hides. Only events from `logFrom` on are checked, so a long game is not
 * re-checked from the start at every step.
 */
export function checkSecrecy(rt: Runtime, s: GameState, logFrom: number): Violation[] {
  const out: Violation[] = [];
  const viewers: Viewer[] = [...s.seats, TABLE];
  for (const viewer of viewers) {
    const v = view(rt, s, viewer, { logFrom });
    const text = JSON.stringify(v);
    if (text.includes(s.seed)) out.push({ invariant: 'secrecy', message: `${viewer}'s view contains the secret seed` });
    // Zones belonging to a component the viewer may not know are named by place (name@xN), never by id.
    let opaque: Map<string, string> | null = null;
    const realZone = (zid: string): string | null => {
      if (s.zones[zid]) return zid;
      opaque ??= new Map([...hiddenInOrder(s, viewer)].map(([id, x]) => [x, id]));
      const at = zid.lastIndexOf('@');
      const host = at > 0 ? opaque.get(zid.slice(at + 1)) : undefined;
      return host ? `${zid.slice(0, at)}@${host}` : null;
    };
    for (const [vzid, zv] of Object.entries(v.zones)) {
      const zid = realZone(vzid);
      if (!zid || !s.zones[zid]) {
        out.push({ invariant: 'secrecy', message: `${viewer}'s view has a zone ${vzid} that the table does not have` });
        continue;
      }
      const host = hostOfZone(s, zid);
      if (host && vzid === zid && !mayKnow(s, viewer, host)) out.push({ invariant: 'secrecy', message: `${viewer}'s view names zone ${zid} after component ${host}, which it may not know` });
      const zone = s.zones[zid];
      if (!zv.items) {
        if (zone.visibility !== 'countOnly' || zone.owner === viewer || (zone.owners ?? []).includes(viewer as SeatId)) out.push({ invariant: 'secrecy', message: `${viewer} lost sight of zone ${zid} it may see` });
        continue;
      }
      zv.items.forEach((item, i) => {
        const id = zone.items[i];
        const allowed = mayKnow(s, viewer, id);
        if ('hidden' in item) {
          // How a hidden component lies (turned, tokens on it) is in plain sight; nothing else is.
          const keys = Object.keys(item).filter((k) => k !== 'turn' && k !== 'marks').sort().join(',');
          if (keys !== 'hidden,type') out.push({ invariant: 'secrecy', message: `hidden item in ${zid} carries extra fields: ${keys}` });
        } else {
          if (!allowed) out.push({ invariant: 'secrecy', message: `${viewer} can see ${id} (${item.slot}) in ${zid}, which it may not know` });
          if (item.id !== id) out.push({ invariant: 'secrecy', message: `view of ${zid} is out of order` });
        }
      });
    }
    for (const p of v.prompts) {
      if (p.seat !== viewer) out.push({ invariant: 'secrecy', message: `${viewer} was sent ${p.seat}'s prompt` });
      for (const o of p.options) for (const id of compIdsIn(o, s)) {
        if (!mayKnow(s, viewer, id)) out.push({ invariant: 'secrecy', message: `prompt ${p.id} offers ${viewer} hidden component ${id}` });
      }
    }
    for (const e of v.log) {
      const full = s.log[e.i];
      const entitled = full.vis === 'all' || (viewer !== TABLE && full.vis.includes(viewer as SeatId));
      if (!entitled && !e.redacted) out.push({ invariant: 'secrecy', message: `${viewer} received full detail of event ${e.i} (${e.op})` });
      if (e.redacted && ('comp' in e.data || 'slot' in e.data || 'choice' in e.data)) {
        out.push({ invariant: 'secrecy', message: `redacted event ${e.i} (${e.op}) still names a component or choice for ${viewer}` });
      }
    }
  }
  return out;
}

function compIdsIn(v: Json, s: GameState): string[] {
  if (typeof v === 'string') return s.components[v] ? [v] : [];
  if (Array.isArray(v)) return v.flatMap((x) => compIdsIn(x, s));
  return [];
}

/** First place two JSON values differ, as a path with both values (short). */
export function firstDifference(a: unknown, b: unknown, path = ''): string | null {
  if (canonical(a as Json) === canonical(b as Json)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a as object), ...Object.keys(b as object)])].sort();
    for (const k of keys) {
      const d = firstDifference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  const short = (v: unknown) => { const t = v === undefined ? 'missing' : JSON.stringify(v); return t.length > 160 ? t.slice(0, 160) + '...' : t; };
  return `${path || '(root)'}: ${short(a)} vs ${short(b)}`;
}

/**
 * Sealed state (what a phone may hold to run the Core itself): it must not
 * change when only hidden information changes, and unsealing it must give the
 * seat exactly its own view back.
 */
export function checkSealed(rt: Runtime, s: GameState, salt: string): Violation[] {
  const out: Violation[] = [];
  for (const seat of s.seats) {
    const sealed = seal(rt, s, seat);
    const other = seal(rt, determinize(s, seat, `${salt}:${seat}`), seat);
    if (canonical(sealed.state) !== canonical(other.state)) out.push({ invariant: 'secrecy', message: `${seat}'s sealed state changes with hidden information (an id leaks through the flow or vars). First difference: ${firstDifference(sealed.state, other.state)}` });
    try {
      const u = unseal(rt, sealed, salt);
      const strip = (v: ReturnType<typeof view>) => ({ ...v, log: [] });
      const d = firstDifference(strip(view(rt, u, seat)), strip(view(rt, s, seat)));
      if (d) out.push({ invariant: 'phone-copy', message: `${seat}'s phone copy (hidden cards replaced by stand-ins) reached a different view from the table's. First difference (phone vs table): ${d}. Usually a choice list built from hidden cards behaved differently with the stand-ins; such lists must never be empty and must not change the flow (ifNone: 'skip' is not the fix).` });
    } catch (e) {
      out.push({ invariant: 'phone-copy', message: `${seat}'s phone copy (hidden cards replaced by stand-ins) failed: ${e instanceof Error ? e.message : String(e)}. A choice list computed from hidden cards came out empty with the stand-ins; make such lists never empty (e.g. fall back to the whole hand), rather than adding ifNone: 'skip'.` });
    }
  }
  return out;
}
