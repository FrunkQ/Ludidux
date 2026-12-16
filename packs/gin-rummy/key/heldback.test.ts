// Held-back scenarios: written from the rules text and the answer key, never
// shown to a builder model. They run at the end of a pipeline run only.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

const table = (a: string[], b: string[], up: string, stockTop: string[] = []) =>
  Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': a, 'hand@s2': b, upcard: [up], stock: stockTop }, 'stock');

describe('held back: gin rummy', () => {
  it('gin scores the difference plus 25, and nothing may be laid off on it', () => {
    const a = ['As', '2s', '3s', '7c', '7d', '7h', 'Tc', 'Jc', 'Qc', 'Kc'];
    const b = ['4s', 'Kd', 'Kh', '9s', '8h', '6d', '5c', '3h', '2d', 'Jh'];
    const g = table(a, b, '9d', ['Ks']).play('s1', 'pass').play('s2', 'pass').play('s1', 'stock');
    g.play('s1', 'knock').play('s1', 'Ks');
    g.play('s1', ['As', '2s', '3s']).play('s1', ['7c', '7d', '7h']).play('s1', ['Tc', 'Jc', 'Qc', 'Kc']).play('s1', 'pass');
    // 4s would extend As-3s, but this is gin.
    expect(g.options('s2')).toEqual(['pass']);
    g.play('s2', 'pass');
    const dead = 4 + 10 + 10 + 9 + 8 + 6 + 5 + 3 + 2 + 10;
    expect(g.counter('points', 's1')).toBe(dead + 25);
  });
  it('a laid-off card extends the run for the next layoff', () => {
    const a = ['As', '2s', '3s', '7c', '7d', '7h', 'Tc', 'Jc', 'Qc', '2d'];
    const b = ['4s', '5s', 'Kd', 'Kh', '9s', '8h', '6d', '5c', '3h', 'Jh'];
    const g = table(a, b, '9d', ['Ks']).play('s1', 'pass').play('s2', 'pass').play('s1', 'stock');
    g.play('s1', 'knock').play('s1', 'Ks');
    g.play('s1', ['As', '2s', '3s']).play('s1', ['7c', '7d', '7h']).play('s1', ['Tc', 'Jc', 'Qc']).play('s1', 'pass');
    g.play('s2', '4s');
    expect(g.options('s2')).toContain('5s');
  });
});
