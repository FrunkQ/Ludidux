// Build the workbench data set from the hand-encoded packs: referee runs at a
// few player counts, findings, the answer keys' ambiguities, and fidelity
// runs (each pack against itself, plus one seeded-fault candidate so the
// views have a real break to show). Writes one JSON file for the mockups.
//
//   npx tsx packages/workbench/src/cli.ts --games 100 --out apps/web/public/workbench/data.json

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { GamePack } from '@ludidux/core';
import { simulate } from '@ludidux/referee';
import { packs } from '../../../packs/registry.js';
import { fidelity, fidelityFindings } from './fidelity.js';
import { findingsFromReport } from './findings.js';
import type { Ambiguity, AnswerKey, Run } from './formats.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const games = Number(arg('games') ?? 100);
const out = arg('out') ?? 'apps/web/public/workbench/data.json';
const root = join(dirname(new URL(import.meta.url).pathname), '../../..');

function counts(p: GamePack): number[] {
  const { min, max } = p.players;
  return [...new Set([min, Math.round((min + max) / 2), max])];
}

function ambiguities(key: string): Ambiguity[] {
  const file = join(root, 'packs', key, 'key', 'answer-key.json');
  const k = JSON.parse(readFileSync(file, 'utf8')) as AnswerKey & { ambiguities: { id: string; question: string; readings: { id: string; text: string }[] }[] };
  return k.ambiguities.map((a) => {
    const r = k.rulings.find((x) => x.ambiguity === a.id);
    return {
      id: a.id,
      rules: [],
      ref: r?.ref ?? '',
      question: a.question,
      readings: a.readings,
      decision: r ? { choice: r.reading, by: 'answer-key', reason: r.reason } : undefined,
    };
  });
}

const runs: Run[] = [];
for (const [key, pack] of Object.entries(packs)) {
  for (const seats of counts(pack)) {
    for (const bots of ['random', 'greedy'] as const) {
      const n = bots === 'greedy' ? Math.max(5, Math.round(games / 10)) : games;
      const t0 = Date.now();
      const r = simulate(pack, { seats, games: n, bots, seed: `wb-${bots}` });
      const findings = findingsFromReport(pack, r, { minZ: 2.5, minN: 30 });
      runs.push({
        id: `${key}-${seats}-${bots}`,
        kind: 'referee',
        pack: { id: r.pack, version: r.packVersion, hash: r.packHash },
        game: key,
        tier: 'hand',
        config: { seats, games: n, bots },
        stages: [{ name: 'referee', status: r.failures ? 'fail' : 'pass', gates: [{ gate: 'invariants', pass: r.failures === 0, metrics: { games: n, failures: r.failures, ms: r.ms }, findings: findings.map((f) => f.id) }], jobs: [{ id: `job-${key}-${seats}-${bots}`, stage: 'referee', role: 'referee', model: 'none', inputs: [r.packHash], outputs: [], round: 0, ms: Date.now() - t0 }] }],
        findings,
        stats: { winRateBySeat: r.stats.winRateBySeat, baseWinShare: r.stats.baseWinShare, tieRate: r.stats.tieRate, answers: r.stats.answers, turns: r.stats.turns, slotWins: r.stats.slotWins, choices: r.stats.choices, ruleFires: r.stats.ruleFires },
        ambiguities: seats === counts(pack)[0] && bots === 'random' ? ambiguities(key) : [],
      });
      console.log(`${key} ${seats} seats ${bots}: ${n} games, ${findings.length} findings, ${Math.round((Date.now() - t0) / 1000)}s`);
    }
  }
  const self = fidelity(pack, pack, { seats: pack.players.min, games: 10 });
  runs.push({
    id: `${key}-fidelity-self`,
    kind: 'fidelity',
    pack: { id: self.candidate.id, version: pack.version, hash: self.candidate.hash },
    game: key,
    tier: 'hand',
    config: { seats: self.seats, games: self.games, against: self.gold.id },
    stages: [{ name: 'referee', status: self.divergences.length ? 'fail' : 'pass', gates: [{ gate: 'fidelity', pass: self.divergences.length === 0, metrics: { agreed: self.agreed, positions: self.positions }, findings: [] }], jobs: [] }],
    findings: fidelityFindings(self),
    ambiguities: [],
  });
}

// One seeded fault, so the views have a real break to show: a card value changed in a copy of hundred-four.
{
  const gold = packs['hundred-four'];
  const { hooks, ...graph } = gold;
  const copy = JSON.parse(JSON.stringify(graph)) as GamePack;
  copy.id = 'ldx.hundred-four.seeded-fault';
  copy.components.find((x) => x.slot === 'card-55')!.props!.heads = 5;
  const cand: GamePack = { ...copy, hooks };
  const f = fidelity(gold, cand, { seats: 4, games: 10 });
  runs.push({
    id: 'hundred-four-seeded-fault',
    kind: 'fidelity',
    pack: { id: f.candidate.id, version: gold.version, hash: f.candidate.hash },
    game: 'hundred-four',
    tier: 'seeded fault (demo)',
    config: { seats: 4, games: 10, against: f.gold.id, note: 'card-55 heads changed from 7 to 5 on purpose' },
    stages: [{ name: 'referee', status: f.divergences.length ? 'fail' : 'pass', gates: [{ gate: 'fidelity', pass: f.divergences.length === 0, metrics: { agreed: f.agreed, positions: f.positions }, findings: [] }], jobs: [] }],
    findings: fidelityFindings(f),
    ambiguities: [],
  });
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), games, runs }, null, 1));
console.log(`wrote ${runs.length} runs to ${out}`);
