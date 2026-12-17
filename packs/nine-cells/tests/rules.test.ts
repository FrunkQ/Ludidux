import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import pack, { misere } from '../pack.js';

const playAll = (g: Scenario, cells: number[]) => {
  cells.forEach((c, i) => g.play(i % 2 === 0 ? 's1' : 's2', `c${c}`));
  return g;
};

describe('turns (R2)', () => {
  it('first seat starts and may choose any of the nine cells', () => {
    const g = Scenario.given(pack, { seats: 2 });
    expect(g.options('s1')).toHaveLength(9);
    expect(g.prompt('s2')).toBeUndefined();
  });
  it('a filled cell is no longer offered', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), [5]);
    expect(g.options('s2')).toHaveLength(8);
    expect(g.slots('c5')).toEqual(['mark-1']);
  });
});

describe('ending (R3, R4)', () => {
  it('three in a line wins in the standard form', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), [1, 4, 2, 5, 3]);
    expect(g.state.result?.winners).toEqual(['s1']);
  });
  it('a diagonal counts', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), [2, 3, 1, 5, 4, 7]);
    expect(g.state.result?.winners).toEqual(['s2']);
  });
  it('three in a line loses in the line-loses form', () => {
    const g = playAll(Scenario.given(misere, { seats: 2 }), [1, 4, 2, 5, 3]);
    expect(g.state.result?.winners).toEqual(['s2']);
  });
  it('a full grid with no line is a tie', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), [1, 2, 3, 5, 4, 6, 8, 7, 9]);
    expect(g.state.result?.winners.sort()).toEqual(['s1', 's2']);
  });
});

describe('referee', () => {
  it('plays 200 random games of each form cleanly', () => {
    for (const p of [pack, misere]) {
      const r = simulate(p, { games: 200, seats: 2, seed: 'nine' });
      expect(r.failed).toEqual([]);
    }
  });
});
