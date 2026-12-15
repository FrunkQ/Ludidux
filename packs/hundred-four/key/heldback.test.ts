// Held-back scenarios: written from the rulebook and the answer key, never
// shown to a builder model. They run at the end of a pipeline run only.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

const c = (n: number) => `card-${n}`;
function table(s1: number[], s2: number[], rowStarts: number[][]) {
  return Scenario.given(pack, { seats: 2 }).arrange({
    'hand@s1': s1.map(c), 'hand@s2': s2.map(c),
    row1: rowStarts[0].map(c), row2: rowStarts[1].map(c), row3: rowStarts[2].map(c), row4: rowStarts[3].map(c),
  });
}

describe('held back: hundred-four', () => {
  it('A1/A2: a low card asks its own player for a row only after both cards are revealed and placed in order', () => {
    const g = table([3, 50], [4, 51], [[10], [20], [30], [40]]);
    g.play('s1', c(3)).play('s2', c(4));
    // 3 goes first (lowest), so s1 is asked; s2 waits.
    expect(g.prompt('s1')?.label).toBe('take-row');
    expect(g.prompt('s2')).toBeUndefined();
    g.play('s1', 'row1');
    // Then 4 is lower than every row end except row1 (now 3): it goes on row1.
    expect(g.slots('row1')).toEqual([c(3), c(4)]);
  });
  it('card values: 55 is worth 7, multiples of 11 are 5, of 10 are 3, of 5 are 2', () => {
    const g = Scenario.given(pack, { seats: 2 });
    const heads = (n: number) => Object.values(g.state.components).find((x) => x.slot === c(n))!.props.heads;
    expect([55, 22, 30, 15, 7].map(heads)).toEqual([7, 5, 3, 2, 1]);
  });
});
