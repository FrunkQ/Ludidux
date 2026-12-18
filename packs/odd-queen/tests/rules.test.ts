import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

describe('old maid: deal and pairs (R1, R2)', () => {
  it('one queen is set aside, all 51 others dealt, and pairs laid down at once', () => {
    const g = Scenario.given(pack, { seats: 3 });
    expect(g.slots('box')).toEqual(['Qc']);
    const held = ['s1', 's2', 's3'].flatMap((s) => g.slots(`hand@${s}`));
    const laid = ['s1', 's2', 's3'].flatMap((s) => g.slots(`pairs@${s}`));
    expect(held.length + laid.length).toBe(51);
    for (const s of ['s1', 's2', 's3']) {
      const ranks = g.slots(`hand@${s}`).map((c) => c[0]);
      expect(new Set(ranks).size).toBe(ranks.length);
    }
  });
});

describe('old maid: turns and the end (R3, R4)', () => {
  it('take a card unseen from the next player; the last one holding cards loses', () => {
    for (const seed of ['a', 'b', 'c']) {
      const g = Scenario.given(pack, { seats: 3, seed });
      let n = 0;
      while (!g.state.result && n++ < 700) {
        const seat = g.state.seats.find((x) => g.prompt(x))!;
        const opts = g.options(seat);
        g.play(seat, opts[(n * 7) % opts.length]);
      }
      const holders = ['s1', 's2', 's3'].filter((s) => g.slots(`hand@${s}`).length);
      expect(holders).toHaveLength(1);
      expect(g.slots(`hand@${holders[0]}`).map((c) => c[0])).toEqual(['Q']);
      expect(g.state.result!.winners).not.toContain(holders[0]);
      expect(g.state.result!.winners).toHaveLength(2);
    }
  });
});
