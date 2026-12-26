// Model players for any pack: the model sees only what its seat can see (the pack's
// seat view written out in words) and picks one of the listed legal options. Claude
// players also say why in plain words and add a short tip for a learner, kept as the
// move's reason so the workbench's "Why?" shows it. Jev (a decision model) gives
// option probabilities, not words, so its reason is the ranking.
//
// Importing this file registers the kinds: jev, claude-haiku, claude-sonnet, coach-haiku, coach-sonnet.
// Settings come from the environment so table-match and the workbench server share them:
//   LUDIDUX_RULES   rules text file shown to the model (default none)
//   LUDIDUX_NAMES   JSON file slot -> plain name (private, for local packs; default none)
//   LUDIDUX_NOTES   strategy notes file (default none)
//   LUDIDUX_PLAYER_LEDGER  ledger path (default runs/stream-ledger.jsonl), LUDIDUX_PLAYER_CAP  USD per month for Claude players (default 10)
// Keys: OPENROUTER_API_KEY (Jev), ANTHROPIC_API_KEY (Claude). Never printed.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '@ludidux/graph';
import { legalAnswers, view, type GameState, type Runtime, type SeatId } from '@ludidux/core';
import { registerPlayer, rolloutPlayer, type Player, type Considered } from '@ludidux/referee';
import { AnthropicModel, costOf } from '../pipeline/model.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (env: string) => (process.env[env] && existsSync(process.env[env]!) ? readFileSync(process.env[env]!, 'utf8') : '');
// LUDIDUX_NAMES maps a slot to a plain name, or to { name, text } with the card's own words (private, verified).
const names: Record<string, string | { name: string; text?: string }> = (() => {
  try {
    return JSON.parse(read('LUDIDUX_NAMES') || '{}');
  } catch {
    return {};
  }
})();
const ledgerPath = resolve(root, process.env.LUDIDUX_PLAYER_LEDGER ?? 'runs/stream-ledger.jsonl');
export const record = (e: object) => {
  mkdirSync(dirname(ledgerPath), { recursive: true });
  appendFileSync(ledgerPath, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n');
};
/** Model spend per player seed (`<game seed>:<seat>`) for runs whose seed starts with `prefix`, from the stream ledger. */
export function spentBy(prefix: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!existsSync(ledgerPath)) return out;
  for (const l of readFileSync(ledgerPath, 'utf8').split('\n')) {
    if (!l) continue;
    const e = JSON.parse(l) as { run?: string; usd?: number };
    if (e.run?.startsWith(prefix)) out[e.run] = (out[e.run] ?? 0) + (e.usd ?? 0);
  }
  return out;
}
const monthSpent = (job: string) => {
  if (!existsSync(ledgerPath)) return 0;
  const m = new Date().toISOString().slice(0, 7);
  return readFileSync(ledgerPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => String(e.at).startsWith(m) && String(e.job).startsWith(job)).reduce((a, e) => a + e.usd, 0);
};

const props = (p: Record<string, Json> | undefined) => {
  const e = Object.entries(p ?? {}).filter(([, v]) => v !== 0 && v !== '' && v !== null && v !== false);
  return e.length ? ` {${e.map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ')}}` : '';
};
/** Identical entries counted once ("3 x t1 {coins 1}"), in first-seen order. */
const grouped = (xs: string[]) => {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([x, k]) => (k > 1 ? `${k} x ${x}` : x));
};
const label = (slot: string) => {
  const n = names[slot];
  if (!n) return slot;
  if (typeof n === 'string') return `${n} [${slot}]`;
  return `${n.name} [${slot}]${n.text ? ` ("${n.text}")` : ''}`;
};

/** The seat's view in words: scores and counters, every zone it can see, sizes of the rest. */
export function describeView(rt: Runtime, s: GameState, seat: SeatId): string {
  const v = view(rt, s, seat);
  const out: string[] = [`You are seat ${seat} of ${v.seats.join(', ')}.`];
  const counters = Object.entries(v.counters).filter(([, n]) => n !== 0);
  if (counters.length) out.push(`Counters: ${counters.map(([k, n]) => `${k} ${n}`).join(', ')}.`);
  const vars = Object.entries(v.vars).filter(([, x]) => x !== null && x !== '' && !(Array.isArray(x) && !x.length));
  if (vars.length) out.push(`Game values: ${vars.map(([k, x]) => `${k} ${JSON.stringify(x)}`).join(', ').slice(0, 1500)}.`);
  for (const [id, z] of Object.entries(v.zones)) {
    if (!z.count) continue;
    if (!z.items) {
      out.push(`${id}: ${z.count} hidden.`);
      continue;
    }
    const shown = grouped(z.items.map((it) => ('hidden' in it ? 'hidden' : `${label(it.slot)}${props(it.props as Record<string, Json>)}`)));
    out.push(`${id} (${z.count}): ${shown.slice(0, 30).join('; ')}${shown.length > 30 ? '; ...' : ''}`);
  }
  return out.join('\n');
}

/** An option in words, with the props of every component it names. */
function describeOption(s: GameState, c: Json): string {
  if (Array.isArray(c)) return c.length ? c.map((x) => describeOption(s, x)).join(' + ') : 'nothing / pass';
  if (typeof c === 'string' && s.components[c]) return `${label(s.components[c].slot)}${props(s.components[c].props as Record<string, Json>)}`;
  if (c === null) return 'pass';
  return typeof c === 'object' ? JSON.stringify(c) : String(c);
}

function context(rt: Runtime, s: GameState, seat: SeatId) {
  const legal = legalAnswers(s, seat);
  const p = s.prompts.find((x) => x.seat === seat)!;
  const options = legal.map((a, i) => ({ id: `o${i + 1}`, a, words: describeOption(s, a.choice) }));
  const why = p.rule ? ` (rule ${p.rule})` : '';
  return { legal, prompt: `${p.label ?? p.kind ?? 'choice'}${why}`, options, state: `${describeView(rt, s, seat)}${recent(s, seat)}` };
}

/**
 * The last few things that happened that this seat may see, so a question such as
 * "pick a player" says what it is for (the card just played, the space just taken).
 */
export function recent(s: GameState, seat: SeatId, n = 6): string {
  const word = (v: Json): string => (typeof v === 'string' && s.components[v] ? label(s.components[v].slot) : Array.isArray(v) ? v.map(word).join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v));
  const seen = s.log.filter((e) => e.vis === 'all' || e.vis.includes(seat)).slice(-n);
  if (!seen.length) return '';
  return `\n\nJust happened (oldest first):\n${seen.map((e) => `- ${e.op}: ${Object.entries(e.data).map(([k, v]) => `${k} ${word(v)}`).join(', ')}`).join('\n')}`;
}

/** One Jev choice question: which of `criteria` (id -> meaning) best answers `instructions` given `state`. Cost goes in the stream ledger. */
export async function askJev(seed: string, state: string, instructions: string, criteria: Record<string, string>, model = 'typesafe/jev-1.14'): Promise<{ choice?: string; probabilities: Record<string, number> }> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('OPENROUTER_API_KEY is not set');
  const body = { model, state, questions: { q0: { type: 'choice', instructions, criteria } }, provider: { data_collection: 'deny' } };
  let j: { model?: string; answers?: { q0?: { choice?: string; probabilities?: Record<string, number> } }; usage?: { cost?: number; input_tokens?: number } } = {};
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch('https://openrouter.ai/api/v1/systemone', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 402) throw new Error('OpenRouter: out of credit (402)');
    if (res.status === 429 || res.status >= 500) {
      await new Promise((ok) => setTimeout(ok, 2000));
      continue;
    }
    if (!res.ok) throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    j = await res.json();
    break;
  }
  record({ run: seed, job: 'stream.play.jev', model: j.model ?? model, tokens: { in: j.usage?.input_tokens ?? 0, out: 0, cacheRead: 0, cacheWrite: 0 }, usd: j.usage?.cost ?? 0 });
  return { choice: j.answers?.q0?.choice, probabilities: j.answers?.q0?.probabilities ?? {} };
}

function jevPlayer(seed: string, model = 'typesafe/jev-1.14'): Player {
  let n = 0;
  return {
    name: 'jev',
    async decide(rt, s, seat) {
      const c = context(rt, s, seat);
      if (c.legal.length === 1) return { answer: c.legal[0], why: { summary: 'Only one legal move.' } };
      // Options in a turned order each call: Jev leans toward the first option.
      const turn = n++ % c.options.length;
      const order = [...c.options.slice(turn), ...c.options.slice(0, turn)];
      const state = [read('LUDIDUX_RULES'), c.state, read('LUDIDUX_NOTES')].filter(Boolean).join('\n\n');
      const j = await askJev(seed, state, `Decision "${c.prompt}" for seat ${seat}. Which option gives this seat the best chance to win (the highest final score)?`, Object.fromEntries(order.map((o) => [o.id, o.words])), model);
      const probs = j.probabilities;
      const pick = c.options.find((o) => o.id === j.choice) ?? c.options[0];
      const considered: Considered[] = c.options.map((o) => ({ choice: o.a.choice, score: Number((probs[o.id] ?? 0).toFixed(3)) })).sort((a, b) => b.score - a.score);
      return { answer: pick.a, why: { summary: `Jev rated ${pick.words} best (${Math.round((probs[pick.id] ?? 0) * 100)}%).`, considered } };
    },
  };
}

/**
 * Notepad: each model seat keeps its own notes (Thought.pad, the same notepad a person at the seat can keep) from turn to turn within a game, so
 * a plan set up over several turns is still the plan next turn, and its reads of the
 * other players carry over. Kept short; shown under "Why?" so a learner can see it.
 */
const PAD_RULES =
  'You keep a private scratchpad from turn to turn in this game (under 120 words). Rewrite it every turn with: PLAN (your current plan and the backup plans you keep open), SET UP (what earlier turns set up that later turns should cash in), OPPONENTS (for each other seat: what they seem to be going for, from what they took and hold in view, and what they are likely to do in their next turn or two), CHECK (assumptions to test against what happens next). Keep what still holds, change what the board has proved wrong, and never rely on cards you cannot see. A person watching may have typed over your scratchpad or added lines: treat their changes as suggestions from a player at the table, weigh them against the board, follow them when they hold up, and say in the scratchpad when you set one aside and why.';
const padPrompt = (pad: string) => (pad ? `\n\nYour scratchpad from your last turn:\n${pad}` : '\n\nYour scratchpad is empty: this is your first decision.');

/**
 * Finds the option a model meant: its id first, then (models often answer with what the option says, such as a space or
 * card name, instead of its id) an option whose words are exactly the reply, then the one option whose words contain it.
 * Ambiguous replies match nothing, so the caller's fallback still applies.
 */
export function fieldsOf(text: string): Record<string, string | undefined> {
  const field = (k: string) => text.match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`))?.[1];
  return { choice: field('choice'), why: field('why'), tip: field('tip'), pad: field('pad') };
}

export function matchOption<O extends { id: string; words: string }>(options: O[], choice: unknown): O | undefined {
  if (choice == null) return undefined;
  const raw = String(choice).trim();
  const byId = options.find((o) => o.id === raw) ?? options.find((o) => o.id.toLowerCase() === raw.toLowerCase());
  if (byId) return byId;
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const r = norm(raw.replace(/^[^:]{1,6}:\s*/, (m) => (options.some((o) => norm(o.id) === norm(m.slice(0, -1))) ? '' : m)));
  if (!r) return undefined;
  const exact = options.filter((o) => norm(o.words) === r);
  if (exact.length === 1) return exact[0];
  const within = options.filter((o) => ` ${norm(o.words)} `.includes(` ${r} `));
  return within.length === 1 ? within[0] : undefined;
}

type Client = { call(r: { job: string; system?: string; prompt: string; maxTokens: number; effort?: 'low' }): Promise<{ text: string; model: string; tokens: Parameters<typeof costOf>[1]; usd?: number }> };

/**
 * Bring your own strategy model: any chat model reached through a Link (packages/links), so the same seat works with
 * the person's own API key, a local LLM (LM Studio, Ollama) or a model lent by their Ovid server. Pick it with
 * LUDIDUX_PLAYER_LINK = a link id from ~/.ludidux/links.json, or "<provider>:<model>" (e.g. openrouter:google/gemma-4-31b-it,
 * ollama:gemma4). Cost comes from the provider when it reports one (OpenRouter does), else the link's price, else 0 for local.
 */
async function linkClient(spec = process.env.LUDIDUX_PLAYER_LINK ?? ''): Promise<{ client: Client; label: string }> {
  const links = await import('@ludidux/links');
  const node = await import('@ludidux/links/node');
  const { clientFor } = await import('../pipeline/link-model.js');
  const all = node.loadLinks();
  const saved = all.list.find((l) => l.id === spec) ?? (spec === '' ? links.linkFor('play', all) : undefined);
  const i = spec.indexOf(':');
  const link = saved ?? (i > 0 && links.isProvider(spec.slice(0, i)) ? node.cleanLink({ id: 'player-link', title: spec, provider: spec.slice(0, i) as never, model: spec.slice(i + 1) }) : undefined);
  if (!link) throw new Error(`LUDIDUX_PLAYER_LINK must be a saved link id or "<provider>:<model>" (got "${spec}")`);
  const keys = links.chainKeys(node.fileKeys(), links.envKeys(process.env));
  return { client: clientFor(link, { keys, household: node.loadHousehold() }) as unknown as Client, label: link.title || link.model };
}

function claudePlayer(seed: string, model: string, name: string, make?: () => Promise<{ client: Client; label: string }>): Player {
  let client: Client | undefined;
  let decisions = 0;
  let pad = '';
  return {
    name,
    notepad: { get: () => pad, set: (t: string) => void (pad = t.slice(0, 3000)) },
    async decide(rt, s, seat) {
      const c = context(rt, s, seat);
      if (c.legal.length === 1) return { answer: c.legal[0], why: { summary: 'Only one legal move.' } };
      const cap = Number(process.env.LUDIDUX_PLAYER_CAP ?? 10);
      if (monthSpent('stream.play.claude') >= cap) throw new Error(`Claude player allowance reached ($${cap} this month)`);
      const system = [
        'You are playing a board game as one seat, and teaching a learner who watches. You see only what your seat can see.',
        read('LUDIDUX_RULES') ? `The rules:\n${read('LUDIDUX_RULES')}` : '',
        read('LUDIDUX_NOTES') ? `Strategy notes:\n${read('LUDIDUX_NOTES')}` : '',
        PAD_RULES,
        'Answer with JSON only: {"choice": "<option id>", "why": "<one or two plain sentences: the plan behind this move>", "tip": "<one short lesson a learner can reuse>", "pad": "<your rewritten scratchpad>"}',
      ].filter(Boolean).join('\n\n');
      // Jev as an add-on (LUDIDUX_JEV_HINT=1): a fraction-of-a-cent quick judge rates the options first; the model sees its
      // top three as a second opinion, not an order. Options are turned each call because Jev leans to the first one.
      let hint = '';
      if (process.env.LUDIDUX_JEV_HINT === '1' && c.options.length > 2) {
        const turn = decisions++ % c.options.length;
        const order = [...c.options.slice(turn), ...c.options.slice(0, turn)];
        const j = await askJev(seed, [read('LUDIDUX_RULES'), c.state, pad ? `Notepad:\n${pad}` : ''].filter(Boolean).join('\n\n'), `Seat ${seat}: which option is best now?`, Object.fromEntries(order.map((o) => [o.id, o.words]))).catch(() => null);
        if (j) {
          const top = Object.entries(j.probabilities).sort((a, b) => b[1] - a[1]).slice(0, 3);
          hint = `\n\nA quick judge's second opinion (weigh it, don't just follow it): ${top.map(([id, pr]) => `${id} ${Math.round(pr * 100)}%`).join(', ')}.`;
        }
      }
      const prompt = `${c.state}${padPrompt(pad)}${hint}\n\nDecision "${c.prompt}". Options:\n${c.options.map((o) => `${o.id}: ${o.words}`).join('\n')}`;
      client ??= make ? (await make()).client : (new AnthropicModel(model) as unknown as Client);
      const reply = await client.call({ job: 'stream.play.claude', system, prompt, maxTokens: 3000, effort: 'low' });
      const usd = reply.usd ?? costOf(reply.model, reply.tokens);
      record({ run: seed, job: 'stream.play.claude', model: reply.model, tokens: reply.tokens, usd });
      let out: { choice?: string; why?: string; tip?: string; pad?: string } = {};
      try {
        out = JSON.parse(reply.text.slice(reply.text.indexOf('{'), reply.text.lastIndexOf('}') + 1));
      } catch {
        // Broken JSON (fenced, cut off, stray quotes): pull the fields out one by one.
        out = fieldsOf(reply.text);
      }
      if (out.pad) pad = String(out.pad).slice(0, 1500);
      const pick = matchOption(c.options, out.choice);
      if (!pick) return { answer: c.legal[0], why: { summary: 'The model gave no usable choice; took the first option.', notes: reply.text.slice(0, 500) } };
      return { answer: pick.a, why: { summary: out.why ?? `Chose ${pick.words}.`, notes: out.tip ? `Tip: ${out.tip}` : undefined, ...(pad ? { pad } : {}) } };
    },
  };
}

/**
 * Coach: the search player picks the move (quick playouts, free), then Claude explains
 * the plan behind it and gives a learner tip. The words follow the move actually made,
 * never a different one; the playout scores are shown to Claude as evidence.
 */
function coachPlayer(seed: string, model: string, name: string): Player {
  let lastTip = '';
  let pad = '';
  const search = rolloutPlayer(seed, { samples: 6, depth: 10 }, 'rollout');
  return {
    name,
    notepad: { get: () => pad, set: (t: string) => void (pad = t.slice(0, 3000)) },
    async decide(rt, s, seat) {
      const d = search.decide(rt, s, seat) as Awaited<ReturnType<Player['decide']>>;
      const c = context(rt, s, seat);
      if (c.legal.length === 1) return d;
      const cap = Number(process.env.LUDIDUX_PLAYER_CAP ?? 10);
      if (monthSpent('stream.play.claude') >= cap) return { ...d, why: { ...d.why!, notes: `(No explanation: Claude allowance of $${cap} this month reached.)` } };
      const chosen = describeOption(s, d.answer.choice);
      const top = (d.why?.considered ?? []).slice(0, 4).map((x) => `${describeOption(s, x.choice)}: ${x.score.toFixed(1)}`).join('\n');
      const system = [
        'You are a board game coach sitting beside a learner. A search player has already chosen the move for this seat by playing quick test games from each option. Explain, in plain words a learner can follow, the plan that makes the chosen move good here, using only what this seat can see and the rules. Do not argue for a different move. If the reason is unclear, say what the move sets up. If the test games favour this move although it does not fit the plan you can see, say that plainly ("the test games preferred this, though the plan points elsewhere") and give no tip rather than invent a lesson to justify it. Do not repeat the previous tip.',
        read('LUDIDUX_RULES') ? `The rules:\n${read('LUDIDUX_RULES')}` : '',
        PAD_RULES,
        'Answer with JSON only: {"why": "<one or two plain sentences>", "tip": "<one short lesson a learner can reuse, or empty>", "pad": "<your rewritten scratchpad>"}',
      ].filter(Boolean).join('\n\n');
      const prompt = `${c.state}${padPrompt(pad)}\n\nDecision "${c.prompt}". Options:\n${c.options.map((o) => o.words).join('\n')}${lastTip ? `\n\nYour previous tip (do not repeat it): ${lastTip}` : ''}\n\nChosen: ${chosen}\nTest-game results for the best options (score against the leader, higher is better):\n${top}`;
      try {
        const reply = await new AnthropicModel(model).call({ job: 'stream.play.claude', system, prompt, maxTokens: 2000, effort: 'low' });
        record({ run: seed, job: 'stream.play.claude', model: reply.model, tokens: reply.tokens, usd: costOf(reply.model, reply.tokens) });
        const out = JSON.parse(reply.text.slice(reply.text.indexOf('{'), reply.text.lastIndexOf('}') + 1)) as { why?: string; tip?: string; pad?: string };
        if (out.tip) lastTip = out.tip;
        if (out.pad) pad = String(out.pad).slice(0, 1500);
        return { answer: d.answer, why: { summary: out.why ?? d.why!.summary, notes: out.tip ? `Tip: ${out.tip}` : undefined, ...(pad ? { pad } : {}), considered: d.why?.considered } };
      } catch (e) {
        return { ...d, why: { ...d.why!, notes: `(No explanation: ${(e as Error).message.slice(0, 120)})` } };
      }
    },
  };
}

registerPlayer({ id: 'jev', label: 'Jev (quick, cheap)', about: 'A fast decision model picks one of the listed options from what its seat can see. Gives a ranking, not words.', sync: false, paid: true, make: (seed) => jevPlayer(seed) });
registerPlayer({ id: 'own-model', label: 'Your own model (key, local or Ovid)', about: 'The same player as Claude Haiku/Sonnet (tips, notepad, reasons), on any chat model you wire up: your own API key, a local LLM, or one your Ovid server lends. Set LUDIDUX_PLAYER_LINK.', sync: false, paid: true, make: (seed) => claudePlayer(seed, '', 'own-model', () => linkClient()) });
registerPlayer({ id: 'claude-haiku', label: 'Claude Haiku (explains)', about: 'Picks from what its seat can see and says why in plain words, with a tip for a learner.', sync: false, paid: true, make: (seed) => claudePlayer(seed, 'claude-haiku-5-5', 'claude-haiku') });
registerPlayer({ id: 'claude-sonnet', label: 'Claude Sonnet (explains well)', about: 'As Haiku, with deeper play and clearer teaching. Costs more per move.', sync: false, paid: true, make: (seed) => claudePlayer(seed, 'claude-sonnet-5-6', 'claude-sonnet') });
registerPlayer({ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (older)', about: 'The older Sonnet, kept to compare with runs before 26 Dec 2026.', sync: false, paid: true, make: (seed) => claudePlayer(seed, 'claude-sonnet-5-5', 'claude-sonnet-5-5') });
registerPlayer({ id: 'coach-haiku', label: 'Search + Haiku coach', about: 'Quick playouts choose the move (strong, free); Claude Haiku explains the plan and gives a tip.', sync: false, paid: true, make: (seed) => coachPlayer(seed, 'claude-haiku-5-5', 'coach-haiku') });
registerPlayer({ id: 'coach-sonnet', label: 'Search + Sonnet coach', about: 'Quick playouts choose the move; Claude Sonnet explains the plan and gives a tip. Clearer teaching, costs more.', sync: false, paid: true, make: (seed) => coachPlayer(seed, 'claude-sonnet-5-6', 'coach-sonnet') });

/** Jev as plan judge: given the position and the notepad, which strategies still hold up? Percentages back, one call. */
let judged = 0;
export const jevJudge = async (seed: string, state: string, plans: { id: string; text: string }[], seat: SeatId): Promise<Record<string, number>> => {
  const turn = judged++ % plans.length;
  const order = [...plans.slice(turn), ...plans.slice(0, turn)];
  const j = await askJev(seed, [read('LUDIDUX_RULES'), state].filter(Boolean).join('\n\n'), `Seat ${seat}: given this position and what the other seats seem to be going for, which of these strategies holds up best from here on? A strategy for an earlier stage of the game than the current one no longer applies. A strategy that another seat is gathering for too will be contested, so it pays less. Keep more than one way to score open.`, Object.fromEntries(order.map((p) => [p.id, p.text])));
  return j.probabilities;
};

/** The model behind a player kind, for the ratings record. */
export function modelOf(kind: string): string {
  return ({ 'claude-haiku': 'claude-haiku-5-5', 'claude-sonnet': 'claude-sonnet-5-6', 'claude-sonnet-5-5': 'claude-sonnet-5-5', 'coach-haiku': 'claude-haiku-5-5', 'coach-sonnet': 'claude-sonnet-5-6', jev: 'typesafe/jev-1.14' } as Record<string, string>)[kind] ?? '';
}
