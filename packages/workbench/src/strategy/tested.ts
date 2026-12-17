// Strategy learning with tested claims. Each round the model writes plain-English
// notes and, beside them, a policy built from the game's menu of facts, one rule
// per note it can express. The policy is played out for free over hundreds of
// games; each rule is scored by playing with and without it on the same deals.
// The model sees those scores, and notes stay only if the policy scores at least
// as well as the best so far. Model calls: about two per round.

import { keyedInt } from '@ludidux/graph';
import { Runtime } from '@ludidux/core';
import { costOf, type Ledger, type ModelClient, type ModelRequest } from '../pipeline/model.js';
import type { LearnGame } from './games.js';
import { checkPolicy, measure, policyChooser, randomChooser, testPolicy, type Chooser, type Measure, type Policy, type PolicyTest } from './policy.js';
import { Solver } from './solver.js';

export interface TestedRound {
  round: number;
  /** Self-play: the best policy's score against this round's field, and which rounds made up the field. */
  bestVsField?: number;
  field?: number[];
  notes: string;
  policy: Policy;
  test: PolicyTest | null;
  problems: string[];
  kept: boolean;
}

export interface TestedReport {
  game: string;
  model: string;
  runId: string;
  bars: Record<string, Measure>;
  rounds: TestedRound[];
  bestRound: number;
  bestNotes: string;
  bestPolicy: Policy;
  bestTest: PolicyTest | null;
  /** The best policy and the bars again on fresh deals (twice as many), to check the run's scores were not luck. */
  fresh?: Record<string, Measure>;
  explanation: string;
  usd: number;
  stoppedEarly?: string;
}

export interface TestedOptions {
  game: LearnGame;
  model: ModelClient;
  ledger: Ledger;
  runId: string;
  rounds: number;
  /** Free playouts per (side x opponent) cell for each measurement. */
  gamesPerCell: number;
  budgetUsd: number;
  effort?: ModelRequest['effort'];
  seed?: string;
  /**
   * Self-play: opponents are the model's own earlier kept policies (the last four; random play until there is
   * one). A new policy is kept only if it scores at least as well as the current best against the same field.
   */
  league?: boolean;
  /** Self-play: how much a new policy must beat the current best by, against the same field (default 0.01). */
  margin?: number;
  log?: (line: string) => void;
}

const SYSTEM = [
  'You are learning to play a board game well. You cannot play it yourself here; instead you write strategy notes,',
  'and beside them the same advice as a policy that a computer plays for you over hundreds of games, so every claim in your notes gets tested.',
  'Notes must be plain English a beginner could follow: no jargon, no code.',
].join('\n');

const fmt = (x: number) => x.toFixed(3);
/** Same rules in the same order, ignoring which note each rule cites. */
const sameRules = (a: Policy, b: Policy) => {
  const key = (p: Policy) => JSON.stringify((p.rules ?? []).map((r) => [r.prefer, r.want, (r.if ?? []).map((c) => [c.feature, c.min ?? null, c.max ?? null])]));
  return key(a) === key(b);
};
const effectWord = (e: number) => (e > 0.01 ? 'HELPS' : e < -0.01 ? 'HURTS' : 'no measurable effect');

export async function learnTested(o: TestedOptions): Promise<TestedReport> {
  const g = o.game;
  if (!g.features) throw new Error(`${g.name} has no feature menu for tested policies`);
  const menu = g.features;
  const seed = o.seed ?? 'tested';
  const log = o.log ?? (() => {});
  let spent = 0;
  const mopts = { gamesPerCell: o.gamesPerCell, seed };
  const pool: TestedRound[] = [];
  const fieldOpts = () => {
    const members = pool.slice(-4);
    return {
      gamesPerCell: o.gamesPerCell,
      seed,
      // The field mixes the game's fixed opponents with the model's own earlier policies, so a shared blind spot still costs points.
      opponents: [...(g.opponents ?? ['perfect', 'random']), 'league' as const],
      league: () => (members.length ? members.map((m) => policyChooser(m.policy, menu, `${seed}:field${m.round}`)) : [randomChooser(`${seed}:field`)]),
      members: members.map((m) => m.round),
    };
  };

  // Bars: random play, the rule-of-thumb bot, and perfect play where the game can be solved.
  const bars: Record<string, Measure> = { 'random play': measure(g, randomChooser(seed), mopts) };
  if (g.careful) bars['simple rule of thumb'] = measure(g, null, mopts);
  if (g.solvable) {
    const solver = new Solver(new Runtime(g.pack, {}), g.key);
    let n = 0;
    const perfect: Chooser = (c, legal, tag) => {
      const gr = solver.graded(c.s);
      const top = Math.max(...gr.map((x) => x.value));
      const pool = gr.filter((x) => x.value === top).map((x) => String(x.answer.choice)).filter((x) => legal.includes(x));
      return pool[keyedInt(seed, `perfect:${tag}`, n++, pool.length)];
    };
    bars['perfect play'] = measure(g, perfect, mopts);
  }
  for (const [k, m] of Object.entries(bars)) log(`bar ${k}: ${fmt(m.score)} ${JSON.stringify(m.table)}`);

  async function ask(req: ModelRequest) {
    o.ledger.check(o.model.model, req);
    if (spent > o.budgetUsd) throw new Error(`run budget $${o.budgetUsd} reached`);
    const reply = await o.model.call(req);
    o.ledger.record(o.runId, req, reply);
    spent += o.model.model === 'fake' ? 0 : costOf(reply.model, reply.tokens);
    return reply;
  }

  const menuText = [
    'SITUATION FACTS (for conditions):',
    ...Object.entries(menu.context).map(([k, f]) => `  ${k}: ${f.about}`),
    'MOVE FACTS (each candidate move gets a number):',
    ...Object.entries(menu.move).map(([k, f]) => `  ${k}: ${f.about}`),
  ].join('\n');
  const barText = Object.entries(bars).map(([k, m]) => `  ${k}: ${fmt(m.score)}  (${Object.entries(m.table).map(([a, b]) => `${a} ${fmt(b)}`).join('; ')})`).join('\n');
  const scoreMeaning = (g.seats ?? 2) > 2 ? 'share of the other players beaten (0.5 = an even share, average for the table)' : 'points per game (win 1, tie 0.5, loss 0)';

  const testText = (r: TestedRound) => {
    if (!r.test) return `Your policy could not be run: ${r.problems.join('; ')}`;
    return [
      `Policy score: ${fmt(r.test.full.score)}  (${Object.entries(r.test.full.table).map(([a, b]) => `${a} ${fmt(b)}`).join('; ')})`,
      'Each rule, tested by playing the same games without it:',
      ...r.test.rules.map((t, i) => `  rule ${i + 1} (note ${t.rule.note}: ${t.rule.want === 'high' ? 'prefer high' : 'prefer low'} ${t.rule.prefer}${t.rule.if?.length ? ' when ' + t.rule.if.map((c) => `${c.feature} ${c.min ?? ''}..${c.max ?? ''}`).join(', ') : ''}): ${t.effect >= 0 ? '+' : ''}${fmt(t.effect)} ${effectWord(t.effect)}`),
      ...(r.test.pairs?.length
        ? ['Rules that overlap (each looks weaker alone because the other covers for it; dropping both costs this much):', ...r.test.pairs.map((x) => `  rules ${x.a + 1} and ${x.b + 1} together: +${fmt(x.effect)}`)]
        : []),
    ].join('\n');
  };

  async function write(round: number, history: TestedRound[], best: TestedRound | null): Promise<{ notes: string; policy: Policy; problems: string[] }> {
    const last = history[history.length - 1];
    const parts = [
      'RULES',
      g.rules,
      '',
      menuText,
      '',
      'POLICY FORMAT: a JSON object {"rules": [...]} with rules in priority order. Each rule is',
      '  {"note": <number of the note it tests>, "prefer": "<move fact>", "want": "high" or "low", "if": [{"feature": "<situation fact>", "min": n, "max": n}]}',
      '"if" is optional (min and max are optional too). For each decision the computer goes down the rules: a rule that applies keeps only the moves best on its fact; ties left at the end are broken at random.',
      'Not every note needs a rule; notes with no rule stay untested.',
      '',
      `SCORE means ${scoreMeaning}, over ${o.gamesPerCell} games per line below, the same deals every time. Bars on those games:`,
      barText,
      '',
    ];
    if (o.league) {
      const f = fieldOpts();
      parts.push(
        'SELF-PLAY: the opponents are your own earlier best policies' + (f.members.length ? ` (from rounds ${f.members.join(', ')})` : ' (none yet, so this round they play at random)') + '.',
        'The other opponents are the fixed ones listed in the results. Each new policy is kept only if it beats your current best by at least 0.01 against the same opponents, so you must keep finding ways to beat your own last strategy.',
        '',
      );
    }
    if (last) {
      parts.push('YOUR LAST NOTES', last.notes, '', 'YOUR LAST POLICY', JSON.stringify(last.policy), '', 'TEST RESULTS', testText(last), '');
      if (best && best !== last) parts.push(`Your best policy so far scored ${fmt(best.test!.full.score)} (round ${best.round}). Its notes:`, best.notes, '', 'Its test results:', testText(best), '');
      parts.push(`History of scores: ${history.map((h) => (h.test ? fmt(h.test.full.score) : 'failed') + (h.bestVsField !== undefined ? ` (best then scored ${fmt(h.bestVsField)} vs the same field)` : '')).join(', ')}`, '');
      const tried = new Set(history.flatMap((h) => h.policy.rules.map((x) => x.prefer)));
      const untried = Object.keys(menu.move).filter((k) => !tried.has(k));
      if (untried.length) parts.push(`Move facts you have never tried: ${untried.join(', ')}.`);
      const ref = best?.test ?? last.test;
      if (ref) {
        const bar = bars['perfect play'] ?? bars['simple rule of thumb'];
        const gaps = Object.entries(ref.full.table)
          .filter(([k]) => bar && bar.table[k] !== undefined)
          .map(([k, v]) => ({ k, v, gap: bar!.table[k] - v }))
          .sort((a, b) => b.gap - a.gap);
        if (gaps.length && gaps[0].gap > 0.01) parts.push(`Your weakest line: ${gaps[0].k}, you score ${fmt(gaps[0].v)} where ${bar === bars['perfect play'] ? 'perfect play' : 'the rule of thumb'} scores ${fmt(bar!.table[gaps[0].k])}. Fixing it is worth more than polishing lines you already do well.`);
      }
      parts.push('Revise. Keep rules that help, drop or change rules that hurt or do nothing, and try new ideas. Your notes must agree with the test results: do not claim anything the tests contradict.');
    } else parts.push('Write your first notes and policy from the rules alone.');
    parts.push(
      'Write at most 10 numbered notes in plain English, in priority order, one or two sentences each.',
      g.notesHint ?? '',
      'Reply with the notes in a fenced block starting ```notes and then the policy in a fenced block starting ```json',
    );
    let prompt = parts.join('\n');
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await ask({ job: `tested.write.${round}.${attempt}`, system: SYSTEM, prompt, maxTokens: 8000, effort: o.effort ?? 'low' });
      const notes = (reply.text.match(/```notes\s*\n([\s\S]*?)```/)?.[1] ?? '').trim();
      const json = reply.text.match(/```json\s*\n([\s\S]*?)```/)?.[1];
      let policy: Policy = { rules: [] };
      let problems: string[] = [];
      try {
        policy = JSON.parse(json ?? 'null') as Policy;
        problems = checkPolicy(policy, menu);
      } catch (e) {
        problems = [`the policy is not valid JSON (${(e as Error).message})`];
      }
      if (!notes) problems.push('no ```notes block');
      const same = !problems.length ? history.find((h) => sameRules(h.policy, policy)) : undefined;
      if (same) problems.push(`this exact policy was already tested in round ${same.round} (score ${same.test ? fmt(same.test.full.score) : 'failed'}); change at least one rule`);
      if (!problems.length) return { notes, policy, problems };
      if (attempt === 1) return { notes, policy: { rules: [] }, problems };
      prompt = `${prompt}\n\nYour last reply had problems: ${problems.join('; ')}. Reply again in full.`;
    }
    throw new Error('unreachable');
  }

  const rounds: TestedRound[] = [];
  let best: TestedRound | null = null;
  let stoppedEarly: string | undefined;
  try {
    for (let round = 0; round < o.rounds; round++) {
      const w = await write(round, rounds, best);
      const r: TestedRound = { round, notes: w.notes, policy: w.policy, problems: w.problems, test: null, kept: false };
      if (o.league) {
        const f = fieldOpts();
        r.field = f.members;
        if (!w.problems.length) r.test = testPolicy(g, menu, w.policy, f);
        if (best) r.bestVsField = measure(g, policyChooser(best.policy, menu, seed), f).score;
        // A clear margin is needed: ties and tiny gains are noise at these game counts.
        if (r.test && (!best || r.test.full.score >= r.bestVsField! + (o.margin ?? 0.01))) {
          best = r;
          r.kept = true;
          pool.push(r);
        }
      } else {
        if (!w.problems.length) r.test = testPolicy(g, menu, w.policy, mopts);
        if (r.test && (!best || r.test.full.score >= best.test!.full.score)) {
          best = r;
          r.kept = true;
        }
      }
      rounds.push(r);
      log(`round ${round}: ${r.field ? `field [${r.field.join(',')}]${r.bestVsField !== undefined ? ` best vs field ${fmt(r.bestVsField)}` : ''}; ` : ''}${r.test ? `policy ${fmt(r.test.full.score)} ${JSON.stringify(r.test.full.table)}; rules ${r.test.rules.map((t) => `${t.rule.prefer}:${t.effect >= 0 ? '+' : ''}${fmt(t.effect)}`).join(' ')}` : `failed: ${r.problems.join('; ')}`} ${r.kept ? 'KEPT' : 'rejected'}; $${spent.toFixed(4)}`);
    }
  } catch (e) {
    stoppedEarly = (e as Error).message;
    log(`stopped: ${stoppedEarly}`);
  }

  let fresh: Record<string, Measure> | undefined;
  if (best) {
    const fopts = { gamesPerCell: o.gamesPerCell * 2, seed: `${seed}:fresh` };
    fresh = { 'your best policy': measure(g, policyChooser(best.policy, menu, seed), fopts), 'random play': measure(g, randomChooser(seed), fopts) };
    if (g.careful) fresh['simple rule of thumb'] = measure(g, null, fopts);
    if (o.league && pool.length) {
      const f = { ...fieldOpts(), gamesPerCell: o.gamesPerCell * 2, seed: `${seed}:fresh` };
      fresh['your best policy vs your final self-play field'] = measure(g, policyChooser(best.policy, menu, seed), f);
      if (g.careful) fresh['simple rule of thumb vs your final self-play field'] = measure(g, null, f);
    }
    for (const [k, m] of Object.entries(fresh)) log(`fresh deals, ${k}: ${fmt(m.score)} ${JSON.stringify(m.table)}`);
  }
  const freshText = fresh
    ? `CHECK ON FRESH DEALS (${o.gamesPerCell * 2} games per line, deals you never saw):\n` + Object.entries(fresh).map(([k, m]) => `  ${k}: ${fmt(m.score)}`).join('\n')
    : '';

  let explanation = '';
  if (best && !stoppedEarly) {
    const reply = await ask({
      job: 'tested.explain',
      system: SYSTEM,
      prompt: [
        'RULES', g.rules, '', 'YOUR BEST NOTES', best.notes, '', 'HOW THEY TESTED', testText(best), '', 'BARS', barText, '', freshText, '',
        'Explain your strategy for this game in plain English to someone who has never played it, in under 200 words.',
        'Only say something works if the tests support it; say which ideas are untested. Say how it compares with the bars, using the fresh-deal check where it differs.',
        g.explainHint ?? 'Say what result you expect between two players who both play perfectly.',
      ].join('\n'),
      maxTokens: 4000,
      effort: o.effort ?? 'low',
    });
    explanation = reply.text.trim();
  }
  return {
    game: g.name, model: o.model.model, runId: o.runId, bars, rounds,
    bestRound: best?.round ?? -1, bestNotes: best?.notes ?? '', bestPolicy: best?.policy ?? { rules: [] }, bestTest: best?.test ?? null,
    fresh, explanation, usd: spent, stoppedEarly,
  };
}
