import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

/** s1 holds `a`, s2 holds `b`, the upcard is `up`; the stock top is the last of `stockTop`. */
function table(a: string[], b: string[], up: string, stockTop: string[] = []) {
  return Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': a, 'hand@s2': b, upcard: [up], stock: stockTop }, 'stock');
}
const A = ['As', '2s', '3s', '7c', '7d', '7h', 'Tc', 'Jc', 'Qc', '4d'];
const B = ['Kd', 'Kh', '9s', '8h', '6d', '5c', '3h', '2d', 'Jh', 'Qs'];

describe('gin rummy: first upcard and turns (R3-R5)', () => {
  it('first player may take or pass; if both pass, the first player must draw from the stock', () => {
    const g = table(A, B, '5h', ['8s']);
    expect(g.options('s1')).toEqual(['take', 'pass']);
    g.play('s1', 'pass');
    expect(g.options('s2')).toEqual(['take', 'pass']);
    g.play('s2', 'pass');
    expect(g.options('s1')).toEqual(['stock']);
    g.play('s1', 'stock');
    expect(g.slots('discard')).toEqual(['5h']);
    expect(g.slots('hand@s1')).toContain('8s');
  });
  it('the card just taken may be discarded; drawing from the stock sends the upcard out of play', () => {
    const g = table(A, B, '5h', ['8s']).play('s1', 'take').play('s1', '5h');
    expect(g.slots('upcard')).toEqual(['5h']);
    g.play('s2', 'stock');
    expect(g.slots('discard')).toEqual(['5h']);
    expect(g.slots('upcard')).toEqual([]);
  });
});

describe('gin rummy: knocking, layoffs and scoring (R6, R7, R10)', () => {
  it('knock with 4 deadwood, the other player lays off, and the knocker scores the difference', () => {
    // s1: runs As-3s, set of 7s, run Tc-Qc, 4d (4) + drawn 5h; s2 lays off 4s? no: 4s not held. s2 can lay off Kc? no.
    const g = table(A, B, '9d', ['5h']).play('s1', 'pass').play('s2', 'pass').play('s1', 'stock');
    expect(g.options('s1')).toContain('knock');
    g.play('s1', 'knock').play('s1', '5h');
    g.play('s1', ['As', '2s', '3s']).play('s1', ['7c', '7d', '7h']).play('s1', ['Tc', 'Jc', 'Qc']).play('s1', 'pass');
    // s2 may lay off nothing useful except Jh? no; Kd/Kh no. Pass, then no melds.
    expect(g.options('s2')).toEqual(['pass']);
    g.play('s2', 'pass').play('s2', 'pass');
    const s2Dead = 10 + 10 + 9 + 8 + 6 + 5 + 3 + 2 + 10 + 10;
    expect(g.counter('points', 's1')).toBe(s2Dead - 4);
    expect(g.counter('points', 's2')).toBe(-(s2Dead - 4));
  });
  it('layoffs come first, then the other player\'s own melds; what is left is deadwood', () => {
    const lowB = ['4s', '5s', '6s', '8c', '8d', '8h', 'Ac', '2c', '3d', 'Kd'];
    const g = table(A, lowB, '9d', ['5h']).play('s1', 'pass').play('s2', 'pass').play('s1', 'stock');
    g.play('s1', 'knock').play('s1', '5h').play('s1', ['As', '2s', '3s']).play('s1', ['7c', '7d', '7h']).play('s1', ['Tc', 'Jc', 'Qc']).play('s1', 'pass');
    // s2 lays off 4s on As-3s, then melds 5s? (no: 5s6s alone), lays 8s; deadwood 5s+6s+Ac+2c+3d+Kd = 5+6+1+2+3+10 = 27 -> knocker wins 23
    g.play('s2', '4s').play('s2', 'pass');
    g.play('s2', ['8c', '8d', '8h']).play('s2', 'pass');
    // after laying 4s, 5s and 6s extend the run too, but they were laid in this order only if chosen; here s2 passed.
    expect(g.counter('points', 's1')).toBe(27 - 4);
  });
  it('an equal or lower deadwood is an undercut: the other player scores the difference plus 25', () => {
    const lowB = ['8c', '8d', '8h', '9s', '9d', '9h', 'Kc', 'Kd', 'Kh', 'Ac'];
    const g = table(A, lowB, '5d', ['5h']).play('s1', 'pass').play('s2', 'pass').play('s1', 'stock');
    g.play('s1', 'knock').play('s1', '5h').play('s1', ['As', '2s', '3s']).play('s1', ['7c', '7d', '7h']).play('s1', ['Tc', 'Jc', 'Qc']).play('s1', 'pass');
    g.play('s2', 'pass').play('s2', ['8c', '8d', '8h']).play('s2', ['9s', '9d', '9h']).play('s2', ['Kc', 'Kd', 'Kh']).play('s2', 'pass');
    expect(g.counter('points', 's2')).toBe(4 - 1 + 25);
    expect(g.counter('points', 's1')).toBe(-28);
    expect(g.state.result?.winners).toEqual(['s2']);
  });
});
