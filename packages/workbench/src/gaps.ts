// Gap reports: what builders could not do with the Kit, collected across runs
// and counted per helper, so a gap that shows up in five games stands out.
//
// An entry is a script block that handles components and that no existing
// helper could replace (the double check said no or "I don't know", or was not
// run), plus any note whose closest helper is "unknown". Game logic is
// counted, never listed. Sources: model runs (runs/<id>/scripts.json) and, with
// --packs, our own hand-built packs (their notes are the baseline).
//
//   npx tsx packages/workbench/src/gaps.ts [--packs] [--runs runs] [--json out.json] [--judge jev|fake|<claude id>]
// --judge runs the double check on our own packs' component-handling blocks (with --packs; Jev needs
// OPENROUTER_API_KEY, its cost goes in runs/ledger.jsonl).

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScriptNote } from '@ludidux/core';
import { HELPER_MENU } from '@ludidux/kit';
import type { CheckedScript } from './pipeline/helper-check.js';

export interface GapEntry {
  /** Where it came from: a run id, or pack:<name> for our own packs. */
  source: string;
  game: string;
  tier: string;
  block: string;
  note?: ScriptNote;
  /** The checker's kind and what it saw. */
  kind: ScriptNote['kind'];
  signals: string[];
  /** The double check's answer, if it ran. */
  check?: { answer: string; helper?: string; model: string };
  code?: string;
}

export interface GapGroup {
  /** The closest helper named in the notes (a menu row id), or none / unknown / no note. */
  helper: string;
  /** Its entry point and name on the menu, and whether it is built. */
  menu?: { group: string; name: string; built: boolean };
  count: number;
  games: string[];
  entries: GapEntry[];
}

export interface GapReport {
  generated: string;
  /** Script blocks looked at, by checked kind. */
  totals: { scripts: number; gameLogic: number; componentHandling: number; gaps: number; sentBack: number };
  groups: GapGroup[];
}

/**
 * Is this checked block a gap? Component handling that no helper replaces, or an honest "I don't
 * know which helper fits" (it shows where the menu is unclear). Game logic is counted, not listed.
 */
export function isGap(c: Pick<CheckedScript, 'kind' | 'note' | 'verdict'>): boolean {
  if (c.verdict?.answer === 'yes') return false;
  return c.kind === 'component handling' || c.note?.closest === 'unknown';
}

/** Group gap entries by the helper they name, most common first. */
export function gapReport(checked: { source: string; game: string; tier: string; scripts: CheckedScript[] }[]): GapReport {
  const rows = new Map(HELPER_MENU.flatMap((g) => g.rows.map((r) => [r.id, { group: g.name, name: r.name, built: r.built !== false }] as const)));
  const groups = new Map<string, GapGroup>();
  const totals = { scripts: 0, gameLogic: 0, componentHandling: 0, gaps: 0, sentBack: 0 };
  for (const src of checked) {
    for (const c of src.scripts) {
      totals.scripts++;
      if (c.kind === 'game logic') totals.gameLogic++;
      else totals.componentHandling++;
      if (c.verdict?.answer === 'yes') totals.sentBack++;
      if (!isGap(c)) continue;
      totals.gaps++;
      const helper = c.note?.closest ?? 'no note';
      const g: GapGroup = groups.get(helper) ?? { helper, menu: rows.get(helper), count: 0, games: [], entries: [] };
      g.count++;
      if (!g.games.includes(src.game)) g.games.push(src.game);
      g.entries.push({ source: src.source, game: src.game, tier: src.tier, block: c.name, note: c.note, kind: c.kind, signals: c.why, check: c.verdict ? { answer: c.verdict.answer, helper: c.verdict.helper, model: c.verdict.model } : undefined, code: src.source.startsWith('pack:') ? undefined : c.code });
      groups.set(helper, g);
    }
  }
  return { generated: new Date().toISOString(), totals, groups: [...groups.values()].sort((a, b) => b.games.length - a.games.length || b.count - a.count || a.helper.localeCompare(b.helper)) };
}

/** The report as plain text. */
export function gapText(r: GapReport): string {
  const t = r.totals;
  const out = [`Helper gaps: ${t.gaps} gaps from ${t.scripts} script blocks (${t.gameLogic} game logic, ${t.componentHandling} component handling, ${t.sentBack} sent back to use a helper).`, ''];
  for (const g of r.groups) {
    const label = g.menu ? `${g.helper} (${g.menu.group}: ${g.menu.name}${g.menu.built ? '' : ', not built'})` : g.helper;
    out.push(`${label}: ${g.count} in ${g.games.length} game${g.games.length === 1 ? '' : 's'} (${g.games.join(', ')})`);
    for (const e of g.entries) out.push(`  - ${e.game} ${e.block} [${e.tier}]: ${e.note ? `${e.note.does}. Why not: ${e.note.whyNot}` : 'no note'}${e.check ? ` (double check: ${e.check.answer}${e.check.helper ? ` ${e.check.helper}` : ''})` : ''}`);
  }
  return out.join('\n');
}

// ------------------------------------------------------------------ CLI

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const argv = process.argv.slice(2);
  const opt = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const sources: { source: string; game: string; tier: string; scripts: CheckedScript[] }[] = [];
  if (argv.includes('--packs')) {
    const { packs } = await import('../../../packs/registry.js');
    const { auditScripts } = await import('./scripts.js');
    const j = opt('judge');
    let judge: import('./pipeline/helper-check.js').HelperJudge | undefined;
    if (j) {
      const hc = await import('./pipeline/helper-check.js');
      const m = await import('./pipeline/model.js');
      const ledger = new m.Ledger(join(root, 'runs', 'ledger.jsonl'), Number(opt('cap', '100')));
      judge = j === 'fake' ? new hc.FakeJudge() : j === 'jev' || j.startsWith('typesafe/') ? new hc.JevJudge(j === 'jev' ? undefined : j, { ledger, run: 'helper-check-packs' }) : new hc.ClientJudge(new m.AnthropicModel(j), ledger, 'helper-check-packs');
    }
    for (const [name, pack] of Object.entries(packs)) {
      const audited = auditScripts(pack, { games: 5 });
      const scripts = judge ? await (await import('./pipeline/helper-check.js')).doubleCheck(audited, judge) : audited;
      sources.push({ source: `pack:${name}`, game: name, tier: 'hand', scripts });
      if (judge) for (const c of scripts as CheckedScript[]) if (c.verdict) console.log(`${name} ${c.name}: ${c.verdict.how?.startsWith('judge failed') ? `JUDGE FAILED (${c.verdict.how})` : c.verdict.answer}${c.verdict.helper ? ` ${c.verdict.helper}` : ''}${c.verdict.confidence !== undefined ? ` (p ${c.verdict.confidence.toFixed(2)})` : ''}; note says closest ${c.note?.closest ?? '-'}; $${c.verdict.usd.toFixed(5)}`);
    }
  }
  const runsDir = resolve(root, opt('runs', 'runs')!);
  for (const d of existsSync(runsDir) ? readdirSync(runsDir).sort() : []) {
    const f = join(runsDir, d, 'scripts.json');
    if (!existsSync(f)) continue;
    const s = JSON.parse(readFileSync(f, 'utf8')) as { game?: string; tier?: string; scripts: CheckedScript[] };
    sources.push({ source: d, game: s.game ?? '?', tier: s.tier ?? '?', scripts: s.scripts });
  }
  const report = gapReport(sources);
  console.log(gapText(report));
  const out = opt('json');
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(resolve(out), JSON.stringify(report, null, 1));
  }
  // A judge that failed is counted as "I don't know"; say so loudly rather than let it pass as an answer.
  const failed = sources.flatMap((x) => x.scripts as CheckedScript[]).filter((c) => c.verdict?.how?.startsWith('judge failed'));
  if (failed.length) {
    console.error(`\n${failed.length} double-check calls FAILED (counted as "I don't know"). First: ${failed[0].verdict!.how}`);
    process.exitCode = 1;
  }
}
