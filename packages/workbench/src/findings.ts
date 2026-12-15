// Turn referee reports into findings. Breaks are certain (an invariant failed,
// with a replay). Observations are neutral statements with a sample size and a
// standard score, so the workbench can rank them by strength of evidence and
// fold them away; imbalance is information, not a fault.

import { hashOf } from '@ludidux/graph';
import type { GamePack } from '@ludidux/core';
import type { SimReport } from '@ludidux/referee';
import type { Finding } from './formats.js';

const fid = (parts: unknown[]) => hashOf(parts as never).slice(0, 12);

/** Standard score of an observed share against a baseline share, for n trials. */
export function zScore(share: number, base: number, n: number): number {
  if (n === 0 || base <= 0 || base >= 1) return 0;
  return Math.round(((share - base) / Math.sqrt((base * (1 - base)) / n)) * 10) / 10;
}

export interface FindingOptions {
  /** Only report observations at least this strong (|z|). Default 3. */
  minZ?: number;
  /** Only report component observations with at least this many samples. Default 50. */
  minN?: number;
}

export function findingsFromReport(pack: GamePack, r: SimReport, opts: FindingOptions = {}): Finding[] {
  const minZ = opts.minZ ?? 3;
  const minN = opts.minN ?? 50;
  const refOf = new Map(pack.rules.map((x) => [x.id, x.ref]));
  const out: Finding[] = [];

  // Breaks: one finding per invariant, with every failing game as a replay.
  const byInv = new Map<string, typeof r.failed>();
  for (const g of r.failed) for (const v of g.violations) byInv.set(v.invariant, [...(byInv.get(v.invariant) ?? []), g]);
  for (const [inv, games] of byInv) {
    const first = games[0].violations.find((v) => v.invariant === inv)!;
    out.push({
      id: fid([r.pack, 'break', inv, first.message]),
      band: 'break',
      kind: `invariant.${inv}`,
      title: `${inv} check failed in ${r.byInvariant[inv as keyof typeof r.byInvariant] ?? games.length} of ${r.games} games at ${r.seats} seats`,
      detail: first.message,
      rules: [],
      strength: { n: games.length },
      evidence: games.slice(0, 5).map((g) => ({ kind: 'replay', pack: r.pack, packHash: r.packHash, seed: g.seed, seats: g.seats, answers: g.replay as never, at: g.answers })),
      status: 'open',
    });
  }

  // Coverage: rules the playouts never reached (a gap in the encoding, or a rare rule).
  for (const rule of r.stats.rulesNeverFired)
    out.push({
      id: fid([r.pack, 'coverage', rule, r.seats]),
      band: 'observation',
      kind: 'coverage.rule-never-fired',
      title: `Rule ${rule} never ran in ${r.games} games at ${r.seats} seats`,
      rules: [rule],
      strength: { n: r.games },
      evidence: [{ kind: 'rule', rule, ref: refOf.get(rule) }],
      status: 'open',
    });

  const played = r.games - r.failures;

  // Seat order: does sitting first (or last) change how often a seat wins?
  for (const [seat, share] of Object.entries(r.stats.winRateBySeat)) {
    const z = zScore(share, r.stats.baseWinShare, played);
    if (Math.abs(z) < minZ) continue;
    out.push({
      id: fid([r.pack, 'seat-order', seat, r.seats, r.bots]),
      band: 'observation',
      kind: 'balance.seat-order',
      title: `Seat ${seat.slice(1)} of ${r.seats} won ${pct(share)} of games (${pct(r.stats.baseWinShare)} if seat order made no difference), ${r.bots} bots`,
      rules: [],
      strength: { n: played, z },
      evidence: [{ kind: 'stat', label: `wins for seat ${seat}`, value: share, n: played, baseline: r.stats.baseWinShare }],
      status: 'open',
    });
  }

  // Components: seats that chose a component won more (or less) often than the baseline.
  for (const [slot, { n, wins }] of Object.entries(r.stats.slotWins)) {
    if (n < minN) continue;
    const share = wins / n;
    const z = zScore(share, r.stats.baseWinShare, n);
    if (Math.abs(z) < minZ) continue;
    out.push({
      id: fid([r.pack, 'component', slot, r.seats, r.bots]),
      band: 'observation',
      kind: 'component.win-association',
      title: `Seats that chose ${slot} won ${pct(share)} of the time (baseline ${pct(r.stats.baseWinShare)}), ${n} seat-games, ${r.bots} bots`,
      detail: 'An association in bot play, not a cause: strong players may pick it, or it may be strong. It may be intended.',
      rules: [],
      strength: { n, z },
      evidence: [{ kind: 'stat', label: `wins after choosing ${slot}`, value: share, n, baseline: r.stats.baseWinShare }],
      status: 'open',
    });
  }

  // Strongest evidence first within each band; bands are shown separately.
  return out.sort((a, b) => Math.abs(b.strength.z ?? Infinity) - Math.abs(a.strength.z ?? Infinity));
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
