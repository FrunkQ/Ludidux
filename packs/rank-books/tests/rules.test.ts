import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

function table(a: string[], b: string[], poolTop: string[] = []) {
  return Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': a, 'hand@s2': b, pool: poolTop }, 'pool');
}

describe('go fish: asking (R2) and books (R3)', () => {
  it('asks are for other seats and ranks in hand', () => {
    const g = table(['7s', '7h', 'Kd'], ['2c', '7c']);
    expect(new Set(g.options('s1'))).toEqual(new Set(['s2:7', 's2:13']));
  });
  it('a hit hands over every card of the rank and gives another ask', () => {
    const g = table(['7s', 'Kd', '2d'], ['7c', '7h', '3c']);
    g.play('s1', 's2:7');
    expect(g.slots('hand@s1')).toEqual(expect.arrayContaining(['7s', '7c', '7h']));
    expect(g.slots('hand@s2')).toEqual(['3c']);
    // s1 asks again.
    expect(g.prompt('s1')).toBeDefined();
  });
  it('a miss draws from the pool; drawing the asked rank shows it and gives another ask', () => {
    const g = table(['7s', 'Kd'], ['3c', '4c'], ['9h', '7d']);
    g.play('s1', 's2:7');
    expect(g.slots('hand@s1')).toContain('7d');
    expect(g.prompt('s1')).toBeDefined();
    g.play('s1', 's2:13');
    expect(g.slots('hand@s1')).toContain('9h');
    expect(g.prompt('s2')).toBeDefined();
  });
  it('four of a rank are laid down as a book', () => {
    const g = table(['7s', '7h', '7d', 'Kd'], ['7c', '3c']);
    g.play('s1', 's2:7');
    expect(new Set(g.slots('books@s1'))).toEqual(new Set(['7s', '7h', '7d', '7c']));
    expect(g.counter('books', 's1')).toBe(1);
  });
});
