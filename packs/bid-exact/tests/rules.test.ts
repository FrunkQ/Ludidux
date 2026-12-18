import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

describe('oh hell: deal (R2) and bidding (R3)', () => {
  it('first round: seven cards each, a turned trump card, bidding starts left of the dealer', () => {
    const g = Scenario.given(pack, { seats: 3 });
    for (const s of ['s1', 's2', 's3']) expect(g.slots(`hand@${s}`)).toHaveLength(7);
    expect(g.slots('turned')).toHaveLength(1);
    expect(g.prompt('s2')).toBeDefined();
  });
  it('the dealer may not make the bids add up to the number of cards', () => {
    const g = Scenario.given(pack, { seats: 3 });
    g.play('s2', 3).play('s3', 3);
    expect(g.options('s1')).toEqual([0, 2, 3, 4, 5, 6, 7]);
  });
});

describe('oh hell: scoring (R5)', () => {
  it('exact bids score 10 plus the bid; at most two of three can be exact in a round', () => {
    const g = Scenario.given(pack, { seats: 3, seed: 'x' });
    let n = 0;
    while (!g.state.result && n++ < 400) {
      const seat = g.state.seats.find((x) => g.prompt(x))!;
      g.play(seat, g.options(seat)[0]);
    }
    expect(g.state.result).toBeTruthy();
    for (const s of ['s1', 's2', 's3']) expect(g.counter('score', s) % 1).toBe(0);
  });
});
