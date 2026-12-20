// Add finished pipeline runs (runs/*/run.json) and the spend total to the
// workbench data, without re-running the referee data.
//   npx tsx packages/workbench/src/pipeline/publish.ts [--include-dry-runs] [--include-failed]
// Runs that stopped or failed a gate are left out unless asked for, and rulebook
// file names are replaced by a placeholder (the repo is public).

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Run } from '../formats.js';
import { Ledger } from './model.js';
import { packs } from '../../../../packs/registry.js';
import { gapReport, type GapReport } from '../gaps.js';
import { auditScripts } from '../scripts.js';
import type { CheckedScript } from './helper-check.js';
import { isPrivate, privateNames, privateText as hide } from './private-text.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dataFile = join(root, 'apps/web/public/workbench/data.json');
const names = privateNames(root);
const privateText = (v: unknown) => hide(v, names);
const data = JSON.parse(readFileSync(dataFile, 'utf8')) as { runs: Run[]; spend?: unknown; gaps?: GapReport };
const dry = process.argv.includes('--include-dry-runs');
const failedToo = process.argv.includes('--include-failed');
const dir = join(root, 'runs');
const found: Run[] = [];
for (const d of existsSync(dir) ? readdirSync(dir).sort() : []) {
  const f = join(dir, d, 'run.json');
  if (!existsSync(f)) continue;
  const raw = hideFileNames(JSON.parse(readFileSync(f, 'utf8'))) as Run;
  const r = isPrivate(raw.game) ? (privateText(raw) as Run) : raw;
  if (r.config.model === 'fake' && !dry) continue;
  const finished = r.stages.length > 0 && r.stages.every((st) => st.status === 'pass' || st.status === 'skipped');
  if (!finished && !failedToo) continue;
  found.push(r);
}
// Job records keep one input total; the ledger keeps the cache split (read, written). Copy it on.
const ledgerEntries = new Ledger(join(dir, 'ledger.jsonl'), 100).entries() as { run?: string; job?: string; tokens: { cacheRead?: number; cacheWrite?: number } }[];
for (const r of found) {
  const mine = ledgerEntries.filter((e) => e.run === r.id);
  for (const s of r.stages) for (const j of s.jobs ?? []) {
    const e = mine.find((x) => x.job === j.id);
    if (!e || !j.tokens) continue;
    mine.splice(mine.indexOf(e), 1);
    Object.assign(j.tokens, { cacheRead: e.tokens.cacheRead ?? 0, cacheWrite: e.tokens.cacheWrite ?? 0 });
  }
}
const ids = new Set(found.map((r) => r.id));
// Runs kept from earlier data are stripped again too, so a tighter rule reaches them.
data.runs = [...data.runs.filter((r) => !ids.has(r.id)).map((r) => (isPrivate(r.game) ? (privateText(r) as Run) : r)), ...found];
const ledger = new Ledger(join(dir, 'ledger.jsonl'), 100);
const byModel: Record<string, number> = {};
for (const e of ledger.entries()) byModel[e.model] = (byModel[e.model] ?? 0) + e.usd;
data.spend = { usd: Number(ledger.spent().toFixed(4)), cap: 100, byModel };
// Helper gaps: our own packs' script notes as the baseline, plus every published run's script blocks.
const gapSources: { source: string; game: string; tier: string; scripts: CheckedScript[] }[] = Object.entries(packs).map(([name, pack]) => ({ source: `pack:${name}`, game: name, tier: 'hand', scripts: auditScripts(pack, { games: 5 }) }));
for (const r of found) {
  const f = join(dir, r.id, 'scripts.json');
  if (!existsSync(f)) continue;
  const s = JSON.parse(readFileSync(f, 'utf8')) as { scripts: CheckedScript[] };
  gapSources.push({ source: r.id, game: r.game ?? '?', tier: r.tier, scripts: isPrivate(r.game) ? (privateText(s.scripts) as CheckedScript[]) : s.scripts });
}
data.gaps = hideFileNames(gapReport(gapSources)) as GapReport;
writeFileSync(dataFile, JSON.stringify(data, null, 1));
console.log(`${found.length} pipeline runs added; ${data.gaps.totals.gaps} helper gaps listed; spend $${ledger.spent().toFixed(4)}`);

// Rulebook file names become a placeholder; web links are left as they are.
function hideFileNames(v: unknown): unknown {
  if (typeof v === 'string') return /^https?:\/\//i.test(v) ? v : v.replace(/[^\s"\\/:]+\.pdf\b/gi, 'rulebook.pdf').replace(/[^\s"\\/:]+\.(txt|md|csv|docx?|json)\b/gi, 'source.$1');
  if (Array.isArray(v)) return v.map(hideFileNames);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hideFileNames(x)]));
  return v;
}
