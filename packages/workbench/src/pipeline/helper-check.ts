// Double check for component-handling script: before such code stays in a
// pack, a cheap model sees only the helper menu and that one block and answers
// "could an existing helper do this?": yes (which one), no, or I don't know.
// A yes sends the pack back for one repair round to use that helper; a no or an
// "I don't know" goes on the gap list with the block attached.
//
// The judge is swappable: Jev (cheap, through OpenRouter's Choice endpoint, as
// the chess player uses it), any Claude model through the pipeline's model
// client, or a free stand-in for dry runs and tests. Every paid call goes in the
// spending ledger. "No helper fits" and "I don't know" are always offered.

import { createHash } from 'node:crypto';
import type { ScriptNote } from '@ludidux/core';
import { HELPER_MENU, renderMenu } from '@ludidux/kit';
import type { ScriptAudit } from '../scripts.js';
import { fenced, type Ledger, type ModelClient, retryOnConnection } from './model.js';

export interface HelperQuestion {
  name: string;
  code: string;
  note?: ScriptNote;
}

export interface HelperVerdict {
  answer: 'yes' | 'no' | 'unknown';
  /** The helper (menu row id) that could do it, for a yes. */
  helper?: string;
  /** How, in a sentence (Claude judges only). */
  how?: string;
  /** The judge's probability for its answer, where it gives one. */
  confidence?: number;
  model: string;
  usd: number;
}

export interface HelperJudge {
  readonly model: string;
  judge(q: HelperQuestion): Promise<HelperVerdict>;
}

/** Built helpers only: a yes must name something that exists. */
const builtRows = () => HELPER_MENU.flatMap((g) => g.rows.filter((r) => r.built !== false).map((r) => ({ ...r, group: g.name })));

const QUESTION = 'Could an existing helper on the menu do what this script block does, so the block is not needed? Answer yes (naming the helper), no (no helper on the menu fits), or I don\'t know. Judge only from the menu; do not guess.';

const describe = (q: HelperQuestion) =>
  [`Script block "${q.name}":`, '```ts', q.code, '```', q.note ? `The builder's note: rule ${q.note.rule}; ${q.note.kind}; does: ${q.note.does}; closest helper: ${q.note.closest}; why not: ${q.note.whyNot}` : 'The builder left no note.'].join('\n');

/** Jev through OpenRouter's Choice endpoint (OPENROUTER_API_KEY). One question per block. */
export class JevJudge implements HelperJudge {
  constructor(readonly model = 'typesafe/jev-1.14', private readonly opts: { ledger?: Ledger; run?: string } = {}) {}

  async judge(q: HelperQuestion): Promise<HelperVerdict> {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error('OPENROUTER_API_KEY is not set');
    const criteria: Record<string, string> = { no: 'No: no helper on the menu can do this', unknown: "I don't know" };
    for (const r of builtRows()) criteria[`yes:${r.id}`] = `Yes: the helper ${r.id} (${r.group}: ${r.name}) can do this`;
    // Options in an order fixed by the code (Jev leans toward the first option listed).
    const order = Object.keys(criteria).sort((a, b) => hash(q.code + a).localeCompare(hash(q.code + b)));
    const body = {
      model: this.model,
      state: `${renderMenu()}\n\n${describe(q)}`,
      questions: { q0: { type: 'choice', instructions: QUESTION, criteria: Object.fromEntries(order.map((k) => [k, criteria[k]])) } },
      provider: { data_collection: 'deny' },
    };
    for (let attempt = 0; ; attempt++) {
      const res = await retryOnConnection(() => fetch('https://openrouter.ai/api/v1/systemone', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
      if ((res.status === 429 || res.status === 529) && attempt < 2) {
        await new Promise((ok) => setTimeout(ok, Math.min(30, Number(res.headers.get('retry-after') ?? 2)) * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = (await res.json()) as { model?: string; answers?: { q0?: { choice?: string; probabilities?: Record<string, number> } }; usage?: { cost?: number; total_cost?: number; input_tokens?: number; prompt_tokens?: number } };
      const usd = j.usage?.cost ?? j.usage?.total_cost ?? 0;
      const model = j.model ?? this.model;
      this.opts.ledger?.charge(this.opts.run ?? 'helper-check', `helper-check.${q.name}`, model, usd, j.usage?.input_tokens ?? j.usage?.prompt_tokens ?? 0);
      const choice = j.answers?.q0?.choice ?? 'unknown';
      const confidence = j.answers?.q0?.probabilities?.[choice];
      if (choice.startsWith('yes:')) return { answer: 'yes', helper: choice.slice(4), confidence, model, usd };
      return { answer: choice === 'no' ? 'no' : 'unknown', confidence, model, usd };
    }
  }
}

/** Any model behind the pipeline's model client (Claude), answering in JSON. Calls go through the ledger and its cap. */
export class ClientJudge implements HelperJudge {
  constructor(private readonly client: ModelClient, private readonly ledger: Ledger, private readonly run = 'helper-check') {}
  get model() {
    return this.client.model;
  }

  async judge(q: HelperQuestion): Promise<HelperVerdict> {
    const req = {
      job: `helper-check.${q.name}`,
      system: renderMenu(),
      prompt: `${describe(q)}\n\n${QUESTION}\nReply with JSON only, in one \`\`\`json block: {"answer": "yes" | "no" | "unknown", "helper": "menu row id, for yes", "how": "one sentence, for yes"}. Only built helpers count (not rows marked NOT BUILT).`,
      maxTokens: 2000,
      effort: 'low' as const,
    };
    this.ledger.check(this.client.model, req);
    const reply = await this.client.call(req);
    const e = this.ledger.record(this.run, req, reply);
    let a: { answer?: string; helper?: string; how?: string } = {};
    try {
      a = JSON.parse(fenced(reply.text, 'json')[0] ?? reply.text);
    } catch {
      /* unreadable: counts as I don't know */
    }
    const ids = new Set(builtRows().map((r) => r.id));
    if (a.answer === 'yes' && a.helper && ids.has(a.helper)) return { answer: 'yes', helper: a.helper, how: a.how, model: reply.model, usd: e.usd };
    return { answer: a.answer === 'no' ? 'no' : 'unknown', model: reply.model, usd: e.usd };
  }
}

/** A free stand-in for dry runs and tests: answers with the given function (default: always "I don't know"). */
export class FakeJudge implements HelperJudge {
  readonly model = 'fake';
  constructor(private readonly answer: (q: HelperQuestion) => Omit<HelperVerdict, 'model' | 'usd'> = () => ({ answer: 'unknown' })) {}
  async judge(q: HelperQuestion): Promise<HelperVerdict> {
    return { ...this.answer(q), model: 'fake', usd: 0 };
  }
}

export interface CheckedScript extends ScriptAudit {
  /** The double check's answer (component handling only). */
  verdict?: HelperVerdict;
}

/** Ask the judge about every component-handling block. Game logic is only counted, never asked about. */
export async function doubleCheck(audits: ScriptAudit[], judge: HelperJudge): Promise<CheckedScript[]> {
  const out: CheckedScript[] = [];
  for (const a of audits) {
    if (a.kind !== 'component handling') {
      out.push(a);
      continue;
    }
    let verdict: HelperVerdict;
    try {
      verdict = await judge.judge({ name: a.name, code: a.code, note: a.note });
    } catch (e) {
      // A judge that fails says nothing: the block goes on the gap list as "I don't know".
      verdict = { answer: 'unknown', how: `judge failed: ${String((e as Error).message ?? e).slice(0, 200)}`, model: judge.model, usd: 0 };
    }
    out.push({ ...a, verdict });
  }
  return out;
}

/** The repair prompt for blocks the double check says a helper could replace. */
export function helperRepairPrompt(yes: CheckedScript[]): string {
  return `Helper check. A second reader, seeing only the helper menu, thinks these script blocks could use an existing helper instead:
${yes.map((c) => `- "${c.name}": helper ${c.verdict!.helper}${c.verdict!.how ? ` (${c.verdict!.how})` : ''}`).join('\n')}
For each one, either rewrite the pack to use that helper and remove the script block (and its note), or, if the helper really cannot do it, keep the block and say in its note's whyNot exactly what the helper is missing. "No helper fits" is an acceptable outcome.`;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
