// The campaign file: where a legacy game's permanent log lives between games.
// It is plain data in a place of its own (a file, or the table's own storage),
// never inside one game's save, so it is there next time.
//
// Components are named by slot here (`card-7`, or `card-7#2` for the second
// copy of a slot the pack has several of), not by the engine's ids, so the log
// still reads after a pack update that adds components. Component zones are
// named the same way (`items@hero-2`).
//
// Undoing a mistake is removing an entry: the next game replays what is left.

import type { Json } from '@ludidux/graph';
import { recordedEntries } from './legacy.js';
import type { Runtime } from './runtime.js';
import type { CompId, GameState, LegacyEntry, LegacyOp, SeatId, ZoneId } from './types.js';

export interface CampaignEntry {
  /** The game (from 1) that recorded it. */
  game: number;
  op: LegacyOp;
  /** The component, by slot (slot#n for the nth copy of a slot with several). */
  comp?: string;
  /** The zone it starts in from now on, component zones named by slot. */
  to?: string;
  name?: string;
  value?: Json;
  counter?: string;
  var?: string;
  seat?: SeatId;
  by?: number;
  rule?: string;
  /** Who saw it in that game: everyone, or those seats. */
  vis: 'all' | SeatId[];
}

export interface CampaignGame {
  /** Game number, from 1. */
  n: number;
  seed: string;
  seats: number;
  winners: SeatId[];
  /** Entries this game recorded. */
  entries: number;
}

export interface Campaign {
  format: 'ludidux.campaign';
  formatVersion: 1;
  pack: string;
  packVersion: string;
  /** The pack version the log was last played with; another version needs allowOtherVersion. */
  packHash: string;
  games: CampaignGame[];
  entries: CampaignEntry[];
}

/** Ids by catalogue order (as newGame gives them) and their slot names. */
function names(rt: Runtime): { toRef: Map<CompId, string>; toId: Map<string, CompId> } {
  const toRef = new Map<CompId, string>(), toId = new Map<string, CompId>();
  let n = 0;
  for (const def of rt.graph.components) {
    for (let i = 0; i < def.count; i++) {
      const id = `c${++n}`;
      const ref = def.count === 1 ? def.slot : `${def.slot}#${i + 1}`;
      toRef.set(id, ref);
      toId.set(ref, id);
    }
  }
  return { toRef, toId };
}

/** A zone id with the component it belongs to renamed (seat and table zones are left as they are). */
function zoneTo(zid: ZoneId, map: Map<string, string>): string {
  const at = zid.lastIndexOf('@');
  const r = at < 0 ? undefined : map.get(zid.slice(at + 1));
  return r === undefined ? zid : `${zid.slice(0, at + 1)}${r}`;
}

export function newCampaign(rt: Runtime): Campaign {
  return { format: 'ludidux.campaign', formatVersion: 1, pack: rt.graph.id, packVersion: rt.graph.version, packHash: rt.hash, games: [], entries: [] };
}

/**
 * The entries to lay over the next game (newGame's or Session's `start`).
 * Refuses a campaign kept with another pack or another version of it, unless
 * allowOtherVersion is set; then every entry must still name a component of
 * this pack.
 */
export function campaignStart(rt: Runtime, camp: Campaign, opts: { allowOtherVersion?: boolean } = {}): LegacyEntry[] {
  if (camp.format !== 'ludidux.campaign') throw new Error('campaign: not a campaign file');
  if (camp.pack !== rt.graph.id) throw new Error(`campaign: kept for pack ${camp.pack}, not ${rt.graph.id}`);
  if (camp.packHash !== rt.hash && !opts.allowOtherVersion) throw new Error(`campaign: kept with another version of ${camp.pack} (${camp.packVersion}); start it with allowOtherVersion to carry it over`);
  const { toId } = names(rt);
  return camp.entries.map((e, i) => {
    const what = `entry ${i + 1}`;
    const id = (ref: string) => {
      const x = toId.get(ref);
      if (!x) throw new Error(`campaign: ${what} names ${ref}, which this pack does not have`);
      return x;
    };
    const rule = e.rule ? { rule: e.rule } : {};
    switch (e.op) {
      case 'destroy':
      case 'retire':
      case 'unlock':
      case 'move':
        return { op: e.op, comp: id(e.comp!), to: zoneTo(e.to!, toId), ...rule };
      case 'edit':
        return { op: 'edit', comp: id(e.comp!), name: e.name!, value: (e.value ?? null) as number | string | null, ...rule };
      case 'set': {
        const out: LegacyEntry = { op: 'set', value: e.value ?? null, ...rule };
        if (e.counter) out.counter = e.counter;
        if (e.var) out.var = e.var;
        if (e.seat) out.seat = e.seat;
        return out;
      }
      case 'add':
        return { op: 'add', counter: e.counter!, by: e.by ?? 0, ...(e.seat ? { seat: e.seat } : {}), ...rule };
    }
  });
}

/** The campaign after a game: its recorded entries appended (a new object; the old one is untouched). */
export function addGame(rt: Runtime, camp: Campaign, game: { seed: string; seats: number; state: GameState }): Campaign {
  const { toRef } = names(rt);
  const n = camp.games.length + 1;
  const recorded = recordedEntries(game.state).map((e): CampaignEntry => {
    const what = `game ${n}`;
    const ref = (id: CompId) => {
      const r = toRef.get(id);
      if (!r) throw new Error(`campaign: ${what} recorded unknown component ${id}`);
      return r;
    };
    const out: CampaignEntry = { game: n, op: e.op, vis: e.vis === 'all' ? 'all' : [...e.vis] };
    if (e.rule) out.rule = e.rule;
    if ('comp' in e) out.comp = ref(e.comp);
    if ('to' in e) out.to = zoneTo(e.to, toRef);
    if (e.op === 'edit') {
      out.name = e.name;
      out.value = e.value;
    }
    if (e.op === 'set') {
      out.value = structuredClone(e.value);
      if (e.counter) out.counter = e.counter;
      if (e.var) out.var = e.var;
    }
    if (e.op === 'add') {
      out.counter = e.counter;
      out.by = e.by;
    }
    if ((e.op === 'set' || e.op === 'add') && e.seat) out.seat = e.seat;
    return out;
  });
  return {
    ...structuredClone(camp),
    packVersion: rt.graph.version,
    packHash: rt.hash,
    games: [...structuredClone(camp.games), { n, seed: game.seed, seats: game.seats, winners: [...(game.state.result?.winners ?? [])], entries: recorded.length }],
    entries: [...structuredClone(camp.entries), ...recorded],
  };
}

/** The campaign with one entry taken out (index from 0): undoing a mistake. The next game replays the rest. */
export function removeEntry(camp: Campaign, index: number): Campaign {
  if (!Number.isInteger(index) || index < 0 || index >= camp.entries.length) throw new Error(`campaign: no entry ${index}`);
  const c = structuredClone(camp);
  const [gone] = c.entries.splice(index, 1);
  const g = c.games.find((x) => x.n === gone.game);
  if (g) g.entries = Math.max(0, g.entries - 1);
  return c;
}

/** One entry in plain words, for a readable campaign history. Hidden entries say only who saw them. */
export function describeEntry(e: CampaignEntry, viewer: SeatId | 'table' = 'table'): string {
  const seen = e.vis === 'all' || (viewer !== 'table' && e.vis.includes(viewer));
  const tag = `game ${e.game}${e.rule ? `, ${e.rule}` : ''}`;
  if (!seen) return `A hidden change (seen by ${(e.vis as SeatId[]).join(', ') || 'nobody'}) (${tag})`;
  switch (e.op) {
    case 'destroy':
      return `${e.comp} destroyed (${tag})`;
    case 'retire':
      return `${e.comp} retired (${tag})`;
    case 'unlock':
      return `${e.comp} unlocked into ${e.to} (${tag})`;
    case 'move':
      return `${e.comp} starts in ${e.to} from now on (${tag})`;
    case 'edit':
      return e.value === null ? `${e.comp}: change to ${e.name} taken off (${tag})` : `${e.comp}: ${e.name} is now ${String(e.value)} (${tag})`;
    case 'set':
      return `${e.counter ?? e.var}${e.seat ? ` of ${e.seat}` : ''} starts at ${JSON.stringify(e.value)} (${tag})`;
    case 'add':
      return `${e.counter}${e.seat ? ` of ${e.seat}` : ''} ${(e.by ?? 0) >= 0 ? '+' : ''}${e.by} (${tag})`;
  }
}
