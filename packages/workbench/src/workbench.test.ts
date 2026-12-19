import { describe, expect, it } from 'vitest';
import { simulate } from '@ludidux/referee';
import type { GamePack } from '@ludidux/core';
import eightRanks from '../../../packs/eight-ranks/pack.js';
import hundredFour from '../../../packs/hundred-four/pack.js';
import { fidelity, fidelityFindings, findingsFromReport, zScore } from './index.js';

/** A copy of a pack with a JSON-level change. */
function mutate(pack: GamePack, change: (g: GamePack) => void): GamePack {
  const { hooks, ...graph } = pack;
  const copy = JSON.parse(JSON.stringify(graph)) as GamePack;
  change(copy);
  return { ...copy, id: `${pack.id}.mutant`, hooks };
}

describe('fidelity', () => {
  it('a pack agrees with itself on every position', () => {
    const r = fidelity(eightRanks, eightRanks, { seats: 3, games: 20 });
    expect(r.divergences).toEqual([]);
    expect(r.agreed).toBe(20);
    expect(r.positions).toBeGreaterThan(200);
  });
  it('agrees with a copy whose zones and counters have other names, given the name map', () => {
    const renamed = mutate(eightRanks, (g) => {
      const json = JSON.stringify(g).replaceAll('"discard"', '"spent"').replaceAll('"tokens"', '"favour"');
      Object.assign(g, JSON.parse(json));
    });
    const r = fidelity(eightRanks, renamed, { seats: 2, games: 10, names: { spent: 'discard', favour: 'tokens' } });
    expect(r.divergences).toEqual([]);
  });
  it('finds a wrong card value, where it first shows', () => {
    const wrong = mutate(hundredFour, (g) => {
      const c = g.components.find((x) => x.slot === 'card-55')!;
      c.props!.heads = 5;
    });
    const r = fidelity(hundredFour, wrong, { seats: 4, games: 6 });
    expect(r.divergences.length).toBeGreaterThan(0);
    expect(r.divergences[0].what).toMatch(/^counters\.penalty@s\d$/);
    const f = fidelityFindings(r);
    expect(f[0].band).toBe('break');
  });
  it('meaning mode: still agrees with itself, and still finds a wrong card value', () => {
    expect(fidelity(eightRanks, eightRanks, { seats: 3, games: 10, meaning: true }).agreed).toBe(10);
    const wrong = mutate(hundredFour, (g) => {
      g.components.find((x) => x.slot === 'card-55')!.props!.heads = 5;
    });
    const r = fidelity(hundredFour, wrong, { seats: 4, games: 6, meaning: true });
    expect(r.divergences.length).toBeGreaterThan(0);
    expect(r.divergences[0].what).toMatch(/^counters\.penalty@s\d$/);
  });
  it('finds a wrong card count at setup', () => {
    const wrong = mutate(eightRanks, (g) => {
      g.components.find((x) => x.slot === 'rank-1')!.count = 4;
      g.components.find((x) => x.slot === 'rank-2')!.count = 3;
    });
    const r = fidelity(eightRanks, wrong, { seats: 2, games: 3 });
    expect(r.divergences.every((d) => d.at === 0)).toBe(true);
  });
});

describe('findings from referee reports', () => {
  it('reports no breaks and neutral, evidence-ranked observations for a healthy pack', () => {
    const r = simulate(eightRanks, { seats: 2, games: 300, seed: 'wb' });
    const f = findingsFromReport(eightRanks, r, { minZ: 2, minN: 30 });
    expect(f.filter((x) => x.band === 'break')).toEqual([]);
    for (const x of f) {
      expect(x.strength.n).toBeGreaterThan(0);
      expect(x.title).not.toMatch(/broken|overpowered|bad/i);
    }
    const zs = f.map((x) => Math.abs(x.strength.z ?? 0));
    expect([...zs].sort((a, b) => b - a)).toEqual(zs);
  });
  it('turns a failed invariant into a break with a replay', () => {
    const r = simulate(eightRanks, { seats: 2, games: 2, seed: 'wb', maxAnswers: 3 });
    const f = findingsFromReport(eightRanks, r);
    const b = f.find((x) => x.band === 'break')!;
    expect(b.kind).toBe('invariant.termination');
    expect(b.evidence[0].kind).toBe('replay');
  });
  it('z scores', () => {
    expect(zScore(0.5, 0.5, 100)).toBe(0);
    expect(zScore(0.6, 0.5, 100)).toBe(2);
  });
});
