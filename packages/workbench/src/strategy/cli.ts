// Strategy learning run.
//
//   npx tsx packages/workbench/src/strategy/cli.ts --game nine-cells --model claude-haiku-5-5
//   npx tsx packages/workbench/src/strategy/cli.ts --game nine-cells --fake      (dry run, no cost)
//
// Options: --rounds N (default 5), --games N per side x opponent cell (default 4, so 16 games a round),
// --budget USD for this run (default 0.5), --cap USD ledger cap (default 50), --effort low|medium (default low),
// --ledger path (default runs/ledger.jsonl), --no-evidence (hide the results-by-opening table from the model), --new-deals (fresh deals each round instead of replaying the same ones). Writes runs/strategy/<run>/report.json and notes.md.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnthropicModel, FakeModel, Ledger, type ModelClient } from '../pipeline/model.js';
import { learnGames } from './games.js';
import { learnStrategy, type LearnReport } from './learn.js';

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
const modelId = fake ? 'fake' : opt('model', 'claude-haiku-5-5')!;
const model: ModelClient = fake
  ? new FakeModel((req) => (req.job.startsWith('move') ? `MOVE: ${req.prompt.match(/Legal moves: (?:row )?(\d+)/)![1]}\nWHY: first legal cell` : '```notes\n1. Take the first free cell.\n```'))
  : new AnthropicModel(modelId);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const runId = `strategy-${game.name}-${modelId}-${stamp}`;
const ledger = new Ledger(resolve(root, opt('ledger', 'runs/ledger.jsonl')!), Number(opt('cap', '50')));
console.log(`run ${runId}; ledger total so far $${ledger.spent().toFixed(4)} of $${ledger.capUsd}`);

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
