// The creation pipeline: rulebook in, rule pack out, with machine gates after
// each stage and a record of every job, token and dollar.
//
//   1 intake       rulebook -> section outline (refs only, no quoted text)
//   2 components   -> zones, components, counters      [person checkpoint]
//   3 spec         -> numbered rules in own words + ambiguities  [person checkpoint]
//   4 scenarios    -> scenario tests from the spec and the rulebook's examples
//   5 encode       -> pack.ts with the Kit
//   6 referee      -> typecheck, lint, scenarios (at least max(5, rules/2) tests), playouts, every rule linked to a block; repair rounds on failure
//   7 run-through  -> person plays it in the mockup       [person checkpoint, not automated]
//
// Calibration mode (a gold game with an answer key): the answer key stands in
// for the person at the checkpoints, so every tier gets the same corrections.
// The component sheet and rulings are given after the model's own attempt has
// been scored. Fidelity and held-back scenarios are measured at the end and are
// never fed back to the model.

import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashOf, type Json } from '@ludidux/graph';
import type { GamePack } from '@ludidux/core';
import type { AnswerKey, GateResult, JobRecord, Run, Stage, StageName } from '../formats.js';
import type { ContextPack } from './context.js';
import { fenced, MODEL_NOTES, namedBlocks, type Attachment, type Ledger, type ModelClient, type ModelRequest } from './model.js';
import type { ScriptAudit } from '../scripts.js';
import { doubleCheck, helperRepairPrompt, type CheckedScript, type HelperJudge } from './helper-check.js';
import { brokenFiles, unchanged } from './repair.js';
import { checkCards, type CardJudge } from './cardcheck.js';
import { checkPlayouts, checkQuotes, classApi, doubtsFinding, itemTestsAsk, itemTestsFixAsk, parseQuotes, QUOTE_BATCH, QUOTE_RETRY_BATCH, quotesAsk, testDoubts, tscErrorsByFile, type Doubt } from './linecheck.js';
import { BRIEF_ASK, fixAsk, itemBatches, itemsAsk, parseItems, renderItem, validateItems, type ItemJudge, type ItemLine } from './items.js';
import { isGap } from '../gaps.js';
import { flowMismatches, type ItemFlows, type PlaceClass } from './flowcheck.js';
import { admissions } from './coverage.js';
import { suggestRows } from './context.js';
import { askWithHelpers } from './helperask.js';
import { bindingAsk, bindingTable, parseBindings, resolveBindings, unboundCalls, type Binding } from './binding.js';
import { COMPONENTS_FIRST, CROSS_REFERENCE, GLOSSARY_ASK, GLOSSARY_MORE, glossaryRows, glossaryTable, mergeGlossary, parseGlossary, synonymsFor, termsAsk, undefinedTerms, unknownTerms, UNKNOWN_TERM_ASK, unlistedQuestions, untiedTypes, unusedHelpers, USE_GLOSSARY, type GlossaryEntry } from './glossary.js';

/** Helper-request rounds a builder may take per stage before it must write the code. */
const HELPER_REQUESTS = 2;
/** Told to every code-writing call: ask for helpers by menu row id before hand-coding a workaround. */
const HELPER_ASK = 'If no helper you were shown fits a rule, ask for more by menu row id before writing your own code: reply with only a line `NEED HELPERS: <row id>, <row id> - why` and no code. Their Kit files are then added to the context and you are asked again (at most twice in a step). The menu lists every row.';

export interface PipelineOptions {
  root: string;
  runId: string;
  model: ModelClient;
  ledger: Ledger;
  context: ContextPack;
  /** Once the systems brief is written: the context pack for every later call (only the helpers the brief names). */
  narrowContext?: (brief: string) => ContextPack;
  /** A builder asked for more helpers (or was offered some): the context pack with exactly these rows' files. */
  widenContext?: (rows: string[]) => ContextPack;
  rulebook: Attachment[];
  /** Tier label for comparisons (for example "opus-5.5"). */
  tier: string;
  /** Calibration: the gold pack's short name and its answer key. */
  gold?: { name: string; pack: GamePack; key: AnswerKey };
  repairRounds?: number;
  refereeGames?: number;
  effort?: ModelRequest['effort'];
  /**
   * Settle ambiguities with an ordinary general web search, without a person
   * (Alex, 16 Dec 11:47-11:48): whatever a general search returns may be read,
   * BGG pages included. BoardGameGeek's API is never used here; anything from
   * it is only ever shown to a person. Rulings are recorded in our own words with
   * source links; rule packs carry only the encoded rule and the links.
   * Ludidux runs no fetcher of its own: searches go through Anthropic's
   * server-side web search, whose crawler honours robots.txt. Only result links
   * and the model's own-words reasons are stored; page text and quotes are not,
   * and nothing from BGG goes into any training or fine-tuning data.
   */
  settle?: { maxSearches: number; blockedDomains: string[] };
  /**
   * Rulebook alone: in calibration, still score the model's component sheet and
   * ambiguity list, but carry on with its own sheet and its own readings instead
   * of the approved sheet and the answer key's rulings. Measures stay the same.
   */
  unaided?: boolean;
  /**
   * Double check for component-handling script (helper menu + that block only): a yes sends the
   * pack back once to use the helper; no or "I don't know" goes on the gap list. Left out: the
   * blocks are still audited and listed, with no model asked.
   */
  helperJudge?: HelperJudge;
  /** Checks cards against their text on the sheet: the card plan before encoding, and what each card does in playouts once the pack passes. */
  cardJudge?: CardJudge;
  /** Checks each item's structured line against its words before encoding (items.ts); off when unset. */
  itemJudge?: ItemJudge;
  /**
   * Line-to-code checks once the pack passes (linecheck.ts): code quotes, item tests, playout summaries, each
   * against the item's line. `model` writes the quotes and tests (a cheap one will do); `judge` compares.
   * Items doubted by at least `minAgree` checks go into one repair round.
   */
  lineChecks?: { checks: ('quote' | 'tests' | 'playout' | 'places')[]; model: ModelClient; testModel?: ModelClient; judge: CardJudge; minAgree?: number; repairOn?: ('quote' | 'test' | 'playout' | 'places')[] };
  log?: (line: string) => void;
  /** Live viewing (the local workbench): called whenever run.json is saved. */
  onUpdate?: (run: Run) => void;
  /** Stops the run before its next model call. */
  signal?: AbortSignal;
  /** A person steering the run at the checkpoints (the local workbench). Left out: the run goes on by itself. */
  person?: PersonHooks;
}

/** An ambiguity as the model listed it in stage 3. */
export interface ListedAmbiguity { id: string; ref: string; question: string; readings: { id: string; text: string }[]; chosen?: string; reason?: string; search?: string }

/**
 * Checkpoints where a person may step in. Each may answer null to let the run
 * carry on as it would by itself. Answers are the person's own instructions:
 * they override the rulebook and, in calibration, the answer key.
 */
export interface PersonHooks {
  /** After stage 2: the model's sheet, and in calibration the approved sheet and how well they match. */
  sheet?(c: { model: Json; approved?: Json; match?: number }): Promise<{ use: 'approved' | 'model' | 'edited'; sheet?: Json } | null>;
  /** After stage 3: the spec and the ambiguity list with the readings chosen so far. */
  rulings?(c: { spec: string; ambiguities: Run['ambiguities'] }): Promise<{ choices: Record<string, string>; notes: string } | null>;
  /** Before each repair round: what failed. */
  repair?(c: { round: number; failures: string[] }): Promise<{ action: 'continue' | 'stop'; hint?: string } | null>;
}

const SYSTEM = `You turn board game rulebooks into Ludidux rule packs.
Ludidux is a TypeScript engine; a rule pack is one definePack({...}) call built with the Kit.
Rule packs hold raw rules only: neutral ids (slots such as card-7 or a-c3), integer props, and references to rulebook sections such as "Setup ¶2". Never copy the game's title, card names, printed text, flavour or art, and never quote the rulebook; describe rules in your own words.
Below is the reference material: first the helper menu (choose helpers from it before reading any code), then the encoding guide, the Kit's source and example packs with their tests. Follow their patterns exactly.
Prefer a helper. If you write a script block, give it a note in scriptNotes saying which rule it serves, whether it is game logic or component handling, the closest helper and why it did not fit. "none" (no helper fits) and "unknown" (I don't know which helper fits) are always acceptable answers; never invent a helper.`;

/** Output room for a whole pack.ts (the model maximum). A large game once ran out at 96000, mostly thinking. */
export const CODE_MAX = 128000;
/** Calls that write the whole pack (encode, repair) think one effort step lower than the run, so thinking leaves room for the file. */
export function codeEffort(e: ModelRequest['effort'] = 'medium'): NonNullable<ModelRequest['effort']> {
  const steps = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
  return steps[Math.max(0, steps.indexOf(e) - 1)];
}

export function sh(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number; out: string }> {
  return new Promise((res) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? ((err as { code?: number }).code ?? 1) : 0;
      // A check killed by its time limit says so (a blank error once cost a model a repair round chasing nothing).
      const killed = err && (err as { killed?: boolean }).killed ? `\nStopped after ${Math.round(timeoutMs / 1000)} s (time limit). The playouts or tests took too long: a game may not end, or each game does too much work.` : '';
      res({ code: typeof code === 'number' ? code : 1, out: `${stdout}\n${stderr}${killed}` });
    });
  });
}

const clip = (s: string, n = 4000) => (s.length > n ? `${s.slice(0, n)}\n... (${s.length - n} more characters)` : s);

/**
 * JSON, or a component sheet written as one object per line (a header object, then one object per
 * component): three runs read "one component per line" that way. Rows with a slot become the
 * components list; the other objects are merged in.
 */
export function readJsonLoose(text: string): Json {
  try {
    return JSON.parse(text) as Json;
  } catch (e) {
    const rows = text.split(/\r?\n/).map((l) => l.trim().replace(/,$/, '')).filter((l) => l.startsWith('{'));
    if (rows.length < 2) throw e;
    const out: Record<string, Json> = {};
    const components: Json[] = [];
    for (const r of rows) {
      const o = JSON.parse(r) as Record<string, Json>;
      if (typeof o.slot === 'string') components.push(o);
      else Object.assign(out, o);
    }
    out.components = [...((out.components as Json[] | undefined) ?? []), ...components];
    return out;
  }
}

/** Scenario tests a spec needs before the referee passes it: a third of its rules, at least 5, at most 20 (half, uncapped, cost a run three rounds on a 50-rule spec). */
export function minimumTests(specRules: number): number {
  return Math.max(5, Math.min(20, Math.ceil(specRules / 3)));
}

/** A pack.ts that is a whole pack, not a placeholder ("unchanged from the previous round"). */
export function isWholePack(src: string): boolean {
  return /export\s+default/.test(src) && /definePack\s*\(/.test(src);
}

/**
 * Private notes for the approved sheet: packs/<game>/sheet-notes.local.json, slot -> what the
 * component is and does (its name and effect, from the person's own card list). Without them a
 * model must guess what each opaque code on the sheet means. Local files only: they go to the
 * model with the sheet and never into the repo (publish strips run text for private games).
 */
export function sheetNotes(root: string, game: string): Record<string, string> {
  const f = join(root, 'packs', game, 'sheet-notes.local.json');
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Record<string, string>) : {};
}

/** The sheet with a note on each component that has one. */
export function withNotes(sheet: Json, notes: Record<string, string>): Json {
  if (!Object.keys(notes).length) return sheet;
  const s = sheet as { components?: { slot: string; note?: string }[] };
  return { ...(sheet as object), components: (s.components ?? []).map((c) => (notes[c.slot] ? { ...c, note: notes[c.slot] } : c)) } as Json;
}

/** A component sheet as data: what the person approves at checkpoint 2. */
export function componentSheet(p: GamePack): Json {
  return {
    players: p.players as unknown as Json,
    zones: p.zones as unknown as Json,
    components: p.components.map((c) => ({ slot: c.slot, type: c.type, count: c.count ?? 1, props: (c.props ?? {}) as Json, zone: c.zone })) as Json,
    counters: (p.counters ?? []) as unknown as Json,
    vars: (p.vars ?? []) as unknown as Json,
  };
}

/**
 * Share of the gold's components the candidate's sheet has: a gold row is matched
 * by a candidate row with the same count whose prop values include all of the
 * gold row's values (names ignored; extra props allowed).
 */
export function componentMatch(gold: GamePack, cand: Json): number {
  const vals = (props: Record<string, unknown> | undefined) => Object.values(props ?? {}).map(Number).filter((n) => Number.isFinite(n));
  const contains = (big: number[], small: number[]) => {
    const left = [...big];
    for (const x of small) {
      const i = left.indexOf(x);
      if (i < 0) return false;
      left.splice(i, 1);
    }
    return true;
  };
  const rows = ((cand as { components?: { count?: number; props?: Record<string, unknown> }[] })?.components ?? []).map((c) => ({ count: c.count ?? 1, vals: vals(c.props), used: false }));
  let hit = 0;
  let total = 0;
  for (const g of gold.components) {
    const n = g.count ?? 1;
    total += n;
    const want = vals(g.props);
    const m = rows.find((r) => !r.used && r.count === n && contains(r.vals, want));
    if (m) {
      m.used = true;
      hit += n;
    }
  }
  return total ? hit / total : 0;
}

export async function runPipeline(o: PipelineOptions): Promise<Run> {
  const dir = resolve(o.root, 'runs', o.runId);
  const cand = join(dir, 'candidate');
  mkdirSync(join(cand, 'tests'), { recursive: true });
  mkdirSync(join(dir, 'replies'), { recursive: true });
  const log = o.log ?? (() => {});
  const stages: Stage[] = [];
  const run: Run = {
    id: o.runId,
    kind: 'pipeline',
    pack: { id: o.gold ? `${o.gold.pack.id}.candidate` : 'candidate', version: '0.0.0', hash: '' },
    game: o.gold?.name,
    tier: o.tier,
    config: { model: o.model.model, ...(MODEL_NOTES[o.model.model] ? { modelNote: MODEL_NOTES[o.model.model] } : {}), effort: o.effort ?? 'medium', codeEffort: codeEffort(o.effort), context: o.context.id, repairRounds: o.repairRounds ?? 4, unaided: !!o.unaided, settle: !!o.settle, sources: o.rulebook.map((a) => ({ name: a.name, role: a.role ?? 'rulebook' })) },
    stages,
    findings: [],
    ambiguities: [],
  };
  const save = () => {
    writeFileSync(join(dir, 'run.json'), JSON.stringify(run, null, 1));
    o.onUpdate?.(run);
  };
  const extra = o.rulebook.filter((a) => (a.role ?? 'rulebook') !== 'rulebook');
  const sourcesNote = !extra.length ? '' : `\n\nSources attached besides the rulebook: ${extra.map((a) => `${a.name} (${a.role})`).join(', ')}. The pack follows the rules this table plays by, not only the printed rulebook. Where a FAQ or errata (official or fan-compiled; the person knows its provenance) answers a question or differs from the rulebook, follow it and give it as the ref (for example "FAQ: Ambassador"). House rules from the person override everything else (ref "House: ..."). Note each such point in the ambiguity list with the source that settled it. A card list gives card values and copy counts.`;
  let total = 0;
  // The context pack every builder call carries; narrowed once the systems brief names the helpers (o.narrowContext).
  let context = o.context;
  // The game's glossary (glossary.ts): built with the systems brief, extended by card reading, shown to every later builder.
  let glossary: GlossaryEntry[] = [];

  const ask = async (stage: StageName, role: string, prompt: string, maxTokens: number, round = 0, webSearch?: ModelRequest['webSearch'], effort = o.effort): Promise<{ text: string; job: JobRecord; sources: string[]; searches: number }> => {
    // The context the later stages re-send (narrowed after the brief, or all of it into encode and the
    // referee) is cached for an hour: a long encode or referee round outlasts the five-minute cache.
    const cacheTtl = context !== o.context || stage === 'encode' || stage === 'referee' ? ('1h' as const) : undefined;
    const req: ModelRequest = { job: `${stage}.${role}.${round}`, system: `${SYSTEM}${sourcesNote}\n\n${UNKNOWN_TERM_ASK}\n\n${context.text}`, prompt, attachments: o.rulebook, maxTokens, effort, webSearch, cacheTtl };
    if (o.signal?.aborted) throw new Error('stopped by the person');
    o.ledger.check(o.model.model, req);
    const reply = await o.model.call(req);
    const e = o.ledger.record(o.runId, req, reply);
    total += e.usd;
    writeFileSync(join(dir, 'replies', `${req.job}.txt`), reply.text);
    log(`${req.job}: ${reply.tokens.in}+${reply.tokens.cacheRead} in, ${reply.tokens.out} out${reply.tokens.searches ? `, ${reply.tokens.searches} searches` : ''}, $${e.usd.toFixed(4)}, ${(reply.ms / 1000).toFixed(0)}s, stop ${reply.stop}`);
    const cut = reply.stop === 'max_tokens';
    const job: JobRecord = { id: req.job, stage, role, model: reply.model, contextPack: context.id, inputs: o.rulebook.map((a) => a.name), outputs: [], tokens: { in: reply.tokens.in + reply.tokens.cacheRead + reply.tokens.cacheWrite, out: reply.tokens.out }, costUsd: e.usd, ms: reply.ms, round } as JobRecord;
    (job as JobRecord & { stop?: string }).stop = reply.stop;
    if (cut || !reply.text.trim()) {
      const s = stages[stages.length - 1];
      s?.jobs.push(job);
      throw new Error(`${req.job}: ${cut ? `reply cut off at ${maxTokens} output tokens (thinking counts too)` : 'empty reply'}; stopping rather than paying for more calls`);
    }
    // A builder that met a term the glossary lacks said so instead of guessing: complete the glossary before going on.
    if (glossary.length && role !== 'glossary' && role !== 'terms') {
      const terms = unknownTerms(reply.text);
      if (terms.length) await resolveTerms(stage, role, terms);
    }
    return { text: reply.text, job, sources: reply.sources ?? [], searches: reply.tokens.searches ?? 0 };
  };
  // Unknown terms: one cheap call adds them from the sources; what the sources do not define goes on the person's list.
  const termLog: { stage: string; role: string; unknown: string[]; added: string[]; toPerson: string[] }[] = [];
  const resolveTerms = async (stage: StageName, role: string, terms: { term: string; where: string }[]) => {
    const r = await ask(stage, 'terms', termsAsk(terms, glossary), 8000, termLog.length);
    stages[stages.length - 1]?.jobs.push(r.job);
    const more = parseGlossary(r.text);
    glossary = mergeGlossary(glossary, more);
    const undef = undefinedTerms(r.text);
    for (const u of undef) {
      run.ambiguities.push({ id: `T${run.ambiguities.filter((a) => a.id.startsWith('T')).length + 1}`, rules: [], ref: 'glossary', question: `What is "${u.term}"? The sources do not say${u.why ? `: ${u.why}` : ''}.`, readings: [{ id: 'unknown', text: 'Not defined by the rulebook, cards or FAQ' }] } as Run['ambiguities'][number]);
    }
    termLog.push({ stage, role, unknown: terms.map((t) => t.term), added: more.map((e) => `${e.id}: ${e.names.join(', ')}`), toPerson: undef.map((u) => u.term) });
    (run as Run & { glossaryLog?: typeof termLog }).glossaryLog = termLog;
    writeFileSync(join(dir, 'glossary.json'), JSON.stringify(glossary, null, 1));
    save();
    log(`${stage}.${role}: unknown terms ${terms.map((t) => t.term).join(', ')}; glossary added ${more.length}, ${undef.length} for the person`);
  };
  // Helpers on request: a builder that finds no fitting helper may ask for more rows' files instead of
  // writing its own workaround; at most HELPER_REQUESTS rounds per stage, each logged in run.json.
  const helperAsked = new Map<string, number>();
  const helperLog: { stage: string; role: string; round: number; rows: string[]; unknown: string[]; why: string; added: string[] }[] = [];
  const askCode = async (jobs: JobRecord[], stage: StageName, role: string, prompt: string, maxTokens: number, round: number, effort?: ModelRequest['effort']) => {
    const { reply, used } = await askWithHelpers({
      prompt,
      call: async (p, more) => {
        const r = await ask(stage, more ? `${role}-more${more}` : role, p, maxTokens, round, undefined, effort);
        jobs.push(r.job);
        return r;
      },
      used: helperAsked.get(stage) ?? 0,
      max: HELPER_REQUESTS,
      rows: () => context.rows,
      widen: o.widenContext ? (rows) => { context = o.widenContext!(rows); } : undefined,
      onRequest: (req) => {
        helperLog.push({ stage, role, round, ...req });
        (run as Run & { helperRequests?: typeof helperLog }).helperRequests = helperLog;
        save();
        log(`${stage}.${role}: asked for helpers ${req.rows.join(', ') || '(none on the menu)'}${req.unknown.length ? `; not on the menu: ${req.unknown.join(', ')}` : ''}; ${req.added.length ? `served ${req.added.join(', ')} (${context.files.length} files, ${context.text.length} chars)` : 'already in the context'}`);
      },
    });
    helperAsked.set(stage, used);
    return reply;
  };
  /** A call to the line-check model (quotes, item tests): no rulebook, no context pack, through the same ledger. */
  const askLine = async (role: string, prompt: string, maxTokens: number, round: number, model?: ModelClient): Promise<{ text: string; job: JobRecord }> => {
    const m = model ?? o.lineChecks!.model;
    const req: ModelRequest = { job: `referee.${role}.${round}`, system: 'You read and test board game rule code written with the Ludidux Kit.', prompt, maxTokens, effort: 'low' };
    if (o.signal?.aborted) throw new Error('stopped by the person');
    o.ledger.check(m.model, req);
    const reply = await m.call(req);
    const e = o.ledger.record(o.runId, req, reply);
    total += e.usd;
    writeFileSync(join(dir, 'replies', `${req.job}.txt`), reply.text);
    log(`${req.job}: ${reply.tokens.in}+${reply.tokens.cacheRead} in, ${reply.tokens.out} out, $${e.usd.toFixed(4)}, ${(reply.ms / 1000).toFixed(0)}s (${m.model})`);
    const job = { id: req.job, stage: 'referee', role, model: reply.model, contextPack: context.id, inputs: [], outputs: [], tokens: { in: reply.tokens.in + reply.tokens.cacheRead + reply.tokens.cacheWrite, out: reply.tokens.out }, costUsd: e.usd, ms: reply.ms, round } as JobRecord;
    return { text: reply.text, job };
  };
  const stage = (name: StageName): Stage => {
    const s: Stage = { name, status: 'pending', gates: [], jobs: [] };
    stages.push(s);
    return s;
  };
  const json = (text: string): Json => {
    const b = fenced(text, 'json')[0] ?? text;
    return readJsonLoose(b);
  };

  try {
    // 1 intake
    const s1 = stage('intake');
    const r1 = await ask('intake', 'reader', `Stage 1, intake. Read the attached rulebook and list its rule sections in order, as JSON in one \`\`\`json block:
{"players": {"min": n, "max": n}, "sections": [{"ref": "short section reference such as 'Setup ¶2'", "topic": "a few words in your own words"}], "examples": [{"ref": "...", "about": "what the worked example shows"}]}
Refs must let a reader find the section in the rulebook. No quoted text.`, 16000);
    s1.jobs.push(r1.job);
    const intake = json(r1.text);
    writeFileSync(join(dir, 'intake.json'), JSON.stringify(intake, null, 1));
    s1.gates.push({ gate: 'parses', pass: true, metrics: { sections: ((intake as { sections?: unknown[] }).sections ?? []).length }, findings: [] });
    s1.status = 'pass';
    save();

    // 2 components
    const s2 = stage('components');
    const r2 = await ask('components', 'builder', `Stage 2, components. From the rulebook, write the component sheet as JSON in one \`\`\`json block, in the shapes the Kit uses (see ZoneDef, ComponentDef and CounterDef in the example packs):
{"players": {"min": n, "max": n}, "zones": [...], "components": [{"slot": "neutral id", "type": "...", "count": n, "props": {"name": integer}, "zone": "starting zone"}], "counters": [...], "vars": [...]}
Every physical component the rules use, with exact counts. Integer props only. Neutral slot ids only.
Return one single JSON object (not one object per line). Keep it compact: inside the "components" array, one component per line, no extra spaces.
Section outline from stage 1: ${JSON.stringify(intake)}`, 32000);
    s2.jobs.push(r2.job);
    let sheet = json(r2.text);
    writeFileSync(join(dir, 'components.model.json'), JSON.stringify(sheet, null, 1));
    if (o.gold) {
      const match = componentMatch(o.gold.pack, sheet);
      s2.gates.push({ gate: 'components-match-gold', pass: match === 1, metrics: { match }, findings: [] });
      if (!o.unaided) {
        sheet = withNotes(componentSheet(o.gold.pack), sheetNotes(o.root, o.gold.name));
        s2.person = { minutes: 0, corrections: match === 1 ? 0 : 1 };
      }
      log(`components: ${(match * 100).toFixed(0)}% of the gold sheet; continuing with ${o.unaided ? "the model's own sheet (rulebook alone)" : 'the approved sheet'}`);
    }
    if (o.person?.sheet) {
      save();
      const said = await o.person.sheet({ model: JSON.parse(readFileSync(join(dir, 'components.model.json'), 'utf8')) as Json, ...(o.gold ? { approved: componentSheet(o.gold.pack), match: componentMatch(o.gold.pack, JSON.parse(readFileSync(join(dir, 'components.model.json'), 'utf8')) as Json) } : {}) });
      if (said) {
        if (said.use === 'approved' && o.gold) sheet = withNotes(componentSheet(o.gold.pack), sheetNotes(o.root, o.gold.name));
        else if (said.use === 'model') sheet = JSON.parse(readFileSync(join(dir, 'components.model.json'), 'utf8')) as Json;
        else if (said.use === 'edited' && said.sheet) sheet = said.sheet;
        s2.person = { minutes: 0, corrections: said.use === 'edited' ? 1 : 0 };
        log(`components: the person chose the ${said.use} sheet`);
      }
    }
    writeFileSync(join(dir, 'components.json'), JSON.stringify(sheet, null, 1));
    // 2b components list and glossary, before any rule is read for anything else (glossary.ts): every physical
    // item tied to a listed set, every space, zone, phase, role and term catalogued, each mapped to its helpers.
    const rg = await ask('components', 'glossary', `Stage 2b, components list and glossary.\n${COMPONENTS_FIRST}\n\n${GLOSSARY_ASK}\nSection outline from stage 1: ${JSON.stringify(intake)}\nApproved component sheet: ${JSON.stringify(sheet)}`, 24000);
    s2.jobs.push(rg.job);
    glossary = parseGlossary(rg.text);
    writeFileSync(join(dir, 'glossary.json'), JSON.stringify(glossary, null, 1));
    const untied = untiedTypes(sheet, glossary);
    const kinds = (k: string) => glossary.filter((e) => (e.kind ?? '').toLowerCase() === k).length;
    s2.gates.push({ gate: 'components-list', pass: glossary.length > 0 && !untied.length, metrics: { entries: glossary.length, components: kinds('component'), spaces: kinds('space'), zones: kinds('zone'), phases: kinds('phase'), roles: kinds('role'), terms: kinds('term'), names: glossary.reduce((a, e) => a + e.names.length, 0), mapped: glossary.filter((e) => e.rows.length).length, untiedTypes: untied.length }, findings: [...untied.map((t) => `sheet type tied to no listed set: ${t}`), ...glossary.map((e) => `${e.id}: ${e.rows.join(', ') || 'no helper'}`)] } as GateResult);
    log(`components list: ${glossary.length} glossary entries (${kinds('component')} component sets, ${kinds('space')} spaces, ${kinds('zone')} zones, ${kinds('phase')} phases, ${kinds('term')} terms), ${glossary.filter((e) => e.rows.length).length} mapped to helpers; ${untied.length ? `untied sheet types: ${untied.join(', ')}` : 'every sheet type tied'}`);
    s2.status = 'pass';
    save();

    // 3 spec
    const s3 = stage('spec');
    const noted = ((sheet as { components?: { slot: string; note?: string }[] }).components ?? []).filter((c) => c.note);
    const r3 = await ask('spec', 'builder', `Stage 3, rules spec. Write the rules as a numbered list in your own words, one rule per id (R1, R2, ...), each with its rulebook ref, in one \`\`\`markdown block. Cover setup, turn structure, every action and every item's effect (whatever component it is), scoring, end of game and ties. Call things by their glossary names.
Then list every place where the rulebook could reasonably be read more than one way, as JSON in one \`\`\`json block:
[{"id": "A1", "ref": "...", "question": "...", "readings": [{"id": "short-id", "text": "..."}], "chosen": "reading id", "reason": "...", "search": "a short web search query in the game's own terms (its title and card or action names) that would find a ruling"}]
The search queries are kept with this run only, never in the rule pack.${noted.length ? `
The items with a note on the sheet (cards, tiles, board spaces) are read one by one in the next steps: here give only the rules around them (how they are gained, held, played, scored).` : ''}
${glossary.length ? `${glossaryTable(glossary)}\n${CROSS_REFERENCE}\n` : ''}Approved component sheet (use these zone names and slots): ${JSON.stringify(sheet)}`, 48000);
    s3.jobs.push(r3.job);
    const spec = fenced(r3.text, 'markdown')[0] ?? fenced(r3.text, 'md')[0] ?? r3.text;
    // 3b-3c items: a game systems brief, then every noted item as a structured line read with the brief in view,
    // each checked against the item's own words (judge optional). See items.ts.
    let itemRules = '';
    /** Each noted item's checked line (or its note when it has none): what the line-to-code checks hold the code to. */
    const itemLines: Record<string, string> = {};
    const itemAsks: { slot: string; note: string; ours: string }[] = [];
    if (noted.length) {
      // The glossary from stage 2b is shown and extended here; with none (no 2b reply), the brief writes it.
      const had = glossary.length > 0;
      const rb = await ask('spec', 'brief', `Stage 3b, game systems brief.\nCore rules:\n${spec}\n\n${BRIEF_ASK}\n\n${had ? `${glossaryTable(glossary)}\n${GLOSSARY_MORE}` : GLOSSARY_ASK}\nApproved component sheet: ${JSON.stringify(sheet)}`, 24000);
      s3.jobs.push(rb.job);
      const brief = fenced(rb.text, 'markdown')[0] ?? fenced(rb.text, 'md')[0] ?? rb.text;
      writeFileSync(join(dir, 'brief.md'), brief);
      glossary = had ? mergeGlossary(glossary, parseGlossary(rb.text)) : parseGlossary(rb.text);
      writeFileSync(join(dir, 'glossary.json'), JSON.stringify(glossary, null, 1));
      s3.gates.push({ gate: 'glossary', pass: glossary.length > 0, metrics: { entries: glossary.length, names: glossary.reduce((a, e) => a + e.names.length, 0), mapped: glossary.filter((e) => e.rows.length).length, unlistedQuestions: unlistedQuestions((fenced(r3.text, 'json')[0] ? (JSON.parse(fenced(r3.text, 'json')[0]) as { question?: string }[]) : [])).length }, findings: glossary.map((e) => `${e.id}: ${e.rows.join(', ') || 'no helper'}`) } as GateResult);
      log(`glossary: ${glossary.length} entries, ${glossary.filter((e) => e.rows.length).length} mapped to helpers (${glossaryRows(glossary).join(', ')})`);
      // From here on, only the helper files the brief and glossary name (the menu stays whole).
      if (o.narrowContext) {
        const before = context;
        context = o.narrowContext(`${brief}\n${glossaryRows(glossary).join(', ')}`);
        (run.config as Record<string, unknown>).narrowedContext = context.id;
        s3.gates.push({ gate: 'context', pass: true, metrics: { filesBefore: before.files.length, charsBefore: before.text.length, files: context.files.length, chars: context.text.length, rows: context.rows?.length ?? 0 }, findings: [`rows: ${(context.rows ?? []).join(', ')}`, `files: ${context.files.filter((f) => !f.startsWith('docs/')).join(', ')}`] } as GateResult);
        writeFileSync(join(dir, 'context.json'), JSON.stringify({ before: { id: before.id, files: before.files, chars: before.text.length }, after: { id: context.id, rows: context.rows, files: context.files, chars: context.text.length } }, null, 1));
        log(`context narrowed to the brief's helpers: ${before.files.length} files ${before.text.length} chars -> ${context.files.length} files ${context.text.length} chars (${context.rows?.length ?? 0} rows)`);
      }
      const items = noted.map((c) => ({ slot: c.slot, note: c.note! }));
      const lines: Record<string, ItemLine> = {};
      const batches = itemBatches(items);
      for (let i = 0; i < batches.length; i++) {
        const ri = await ask('spec', 'items', `Stage 3c, item rules (batch ${i + 1} of ${batches.length}).\n${itemsAsk(`${brief}\n\n${glossaryTable(glossary)}`, batches[i])}\n${GLOSSARY_MORE}`, 16000, i);
        s3.jobs.push(ri.job);
        for (const l of parseItems(ri.text)) lines[l.slot] = l;
        // Card reading extends the glossary: names an item uses that the glossary did not list.
        const more = parseGlossary(ri.text);
        if (more.length) glossary = mergeGlossary(glossary, more);
      }
      writeFileSync(join(dir, 'glossary.json'), JSON.stringify(glossary, null, 1));
      const rendered = () => Object.fromEntries(Object.entries(lines).map(([s, l]) => [s, renderItem(l)]));
      const check = async () => (o.itemJudge ? validateItems(items, rendered(), o.itemJudge, (card, ours) => synonymsFor(glossary, card, ours)) : items.map((it) => ({ slot: it.slot, note: it.note, ours: rendered()[it.slot] ?? '', status: rendered()[it.slot] ? ('ok' as const) : ('missing' as const), failed: [] })));
      let checks = await check();
      const first = { fix: checks.filter((c) => c.status === 'fix').length, missing: checks.filter((c) => c.status === 'missing').length };
      // One round back to the model for lines that failed a question or were never written.
      if (first.fix + first.missing) {
        const rf = await ask('spec', 'items', `Stage 3c, item rules, corrections.\nGame systems brief:\n${brief}\n\n${glossaryTable(glossary)}\n\n${fixAsk(checks)}`, 16000, batches.length);
        s3.jobs.push(rf.job);
        for (const l of parseItems(rf.text)) lines[l.slot] = l;
        checks = await check();
      }
      writeFileSync(join(dir, 'items.json'), JSON.stringify({ lines, checks }, null, 1));
      const still = checks.filter((c) => c.status === 'fix' || c.status === 'missing');
      itemAsks.push(...checks.filter((c) => c.status === 'ask'));
      s3.gates.push({ gate: 'item-lines', pass: !still.length, metrics: { items: items.length, written: Object.keys(lines).length, failedFirst: first.fix, missingFirst: first.missing, stillWrong: still.length, forThePerson: itemAsks.length }, findings: still.map((c) => `${c.slot}: ${c.status === 'missing' ? 'no line' : `failed ${c.failed.join(', ')}`}`) } as GateResult);
      const ok = checks.filter((c) => c.ours);
      for (const c of checks) itemLines[c.slot] = c.ours || c.note;
      if (ok.length) itemRules = `\nItem rules (one per noted item, checked against its words; encode each exactly):\n${ok.map((c) => `- ${c.slot}: ${c.ours}`).join('\n')}\n`;
      if (still.length) itemRules += `Still unchecked or wrong, follow the item's own words: ${still.map((c) => c.slot).join(', ')}\n`;
      log(`items: ${Object.keys(lines).length} of ${items.length} written; first check ${first.fix} wrong, ${first.missing} missing; after one fix ${still.length} wrong; ${itemAsks.length} for the person${o.itemJudge ? ` (${o.itemJudge.model})` : ' (no judge)'}`);
    }
    const amb = (fenced(r3.text, 'json')[0] ? JSON.parse(fenced(r3.text, 'json')[0]) : []) as { id: string; ref: string; question: string; readings: { id: string; text: string }[]; chosen?: string; reason?: string; search?: string }[];
    writeFileSync(join(dir, 'spec.md'), spec);
    writeFileSync(join(dir, 'ambiguities.model.json'), JSON.stringify(amb, null, 1));
    // Terms the sources do not define (T1, T2 ... from the glossary step) stay on the person's list.
    run.ambiguities = [...run.ambiguities.filter((a) => /^T\d+$/.test(a.id)), ...amb.map((a) => ({ id: a.id, rules: [], ref: a.ref, question: a.question, readings: a.readings, search: a.search, decision: a.chosen ? { choice: a.chosen, by: 'agent', reason: a.reason ?? '' } : undefined }))] as Run['ambiguities'];
    // Items the judge could not settle go to the person, with our reading as the default.
    for (const [i, c] of itemAsks.entries()) {
      run.ambiguities.push({ id: `I${i + 1}`, rules: [], ref: c.slot, question: `What exactly does ${c.slot} do? Its words: "${c.note}"`, readings: [{ id: 'ours', text: c.ours }, { id: 'words', text: `Follow the words literally: ${c.note}` }], decision: { choice: 'ours', by: 'agent', reason: 'the item check could not settle it' } } as Run['ambiguities'][number]);
    }
    let rulings = '';
    // 3b settle: a general web search per ambiguity; the model picks a reading and cites its sources.
    if (o.settle && amb.length) {
      const rs = await ask('spec', 'settle', `Stage 3b, settle ambiguities. For each ambiguity below, run a general web search in the game's own terms (publisher FAQs, errata, designer answers, rules discussions), then decide which reading the evidence supports.
Return JSON in one \`\`\`json block: [{"id": "A1", "chosen": "reading id, or null if the evidence does not settle it", "confidence": "high|medium|low", "sources": ["url", ...], "reason": "one or two sentences in your own words; no quotes from the sources"}]
Only settle from what you found; if the search finds nothing relevant, give chosen null.
Ambiguities: ${JSON.stringify(amb)}`, 32000, 0, { maxUses: Math.min(o.settle.maxSearches, amb.length * 2), blockedDomains: o.settle.blockedDomains });
      s3.jobs.push(rs.job);
      const settled = (fenced(rs.text, 'json')[0] ? JSON.parse(fenced(rs.text, 'json')[0]) : []) as { id: string; chosen: string | null; confidence: string; sources: string[]; reason: string }[];
      writeFileSync(join(dir, 'settled.json'), JSON.stringify({ settled, searched: rs.sources }, null, 1));
      let n = 0;
      for (const x of settled) {
        const a = run.ambiguities.find((y) => y.id === x.id);
        if (!a || !x.chosen) continue;
        n++;
        a.decision = { choice: x.chosen, by: 'agent', reason: `${x.reason} (web search, ${x.confidence} confidence)`, sources: x.sources };
      }
      s3.gates.push({ gate: 'settled-by-search', pass: true, metrics: { ambiguities: amb.length, settled: n, searches: rs.searches }, findings: [] });
      if (!o.gold || o.unaided) {
        const lines = settled.filter((x) => x.chosen && x.confidence !== 'low').map((x) => `- ${x.id}: use reading ${x.chosen} (${x.reason})`);
        if (lines.length) rulings = `\nRulings settled from published sources:\n${lines.join('\n')}\n`;
      }
    }
    if (o.gold && o.unaided) {
      s3.gates.push({ gate: 'ambiguities-listed', pass: true, metrics: { found: amb.length, inKey: o.gold.key.ambiguities?.length ?? 0 }, findings: [] });
    } else if (o.gold) {
      rulings = `\nRulings already made by the person (these override your own readings):\n${o.gold.key.rulings.map((r) => `- ${r.ref}: ${r.reason}`).join('\n')}\n`;
      s3.gates.push({ gate: 'ambiguities-listed', pass: true, metrics: { found: amb.length, inKey: o.gold.key.ambiguities?.length ?? 0 }, findings: [] });
    }
    if (o.person?.rulings) {
      save();
      const said = await o.person.rulings({ spec, ambiguities: run.ambiguities });
      if (said) {
        const lines: string[] = [];
        for (const [id, choice] of Object.entries(said.choices)) {
          const a = run.ambiguities.find((x) => x.id === id);
          if (!a || !choice) continue;
          a.decision = { choice, by: 'person', reason: 'chosen by the person in the workbench' };
          lines.push(`- ${id} (${a.question}): use "${a.readings.find((r) => r.id === choice)?.text ?? choice}"`);
        }
        if (said.notes.trim()) lines.push(`- ${said.notes.trim().split('\n').join('\n  ')}`);
        if (lines.length) rulings += `\nRulings from the person (these override everything else, the rulebook and earlier rulings included):\n${lines.join('\n')}\n`;
        writeFileSync(join(dir, 'person.json'), JSON.stringify({ rulings: said }, null, 1));
        log(`spec: the person gave ${lines.length} ruling${lines.length === 1 ? '' : 's'}`);
      }
    }
    rulings += itemRules;
    s3.status = 'pass';
    save();

    // 4 scenarios
    const s4 = stage('scenarios');
    const r4 = await ask('scenarios', 'builder', `Stage 4, scenario tests. Write tests/rules.test.ts for this game in the style of the example packs' tests (vitest, Scenario.given(pack, { seats }).arrange({...}).play(...)), importing the pack as \`import pack from '../pack.js';\`.
One or more tests per rule id, including the rulebook's worked examples and the tricky cases from the ambiguity list. Test outcomes, not internals. Use only the zones, slots and counters of the approved sheet.
Return the file in one block that starts with \`\`\`ts rules.test.ts
${glossaryTable(glossary)}
Spec:
${spec}
${rulings}Approved component sheet: ${JSON.stringify(sheet)}`, 64000);
    s4.jobs.push(r4.job);
    let tests = namedBlocks(r4.text)['rules.test.ts'] ?? fenced(r4.text, 'ts')[0] ?? '';
    writeFileSync(join(cand, 'tests', 'rules.test.ts'), tests);
    s4.status = tests ? 'pass' : 'fail';
    save();

    // 5 encode
    const s5 = stage('encode');
    // 5a binding plan (binding.ts): every rule and item bound to a glossary component + a mechanism -> a helper row,
    // before any code. Unknown components go back to the glossary, unbound mechanisms get a second menu search by
    // other words (their rows are served), and what still fits nothing is own code with a note.
    let bindings: Binding[] = [];
    if (glossary.length) {
      const refs = [...new Set([...(spec.match(/\bR\d+\b/g) ?? []), ...Object.keys(itemLines)])];
      const rp = await ask('encode', 'plan', `${bindingAsk(refs)}\n${glossaryTable(glossary)}\nSpec:\n${spec}\n${rulings}`, 32000);
      s5.jobs.push(rp.job);
      const plan = parseBindings(rp.text);
      let res = resolveBindings(plan, refs, glossary);
      if (res.unknownComponents.length) {
        await resolveTerms('encode', 'plan', res.unknownComponents.map((c) => ({ term: c, where: 'binding plan' })));
        res = resolveBindings(plan, refs, glossary);
      }
      bindings = res.bindings;
      const fresh = context.rows ? res.searched.filter((r) => !context.rows!.includes(r)) : [];
      if (fresh.length && o.widenContext) {
        context = o.widenContext([...(context.rows ?? []), ...fresh]);
        helperLog.push({ stage: 'encode', role: 'plan-search', round: 0, rows: fresh, unknown: [], why: 'binding plan: mechanisms with no menu row, found by a second search', added: fresh });
        (run as Run & { helperRequests?: typeof helperLog }).helperRequests = helperLog;
      }
      writeFileSync(join(dir, 'bindings.json'), JSON.stringify(res, null, 1));
      const n = (v: Binding['via']) => bindings.filter((b) => b.via === v).length;
      (run as Run & { bindings?: unknown }).bindings = { refs: refs.length, bound: bindings.length, named: n('named'), search: n('search'), own: n('own'), missing: res.missing.length, unknownComponents: res.unknownComponents };
      s5.gates.push({ gate: 'binding-plan', pass: !res.missing.length, metrics: { refs: refs.length, bound: bindings.length, named: n('named'), search: n('search'), own: n('own'), missing: res.missing.length, unknownComponents: res.unknownComponents.length }, findings: [...res.missing.map((m) => `no binding: ${m}`), ...bindings.filter((b) => b.via !== 'named').map((b) => `${b.ref}: ${b.via} ${b.row}${b.lookedFor ? ` (looked for: ${b.lookedFor})` : ''}`)] } as GateResult);
      log(`binding plan: ${bindings.length} of ${refs.length} bound (${n('named')} named, ${n('search')} by second search${fresh.length ? `, served ${fresh.join(', ')}` : ''}, ${n('own')} own code); ${res.missing.length} unbound`);
      save();
    }
    const r5 = await askCode(s5.jobs, 'encode', 'builder', `Stage 5, encode. Write pack.ts: one \`export default definePack({...})\` built with '@ludidux/kit', like the example packs. Tag every block with R('Rn', ...) for the spec rule it implements, and give every rule a ref. Prefer helpers from the menu; give every script block you write a scriptNotes entry (see the helper menu's last section). Use the approved component sheet exactly (zone names, slots, counts, props, counters). Encode every item's full effect, each card, tile and space: a pack that leaves any out or marks it "not encoded yet" fails.
${glossary.length ? `${glossaryTable(glossary)}
${USE_GLOSSARY}
` : ''}${bindings.length ? `${bindingTable(bindings)}\n` : ''}The pack must pass these scenario tests:
\`\`\`ts rules.test.ts
${tests}
\`\`\`
Spec:
${spec}
${rulings}Approved component sheet: ${JSON.stringify(sheet)}
${HELPER_ASK}
Return the file in one block that starts with \`\`\`ts pack.ts`, CODE_MAX, 0, codeEffort(o.effort));
    let packTs = namedBlocks(r5.text)['pack.ts'] ?? fenced(r5.text, 'ts')[0] ?? '';
    writeFileSync(join(cand, 'pack.ts'), packTs);
    // Every card written: a draft that says it left something out fails here and goes to repair with the
    // list (the uncovered cards are listed once the pack loads, in the referee rounds below).
    const admitted = admissions(packTs);
    s5.gates.push({ gate: 'nothing-left-out', pass: !admitted.length, metrics: { admissions: admitted.length }, findings: admitted } as GateResult);
    s5.status = packTs && !admitted.length ? 'pass' : 'fail';
    save();

    // 6 referee + repair
    const s6 = stage('referee');
    let rounds = o.repairRounds ?? 4;
    let extraRound = false; // one repair round past the limit, for items the re-check after a line repair still doubts
    let lastFailures: string[] = [];
    let refusedNote = '';
    let scripts: ScriptAudit[] = [];
    let checked: CheckedScript[] | undefined;
    let passing: string | undefined; // the last pack that passed every gate (kept if a helper rewrite fails)
    // Script blocks that name no fitting helper (closest none or unknown) or handle components: before one is
    // accepted, offer the menu rows a free match suggests for what it does, with their files, once per block.
    const offered = new Set<string>();
    const offerHelpers = (round: number): string => {
      const open = scripts.filter((x) => !offered.has(x.name) && (x.kind === 'component handling' || !x.note || ['', 'none', 'unknown'].includes((x.note.closest ?? '').trim().toLowerCase())));
      const lines: string[] = [];
      const rows = new Set<string>();
      for (const x of open) {
        offered.add(x.name);
        const s = suggestRows(`${x.note?.does ?? ''} ${x.why.join(' ')}`);
        s.forEach((r) => rows.add(r));
        if (s.length) lines.push(`- ${x.name} (${x.note?.does ?? x.kind}): see ${s.join(', ')}`);
      }
      if (!lines.length) return '';
      const had = new Set(context.rows ?? []);
      const added = context.rows ? [...rows].filter((r) => !had.has(r)) : [];
      if (added.length && o.widenContext) context = o.widenContext([...had, ...added]);
      helperLog.push({ stage: 'referee', role: 'offer', round, rows: [...rows], unknown: [], why: lines.join(' | ').slice(0, 500), added });
      (run as Run & { helperRequests?: typeof helperLog }).helperRequests = helperLog;
      log(`referee round ${round}: offered helpers ${[...rows].join(', ')} for ${lines.length} script blocks${added.length ? ` (served ${added.join(', ')})` : ''}`);
      return `\nBefore these script blocks are kept, see whether a helper does the job (the rows' Kit files are in the context above):\n${lines.join('\n')}\nUse a helper where one fits. Keep a script only where none does, and say why in its scriptNotes whyNot.\n`;
    };
    let lineRounds = 0;
    let lineSent = 0; // items the first line-to-code round sent to repair
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: '../../tsconfig.json', include: ['candidate/**/*.ts'] }));
    writeFileSync(join(dir, 'vitest.config.mjs'), `export default { test: { root: ${JSON.stringify(o.root)}, testTimeout: 120000, include: [${JSON.stringify(cand.replace(/\\/g, '/') + '/tests/**/*.test.ts')}] } };\n`);
    const tsc = join(o.root, 'node_modules', 'typescript', 'bin', 'tsc');
    const vitest = join(o.root, 'node_modules', 'vitest', 'vitest.mjs');
    const tsx = join(o.root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    for (let round = 0; ; round++) {
      const failures: string[] = [];
      const metrics: Record<string, number> = { round };
      const t = await sh(process.execPath, [tsc, '--noEmit', '-p', join(dir, 'tsconfig.json')], o.root, 180_000);
      metrics.typeErrors = (t.out.match(/error TS/g) ?? []).length;
      if (t.code !== 0) failures.push(`Type check:\n${clip(t.out.trim())}`);
      const v = await sh(process.execPath, [vitest, 'run', '--config', join(dir, 'vitest.config.mjs')], o.root, 300_000);
      const passed = Number(/Tests\s+(?:(\d+) failed \| )?(\d+) passed/.exec(v.out)?.[2] ?? 0);
      const failed = Number(/Tests\s+(\d+) failed/.exec(v.out)?.[1] ?? 0);
      metrics.testsPassed = passed;
      metrics.testsFailed = failed;
      if (v.code !== 0) failures.push(`Scenario tests:\n${clip(v.out.replace(/\x1b\[[0-9;]*m/g, '').trim(), 6000)}`);
      // A near-empty test file proves nothing (a Haiku run once passed with 3 tests and played the wrong game).
      const specRules = new Set(spec.match(/\bR\d+\b/g) ?? []).size;
      const minTests = minimumTests(specRules);
      metrics.testsMinimum = minTests;
      if (v.code === 0 && passed < minTests) failures.push(`Scenario tests: only ${passed} tests, at least ${minTests} needed (a third of the ${specRules} spec rules, at least 5 and at most 20). Add tests for the rules that have none, including the rulebook's worked examples and how the game ends and is scored.`);
      const itemsArg = existsSync(join(dir, 'items.json')) ? ['--items', join(dir, 'items.json')] : [];
      const c = await sh(process.execPath, [tsx, join(o.root, 'packages/workbench/src/pipeline/check-pack.ts'), join(cand, 'pack.ts'), String(o.refereeGames ?? 200), '--sheet', join(dir, 'components.json'), ...itemsArg], o.root, 600_000);
      let check: { loaded?: boolean; error?: string; sheetDiff?: string[]; lint?: string[]; scripts?: ScriptAudit[]; referee?: { seats: number; failures: number; first: unknown; rulesNeverFired: string[] }[] } = {};
      try {
        check = JSON.parse(c.out.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? '{}');
      } catch {
        check = { loaded: false, error: clip(c.out, 2000) };
      }
      if (!check.loaded || check.error) failures.push(`Loading or checking the pack failed:\n${check.error ?? clip(c.out, 2000)}`);
      // Checked first and listed first: a pack that renames the sheet's zones or slots cannot be tested or compared at all.
      metrics.sheetDifferences = check.sheetDiff?.length ?? 0;
      if (check.sheetDiff?.length) failures.unshift(`The pack does not match the approved component sheet:\n${check.sheetDiff.map((d) => `- ${d}`).join('\n')}\nUse the sheet's zone names, component slots and counts, and counter names exactly.`);
      // Nothing left out: no comment admitting a gap, and every item whose line has an effect is carried out somewhere.
      const admittedNow = admissions(readFileSync(join(cand, 'pack.ts'), 'utf8'));
      const uncovered = (check as { uncoveredItems?: string[] }).uncoveredItems ?? [];
      metrics.admissions = admittedNow.length;
      metrics.uncoveredItems = uncovered.length;
      if (admittedNow.length || uncovered.length) failures.push(`Every item must be encoded: nothing may be left out, simplified or marked "not encoded yet".${admittedNow.length ? `\nThe pack says it leaves things out:\n${admittedNow.map((a) => `- ${a}`).join('\n')}` : ''}${uncovered.length ? `\nThese items have an effect in their checked line that no code carries out (no code of their own, and their props do not hold the amounts): ${uncovered.join(', ')}. Write each one's effect as its line says.` : ''}\nIf a rule truly cannot be built with the Kit, write a script block for it with a scriptNotes entry; do not leave it out.`);
      // Glossary sets whose mapped helper the pack never calls, with no scriptNotes entry naming the row (glossary.ts).
      const unused = unusedHelpers(packTs, glossary);
      const unbound = unboundCalls(packTs, bindings);
      metrics.unusedHelpers = unused.length + unbound.length;
      if (unused.length || unbound.length) failures.push(`${unused.length ? `The glossary maps these sets to helpers the pack never uses:\n${unused.map((u) => `- ${u.id}: ${u.rows.join(', ')}`).join('\n')}\n` : ''}${unbound.length ? `The binding plan binds these to helpers the pack never calls:\n${unbound.map((u) => `- ${u.row}: ${u.refs.slice(0, 12).join(', ')}${u.refs.length > 12 ? ` and ${u.refs.length - 12} more` : ''}`).join('\n')}\n` : ''}Use each set's helper (its Kit file and menu row are in the context), or ask for another (NEED HELPERS), or keep your own code with a comment naming the row and why it does not fit ("// workers not used: ...").`);
      const lintErr = (check.lint ?? []).filter((l) => l.startsWith('error'));
      if (lintErr.length) failures.push(`Lint:\n${lintErr.join('\n')}`);
      metrics.refereeFailures = (check.referee ?? []).reduce((a, r) => a + r.failures, 0);
      for (const r of check.referee ?? []) {
        if (r.failures) failures.push(`Referee playouts at ${r.seats} seats: ${r.failures} failing games. First: ${clip(JSON.stringify(r.first), 2000)}`);
      }
      const never = [...new Set((check.referee ?? []).flatMap((r) => r.rulesNeverFired))];
      metrics.rulesNeverFired = never.length;
      const untagged = (check as { rulesUntagged?: string[] }).rulesUntagged ?? [];
      metrics.rulesUntagged = untagged.length;
      if (untagged.length) failures.push(`Rules not linked to any block: ${untagged.join(', ')}. Tag the blocks that carry out each rule with its id (rule: 'Rn'), on the blocks that do that rule's work, not on blocks that always run. A tag on a block that does no game work (an empty block, a bare emit, a condition that can never hold) does not count. When a Kit helper carries out a rule, tag it in the helper's own data (for example rule: 'Rn' on a piece pattern), not on a marker block.`);
      // Cards that never change anything when chosen in playouts are stubs, whatever the tests say.
      const inert = (check as { inertCards?: string[] }).inertCards ?? [];
      metrics.inertCards = inert.length;
      if (inert.length) failures.push(`Cards that never change anything when chosen in random playouts (stubs): ${inert.join(', ')}. Each must do what its note on the approved sheet says.`);
      // Once everything else passes: what each card did in the playouts against its text on the sheet (card judge, if any).
      // Advisory only: on a reference pack that matches every card, a cheap judge still flags 13 to 27 of 68 cards from
      // playout traces (owner benefits, choices and quests show only some of the time), so this never fails a pack.
      const does = (check as { cardDoes?: Record<string, string> }).cardDoes;
      if (!failures.length && o.cardJudge && does) {
        const mm = await checkCards(sheet as { components?: { slot: string; note?: string }[] }, does, o.cardJudge);
        metrics.cardsToLookAt = mm.length;
        if (mm.length) s6.gates.push({ gate: 'cards-from-playouts', pass: true, metrics: { flagged: mm.length }, findings: mm.map((m) => `${m.slot}: ${m.does}`) } as GateResult);
      }
      // Line-to-code checks, once everything else passes (linecheck.ts). After a repair they sent items to, the
      // free checks run once more (the item tests already written, and places): in b9 two of the nine items sent
      // came back still wrong and nothing looked again. What they still doubt gets one more repair round.
      const recheck = lineRounds === 1 && lineSent > 0;
      if (!failures.length && o.lineChecks && Object.keys(itemLines).length && (lineRounds < 1 || recheck)) {
        const lc = o.lineChecks;
        const want = (k: 'quote' | 'tests' | 'playout' | 'places') => lc.checks.includes(k) && (!recheck || k === 'tests' || k === 'places');
        // Each line carries the glossary's other names for what it mentions, so a judge treats synonyms as one thing.
        const items = Object.entries(itemLines).map(([slot, line]) => ({ slot, line: line + synonymsFor(glossary, line) }));
        const doubts: Doubt[] = [];
        if (want('quote')) {
          const quotes: Record<string, string> = {};
          // Items a cut-off reply never reached are asked again in smaller batches (b10: 60 of 166 left at batches of 10).
          for (const size of [QUOTE_BATCH, QUOTE_RETRY_BATCH]) {
            for (const part of itemBatches(items.filter((i) => !(i.slot in quotes)), size)) {
              const rq = await askLine('quotes', `pack.ts:\n\`\`\`ts\n${packTs}\n\`\`\`\n\n${quotesAsk(part)}`, 16000, round);
              s6.jobs.push(rq.job);
              Object.assign(quotes, parseQuotes(rq.text));
            }
          }
          writeFileSync(join(dir, 'quotes.json'), JSON.stringify(quotes, null, 1));
          const unquoted = items.filter((i) => !(i.slot in quotes)).length;
          if (unquoted) log(`code quotes: ${unquoted} of ${items.length} items not reached by any reply (not checked)`);
          doubts.push(...(await checkQuotes(items, quotes, lc.judge)));
        }
        if (want('tests')) {
          // Written once from the lines alone (the model never sees the pack), with the run's own passing tests as the API example.
          // Kept outside candidate/ so a bad generated test never fails the pack's own type check.
          const cdir = join(dir, 'cand-items');
          const tdir = join(cdir, 'itemtests');
          mkdirSync(cdir, { recursive: true });
          writeFileSync(join(cdir, 'pack.ts'), `export { default } from ${JSON.stringify(join(cand, 'pack.js').replace(/\\/g, '/'))};\n`);
          if (!existsSync(tdir)) {
            mkdirSync(tdir, { recursive: true });
            // The test API as it really is, read from the Scenario source: a writer that guesses methods writes tests that never run.
            const api = classApi(readFileSync(join(o.root, 'packages', 'referee', 'src', 'scenario.ts'), 'utf8'), 'Scenario');
            const tm = lc.testModel ?? lc.model;
            const batches = itemBatches(items, 10);
            for (let k = 0; k < batches.length; k++) {
              const rt = await askLine(`itemtests-${k}`, itemTestsAsk(batches[k], tests, sheet, api, glossaryTable(glossary)), 12000, round, tm);
              s6.jobs.push(rt.job);
              writeFileSync(join(tdir, `items-${k}.test.ts`), namedBlocks(rt.text)['items.test.ts'] ?? fenced(rt.text, 'ts')[0] ?? '');
            }
            // Type-check the files; a file that does not compile goes back once with its errors, then is dropped.
            writeFileSync(join(cdir, 'tsconfig.json'), JSON.stringify({ extends: '../../../tsconfig.json', include: ['itemtests/*.test.ts'] }));
            const typeErrors = async () => tscErrorsByFile((await sh(process.execPath, [tsc, '--noEmit', '-p', join(cdir, 'tsconfig.json')], o.root, 300_000)).out);
            const firstErrors = [...(await typeErrors())].filter(([f]) => f.includes('/itemtests/'));
            for (const [f, es] of firstErrors) {
              const file = resolve(o.root, f);
              const rf = await askLine('itemtests-fix', itemTestsFixAsk(readFileSync(file, 'utf8'), es, api), 12000, round, tm);
              s6.jobs.push(rf.job);
              writeFileSync(file, namedBlocks(rf.text)['items.test.ts'] ?? fenced(rf.text, 'ts')[0] ?? '');
            }
            const stillBad = firstErrors.length ? [...(await typeErrors())].filter(([f]) => f.includes('/itemtests/')).map(([f]) => f) : [];
            for (const f of stillBad) rmSync(resolve(o.root, f));
            log(`item tests: ${batches.length} files written (${tm.model}); ${firstErrors.length} did not type-check, ${stillBad.length} dropped after one fix`);
          }
          const run = async (packDir: string) => {
            const cfg = join(dir, `vitest.items-${packDir === cdir ? 'cand' : 'gold'}.mjs`);
            const outFile = join(dir, `items-${packDir === cdir ? 'cand' : 'gold'}.json`);
            writeFileSync(cfg, `export default { test: { root: ${JSON.stringify(o.root)}, testTimeout: 60000, include: [${JSON.stringify(packDir.replace(/\\/g, '/') + '/itemtests/*.test.ts')}] } };\n`);
            await sh(process.execPath, [vitest, 'run', '--config', cfg, '--reporter=json', `--outputFile=${outFile}`], o.root, 600_000);
            if (!existsSync(outFile)) return [{ name: 'item tests', error: 'did not run' }];
            const j = JSON.parse(readFileSync(outFile, 'utf8')) as { testResults: { assertionResults: { title: string; status: string; failureMessages: string[] }[] }[] };
            return j.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status !== 'passed').map((a) => ({ name: a.title, error: a.failureMessages.join(' ') })));
          };
          let goldFailed: Set<string> | null = null;
          if (o.gold) {
            // The gold pack takes the same tests: a test it fails is a bad test, not a fault of the candidate.
            const gdir = join(dir, 'gold');
            mkdirSync(join(gdir, 'itemtests'), { recursive: true });
            writeFileSync(join(gdir, 'pack.ts'), `export { default } from ${JSON.stringify(join(o.root, 'packs', o.gold.name, 'pack.js').replace(/\\/g, '/'))};\n`);
            for (const f of readdirSync(tdir)) copyFileSync(join(tdir, f), join(gdir, 'itemtests', f));
            goldFailed = new Set((await run(gdir)).map((f) => f.name));
          }
          const td = testDoubts(await run(cdir), goldFailed);
          if (td.dropped.length) log(`item tests: ${td.dropped.length} dropped as bad tests (the gold pack fails them too)`);
          doubts.push(...td.doubts);
        }
        if (want('playout') && does) doubts.push(...(await checkPlayouts(items, does, lc.judge)));
        // Free and static: where each item's code takes things from, against where its line says (flowcheck.ts).
        const flows = (check as { itemFlows?: ItemFlows[] }).itemFlows;
        if (want('places') && flows) {
          const zones = (check as { zonePlaces?: { name: string; place: PlaceClass }[] }).zonePlaces ?? [];
          for (const m of flowMismatches(flows, new Map(Object.entries(itemLines)), zones)) {
            const why = [...(m.codeOnly.length ? [`the code takes from ${m.codeOnly.join(' and ')}, which the line does not name`] : []), ...(m.wordsOnly.length ? [`the line draws from ${m.wordsOnly.join(' and ')}, which the code never touches`] : [])];
            doubts.push({ slot: m.slot, check: 'places', reason: why.join('; ') });
          }
        }
        const per = new Map<string, Set<string>>();
        for (const d of doubts) per.set(d.slot, new Set([...(per.get(d.slot) ?? []), d.check]));
        // Which doubts go to repair: by default any check; `repairOn` narrows it. Measured on four saved packs against the
        // card-checked reference, item tests written by Sonnet with the API listing found 39 of 57 wrong cards with 16 false
        // alarms of 139, while code quotes and playout summaries each doubt most right cards: report those, repair on tests.
        const weight = (s: string) => [...(per.get(s) ?? [])].filter((k) => !lc.repairOn || lc.repairOn.includes(k as Doubt['check'])).length;
        const sure = doubts.filter((d) => (!lc.repairOn || lc.repairOn.includes(d.check)) && weight(d.slot) >= (lc.minAgree ?? 1));
        lineRounds++;
        metrics.lineDoubts = new Set(sure.map((d) => d.slot)).size;
        if (!recheck) lineSent = metrics.lineDoubts;
        // The re-check may take one repair round past the limit; with none left its doubts are reported, not failed.
        const canRepair = !recheck || round < rounds || !extraRound;
        if (recheck && sure.length && round >= rounds && !extraRound) { rounds++; extraRound = true; }
        s6.gates.push({ gate: recheck ? 'line-recheck' : 'line-to-code', pass: !sure.length, metrics: { items: items.length, doubted: per.size, quote: doubts.filter((d) => d.check === 'quote').length, tests: doubts.filter((d) => d.check === 'test').length, playout: doubts.filter((d) => d.check === 'playout').length, places: doubts.filter((d) => d.check === 'places').length, sent: metrics.lineDoubts }, findings: sure.map((d) => `${d.slot} ${d.check}: ${d.reason.slice(0, 200)}`) } as GateResult);
        writeFileSync(join(dir, recheck ? 'linecheck-recheck.json' : 'linecheck.json'), JSON.stringify({ doubts, sent: sure }, null, 1));
        log(`${recheck ? 'line re-check after repair' : 'line-to-code'}: ${doubts.length} doubts (quote ${doubts.filter((d) => d.check === 'quote').length}, tests ${doubts.filter((d) => d.check === 'test').length}, playout ${doubts.filter((d) => d.check === 'playout').length}, places ${doubts.filter((d) => d.check === 'places').length}); ${metrics.lineDoubts} items sent to repair`);
        if (sure.length && canRepair) failures.push(doubtsFinding(sure, itemLines));
        else if (sure.length) log(`line re-check: ${metrics.lineDoubts} items still doubted, no repair round left (reported, not failed)`);
      }
      const pass = failures.length === 0;
      scripts = check.scripts ?? [];
      metrics.scripts = scripts.length;
      metrics.componentScripts = scripts.filter((x) => x.kind === 'component handling').length;
      // A finding's first line is often a header ("Scenario tests:"): show it with the first real line.
      const headline = (f: string) => { const l = f.split('\n').map((x) => x.trim()).filter(Boolean); return l[0]?.endsWith(':') && l[1] ? `${l[0]} ${l[1]}` : (l[0] ?? ''); };
      s6.gates.push({ gate: `round-${round}`, pass, metrics, findings: failures.map(headline) } as GateResult);
      log(`referee round ${round}: ${pass ? 'PASS' : failures.map(headline).join('; ')}`);
      save();
      if (pass) passing = packTs;
      // Once the pack passes: ask about its component-handling script (once per run). A yes sends it back to use the helper.
      if (pass && o.helperJudge && !checked && scripts.some((x) => x.kind === 'component handling')) {
        checked = await doubleCheck(scripts, o.helperJudge);
        const yes = checked.filter((c) => c.verdict?.answer === 'yes');
        log(`helper check (${o.helperJudge.model}): ${checked.filter((c) => c.verdict).map((c) => `${c.name} ${c.verdict!.answer}${c.verdict!.helper ? ` ${c.verdict!.helper}` : ''}`).join(', ')}`);
        if (yes.length && round < rounds) {
          const rh = await askCode(s6.jobs, 'referee', 'helper', `${helperRepairPrompt(yes)}

Current pack.ts:
\`\`\`ts pack.ts
${packTs}
\`\`\`
Spec:
${spec}
${rulings}
${HELPER_ASK}
Return the whole pack.ts in a block starting \`\`\`ts pack.ts`, CODE_MAX, round + 1, codeEffort(o.effort));
          const nb = namedBlocks(rh.text);
          if (nb['pack.ts'] && isWholePack(nb['pack.ts'])) {
            packTs = nb['pack.ts'];
            writeFileSync(join(cand, 'pack.ts'), packTs);
            continue;
          }
        }
      }
      // A passing pack with script blocks no helper was offered for: offer the suggested rows once before accepting it.
      if (pass && round < rounds) {
        const offerNow = offerHelpers(round);
        if (offerNow) {
          const ro = await askCode(s6.jobs, 'referee', 'helper-offer', `The pack passes every check. ${offerNow}
Current pack.ts:
\`\`\`ts pack.ts
${packTs}
\`\`\`
Spec:
${spec}
${rulings}
${HELPER_ASK}
Return the whole pack.ts in a block starting \`\`\`ts pack.ts (unchanged if no helper fits).`, CODE_MAX, round + 1, codeEffort(o.effort));
          const nb = namedBlocks(ro.text);
          if (nb['pack.ts'] && isWholePack(nb['pack.ts']) && nb['pack.ts'] !== packTs) {
            packTs = nb['pack.ts'];
            writeFileSync(join(cand, 'pack.ts'), packTs);
            continue;
          }
        }
      }
      if (pass || round >= rounds) {
        // A helper rewrite that never passed again: go back to the last pack that did.
        if (!pass && passing) {
          packTs = passing;
          writeFileSync(join(cand, 'pack.ts'), packTs);
          log('helper rewrite did not pass; kept the last passing pack');
        }
        s6.status = pass || passing ? 'pass' : 'fail';
        break;
      }
      let hint = '';
      if (o.person?.repair) {
        const said = await o.person.repair({ round: round + 1, failures });
        if (said?.action === 'stop') {
          log(`referee: the person stopped before repair round ${round + 1}`);
          s6.status = passing ? 'pass' : 'fail';
          break;
        }
        if (said?.hint?.trim()) {
          hint = `\nA note from the person watching this build (follow it):\n${said.hint.trim()}\n`;
          log(`repair round ${round + 1}: the person added a note`);
        }
      }
      // A failure that came back unchanged is pointed out; a file whose own check failed must come back whole.
      const again = unchanged(lastFailures, failures, headline);
      lastFailures = failures;
      const must = brokenFiles(failures);
      const mustText = must.length ? `\nThese files fail their own checks, so your reply must include each of them whole, corrected: ${must.join(', ')}.${must.includes('rules.test.ts') ? ' The tests file is broken as written: fix it, do not only change pack.ts.' : ''}\n` : '';
      const offer = offerHelpers(round);
      const rr0 = await askCode(s6.jobs, 'referee', 'repair', `Repair round ${round + 1}. The pack failed these checks:
${refusedNote ? `\n${refusedNote}\n` : ''}${again.length ? `\n${again.join('\n')}\n` : ''}${mustText}${hint}${offer}
${failures.join('\n\n')}
${never.length ? `\nFor information, not a failure: rules that did not fire in the random playouts: ${never.join(', ')}. Rare events often do not happen with random players; change nothing for this unless a fault stops the rule.\n` : ''}
Current pack.ts:
\`\`\`ts pack.ts
${packTs}
\`\`\`
Current tests/rules.test.ts:
\`\`\`ts rules.test.ts
${tests}
\`\`\`
${glossaryTable(glossary)}
${bindingTable(bindings)}
Spec:
${spec}
${rulings}
Fix the cause. Return the whole corrected pack.ts in a block starting \`\`\`ts pack.ts . Only if a test itself contradicts the spec, also return the whole corrected test file in a block starting \`\`\`ts rules.test.ts and say in one line why.
${HELPER_ASK}`, CODE_MAX, round + 1, codeEffort(o.effort));
      refusedNote = '';
      let rr = rr0;
      // A reply that leaves out a file named as broken is not accepted: ask once more for that file.
      const left = must.filter((f) => !namedBlocks(rr.text)[f]);
      if (left.length) {
        rr = await ask('referee', 'repair-files', `Your repair reply left out ${left.join(' and ')}, which failed its own checks:\n\n${failures.filter((f) => brokenFiles([f]).some((x) => left.includes(x))).join('\n\n')}\n\nCurrent ${left.map((f) => `${f}:\n\`\`\`ts ${f}\n${f === 'pack.ts' ? packTs : tests}\n\`\`\``).join('\n')}\n\nReturn each of them whole, corrected, in blocks starting \`\`\`ts ${left[0]} .`, CODE_MAX, round + 1, undefined, codeEffort(o.effort));
        s6.jobs.push(rr.job);
        rr = { ...rr, text: `${rr0.text}\n${rr.text}` };
      }
      const nb = namedBlocks(rr.text);
      // A pack.ts block that is not a whole pack (a placeholder such as "unchanged") is refused: the last real pack stays.
      if (nb['pack.ts'] && isWholePack(nb['pack.ts'])) packTs = nb['pack.ts'];
      else if (nb['pack.ts']) { refusedNote = 'The pack.ts in your last reply was not a whole pack (no export default definePack): it was ignored and the previous pack.ts kept. Always return the whole file.'; log(`referee round ${round}: refused a pack.ts that is not a whole pack`); }
      if (nb['rules.test.ts']) tests = nb['rules.test.ts'];
      writeFileSync(join(cand, 'pack.ts'), packTs);
      writeFileSync(join(cand, 'tests', 'rules.test.ts'), tests);
    }

    // Script blocks and the gap list for this run (packages/workbench/src/gaps.ts collects them across runs).
    const final = (checked ?? scripts).map((c) => ({ ...c, verdict: (checked ?? []).find((x) => x.name === c.name && x.code === c.code)?.verdict }));
    writeFileSync(join(dir, 'scripts.json'), JSON.stringify({ game: o.gold?.name, tier: o.tier, scripts: final }, null, 1));
    s6.gates.push({ gate: 'script-notes', pass: true, metrics: { scripts: final.length, componentHandling: final.filter((c) => c.kind === 'component handling').length, labelDisagrees: final.filter((c) => !c.labelAgrees).length, sentBack: (checked ?? []).filter((c) => c.verdict?.answer === 'yes').length, gaps: final.filter(isGap).length }, findings: final.filter(isGap).map((c) => `gap: ${c.name} (${c.note?.closest ?? 'no note'}): ${c.note?.does ?? ''}`) } as GateResult);
    save();

    // Measures (never shown to the model): fidelity against the gold pack, held-back scenarios.
    if (o.gold) {
      const m: Record<string, number> = {};
      // As many games as the referee played (at most 100): a long game ran 100 a seat count past the time limit and fidelity came back empty.
      const fidGames = Math.min(100, o.refereeGames ?? 200);
      const c = await sh(process.execPath, [tsx, join(o.root, 'packages/workbench/src/pipeline/check-pack.ts'), join(cand, 'pack.ts'), String(fidGames), o.gold.name], o.root, 900_000);
      if (c.code) log(`measures: the fidelity check failed (${fidGames} games a seat count): ${clip(c.out.trim().split('\n').slice(-3).join(' '), 300)}`);
      try {
        const check = JSON.parse(c.out.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? '{}') as { fidelity?: { games: number; agreed: number; depth?: number | null; divergences: unknown[] }[] };
        const f = check.fidelity ?? [];
        m.fidelityGames = f.reduce((a, x) => a + x.games, 0);
        m.fidelityAgreed = f.reduce((a, x) => a + x.agreed, 0);
        // Smallest median, over the seat counts, of answers played before the first difference.
        const depths = f.map((x) => x.depth).filter((d): d is number => typeof d === 'number');
        if (depths.length) m.fidelityDepth = Math.min(...depths);
        writeFileSync(join(dir, 'fidelity.json'), JSON.stringify(f, null, 1));
      } catch {
        m.fidelityGames = 0;
        m.fidelityAgreed = 0;
      }
      const held = join(o.root, 'packs', o.gold.name, 'key', 'heldback.test.ts');
      if (existsSync(held)) {
        mkdirSync(join(cand, 'key'), { recursive: true });
        copyFileSync(held, join(cand, 'key', 'heldback.test.ts'));
        writeFileSync(join(dir, 'vitest.held.mjs'), `export default { test: { root: ${JSON.stringify(o.root)}, testTimeout: 120000, include: [${JSON.stringify(cand.replace(/\\/g, '/') + '/key/**/*.test.ts')}] } };\n`);
        const v = await sh(process.execPath, [vitest, 'run', '--config', join(dir, 'vitest.held.mjs')], o.root, 300_000);
        m.heldbackPassed = Number(/Tests\s+(?:(\d+) failed \| )?(\d+) passed/.exec(v.out)?.[2] ?? 0);
        m.heldbackFailed = Number(/Tests\s+(\d+) failed/.exec(v.out)?.[1] ?? 0);
      }
      // Gin Rummy: move by move against OpenSpiel (the Code World Models measures).
      if (o.gold.name === 'gin-rummy') {
        for (const f of ['gin-random-200', 'gin-knocky-200', 'gin-greedy-200', 'gin-gin-200']) {
          const out = join(dir, `openspiel-${f}.json`);
          await sh(process.execPath, [tsx, join(o.root, 'tools/openspiel/compare-gin.ts'), join(o.root, `tools/openspiel/fixtures/${f}.jsonl.gz`), join(cand, 'pack.ts'), '--json', out], o.root, 900_000);
          try {
            const r = JSON.parse(readFileSync(out, 'utf8')) as { transitionAccuracy: number; gameAgreement: number; gameAgreementWithLongRuns: number };
            m[`${f}.transitionAccuracy`] = r.transitionAccuracy;
            m[`${f}.gameAgreement`] = r.gameAgreement;
            m[`${f}.gameAgreementWithLongRuns`] = r.gameAgreementWithLongRuns;
          } catch {
            m[`${f}.transitionAccuracy`] = 0;
            m[`${f}.gameAgreement`] = 0;
          }
        }
      }
      // Chess: move by move against the reference move rules (perft-checked), 300 random games.
      if (o.gold.name === 'chess') {
        const out = join(dir, 'chess-compare.json');
        await sh(process.execPath, [tsx, join(o.root, 'tools/chess/compare-chess.ts'), join(cand, 'pack.ts'), '--games', '300', '--json', out], o.root, 900_000);
        try {
          const r = JSON.parse(readFileSync(out, 'utf8')) as { transitionAccuracy: number; gameAgreement: number; errors: number; msPerMove: number };
          m['chess.transitionAccuracy'] = r.transitionAccuracy;
          m['chess.gameAgreement'] = r.gameAgreement;
          m['chess.errors'] = r.errors;
          m['chess.msPerMove'] = r.msPerMove;
        } catch {
          m['chess.transitionAccuracy'] = 0;
          m['chess.gameAgreement'] = 0;
        }
      }
      m.modelCalls = stages.reduce((a, st) => a + st.jobs.length, 0);
      stages.push({ name: 'runthrough', status: 'skipped', gates: [{ gate: 'measures', pass: m.fidelityGames > 0 && m.fidelityAgreed === m.fidelityGames && !m.heldbackFailed, metrics: m, findings: [] }], jobs: [] });
      log(`measures: fidelity ${m.fidelityAgreed}/${m.fidelityGames} games agree${m.fidelityDepth !== undefined ? ` (first difference after ${m.fidelityDepth} answers, median)` : ''}, held-back ${m.heldbackPassed ?? 0} passed ${m.heldbackFailed ?? 0} failed${o.gold.name === 'gin-rummy' ? `, OpenSpiel games agree ${['random', 'knocky', 'greedy', 'gin'].map((f) => m[`gin-${f}-200.gameAgreement`]).join(' / ')}` : ''}${o.gold.name === 'chess' ? `, chess moves agree ${m['chess.transitionAccuracy']}, games ${m['chess.gameAgreement']}` : ''}`);
    }
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    const last = stages[stages.length - 1];
    if (last) {
      last.status = 'fail';
      last.gates.push({ gate: 'error', pass: false, metrics: {}, findings: [msg] });
    }
    log(`stopped: ${msg}`);
  }
  run.config.costUsd = Number(total.toFixed(4));
  run.pack.hash = existsSync(join(cand, 'pack.ts')) ? hashOf(readFileSync(join(cand, 'pack.ts'), 'utf8')) : '';
  save();
  return run;
}
