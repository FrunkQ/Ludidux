// Run the creation pipeline.
//
//   npx tsx packages/workbench/src/pipeline/cli.ts --game hundred-four --model claude-haiku-5-5 --rulebook C:\rulebooks\x.pdf
//   npx tsx packages/workbench/src/pipeline/cli.ts --game hundred-four --fake          (dry run, no model, no cost)
//   npx tsx packages/workbench/src/pipeline/cli.ts --game hundred-four --fake --fault  (dry run through a repair round)
//
// Options: --tier label, --effort low|medium|high|xhigh|max (default medium; thinking counts against each reply's token limit), --rounds N (repair rounds, default 4),
// --games N (referee games per seat count, default 200), --cap USD (default 100, Alex 18 Dec),
// --ledger path (default runs/ledger.jsonl), --searches N (web searches per run to settle
// ambiguities, default 10, $0.01 each plus result tokens), --no-settle. Spending is refused once the cap could be passed.
// --helper-check jev|fake|<claude model id>: double check each component-handling script block against
// the helper menu (jev = typesafe/jev-1.14 through OPENROUTER_API_KEY; fake = free, always "I don't know";
// fake-yes = free, always yes, to dry-run the send-back round).
// Off by default: the blocks are still audited and written to runs/<id>/scripts.json.

import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allPacks } from '../../../../packs/local.js';
import type { AnswerKey } from '../formats.js';
import { buildContextPack, contextForRows, narrowContextPack } from './context.js';
import { AnthropicModel, FakeModel, Ledger, pdfPages, ReplayModel, resolveModel, type Attachment, type ModelClient, type SourceRole } from './model.js';
import { componentSheet, runPipeline } from './pipeline.js';
import { ClientJudge, FakeJudge, JevJudge, type HelperJudge } from './helper-check.js';
import { ClientCardJudge, FakeCardJudge, JevCardJudge, type CardJudge } from './cardcheck.js';
import { ClientItemJudge, dryRunItems, FakeItemJudge, JevItemJudge, type ItemJudge } from './items.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const argv = process.argv.slice(2);
const opt = (name: string, dflt?: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const flag = (name: string) => argv.includes(`--${name}`);
const many = (name: string) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1]] : []));

// Registered packs, plus private packs/local-* ones on this machine.
const packs = await allPacks();
const game = opt('game');
if (!game || !packs[game]) {
  console.error(`--game must be one of: ${Object.keys(packs).join(', ')}`);
  process.exit(2);
}
const gold = packs[game];
const key = JSON.parse(readFileSync(join(root, 'packs', game, 'key', 'answer-key.json'), 'utf8')) as AnswerKey;
const fake = flag('fake');
// --model takes an id or a short name: sonnet (the current Sonnet), opus, haiku, fable (model.ts MODEL_ALIASES).
const modelId = fake ? 'fake' : resolveModel(opt('model', 'claude-haiku-5-5')!);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const runId = `${game}-${(opt('tier') ?? modelId).replace(/[^\w.-]/g, '')}-${stamp}`;

let model: ModelClient;
let rulebook: Attachment[];
if (fake) {
  // The gold game's own files play the model: the pipeline must then pass every gate.
  const packTs = readFileSync(join(root, 'packs', game, 'pack.ts'), 'utf8');
  const tests = readFileSync(join(root, 'packs', game, 'tests', 'rules.test.ts'), 'utf8');
  const broken = packTs.replace(/players: \{ min: (\d+)/, 'players: { min: $1 + undefinedVariable');
  model = new FakeModel((req) => {
    const stage = req.job.split('.')[0];
    if (stage === 'intake') return '```json\n' + JSON.stringify({ players: gold.players, sections: gold.rules.map((r) => ({ ref: r.ref, topic: r.id })), examples: [] }) + '\n```';
    // Components list / glossary: one entry per sheet type; the binding plan: every rule and item as own code.
    const types = [...new Set(gold.components.map((c) => c.type))];
    if (req.job.startsWith('components.glossary')) return '```glossary\n' + JSON.stringify(types.map((t) => ({ id: t, kind: 'component', names: [t], concept: 'dry run', mechanism: 'dry run', types: [t], rows: [] }))) + '\n```';
    if (req.job.startsWith('encode.plan')) return '```bindings\n' + JSON.stringify((/Rules and items: (.*)$/m.exec(req.prompt)?.[1] ?? '').split(', ').filter(Boolean).map((ref) => ({ ref, component: types[0], mechanism: 'dry run', row: 'own', lookedFor: 'dry run' }))) + '\n```';
    if (req.job.includes('.terms.')) return '```glossary\n[{"id": "dry-run-term", "kind": "term", "names": ["dry-run-term"], "concept": "dry run", "mechanism": "dry run", "rows": []}]\n```';
    if (stage === 'components') return '```json\n' + JSON.stringify(componentSheet(gold)) + '\n```';
    if (req.job.startsWith('spec.settle')) return '```json\n' + JSON.stringify(key.rulings.map((r) => ({ id: r.ambiguity, chosen: r.reading, confidence: 'high', sources: ['https://example.org/dry-run'], reason: 'dry run' }))) + '\n```';
    if (req.job.startsWith('spec.brief')) return '```markdown\nDry run: no brief.\n```';
    if (req.job.startsWith('spec.items')) return dryRunItems(req.prompt);
    if (stage === 'spec') return '```markdown\n' + gold.rules.map((r) => `${r.id} (${r.ref}): see rulebook`).join('\n') + '\n```\n```json\n' + JSON.stringify(key.ambiguities.map((a) => ({ ...a, ref: '', chosen: a.readings[0].id, reason: 'dry run' }))) + '\n```\nUNKNOWN TERM: dry-run-term (dry run)';
    if (stage === 'scenarios') return '```ts rules.test.ts\n' + tests + '```';
    if (stage === 'encode') return '```ts pack.ts\n' + (flag('fault') ? broken : packTs) + '```';
    if (stage === 'referee') return 'Fixed the typo.\n```ts pack.ts\n' + packTs + '```';
    return '';
  });
  rulebook = [{ kind: 'text', name: 'dry-run.txt', data: 'Dry run: no rulebook.' }];
} else {
  const files = many('rulebook');
  // Traditional games carry their own rules text in the repo.
  if (!files.length && (game === 'gin-rummy' || game === 'chess')) files.push(join(root, `docs/games/${game}.md`));
  if (!files.length) {
    console.error('--rulebook <file> is required for a real run (pdf or text; it is sent to the model, never copied into the repo)');
    process.exit(2);
  }
  // --faq / --errata / --cards / --house (repeatable): further sources, labelled for the model. FAQ, errata (official or fan) and house rules override the rulebook.
  const load = (f: string, role: SourceRole): Attachment => (f.toLowerCase().endsWith('.pdf') ? { kind: 'pdf', name: basename(f), data: readFileSync(f).toString('base64'), pages: pdfPages(readFileSync(f)), role } : { kind: 'text', name: basename(f), data: readFileSync(f, 'utf8'), role });
  rulebook = [...files.map((f) => load(f, 'rulebook')), ...many('cards').map((f) => load(f, 'cards')), ...many('faq').map((f) => load(f, 'faq')), ...many('errata').map((f) => load(f, 'errata')), ...many('house').map((f) => load(f, 'house'))];
  model = new AnthropicModel(modelId);
}

// --replay <run dir> [--replay-stop <job>]: resume from an earlier run. Its saved replies answer each job (free)
// until --replay-stop (for example referee.repair.2, to redo that repair) or the first job it never reached.
if (opt('replay')) model = new ReplayModel(model, join(resolve(root, opt('replay')!), 'replies'), opt('replay-stop'), (m) => console.log(m));
const ledger = new Ledger(resolve(root, opt('ledger', 'runs/ledger.jsonl')!), Number(opt('cap', '100')));
const hc = opt('helper-check');
const helperJudge: HelperJudge | undefined = !hc ? undefined : hc === 'fake' ? new FakeJudge() : hc === 'fake-yes' ? new FakeJudge(() => ({ answer: 'yes', helper: 'cards.move', how: 'dry run of the send-back path' })) : hc === 'jev' || hc.startsWith('typesafe/') ? new JevJudge(hc === 'jev' ? undefined : hc, { ledger, run: runId }) : new ClientJudge(new AnthropicModel(hc), ledger, runId);
// --card-check jev|fake|<claude model id>: check cards against their text on the sheet (the plan before encoding, and what each card does in playouts once the pack passes). Off by default; paid calls go in the ledger.
const cc = opt('card-check');
const cardJudge: CardJudge | undefined = !cc ? undefined : cc === 'fake' ? new FakeCardJudge() : cc === 'jev' || cc.startsWith('typesafe/') ? new JevCardJudge(cc === 'jev' ? undefined : cc, { ledger, run: runId }) : new ClientCardJudge(new AnthropicModel(cc), ledger, runId);
const itemJudge: ItemJudge | undefined = !cc ? undefined : cc === 'fake' ? new FakeItemJudge() : cc === 'jev' || cc.startsWith('typesafe/') ? new JevItemJudge(cc === 'jev' ? undefined : cc, { ledger, run: runId }) : new ClientItemJudge(new AnthropicModel(cc), ledger, runId);
// --line-checks quote,tests,playout,places (places is free and static: flowcheck.ts): line-to-code checks once the pack passes (linecheck.ts), judged by --card-check's
// judge (Jev by default); --line-model writes the quotes and item tests (default claude-haiku-5-5); --line-agree N:
// items must be doubted by N checks to go into repair (default 1). Off by default; paid calls go in the ledger.
const lcs = opt('line-checks');
const lineChecks = !lcs ? undefined : {
  checks: lcs.split(',').map((x) => x.trim()) as ('quote' | 'tests' | 'playout' | 'places')[],
  model: fake ? model : (new AnthropicModel(opt('line-model', 'claude-haiku-5-5')!) as ModelClient),
  judge: cardJudge ?? (fake ? new FakeCardJudge() : new JevCardJudge(undefined, { ledger, run: runId })),
  minAgree: Number(opt('line-agree', '1')),
  // --line-test-model: the writer of the item tests, if not --line-model (measured: Sonnet's tests caught nearly twice Haiku's).
  testModel: fake || !opt('line-test-model') ? undefined : (new AnthropicModel(opt('line-test-model')!) as ModelClient),
  // --line-repair test,quote,playout: which checks' doubts go to repair (default all); the others are reported only.
  repairOn: opt('line-repair') ? (opt('line-repair')!.split(',').map((x) => x.trim()) as ('quote' | 'test' | 'playout' | 'places')[]) : undefined,
};
// --hide-module <name> (repeatable) leaves a Kit module out of the context pack, for runs without the mechanism library.
// --hide-pack <name> (repeatable) leaves another worked example pack out too, to measure a helper on its own.
const context = buildContextPack(root, [game, ...many('hide-pack')], many('hide-module'));
console.log(`run ${runId}: ${modelId}, context ${context.id} (${context.files.length} files, ${context.text.length} chars), spent so far $${ledger.spent().toFixed(4)} of $${ledger.capUsd}`);
for (const a of rulebook) console.log(`${a.role ?? 'rulebook'} ${a.name}${a.kind === 'pdf' ? `: ${a.pages} pages` : ''}`);
const run = await runPipeline({
  root,
  runId,
  model,
  ledger,
  context,
  // After the systems brief, only the helper files it names (--context all: every helper file, as before).
  narrowContext: opt('context') === 'all' ? undefined : (brief: string) => narrowContextPack(root, [game, ...many('hide-pack')], many('hide-module'), brief),
  // A builder that asks for more helpers (NEED HELPERS: ids) gets those rows' files added.
  widenContext: opt('context') === 'all' ? undefined : (rows: string[]) => contextForRows(root, [game, ...many('hide-pack')], many('hide-module'), rows),
  rulebook,
  tier: opt('tier') ?? modelId,
  gold: { name: game, pack: gold, key },
  repairRounds: Number(opt('rounds', '4')),
  refereeGames: Number(opt('games', '200')),
  effort: opt('effort') as never,
  // Ambiguities are settled by a general web search unless --no-settle (at most --searches, default 10, per run).
  settle: flag('no-settle') ? undefined : { maxSearches: Number(opt('searches', '10')), blockedDomains: [] },
  // --unaided: rulebook alone (calibration still scores the sheet and ambiguities, but the run keeps the model's own).
  unaided: flag('unaided'),
  helperJudge,
  cardJudge,
  itemJudge,
  lineChecks,
  log: (l) => console.log(`  ${l}`),
});
console.log(`done: ${run.stages.map((s) => `${s.name} ${s.status}`).join(', ')}; this run $${run.config.costUsd}; total $${ledger.spent().toFixed(4)} of $${ledger.capUsd}`);
console.log(`files: runs/${runId}/`);
