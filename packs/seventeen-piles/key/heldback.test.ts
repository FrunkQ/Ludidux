// Held-back scenarios: written from the rulebook and the answer key, never
// shown to a builder model. They run at the end of a pipeline run only.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

function s2Turn(hand: string[], deck: string[] = [], extra: Record<string, string[]> = {}) {
  const g = Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s2': hand, 'deck@s2': deck, 'discard@s2': [] }, 'box');
  g.play('s1', []);
  if (Object.keys(extra).length) g.arrange({ ...extra, 'hand@s2': hand, 'deck@s2': deck, 'discard@s2': [] }, 'box');
  return g;
}

describe('held back: seventeen-piles', () => {
  it('A4: two a-c1a1-t2bonus give +2 on the first t2, and nothing on the second', () => {
    const g = s2Turn(['a-c1a1-t2bonus', 'a-c1a1-t2bonus', 'p1', 'p1', 'p1'], ['t2', 't2']);
    g.play('s2', ['a-c1a1-t2bonus']).play('s2', ['a-c1a1-t2bonus']);
    expect(g.counter('coins', 's2')).toBe(6);
  });
  it('A2: the minus-point pile counts toward three empty piles', () => {
    const g = s2Turn(['t1', 't1', 'p1', 'p1', 'p1'], [], { 'pile-a-c3': [], 'pile-a-gain4': [], 'pile-m1': ['m1'] });
    g.play('s2', ['m1']);
    expect(g.state.result).not.toBeNull();
  });
  it('A3: tied points go to the seat with fewer turns', () => {
    // s1 has played one turn, s2 ends the game on its first turn holding the same points.
    const g = s2Turn(['t3', 't3', 't2', 'p1', 'p1'], [], { 'pile-p6': ['p6'], 'hand@s1': ['p6', 'p1', 'p1'], 'deck@s1': [], 'discard@s1': [] });
    g.play('s2', ['p6']);
    expect(g.counter('vp', 's1')).toBe(g.counter('vp', 's2'));
    expect(g.state.result!.winners).toEqual(['s1', 's2'].filter((x) => g.counter('turns', x) === Math.min(g.counter('turns', 's1'), g.counter('turns', 's2'))));
  });
});
