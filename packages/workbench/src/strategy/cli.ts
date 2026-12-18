// Strategy learning run.
//
//   npx tsx packages/workbench/src/strategy/cli.ts --game nine-cells --model claude-haiku-5-5
//   npx tsx packages/workbench/src/strategy/cli.ts --game nine-cells --fake      (dry run, no cost)
//
// Options: --rounds N (default 5), --games N per side x opponent cell (default 4, so 16 games a round),
// --budget USD for this run (default 0.5), --cap USD ledger cap (default 100), --effort low|medium (default low),
// --ledger path (default runs/ledger.jsonl), --league (with --tested: self-play, the opponents are the model's own earlier kept policies), --tested (claim testing: the model writes notes plus a policy that is played out free; --games is then free playouts per cell, default 50, or 150 for games of more than two seats), --no-evidence (hide the results-by-opening table from the model), --new-deals (fresh deals each round instead of replaying the same ones). Writes runs/strategy/<run>/report.json and notes.md.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnthropicModel, FakeModel, Ledger, type ModelClient } from '../pipeline/model.js';
import { learnGames } from './games.js';
import { learnStrategy, type LearnReport } from './learn.js';
import { learnTested, type TestedReport } from './tested.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const argv = process.argv.slice(2);
const opt = (name: string, dflt?: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const game = learnGames[opt('game', 'nine-cells')!];
if (!game) {
  console.error(`--game must be one of: ${Object.keys(learnGames).join(', ')}`);
  process.exit(2);
}
const fake = argv.includes('--fake');
const FAKE_TESTED = '```notes\n1. Avoid the first fact.\n```\n```json\n' + JSON.stringify({ rules: [{ note: 1, prefer: Object.keys(game.features?.move ?? { x: 0 })[0], want: 'low' }] }) + '\n```';
const modelId = fake ? 'fake' : opt('model', 'claude-haiku-5-5')!;
const model: ModelClient = fake
  ? new FakeModel((req) => (req.job.startsWith('tested.write') ? FAKE_TESTED : req.job.startsWith('move') ? `MOVE: ${req.prompt.match(/Legal moves: (?:row )?(\d+)/)![1]}\nWHY: first legal cell` : '```notes\n1. Take the first free cell.\n```'))
  : new AnthropicModel(modelId);
const tested = argv.includes('--tested');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const runId = `strategy-${tested ? (argv.includes('--league') ? 'league-' : 'tested-') : ''}${game.name}-${modelId}-${stamp}`;
const ledger = new Ledger(resolve(root, opt('ledger', 'runs/ledger.jsonl')!), Number(opt('cap', '100')));
console.log(`run ${runId}; ledger total so far $${ledger.spent().toFixed(4)} of $${ledger.capUsd}`);

if (tested) {
  const rep = await learnTested({
    game, model, ledger, runId,
    rounds: Number(opt('rounds', '5')),
    gamesPerCell: Number(opt('games', game.seats && game.seats > 2 ? '150' : '50')),
    budgetUsd: Number(opt('budget', '0.5')),
    effort: opt('effort', 'low') as 'low' | 'medium',
    seed: opt('seed', 'tested'),
    league: argv.includes('--league'),
    log: (l) => console.log(l),
  });
  const dir = join(root, 'runs', 'strategy', runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'report.json'), JSON.stringify(rep, null, 2));
  writeFileSync(join(dir, 'notes.md'), testedMarkdown(rep));
  console.log(`done: $${rep.usd.toFixed(4)}; best from round ${rep.bestRound}; ${join(dir, 'notes.md')}`);
  process.exit(0);
}

const report = await learnStrategy({
  game,
  model,
  ledger,
  runId,
  rounds: Number(opt('rounds', '5')),
  gamesPerCell: Number(opt('games', '4')),
  budgetUsd: Number(opt('budget', '0.5')),
  effort: (opt('effort', 'low') as 'low' | 'medium'),
  seed: opt('seed', runId),
  evidence: !argv.includes('--no-evidence'),
  sameDeals: !argv.includes('--new-deals'),
  log: (l) => console.log(l),
});

const dir = join(root, 'runs', 'strategy', runId);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
writeFileSync(join(dir, 'notes.md'), notesMarkdown(report));
console.log(`done: $${report.usd.toFixed(4)}; best notes from round ${report.bestRound}; ${join(dir, 'notes.md')}`);

function notesMarkdown(r: LearnReport): string {
  const rows = r.rounds.map(
    (x) => `| ${x.round} | ${x.score.toFixed(2)} | ${game.solvable ? `${x.soundMoves}/${x.modelMoves}` : 'n/a'} | ${Object.entries(x.table).map(([k, v]) => `${k} ${v.win}-${v.tie}-${v.loss}`).join('; ')} | ${x.kept ? 'kept' : 'rejected'} | $${x.usd.toFixed(4)} |`,
  );
  return [
    `# Strategy learning: ${r.game}, ${r.model}`,
    '',
    `Run ${r.runId}. Cost $${r.usd.toFixed(4)}.${r.stoppedEarly ? ` Stopped early: ${r.stoppedEarly}.` : ''}`,
    '',
    'Score = points per game (win 1, tie 0.5). Sound = moves that kept the best result available (exact solver; the model never sees these grades). Results are wins-ties-losses.',
    '',
    '| Round | Score | Sound moves | Results | Notes | Cost |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    `## Best notes (written after round ${r.bestRound - 1 < 0 ? '-' : r.bestRound - 1}, played in round ${r.bestRound})`,
    '',
    r.bestNotes || '(none: the model did best with no notes)',
    '',
    '## Its explanation in plain English',
    '',
    r.explanation,
    '',
    ...r.rounds.map((x) => `## Notes played in round ${x.round}\n\n${x.notes || '(none)'}\n`),
  ].join('\n');
}

function testedMarkdown(r: TestedReport): string {
  const f = (x: number) => x.toFixed(3);
  return [
    `# Tested strategy notes: ${r.game}, ${r.model}`,
    '',
    `Run ${r.runId}. Cost $${r.usd.toFixed(4)}.${r.stoppedEarly ? ` Stopped early: ${r.stoppedEarly}.` : ''}`,
    '',
    '## Bars (free playouts, same deals as every policy)',
    '',
    ...Object.entries(r.bars).map(([k, m]) => `- ${k}: ${f(m.score)} (${Object.entries(m.table).map(([a, b]) => `${a} ${f(b)}`).join('; ')})`),
    '',
    ...(r.fresh ? ['## Check on fresh deals', '', ...Object.entries(r.fresh).map(([k, m]) => `- ${k}: ${f(m.score)} (${Object.entries(m.table).map(([a, b]) => `${a} ${f(b)}`).join('; ')})`), ''] : []),
    '| Round | Policy score | Rules (effect of each) | Kept |',
    '| --- | --- | --- | --- |',
    ...r.rounds.map((x) => `| ${x.round} | ${x.test ? f(x.test.full.score) : 'failed'} | ${x.test ? x.test.rules.map((t) => `${t.rule.prefer} ${t.rule.want} ${t.effect >= 0 ? '+' : ''}${f(t.effect)}`).join('; ') : x.problems.join('; ')} | ${x.kept ? 'kept' : 'rejected'} |`),
    '',
    `## Best notes (round ${r.bestRound})`,
    '',
    r.bestNotes,
    '',
    '## Best policy',
    '',
    '```json',
    JSON.stringify(r.bestPolicy, null, 2),
    '```',
    '',
    '## Its explanation in plain English',
    '',
    r.explanation,
    '',
    ...r.rounds.map((x) => `## Round ${x.round} notes\n\n${x.notes}\n`),
  ].join('\n');
}
