// Item ingestion: cards, tiles and board spaces, for any game.
//
// The usual failure is too little context: a model asked about one card does not know what in the game
// that card can touch. So once the core rules are written (3a), the model writes a game systems brief
// (3b): every variable thing and how it can change, who can be affected, how each kind of component is
// used, and the Kit helpers that apply. Items are then read in batches with the brief (3c), each into a
// structured line, and a cheap judge compares every line with the item's own words through a fixed
// series of questions. A "no" goes back to the model with the question that failed; "don't know", or
// answers that contradict each other, go on the ambiguity list for the person to rule on.

import { createHash } from 'node:crypto';
import { fenced, retryOnConnection } from './model.js';
import type { Ledger, ModelClient } from './model.js';

export interface ItemEffect {
  /** The resource, token, track or component, in the brief's names. */
  what: string;
  /** How it changes: gain, spend, pay, steal, convert, give, draw, discard, move, score... */
  change: string;
  /** A number, or words such as "2 in any mix of A/B". */
  amount: string;
  /** you, one opponent, each opponent, all players, the owner... */
  who: string;
  /** Where it comes from: the supply, the deck, a face-up display, a discard pile, your hand, another player, a card or space, nowhere (made by the rule). */
  from?: string;
  /** Where it goes: you, another player, the supply, a discard pile, a card or space, nowhere (removed from the game or the score). */
  to?: string;
}
export interface ItemLine {
  slot: string;
  /** When it happens: when placed, when played, when bought, start of round, end of game... */
  timing: string;
  cost: string;
  effects: ItemEffect[];
  /** Who chooses what, and whether a mix is free or fixed; "none" when there is no choice. */
  choices: string;
  conditions: string;
  /** once, ongoing, or end of game. */
  lasts: string;
  /** A line the model wrote as plain words instead of JSON (kept as written). */
  text?: string;
}
export interface SheetItem {
  slot: string;
  note: string;
}

/** Items in batches for 3c (10 to 15 a call keeps each reply short and the brief in view). */
export function itemBatches<T>(items: T[], size = 12): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const BRIEF_ASK = `Write a game systems brief for this game, from the core rules above and the rulebook, in one \`\`\`markdown block. It is the context for reading every card, tile and board space later, so be complete:
1. Every variable thing: resources, tokens, tracks, victory points, components held or in play (cards, tiles, dice or anything else). For each, every way it can change (gain, spend, pay, steal, convert, give to an opponent, draw, discard) and its limits.
2. Who can be affected by an item: you, one opponent you choose, each opponent, all players, an owner.
3. How each kind of component is used in this game: held in hand, kept face up in a tableau, played once, an ongoing effect, scored at the end, a board space (with an owner, and what the owner gets).
4. The Kit helpers from the helper menu that fit these mechanisms.`;

/** The 3c ask for one batch of items. */
export function itemsAsk(brief: string, batch: SheetItem[]): string {
  return `Game systems brief:
${brief}

For each item below, write what it does as one structured line, using the brief's names for resources and players. Read every part of the item's words: an opponent part, a second option, a cost, and "/" (a free mix, not a fixed split) are easy to drop. Write only what this item itself does: leave out rules shared by every item of its kind (a space must be empty, supply limits, refilling a display), which the core rules already cover. For every effect say where it comes from and where it goes, as the item's words say: "draw" from a deck, "take" from a face-up display and "gain" from the supply are different rules.
Return JSON in one \`\`\`items block: [{"slot": "...", "timing": "when placed | when played | when bought | start of round | end of game | ...", "cost": "what must be paid or given up, or none", "effects": [{"what": "resource or component", "change": "gain | spend | pay | steal | convert | give | draw | discard | move | score", "amount": "2, or 2 in any mix of A/B", "who": "you | one opponent | each opponent | all players | owner", "from": "the supply | the deck | a face-up display | a discard pile | your hand | another player | a card or space | nowhere", "to": "you | another player | the supply | a discard pile | a card or space | nowhere"}], "choices": "who chooses what, fixed or any mix, or none", "conditions": "what must be true to use it, or none", "lasts": "once | ongoing | end of game"}]
Items:
${batch.map((x) => `- ${x.slot}: ${x.note}`).join('\n')}`;
}

/** The structured lines a 3c reply gives (a ```items block), or []. */
export function parseItems(text: string): ItemLine[] {
  const b = fenced(text, 'items')[0];
  if (!b) return [];
  try {
    const a = JSON.parse(b) as unknown;
    return Array.isArray(a) ? (a.filter((x) => x && typeof x === 'object' && typeof (x as ItemLine).slot === 'string') as ItemLine[]) : [];
  } catch {
    // Plain lines, "- slot: what it does" (a correction reply once came back so): kept as written.
    return [...b.matchAll(/^-\s*([\w-]+):\s*(.+)$/gm)].map((m) => ({ slot: m[1], timing: '', cost: '', effects: [], choices: '', conditions: '', lasts: '', text: m[2].trim() }));
  }
}

/** A structured line in plain words, for the judge and for the encode prompt. */
export function renderItem(l: ItemLine): string {
  if (l.text) return l.text;
  const fx = (l.effects ?? []).map((e) => `${e.who} ${e.change} ${e.amount} ${e.what}${e.from ? ` from ${e.from}` : ''}${e.to ? ` to ${e.to}` : ''}`.replace(/\s+/g, ' ').trim());
  const parts = [`Timing: ${l.timing || 'not given'}.`, `Effects: ${fx.length ? fx.join('; ') : 'none'}.`];
  if (l.cost && !/^none$/i.test(l.cost)) parts.push(`Cost: ${l.cost}.`);
  if (l.choices && !/^none$/i.test(l.choices)) parts.push(`Choices: ${l.choices}.`);
  if (l.conditions && !/^none$/i.test(l.conditions)) parts.push(`Conditions: ${l.conditions}.`);
  parts.push(`Lasts: ${l.lasts || 'once'}.`);
  return parts.join(' ');
}

// ---------------------------------------------------------------- validation

/** The fixed series: each asked so that "yes" means the same. */
export const ITEM_QUESTIONS: { id: string; text: string }[] = [
  { id: 'Q1', text: 'Is every resource or thing named in the card text also in our rule, with the same amount?' },
  { id: 'Q2', text: 'Does our rule give no gain, loss or payment that the card text does not give?' },
  { id: 'Q3', text: 'Are the same players affected: you, one opponent, each opponent, all players, the owner?' },
  { id: 'Q4', text: 'Is the timing the same: now, ongoing, or at the end of the game?' },
  { id: 'Q5', text: 'Are the choices the same: who chooses, and is a mix free or fixed in both?' },
  { id: 'Q6', text: "Are all the card's own costs and conditions in our rule?" },
  { id: 'Q7', text: 'Overall, do the card text and our rule describe the same rule?' },
];
export const ITEM_HINTS = 'Common faults: the part for opponents dropped; "/" (a free mix) read as a fixed split; a second option ("or") dropped; a cost dropped; a different amount. Different words for the same thing are fine, and so are general rules of the game added to our rule (a space must be empty, supply limits, refills, where a taken card comes from).';

export type Answer = 'yes' | 'no' | 'unknown';
export interface ItemVerdict {
  answers: Record<string, Answer>;
  /** The judge's probability of no per question, where it gives one. */
  pNo?: Record<string, number>;
  model: string;
  usd: number;
}
export interface ItemJudge {
  readonly model: string;
  judge(card: string, ours: string, slot: string): Promise<ItemVerdict>;
}

/**
 * What to do with a verdict. Any "don't know", or an overall answer that contradicts the detail
 * (all details the same but overall no), is a question for the person; any detailed "no" goes back to
 * the model with the questions that failed; else the line stands.
 */
export function classify(v: ItemVerdict): { status: 'ok' | 'fix' | 'ask'; failed: string[] } {
  const detail = ITEM_QUESTIONS.filter((q) => q.id !== 'Q7');
  const failed = ITEM_QUESTIONS.filter((q) => v.answers[q.id] === 'no').map((q) => q.id);
  if (ITEM_QUESTIONS.some((q) => v.answers[q.id] === 'unknown')) return { status: 'ask', failed };
  const detailNo = detail.some((q) => v.answers[q.id] === 'no');
  if (!detailNo && v.answers.Q7 === 'no') return { status: 'ask', failed };
  if (detailNo) return { status: 'fix', failed };
  return { status: 'ok', failed };
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const CRITERIA: Record<Answer, string> = { yes: 'Yes, the same', no: 'No, they differ', unknown: "Don't know: the card text is unclear here" };

/** Jev through OpenRouter's Choice endpoint (OPENROUTER_API_KEY): all seven questions in one call, charged to the ledger. */
export class JevItemJudge implements ItemJudge {
  /**
   * sureNo: a "no" counts only when the judge is at least this sure. Measured on 40 correct lines and 36 with a planted
   * fault (Dec 2026): correct lines never went above 0.76, faulty ones were 0.89 or more on some question in 34 of 36.
   */
  constructor(readonly model = 'typesafe/jev-1.14', private readonly opts: { ledger?: Ledger; run?: string } = {}, readonly sureNo = 0.8) {}
  async judge(card: string, ours: string, slot: string): Promise<ItemVerdict> {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error('OPENROUTER_API_KEY is not set');
    const order = (Object.keys(CRITERIA) as Answer[]).sort((a, b) => hash(slot + a).localeCompare(hash(slot + b)));
    const questions = Object.fromEntries(ITEM_QUESTIONS.map((q) => [q.id, { type: 'choice', instructions: `${q.text} ${ITEM_HINTS}`, criteria: Object.fromEntries(order.map((k) => [k, CRITERIA[k]])) }]));
    const body = { model: this.model, state: `Card text: ${card}\nOur rule: ${ours}`, questions, provider: { data_collection: 'deny' } };
    for (let attempt = 0; ; attempt++) {
      const res = await retryOnConnection(() => fetch('https://openrouter.ai/api/v1/systemone', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
      if ((res.status === 429 || res.status === 529) && attempt < 2) {
        await new Promise((ok) => setTimeout(ok, Math.min(30, Number(res.headers.get('retry-after') ?? 2)) * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = (await res.json()) as { model?: string; answers?: Record<string, { choice?: string; probabilities?: Record<string, number> }>; usage?: { cost?: number; input_tokens?: number } };
      const usd = j.usage?.cost ?? 0;
      const model = j.model ?? this.model;
      this.opts.ledger?.charge(this.opts.run ?? 'item-check', `item-check.${slot}`, model, usd, j.usage?.input_tokens ?? 0);
      const answers = Object.fromEntries(ITEM_QUESTIONS.map((q) => {
        const a = j.answers?.[q.id];
        const c = a?.choice;
        if (c === 'no') return [q.id, (a?.probabilities?.no ?? 1) >= this.sureNo ? 'no' : 'yes'];
        return [q.id, c === 'yes' ? 'yes' : 'unknown'];
      })) as Record<string, Answer>;
      const pNo = Object.fromEntries(ITEM_QUESTIONS.map((q) => [q.id, j.answers?.[q.id]?.probabilities?.no ?? 0]));
      return { answers, pNo, model, usd };
    }
  }
}

/** A Claude model behind the pipeline's model client; calls go through the ledger and its cap. */
export class ClientItemJudge implements ItemJudge {
  constructor(private readonly client: ModelClient, private readonly ledger: Ledger, private readonly run = 'item-check') {}
  get model() {
    return this.client.model;
  }
  async judge(card: string, ours: string, slot: string): Promise<ItemVerdict> {
    const req = {
      job: `item-check.${slot}`,
      system: 'You check board game rules against the words on a card, tile or board space.',
      prompt: `Card text: ${card}\nOur rule: ${ours}\n\n${ITEM_HINTS}\nAnswer each question yes, no or unknown:\n${ITEM_QUESTIONS.map((q) => `${q.id}: ${q.text}`).join('\n')}\nReply with JSON only, in one \`\`\`json block: {"Q1": "yes|no|unknown", ...}`,
      maxTokens: 400,
      effort: 'low' as const,
    };
    this.ledger.check(this.client.model, req);
    const reply = await this.client.call(req);
    const e = this.ledger.record(this.run, req, reply);
    let a: Record<string, string> = {};
    try {
      a = JSON.parse(fenced(reply.text, 'json')[0] ?? reply.text);
    } catch {
      /* unreadable: all unknown */
    }
    const answers = Object.fromEntries(ITEM_QUESTIONS.map((q) => [q.id, a[q.id] === 'yes' || a[q.id] === 'no' ? a[q.id] : 'unknown'])) as Record<string, Answer>;
    return { answers, model: this.client.model, usd: e.usd };
  }
}

/** For tests and dry runs: a fixed answer per question, by default "no" to everything when the rule is empty, else "yes". */
export class FakeItemJudge implements ItemJudge {
  readonly model = 'fake';
  constructor(private readonly answer: (card: string, ours: string, slot: string) => Partial<Record<string, Answer>> = (_c, ours) => (/Effects: none/.test(ours) ? { Q1: 'no', Q7: 'no' } : {})) {}
  async judge(card: string, ours: string, slot: string): Promise<ItemVerdict> {
    const given = this.answer(card, ours, slot);
    return { answers: Object.fromEntries(ITEM_QUESTIONS.map((q) => [q.id, given[q.id] ?? 'yes'])) as Record<string, Answer>, model: 'fake', usd: 0 };
  }
}

export interface ItemCheck {
  slot: string;
  note: string;
  ours: string;
  status: 'ok' | 'fix' | 'ask' | 'missing';
  failed: string[];
}

/** Every noted item through the judge. Items with no line are "missing" (asked back, no call made). */
export async function validateItems(items: SheetItem[], lines: Record<string, string>, judge: ItemJudge, synonyms: (card: string, ours: string) => string = () => ''): Promise<ItemCheck[]> {
  const out: ItemCheck[] = [];
  for (const it of items) {
    const ours = lines[it.slot];
    if (!ours) {
      out.push({ slot: it.slot, note: it.note, ours: '', status: 'missing', failed: [] });
      continue;
    }
    // The judge is told which names are the same thing (the game's glossary), so "quest" and "quest card" never disagree.
    const c = classify(await judge.judge(it.note + synonyms(it.note, ours), ours, it.slot));
    // Free check beside the judge: a place the card names (the deck, a face-up display...) that the line never mentions.
    const places = missingPlaces(it.note, ours);
    if (places.length) out.push({ slot: it.slot, note: it.note, ours, status: 'fix', failed: [...c.failed, `PLACE (the card names ${places.join(' and ')}; the line does not)`] });
    else out.push({ slot: it.slot, note: it.note, ours, ...c });
  }
  return out;
}

/** The ask that sends failed lines back: each with its card words, our line and the questions it failed. */
export function fixAsk(checks: ItemCheck[]): string {
  const q = new Map(ITEM_QUESTIONS.map((x) => [x.id, x.text]));
  const bad = checks.filter((c) => c.status === 'fix' || c.status === 'missing');
  return `These structured lines do not match their item's words. Rewrite each one following the item exactly, as JSON in one \`\`\`items block, in the same shape as before: [{"slot": "...", "timing": "...", "cost": "...", "effects": [{"what": "...", "change": "...", "amount": "...", "who": "...", "from": "...", "to": "..."}], "choices": "...", "conditions": "...", "lasts": "..."}].
${bad.map((c) => (c.status === 'missing' ? `- ${c.slot}: no line was written. The item says: "${c.note}"` : `- ${c.slot}: the item says "${c.note}"; your line says "${c.ours}". Failed: ${c.failed.map((f) => (q.get(f) ? `${f} (${q.get(f)})` : f)).join('; ')}`)).join('\n')}
${ITEM_HINTS}`;
}

/** Dry runs: the item lines a model would write if it copied each item's words (from a 3c or corrections ask). */
export function dryRunItems(prompt: string): string {
  const lines: ItemLine[] = [];
  for (const m of prompt.matchAll(/^- ([\w-]+): (?:the item says "([^"]*)"|no line was written\. The item says: "([^"]*)"|(.+))$/gm)) {
    const words = m[2] ?? m[3] ?? m[4];
    lines.push({ slot: m[1], timing: 'as the item says', cost: 'none', effects: [{ who: '', change: '', amount: '', what: words }], choices: 'none', conditions: 'none', lasts: 'once' });
  }
  return '```items\n' + JSON.stringify(lines) + '\n```';
}

/**
 * Places the card text names that the line never mentions (a free check, beside the judge). Added after a run whose
 * line took quests from a face-up display for a card that draws them from the deck: same things, same players, so the
 * judge's questions passed it, and a "same place?" question put to the judge could not tell right lines from wrong.
 * The supply is left out: it is the default source, and lines that say "gain" without it are right.
 */
const PLACES: [string, RegExp][] = [
  ['the deck', /\bdeck\b/i], ['a discard pile', /\bdiscard(ed)? pile\b|\bdiscards?\b(?! (a|an|one|the|your|it|them)\b)/i],
  ['a face-up display', /\bface[- ]up\b|\bdisplay\b/i], ['the box', /\bthe box\b/i], ['a hand', /\bhand\b/i], ['a pool', /\bpool\b/i],
];
export function missingPlaces(card: string, line: string): string[] {
  return PLACES.filter(([, re]) => re.test(card) && !re.test(line)).map(([name]) => name);
}
