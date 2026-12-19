import type { SimReport } from './simulate.js';

/** A short plain-text summary of a playout report. */
export function formatReport(r: SimReport): string {
  const lines: string[] = [];
  const status = r.failures === 0 ? 'PASS' : `FAIL (${r.failures} games)`;
  lines.push(`${r.pack} ${r.packVersion}  ${r.seats} seats  ${r.games} games  ${r.bots} bots  ${(r.ms / 1000).toFixed(1)}s  ${status}`);
  lines.push(`  answers per game ${r.stats.answers.mean} (${r.stats.answers.min}-${r.stats.answers.max}), turns ${r.stats.turns.mean} (${r.stats.turns.min}-${r.stats.turns.max})`);
  lines.push(`  wins by seat ${Object.entries(r.stats.winRateBySeat).map(([s, w]) => `${s} ${(w * 100).toFixed(1)}%`).join(', ')}; ties ${(r.stats.tieRate * 100).toFixed(1)}%`);
  if (r.campaign) lines.push(`  campaigns of ${r.campaign.length} games; legacy entries per game ${r.campaign.entries.mean} (${r.campaign.entries.min}-${r.campaign.entries.max})`);
  if (r.stats.rulesNeverFired.length) lines.push(`  rules never fired: ${r.stats.rulesNeverFired.join(', ')}`);
  for (const [inv, n] of Object.entries(r.byInvariant)) lines.push(`  ${inv}: ${n} violations`);
  for (const f of r.failed.slice(0, 3)) {
    lines.push(`  failed game ${f.seed} after ${f.answers} answers:`);
    for (const v of f.violations.slice(0, 3)) lines.push(`    [${v.invariant}] ${v.message}`);
  }
  return lines.join('\n');
}
