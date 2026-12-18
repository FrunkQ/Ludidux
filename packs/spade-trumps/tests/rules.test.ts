import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack, { sideScore } from '../pack.js';

describe('spades: scoring (R4)', () => {
  it('made contracts score 10 a trick plus 1 per extra; failed ones lose 10 a trick', () => {
    expect(sideScore([3, 4], [4, 4])).toBe(71);
    expect(sideScore([3, 4], [2, 4])).toBe(-70);
  });
  it('nil wins or loses 100 on its own', () => {
    expect(sideScore([0, 4], [0, 5])).toBe(141);
    expect(sideScore([0, 4], [1, 4])).toBe(-100 + 40 + 1);
  });
});

describe('spades: tricks (R3)', () => {
  it('spades may not be led until broken, unless only spades are held', () => {
    const g = Scenario.given(pack, { seats: 4 });
    for (const s of ['s1', 's2', 's3', 's4']) g.play(s, 3);
    const opts = g.options('s1') as string[];
    const hand = g.slots('hand@s1');
    const nonSpades = hand.filter((c) => c[1] !== 's');
    expect(opts.length).toBe(nonSpades.length || hand.length);
  });
  it('a whole hand ends with both partners scoring the same', () => {
    const g = Scenario.given(pack, { seats: 4, seed: 'q' });
    let n = 0;
    while (!g.state.result && n++ < 80) {
      const seat = g.state.seats.find((x) => g.prompt(x))!;
      g.play(seat, g.options(seat)[0]);
    }
    expect(g.counter('score', 's1')).toBe(g.counter('score', 's3'));
    expect(g.counter('score', 's2')).toBe(g.counter('score', 's4'));
  });
});
