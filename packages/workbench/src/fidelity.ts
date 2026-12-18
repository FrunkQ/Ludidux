// Fidelity check: does a candidate encoding play like the gold (hand-encoded)
// pack? Both run with content draws, so the same seed deals the same slots in
// both. A bot plays the gold game; after every answer the two games are
// compared on what a person could observe (zones as slot lists, counters both
// packs declare,
// seat status, who is being asked and with which options, the result). The
// gold answer is translated into the candidate's matching option. The first
// difference is reported with a replay, and the check stops there.

import { canonical, type Json } from '@ludidux/graph';
import { Runtime, applyAnswer, newGame, run, type GamePack, type GameState, type Prompt } from '@ludidux/core';
import { makeBot, type BotKind } from '@ludidux/referee';
import type { Finding } from './formats.js';
import { hashOf } from '@ludidux/graph';

export interface FidelityOptions {
  seats: number;
  games: number;
  seed?: string;
  bots?: BotKind;
  /** Candidate zone or counter base name -> gold name, when the candidate names them differently. */
  names?: Record<string, string>;
  /** Zones whose order does not matter (compared as sorted lists). Default: zones whose shape is set or grid (a grid's places are in the item, so order adds nothing). */
  unordered?: string[];
  /** Gold counters that are bookkeeping, not play (left out of the comparison). From the answer key. */
  ignoreCounters?: string[];
  maxAnswers?: number;
}

export interface Divergence {
  seed: string;
  /** Answers played before the difference showed (0 = right after setup). */
  at: number;
  what: string;
  gold: Json;
  candidate: Json;
  replay: Json[];
}

export interface FidelityReport {
  gold: { id: string; hash: string };
  candidate: { id: string; hash: string };
  seats: number;
  games: number;
  /** Games that played to the end with no difference. */
  agreed: number;
  /** Answers compared in total. */
  positions: number;
  divergences: Divergence[];
}

/** What a person could observe, in slot terms, with names mapped to the gold pack's. */
function observe(rt: Runtime, s: GameState, names: Record<string, string>, unordered: Set<string>, shared: Set<string>): Record<string, Json> {
  const rename = (key: string) => {
    const [base, seat] = key.split('@');
    const b = names[base] ?? base;
    return seat ? `${b}@${seat}` : b;
  };
  const slot = (id: string) => s.components[id].slot;
  const zones: Record<string, Json> = {};
  for (const z of Object.values(s.zones)) {
    if (z.id === 'box') continue;
    const name = rename(z.id);
    const items = z.items.map((id) => (s.pos[id] ? `${slot(id)}@${s.pos[id].join(',')}` : slot(id)));
    const base = names[z.name] ?? z.name;
    if (items.length) zones[name] = unordered.has(base) || z.shape === 'set' || z.shape === 'grid' ? [...items].sort() : items;
  }
  const counters: Record<string, number> = {};
  // Only counters both packs declare: a pack's own bookkeeping (a pass count, say) is not play.
  for (const [k, v] of Object.entries(s.counters)) if (v !== 0 && shared.has(rename(k).split('@')[0])) counters[rename(k)] = v;
  return { zones, counters, status: s.status, asking: asking(s), result: s.result ? [...s.result.winners].sort() : null };
}

/** Each asked seat with its options in slot terms (sorted), merged over that seat's prompts. */
function asking(s: GameState): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of s.prompts) out[p.seat] = [...(out[p.seat] ?? []), ...p.options.map((o) => optionKey(s, o))].sort();
  return out;
}

/** An option in slot terms: component ids become slots, so encodings can be compared. */
function optionKey(s: GameState, o: Json): string {
  const conv = (v: Json): Json => {
    if (typeof v === 'string' && s.components[v]) return { slot: s.components[v].slot };
    if (Array.isArray(v)) return v.map(conv);
    return v;
  };
  return canonical(conv(o));
}

function firstDiff(a: Json, b: Json, path = ''): { what: string; gold: Json; candidate: Json } | null {
  if (canonical(a) === canonical(b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const k of keys) {
      const d = firstDiff((a as Record<string, Json>)[k] ?? null, (b as Record<string, Json>)[k] ?? null, path ? `${path}.${k}` : k);
      if (d) return d;
    }
  }
  return { what: path || 'state', gold: a, candidate: b };
}

export function fidelity(gold: GamePack, candidate: GamePack, opts: FidelityOptions): FidelityReport {
  const rtG = new Runtime(gold, { draws: 'content' });
  const rtC = new Runtime(candidate, { draws: 'content' });
  const names = opts.names ?? {};
  const unorderedG = new Set(opts.unordered ?? []);
  const candCounters = new Set((rtC.graph.counters ?? []).map((c) => names[c.name] ?? c.name));
  const ignored = new Set(opts.ignoreCounters ?? []);
  const shared = new Set((rtG.graph.counters ?? []).map((c) => c.name).filter((n) => candCounters.has(n) && !ignored.has(n)));
  const report: FidelityReport = {
    gold: { id: rtG.graph.id, hash: rtG.hash },
    candidate: { id: rtC.graph.id, hash: rtC.hash },
    seats: opts.seats,
    games: opts.games,
    agreed: 0,
    positions: 0,
    divergences: [],
  };
  for (let g = 0; g < opts.games; g++) {
    const seed = `${opts.seed ?? 'fid'}-${opts.seats}-${g}`;
    const sg = newGame(rtG, seed, opts.seats);
    const sc = newGame(rtC, seed, opts.seats);
    const replay: Json[] = [];
    let diverged: Divergence | null = null;
    const compare = () => {
      report.positions++;
      const d = firstDiff(observe(rtG, sg, {}, unorderedG, shared), observe(rtC, sc, names, unorderedG, shared));
      if (d) diverged = { seed, at: replay.length, ...d, replay: [...replay] };
    };
    try {
      run(rtG, sg);
      run(rtC, sc);
      compare();
      const bots = Object.fromEntries(sg.seats.map((x) => [x, makeBot(opts.bots ?? 'random', `${seed}:${x}`)]));
      while (!diverged && !sg.result && replay.length < (opts.maxAnswers ?? 3000)) {
        const seat = sg.prompts[0].seat;
        const a = bots[seat].choose(rtG, sg, seat);
        const key = optionKey(sg, a.choice);
        // Copies of the same card share a key: take the same copy by order (k-th of that key).
        const nth = sg.prompts
          .filter((p: Prompt) => p.seat === seat)
          .flatMap((p) => p.options.map((o) => ({ p, o })))
          .filter((x) => optionKey(sg, x.o) === key)
          .findIndex((x) => x.p.id === a.prompt && canonical(x.o) === canonical(a.choice));
        const matches = sc.prompts
          .filter((p: Prompt) => p.seat === seat)
          .flatMap((p) => p.options.filter((o) => optionKey(sc, o) === key).map((o) => ({ p, o })));
        const match = matches[Math.max(0, nth)] ?? matches[0];
        if (!match) {
          diverged = { seed, at: replay.length, what: `answer for ${seat}`, gold: key, candidate: asking(sc)[seat] ?? [], replay: [...replay] };
          break;
        }
        applyAnswer(rtG, sg, a);
        applyAnswer(rtC, sc, { seat, prompt: match.p.id, choice: match.o });
        replay.push(a.choice);
        compare();
      }
    } catch (e) {
      diverged = { seed, at: replay.length, what: 'engine error', gold: null, candidate: String((e as Error).message), replay: [...replay] };
    }
    if (diverged) report.divergences.push(diverged);
    else report.agreed++;
  }
  return report;
}

/** Fidelity results as workbench findings (one break per kind of difference). */
export function fidelityFindings(r: FidelityReport): Finding[] {
  const byWhat = new Map<string, Divergence[]>();
  for (const d of r.divergences) {
    const k = d.what.replace(/@s\d+/g, '@seat');
    byWhat.set(k, [...(byWhat.get(k) ?? []), d]);
  }
  return [...byWhat.entries()].map(([what, ds]) => ({
    id: hashOf(['fidelity', r.candidate.id, what] as never).slice(0, 12),
    band: 'break' as const,
    kind: 'fidelity.divergence',
    title: `${what} differs from the hand-encoded game in ${ds.length} of ${r.games} games at ${r.seats} seats (first after ${Math.min(...ds.map((d) => d.at))} answers)`,
    rules: [],
    strength: { n: ds.length },
    evidence: ds.slice(0, 3).map((d) => ({ kind: 'stat' as const, label: `${d.seed}: gold ${JSON.stringify(d.gold)} vs candidate ${JSON.stringify(d.candidate)}`, value: d.at, n: 1 })),
    status: 'open' as const,
  }));
}
