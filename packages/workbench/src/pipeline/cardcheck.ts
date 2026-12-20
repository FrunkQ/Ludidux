// Card checks for the referee stage, for any game (no gold pack needed).
//
// A pack can hold every card of the sheet and still leave some of them doing
// nothing (a stub that only moves the card to the discard) or doing less than the
// card says. Batch runs on a worker-placement game showed both: all 48 cards
// present, 11 of them stubs. Random playouts make the cards get chosen (played,
// picked, assigned to); for each choice we record what changed before control
// passes to another seat, leaving out the chosen card's own move. From that:
//   - inert cards: chosen several times, never changed anything (a repair finding);
//   - a plain description per card ("you gain 4 gold; each other player loses 1
//     cleric"), which a cheap judge compares with the card's text on the sheet;
//   - the same judge compares a card plan written before encoding with the sheet.

import { createHash } from 'node:crypto';
import { Runtime, applyAnswer, newGame, run, type GamePack, type GameState } from '@ludidux/core';
import { makeBot } from '@ludidux/referee';
import { fenced, type Ledger, type ModelClient } from './model.js';

export interface CardActivity {
  slot: string;
  /** Times a player chose it (played it, picked it, assigned to it). */
  chosen: number;
  /** Times that choice changed something besides the card itself. */
  acted: number;
  /** The commonest changes, in words relative to the chooser, with how often they happened. */
  typical: string[];
}

type Snap = Map<string, number>;

/** Counters and zone sizes, named relative to the chooser ("your gold", "others' hand"). */
function snap(s: GameState, me: string): Snap {
  const m: Snap = new Map();
  const rel = (key: string) => {
    const [base, owner] = key.split('@');
    if (!owner) return base;
    if (owner === me) return `your ${base}`;
    if (s.seats.includes(owner)) return `others' ${base}`;
    return null; // a zone belonging to a component: layout, not effect
  };
  for (const [k, v] of Object.entries(s.counters)) {
    const r = rel(k);
    if (r) m.set(r, (m.get(r) ?? 0) + v);
  }
  for (const z of Object.values(s.zones)) {
    const r = rel(z.id);
    if (r) m.set(`${r} (cards)`, (m.get(`${r} (cards)`) ?? 0) + z.items.length);
  }
  return m;
}

function delta(a: Snap, b: Snap): string[] {
  const keys = new Set([...a.keys(), ...b.keys()]);
  const out: string[] = [];
  for (const k of [...keys].sort()) {
    const d = (b.get(k) ?? 0) - (a.get(k) ?? 0);
    if (d) out.push(`${k} ${d > 0 ? '+' : ''}${d}`);
  }
  return out;
}

/** Play random games and record, per chosen card slot, what choosing it changed. */
export function cardActivity(pack: GamePack, opts: { seats?: number; games?: number; seed?: string; maxAnswers?: number } = {}): CardActivity[] {
  const rt = new Runtime(pack);
  const seats = Math.max(pack.players.min, Math.min(pack.players.max, opts.seats ?? 3));
  const stats = new Map<string, { chosen: number; acted: number; changes: Map<string, number> }>();
  for (let g = 0; g < (opts.games ?? 20); g++) {
    const seed = `${opts.seed ?? 'cards'}-${g}`;
    const s = newGame(rt, seed, seats);
    run(rt, s);
    const bots = Object.fromEntries(s.seats.map((x) => [x, makeBot('random', `${seed}:${x}`)]));
    // Every pick opens a window; a follow-up pick keeps the earlier ones open, so an effect is credited to all of them.
    type Win = { slot: string; comp: string; seat: string; before: Snap; from: string; steps: number };
    let wins: Win[] = [];
    const closeAll = () => {
      for (const w of wins) closeOne(w);
      wins = [];
    };
    const closeOne = (open: Win) => {
      const after = snap(s, open.seat);
      // Leave out the chosen card's own move (a card played to the discard is not an effect).
      const to = s.where[open.comp];
      const label = (zid: string) => {
        const [base, owner] = zid.split('@');
        return !owner ? `${base} (cards)` : owner === open!.seat ? `your ${base} (cards)` : s.seats.includes(owner) ? `others' ${base} (cards)` : null;
      };
      const before = new Map(open.before);
      const lf = label(open.from), lt = to ? label(to) : null;
      if (lf && lt && lf !== lt) {
        before.set(lf, (before.get(lf) ?? 0) - 1);
        before.set(lt, (before.get(lt) ?? 0) + 1);
      }
      const d = delta(before, after);
      // A card that ends up with another player (placed on them) did something.
      if (lt && lt.startsWith(`others'`) && lf !== lt) d.push(`card moved to ${lt}`);
      const st = stats.get(open.slot) ?? { chosen: 0, acted: 0, changes: new Map() };
      st.chosen++;
      if (d.length) st.acted++;
      for (const c of d) st.changes.set(c, (st.changes.get(c) ?? 0) + 1);
      stats.set(open.slot, st);
    };
    for (let i = 0; i < (opts.maxAnswers ?? 1500) && !s.result && s.prompts.length; i++) {
      const seat = s.prompts[0].seat;
      const a = bots[seat].choose(rt, s, seat);
      const c = typeof a.choice === 'string' ? a.choice : Array.isArray(a.choice) && a.choice.length === 1 && typeof a.choice[0] === 'string' ? a.choice[0] : null;
      const isComp = !!(c && s.components[c]);
      // The window stays open while other seats answer the card (give, pay, discard from their own zones);
      // it ends when another seat picks from outside its own zones (its own turn), or after 6 answers.
      const ownZone = isComp && s.zones[s.where[c!]]?.owner === seat;
      // The chooser's follow-up picks within 2 answers (a target, a space to copy) belong to the card; a later pick of theirs, or another player's pick outside its own zones (the next turn), starts afresh.
      const first = wins[0];
      const last = wins[wins.length - 1];
      if (first && (first.steps >= 6 || (isComp && (seat === first.seat ? last.steps >= 2 : !ownZone)))) closeAll();
      if (isComp && !(seat !== wins[0]?.seat && wins.length && ownZone)) wins.push({ slot: s.components[c!].slot, comp: c!, seat, before: snap(s, seat), from: s.where[c!], steps: 0 });
      try {
        applyAnswer(rt, s, a);
      } catch {
        break;
      }
      for (const w of wins) w.steps++;
    }
    closeAll();
  }
  return [...stats.entries()].map(([slot, st]) => ({
    slot,
    chosen: st.chosen,
    acted: st.acted,
    typical: [...st.changes.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 5).map(([c, n]) => `${c} (${n} of ${st.chosen})`),
  }));
}

interface SheetCard {
  slot: string;
  note?: string;
}

/** Cards that should do something (they have a note on the sheet, or the pack gives them an effect) but never changed anything when chosen. */
export function inertCards(activity: CardActivity[], sheet: { components?: SheetCard[] }, opts: { minChosen?: number } = {}): string[] {
  const noted = new Set((sheet.components ?? []).filter((c) => c.note).map((c) => c.slot));
  return activity.filter((a) => (noted.size === 0 || noted.has(a.slot)) && a.chosen >= (opts.minChosen ?? 2) && a.acted === 0).map((a) => a.slot).sort();
}

/** What a card did in the playouts, in plain words. */
export function describeCard(a: CardActivity): string {
  return a.acted ? `When chosen (${a.chosen} times): ${a.typical.join('; ')}.` : `When chosen (${a.chosen} times): nothing changed besides the card itself.`;
}

/**
 * Descriptions for a judge, with the noise taken out: changes that come with choosing almost any card
 * (an agent leaving the pool) and changes seen in under a quarter of the times it was chosen (moves that
 * came after it, other players' turns). A cheap judge reads every extra line as a mismatch.
 */
/** One recorded change in plain words, or null for changes away from the players (a deck or supply). */
export function plainChange(t: string): string | null {
  const m = /^(your|others') (.+?) ([+-]\d+)(?: \((\d+) of (\d+)\))?$/.exec(t);
  if (!m) return null;
  const [, who, what, d, n, of] = m;
  const amount = Math.abs(Number(d));
  const card = / \(cards\)$/.exec(what);
  const name = what.replace(/ \(cards\)$/, '');
  const subject = who === 'your' ? 'the chooser' : 'other players';
  const verb = Number(d) > 0 ? (who === 'your' ? 'gains' : 'gain') : who === 'your' ? 'loses' : 'lose';
  const thing = card ? `${amount} card${amount === 1 ? '' : 's'} ${Number(d) > 0 ? 'into' : 'from'} ${name}` : `${amount} ${name}`;
  const when = n && of && Number(n) < Number(of) * 0.6 ? ' (sometimes)' : '';
  return `${subject} ${verb} ${thing}${when}`;
}

export function describeCards(act: CardActivity[]): Record<string, string> {
  const parse = (t: string) => /^(.*) \((\d+) of (\d+)\)$/.exec(t);
  const common = new Map<string, number>();
  for (const a of act) for (const k of new Set(a.typical.map((t) => parse(t)?.[1] ?? t))) common.set(k, (common.get(k) ?? 0) + 1);
  const everywhere = new Set([...common].filter(([, n]) => act.length >= 5 && n >= act.length * 0.6).map(([k]) => k));
  const out: Record<string, string> = {};
  for (const a of act) {
    const keep = a.typical.filter((t) => {
      const m = parse(t);
      return !m || (!everywhere.has(m[1]) && Number(m[2]) >= Number(m[3]) * 0.25);
    });
    // Plain words: a cheap judge reads "the chooser gains 2 fighter" well and "your fighter +2 (84 of 99)" badly.
    const said = keep.map(plainChange).filter((s): s is string => !!s);
    if (said.length) {
      out[a.slot] = `When chosen: ${said.join('; ')}.`;
      continue;
    }
    const rare = a.typical.filter((t) => !everywhere.has(parse(t)?.[1] ?? t)).slice(0, 3);
    out[a.slot] = keep.length ? describeCard({ ...a, typical: keep }) : rare.length ? `When chosen (${a.chosen} times): only now and then: ${rare.join('; ')}.` : describeCard({ ...a, acted: 0 });
  }
  return out;
}

// ---------------------------------------------------------------- judges

export interface CardQuestion {
  slot: string;
  /** The card's text on the sheet. */
  note: string;
  /** What the pack does (from playouts), or what the model plans to do (before encoding). */
  does: string;
}
export interface CardVerdict {
  agree: 'yes' | 'no' | 'unknown';
  model: string;
  usd: number;
  /** The judge's probability of no, where it gives one. */
  pNo?: number;
}
export interface CardJudge {
  readonly model: string;
  judge(q: CardQuestion): Promise<CardVerdict>;
}

const QUESTION = 'Does the program do everything the card text says? Parts marked sometimes depend on a choice or on the game state.';
const ask = (q: CardQuestion) => `Card text: ${q.note}\nWhat the program does: ${q.does}`;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

/** Jev through OpenRouter's Choice endpoint (OPENROUTER_API_KEY); every call goes in the ledger. */
export class JevCardJudge implements CardJudge {
  constructor(readonly model = 'typesafe/jev-1.14', private readonly opts: { ledger?: Ledger; run?: string } = {}, readonly sureNo = 0.9) {}
  async judge(q: CardQuestion): Promise<CardVerdict> {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error('OPENROUTER_API_KEY is not set');
    const criteria: Record<string, string> = { yes: 'Yes, every part of the card text is done', no: 'No, some part of the card text is not done or is done differently' };
    const order = Object.keys(criteria).sort((a, b) => hash(q.slot + a).localeCompare(hash(q.slot + b)));
    const body = { model: this.model, state: ask(q), questions: { q0: { type: 'choice', instructions: QUESTION, criteria: Object.fromEntries(order.map((k) => [k, criteria[k]])) } }, provider: { data_collection: 'deny' } };
    for (let attempt = 0; ; attempt++) {
      const res = await fetch('https://openrouter.ai/api/v1/systemone', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if ((res.status === 429 || res.status === 529) && attempt < 2) {
        await new Promise((ok) => setTimeout(ok, Math.min(30, Number(res.headers.get('retry-after') ?? 2)) * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = (await res.json()) as { model?: string; answers?: { q0?: { choice?: string; probabilities?: Record<string, number> } }; usage?: { cost?: number; total_cost?: number; input_tokens?: number; prompt_tokens?: number } };
      const usd = j.usage?.cost ?? j.usage?.total_cost ?? 0;
      const model = j.model ?? this.model;
      this.opts.ledger?.charge(this.opts.run ?? 'card-check', `card-check.${q.slot}`, model, usd, j.usage?.input_tokens ?? j.usage?.prompt_tokens ?? 0);
      const c = j.answers?.q0?.choice;
      // Only a sure no counts: on descriptions gathered from random play the judge leans to no.
      const pNo = j.answers?.q0?.probabilities?.no ?? (c === 'no' ? 1 : 0);
      return { agree: c === 'yes' ? 'yes' : c === 'no' ? (pNo >= this.sureNo ? 'no' : 'unknown') : 'unknown', model, usd, pNo };
    }
  }
}

/** A Claude model behind the pipeline's model client; calls go through the ledger and its cap. */
export class ClientCardJudge implements CardJudge {
  constructor(private readonly client: ModelClient, private readonly ledger: Ledger, private readonly run = 'card-check') {}
  get model() {
    return this.client.model;
  }
  async judge(q: CardQuestion): Promise<CardVerdict> {
    const req = { job: `card-check.${q.slot}`, system: 'You check board game rule packs against card texts.', prompt: `${ask(q)}\n\n${QUESTION}\nReply with JSON only, in one \`\`\`json block: {"agree": "yes" | "no" | "unknown"}.`, maxTokens: 500, effort: 'low' as const };
    this.ledger.check(this.client.model, req);
    const reply = await this.client.call(req);
    const e = this.ledger.record(this.run, req, reply);
    let a: { agree?: string } = {};
    try {
      a = JSON.parse(fenced(reply.text, 'json')[0] ?? reply.text);
    } catch {
      /* unreadable: unknown */
    }
    return { agree: a.agree === 'yes' ? 'yes' : a.agree === 'no' ? 'no' : 'unknown', model: reply.model, usd: e.usd };
  }
}

/** A free stand-in: answers with the given function (default: "no" when the pack did nothing, else "yes"). */
export class FakeCardJudge implements CardJudge {
  readonly model = 'fake';
  constructor(private readonly answer: (q: CardQuestion) => CardVerdict['agree'] = (q) => (/nothing changed/.test(q.does) ? 'no' : 'yes')) {}
  async judge(q: CardQuestion): Promise<CardVerdict> {
    return { agree: this.answer(q), model: 'fake', usd: 0 };
  }
}

/** Judge every card that has a note against what the pack (or the plan) says it does; returns the mismatches. */
export async function checkCards(sheet: { components?: SheetCard[] }, does: Record<string, string>, judge: CardJudge): Promise<{ slot: string; note: string; does: string }[]> {
  const out: { slot: string; note: string; does: string }[] = [];
  for (const c of sheet.components ?? []) {
    if (!c.note || !does[c.slot]) continue;
    const v = await judge.judge({ slot: c.slot, note: c.note, does: does[c.slot] });
    if (v.agree === 'no') out.push({ slot: c.slot, note: c.note, does: does[c.slot] });
  }
  return out;
}

/** The card plan a spec reply gives (a ```cards block holding JSON: slot -> one line), or {}. */
export function cardPlan(text: string): Record<string, string> {
  const m = /```cards\r?\n([\s\S]*?)```/.exec(text);
  if (!m) return {};
  try {
    const j = JSON.parse(m[1]) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  } catch {
    return {};
  }
}
