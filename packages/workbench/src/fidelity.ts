// Fidelity check: does a candidate encoding play like the gold (hand-encoded)
// pack? Both run with content draws, so the same seed deals the same slots in
// both. A bot plays the gold game; after every answer the two games are
// compared on what a person could observe (zones as slot lists, counters both
// packs declare,
// seat status, who is being asked and with which options, the result). The
// gold answer is translated into the candidate's matching option. The first
// difference is reported with a replay, and the check stops there.

import { canonical, type Json } from '@ludidux/graph';
import { Runtime, applyAnswer, newGame, reopenPrompts, run, type GamePack, type GameState, type Prompt } from '@ludidux/core';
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
  /**
   * Compare game meaning, not layout (for games where packs may differ only in names and order):
   * after setup the candidate's components are laid out as the gold's (by slot, in zones both have),
   * so a different deal order does not count; an answer with no option of the same name is matched to
   * the candidate option whose result matches the gold's; and the options on offer are not compared.
   */
  meaning?: boolean;
}

/** Meaning mode: leave out what is only layout (the options on offer; zones named after a component's id, such as agents on a space, whose count still shows in the pools). */
function meaningOf(o: Record<string, Json>, s: GameState, meaning: boolean, pieces: ReadonlySet<string> = new Set()): Record<string, Json> {
  if (!meaning) return o;
  delete o.asking;
  const zones = o.zones as Record<string, Json>;
  // A zone belonging to a component (agents on a space) is named by its host's slot rather than its id,
  // so where agents stand is compared when both packs give slots the same meaning (an approved sheet with notes).
  for (const k of Object.keys(zones)) {
    const [name, host] = k.split('@');
    const c = s.components[host];
    if (!c) continue;
    const items = zones[k];
    delete zones[k];
    zones[`${name}@${c.slot}`] = items;
  }
  // Pieces and tokens that differ only by a copy number (agent-3-1, agent-3-2) are one kind: which copy sits where is layout.
  for (const [k, items] of Object.entries(zones)) {
    if (!Array.isArray(items) || !items.some((x) => pieces.has(String(x)))) continue;
    zones[k] = items.map((x) => (pieces.has(String(x)) ? String(x).replace(/-\d+$/, '') : x)).sort();
  }
  return o;
}

/** Slots of pieces and tokens, in either pack. */
function pieceSlots(...packs: GamePack[]): Set<string> {
  return new Set(packs.flatMap((p) => p.components.filter((c) => c.shape === 'piece' || c.shape === 'token').map((c) => c.slot)));
}

/** Lay the candidate's components out as the gold's, by slot, in every gold zone the candidate also has. */
function align(sg: GameState, sc: GameState, names: Record<string, string>): void {
  const back = Object.fromEntries(Object.entries(names).map(([c, g]) => [g, c]));
  const cid = (goldZone: string) => {
    const [base, seat] = goldZone.split('@');
    const b = back[base] ?? base;
    return seat ? `${b}@${seat}` : b;
  };
  const free = new Map<string, string[]>();
  for (const c of Object.values(sc.components)) free.set(c.slot, [...(free.get(c.slot) ?? []), c.id]);
  const plan = new Map<string, string[]>();
  for (const z of Object.values(sg.zones)) {
    const target = cid(z.id);
    if (!sc.zones[target]) continue;
    const ids: string[] = [];
    for (const id of z.items) {
      // Keep the same component when it is the same card (identical packs, or ids that line up), else any free copy.
      const list = free.get(sg.components[id].slot);
      const own = list?.indexOf(id) ?? -1;
      const pick = own >= 0 ? list!.splice(own, 1)[0] : list?.shift();
      if (pick) ids.push(pick);
    }
    plan.set(target, ids);
  }
  const chosen = new Set([...plan.values()].flat());
  for (const z of Object.values(sc.zones)) {
    const keep = z.items.filter((id) => !chosen.has(id));
    z.items = plan.has(z.id) ? [...plan.get(z.id)!, ...keep] : keep;
    for (const id of z.items) sc.where[id] = z.id;
  }
}

/** The candidate option whose result looks like the gold's result (meaning mode), or null. */
function byEffect(rtC: Runtime, sc: GameState, seat: string, goldAfter: Record<string, Json>, see: (s: GameState) => Record<string, Json>): { p: Prompt; o: Json } | null {
  const opts = sc.prompts.filter((p) => p.seat === seat).flatMap((p) => p.options.map((o) => ({ p, o }))).slice(0, 60);
  for (const x of opts) {
    const trial = structuredClone(sc);
    try {
      applyAnswer(rtC, trial, { seat, prompt: x.p.id, choice: x.o });
    } catch {
      continue;
    }
    if (!firstDiff(goldAfter, see(trial))) return x;
  }
  return null;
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
  // Trial answers (meaning mode) run on their own runtimes, so a trial that fails part-way cannot disturb the real games.
  const rtGT = new Runtime(gold, { draws: 'content' });
  const rtCT = new Runtime(candidate, { draws: 'content' });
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
    const meaning = !!opts.meaning;
    const pieces = pieceSlots(gold, candidate);
    const seeG = (s: GameState) => meaningOf(observe(rtG, s, {}, unorderedG, shared), s, meaning, pieces);
    const seeC = (s: GameState) => meaningOf(observe(rtC, s, names, unorderedG, shared), s, meaning, pieces);
    const compare = () => {
      report.positions++;
      const d = firstDiff(seeG(sg), seeC(sc));
      if (d) diverged = { seed, at: replay.length, ...d, replay: [...replay] };
    };
    try {
      run(rtG, sg);
      run(rtC, sc);
      if (meaning) {
        align(sg, sc, names);
        reopenPrompts(rtC, sc);
      }
      compare();
      const bots = Object.fromEntries(sg.seats.map((x) => [x, makeBot(opts.bots ?? 'random', `${seed}:${x}`)]));
      while (!diverged && !sg.result && replay.length < (opts.maxAnswers ?? 3000)) {
        const seat = sg.prompts[0].seat;
        const a = bots[seat].choose(rtG, sg, seat);
        const key = optionKey(sg, a.choice);
        // Meaning mode: the candidate may still be asking a question the gold does not ask; answer it the way that changes nothing.
        if (meaning) for (let extra = 0; extra < 3 && !sc.prompts.some((p) => p.seat === seat) && sc.prompts.length; extra++) {
          const next = byEffect(rtCT, sc, sc.prompts[0].seat, seeG(sg), seeC);
          if (!next) break;
          applyAnswer(rtC, sc, { seat: next.p.seat, prompt: next.p.id, choice: next.o });
        }
        // Copies of the same card share a key: take the same copy by order (k-th of that key).
        const nth = sg.prompts
          .filter((p: Prompt) => p.seat === seat)
          .flatMap((p) => p.options.map((o) => ({ p, o })))
          .filter((x) => optionKey(sg, x.o) === key)
          .findIndex((x) => x.p.id === a.prompt && canonical(x.o) === canonical(a.choice));
        const matches = sc.prompts
          .filter((p: Prompt) => p.seat === seat)
          .flatMap((p) => p.options.filter((o) => optionKey(sc, o) === key).map((o) => ({ p, o })));
        let match: { p: Prompt; o: Json } | undefined = matches[Math.max(0, nth)] ?? matches[0];
        if (meaning) {
          // A slot of the same name may still mean something else in the candidate (opaque codes guessed differently):
          // keep it only if its result matches the gold's, else take the option that does.
          const after = structuredClone(sg);
          applyAnswer(rtGT, after, a);
          const want = seeG(after);
          let same = false;
          if (match) {
            const trial = structuredClone(sc);
            try {
              applyAnswer(rtCT, trial, { seat, prompt: match.p.id, choice: match.o });
              same = !firstDiff(want, seeC(trial));
            } catch {
              same = false;
            }
          }
          if (!same) match = byEffect(rtCT, sc, seat, want, seeC) ?? match;
        }
        if (!match) {
          diverged = { seed, at: replay.length, what: `answer for ${seat}`, gold: key, candidate: asking(sc)[seat] ?? [], replay: [...replay] };
          break;
        }
        applyAnswer(rtG, sg, a);
        applyAnswer(rtC, sc, { seat, prompt: match.p.id, choice: match.o });
        // Meaning mode: the candidate may ask an extra question the gold does not (a pass when nothing can be done).
        const extraAsked = () => sc.prompts.some((p) => !sg.prompts.some((q) => q.seat === p.seat));
        if (meaning) for (let extra = 0; extra < 3 && extraAsked() && firstDiff(seeG(sg), seeC(sc)) && sc.prompts.length; extra++) {
          const next = byEffect(rtCT, sc, sc.prompts[0].seat, seeG(sg), seeC);
          if (!next) break;
          applyAnswer(rtC, sc, { seat: next.p.seat, prompt: next.p.id, choice: next.o });
        }
        replay.push(a.choice);
        // Meaning mode: compare only once the acting seat's turn has passed on; within one action the two packs
        // may take its steps in another order (pay the gold, then ask which quest) without any rule differing.
        if (!meaning || sg.result || sg.prompts[0]?.seat !== seat) compare();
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
