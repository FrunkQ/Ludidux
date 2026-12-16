// Add finished pipeline runs (runs/*/run.json) and the spend total to the
// workbench data, without re-running the referee data.
//   npx tsx packages/workbench/src/pipeline/publish.ts [--include-dry-runs]

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Run } from '../formats.js';
import { Ledger } from './model.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dataFile = join(root, 'apps/web/public/workbench/data.json');
const data = JSON.parse(readFileSync(dataFile, 'utf8')) as { runs: Run[]; spend?: unknown };
const dry = process.argv.includes('--include-dry-runs');
const dir = join(root, 'runs');
const found: Run[] = [];
for (const d of existsSync(dir) ? readdirSync(dir).sort() : []) {
  const f = join(dir, d, 'run.json');
  if (!existsSync(f)) continue;
  const r = JSON.parse(readFileSync(f, 'utf8')) as Run;
  if (r.config.model === 'fake' && !dry) continue;
  found.push(r);
}
const ids = new Set(found.map((r) => r.id));
data.runs = [...data.runs.filter((r) => !ids.has(r.id)), ...found];
const ledger = new Ledger(join(dir, 'ledger.jsonl'), 25);
const byModel: Record<string, number> = {};
for (const e of ledger.entries()) byModel[e.model] = (byModel[e.model] ?? 0) + e.usd;
data.spend = { usd: Number(ledger.spent().toFixed(4)), cap: 25, byModel };
writeFileSync(dataFile, JSON.stringify(data, null, 1));
console.log(`${found.length} pipeline runs added; spend $${ledger.spent().toFixed(4)}`);
