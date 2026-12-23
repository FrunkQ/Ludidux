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
function byEffect(rtC: Runtime, sc: GameState, seat: string, goldAfter: Record<string, Json>, see: (s: GameState) => Record<string, Json>, goldChange?: string): { p: Prompt; o: Json } | null {
  const opts = sc.prompts.filter((p) => p.seat === seat).flatMap((p) => p.options.map((o) => ({ p, o }))).slice(0, 60);
  const before = goldChange !== undefined ? see(sc) : null;
  let sameChange: { p: Prompt; o: Json } | null = null;
  for (const x of opts) {
    const trial = structuredClone(sc);
    try {
      applyAnswer(rtC, trial, { seat, prompt: x.p.id, choice: x.o });
    } catch {
      continue;
    }
    const after = see(trial);
    if (!firstDiff(goldAfter, after)) return x;
    // Second best: the same change, from a state that already differs by order (the other pack asked an owner first).
    if (!sameChange && before && goldChange && change(before, after) === goldChange) sameChange = x;
  }
  return sameChange;
}

/** What an answer changed, as one canonical string: counters by how much, zones by what came and went. */
function change(a: Json, b: Json, path = '', out: string[] = []): string {
  if (canonical(a) === canonical(b)) return out.join(';');
  if (typeof a === 'number' && typeof b === 'number') out.push(`${path}${b - a > 0 ? '+' : ''}${b - a}`);
  else if (Array.isArray(a) && Array.isArray(b)) {
    const count = new Map<string, number>();
    for (const x of b) count.set(canonical(x), (count.get(canonical(x)) ?? 0) + 1);
    for (const x of a) count.set(canonical(x), (count.get(canonical(x)) ?? 0) - 1);
    for (const [k, n] of [...count].sort(([x], [y]) => x.localeCompare(y))) if (n) out.push(`${path}${n > 0 ? '+' : ''}${n}x${k}`);
  } else if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) change((a as Record<string, Json>)[k] ?? null, (b as Record<string, Json>)[k] ?? null, `${path}${k}.`, out);
  } else out.push(`${path}=${canonical(b)}`);
  return out.join(';');
}

export interface Divergence {
  seed: string;
  /** Answers played before the difference showed (0 = right after setup). */
  at: number;
  what: string;
  gold: Json;
  candidate: Json;
  replay: Json[];
  /** Meaning mode, a refused answer: how the same-named option's result differed from the gold's (the first difference). */
  why?: string;
  /** A refused answer: what each game was asking at that point (seat, label or rule, option count). */
  asks?: { gold: string[]; candidate: string[] };
  /** The candidate's own last answers, in slot terms (meaning mode adds answers the gold has no question for). */
  candidateSteps?: string[];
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
function asked(s: GameState): string[] {
  return s.prompts.map((p) => `${p.seat}: ${p.label ?? p.rule ?? p.block} (${p.options.length} options)`);
}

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

/** Gold answers the candidate may owe at once (its questions of one card in another order). */
const OWED_MAX = 3;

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
    const replayC: string[] = [];
    const answerC = (x: { seat: string; prompt: string; choice: Json }) => {
      const p = sc.prompts.find((y) => y.id === x.prompt);
      replayC.push(`${x.seat} ${p?.label ?? p?.rule ?? p?.block ?? x.prompt} -> ${optionKey(sc, x.choice)}`);
      applyAnswer(rtC, sc, x);
    };
    let diverged: Divergence | null = null;
    let pending: Divergence | null = null;
    const meaning = !!opts.meaning;
    const pieces = pieceSlots(gold, candidate);
    const seeG = (s: GameState) => meaningOf(observe(rtG, s, {}, unorderedG, shared), s, meaning, pieces);
    // Meaning mode: a place inside a zone is layout when the gold zone has no places (a market-row helper numbers its
    // row; the gold pack's row is a plain list): such places are dropped from the candidate's items. 22 Dec: a pack
    // that dealt every card right differed right after setup on "building-04" vs "building-04@1,1".
    const placedG = new Set((rtG.graph.zones ?? []).filter((z) => ['grid', 'hex', 'graph', 'track'].includes(z.shape)).map((z) => z.name));
    const unplace = (o: Record<string, Json>): Record<string, Json> => {
      const zones = o.zones as Record<string, Json>;
      for (const [k, items] of Object.entries(zones)) {
        if (placedG.has(k.split('@')[0]) || !Array.isArray(items)) continue;
        const flat = items.map((x) => (typeof x === 'string' ? x.replace(/@-?\d+(,-?\d+)*$/, '') : x));
        zones[k] = unorderedG.has(k.split('@')[0]) ? [...flat].sort() : flat;
      }
      return o;
    };
    const seeC = (s: GameState) => {
      const o = meaningOf(observe(rtC, s, names, unorderedG, shared), s, meaning, pieces);
      return meaning ? unplace(o) : o;
    };
    const compare = () => {
      report.positions++;
      const d = firstDiff(seeG(sg), seeC(sc));
      if (!meaning) {
        if (d) diverged = { seed, at: replay.length, ...d, replay: [...replay] };
        return;
      }
      // Meaning mode: a difference that heals within a few answers is order (an opponent asked mid-card in one pack,
      // after it in the other), not a rule. Only one that lasts, or is still there when the game ends, counts.
      if (!d) pending = null;
      else if (!pending) pending = { seed, at: replay.length, ...d, replay: [...replay] };
      else if (replay.length - pending.at >= 4 || sg.result) diverged = pending;
    };
    // Meaning mode: gold answers the candidate has not been asked yet (it asks the same seat another question of the same
    // card first: the card, then the target, where the gold asks the target first). Each is answered as soon as the
    // candidate asks it. At most OWED_MAX at a time; any left when the game ends is a difference.
    const owed: { seat: string; key: string }[] = [];
    const settle = () => {
      for (let guard = 0; guard < 20; guard++) {
        // A question with one option is no choice (a "pass" offered because nothing else is legal): answer it.
        // Not when the gold asks that seat for the same thing (then it is matched as an ordinary answer).
        const forced = sc.prompts.find((p) => p.options.length === 1 && !sg.prompts.some((q) => q.seat === p.seat && q.options.some((o) => optionKey(sg, o) === optionKey(sc, p.options[0]))));
        const i = owed.findIndex((w) => sc.prompts.some((p) => p.seat === w.seat && p.options.some((o) => optionKey(sc, o) === w.key)));
        if (i >= 0) {
          const w = owed.splice(i, 1)[0];
          const p = sc.prompts.find((y) => y.seat === w.seat && y.options.some((o) => optionKey(sc, o) === w.key))!;
          answerC({ seat: w.seat, prompt: p.id, choice: p.options.find((o) => optionKey(sc, o) === w.key)! });
        } else if (forced) answerC({ seat: forced.seat, prompt: forced.id, choice: forced.options[0] });
        else break;
      }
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
      let whyNot = '';
      while (!diverged && !sg.result && replay.length < (opts.maxAnswers ?? 3000)) {
        if (meaning) settle();
        const seat = sg.prompts[0].seat;
        const a = bots[seat].choose(rtG, sg, seat);
        const key = optionKey(sg, a.choice);
        // Meaning mode: the candidate may still be asking a question the gold does not ask; answer it the way that changes nothing.
        if (meaning) for (let extra = 0; extra < 3 && !sc.prompts.some((p) => p.seat === seat) && sc.prompts.length; extra++) {
          const next = byEffect(rtCT, sc, sc.prompts[0].seat, seeG(sg), seeC);
          if (!next) break;
          answerC({ seat: next.p.seat, prompt: next.p.id, choice: next.o });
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
          whyNot = '';
          if (match) {
            const trial = structuredClone(sc);
            try {
              applyAnswer(rtCT, trial, { seat, prompt: match.p.id, choice: match.o });
              const d = firstDiff(want, seeC(trial));
              same = !d;
              if (d) whyNot = `after the same-named option: ${d.what}: reference ${JSON.stringify(d.gold)} | model ${JSON.stringify(d.candidate)}`;
            } catch {
              same = false;
            }
          }
          if (!same) {
            // A gold answer that changes nothing yet ("complete a quest" before "which quest", "discard" before "which one",
            // which agent before where) is half of a question the candidate may ask in one go: let the gold go on alone,
            // rather than answering the candidate with whatever else changes nothing (its "pass").
            if (!firstDiff(seeG(sg), want)) {
              applyAnswer(rtG, sg, a);
              replay.push(a.choice);
              continue;
            }
            match = byEffect(rtCT, sc, seat, want, seeC, change(seeG(sg), want)) ?? match;
          }
        }
        if (!match && meaning && !sc.prompts.some((p) => p.seat === seat)) {
          // The candidate is not asking this seat yet (it asks the acting player before the owner, or the other way round):
          // let the gold run ahead. A difference that lasts still shows in the state compare.
          applyAnswer(rtG, sg, a);
          replay.push(a.choice);
          continue;
        }
        if (!match && meaning && owed.length < OWED_MAX && sc.prompts.some((p) => p.seat === seat)) {
          // The candidate asks this seat another question first: the gold goes on, and owes this answer to the candidate.
          applyAnswer(rtG, sg, a);
          owed.push({ seat, key });
          replay.push(a.choice);
          continue;
        }
        if (!match) {
          diverged = { seed, at: replay.length, what: `answer for ${seat}`, gold: key, candidate: asking(sc)[seat] ?? [], replay: [...replay], ...(whyNot ? { why: whyNot } : {}), asks: { gold: asked(sg), candidate: asked(sc) }, candidateSteps: replayC.slice(-10) };
          break;
        }
        applyAnswer(rtG, sg, a);
        answerC({ seat, prompt: match.p.id, choice: match.o });
        // Meaning mode: the candidate may ask an extra question the gold does not (a pass when nothing can be done).
        const extraAsked = () => sc.prompts.some((p) => !sg.prompts.some((q) => q.seat === p.seat));
        if (meaning) for (let extra = 0; extra < 3 && extraAsked() && firstDiff(seeG(sg), seeC(sc)) && sc.prompts.length; extra++) {
          const next = byEffect(rtCT, sc, sc.prompts[0].seat, seeG(sg), seeC);
          if (!next) break;
          answerC({ seat: next.p.seat, prompt: next.p.id, choice: next.o });
        }
        replay.push(a.choice);
        if (meaning) settle();
        // Meaning mode: compare only once the acting seat's turn has passed on; within one action the two packs
        // may take its steps in another order (pay the gold, then ask which quest) without any rule differing.
        if (!meaning || sg.result || (sg.prompts[0]?.seat !== seat && !owed.length)) compare();
      }
    } catch (e) {
      diverged = { seed, at: replay.length, what: 'engine error', gold: null, candidate: String((e as Error).message), replay: [...replay] };
    }
    if (!diverged && owed.length) diverged = { seed, at: replay.length, what: `answers the model never asked for`, gold: owed.map((w) => `${w.seat} ${w.key}`), candidate: asking(sc) as unknown as Json, replay: [...replay] };
    if (!diverged && pending) diverged = pending;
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
