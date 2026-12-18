import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack, { melds } from '../pack.js';

const card = (s: string) => ({ id: s, c: { rank: 'A23456789TJQK'.indexOf(s[0]) + 1, suit: 'scdh'.indexOf(s[1]) } });

describe('rummy: melds (R2)', () => {
  it('sets of three or four, runs of three or more in suit, ace low', () => {
    const m = melds(['As', '2s', '3s', '4s', '7d', '7h', '7c', 'Qh', 'Kh'].map(card)).map((x) => x.join(' '));
    expect(m).toContain('7d 7h 7c');
    expect(m).toContain('As 2s 3s');
    expect(m).toContain('As 2s 3s 4s');
    expect(m).toContain('2s 3s 4s');
    expect(m.some((x) => x.includes('Kh'))).toBe(false);
  });
});

function table(a: string[], b: string[], discard: string[], stockTop: string[]) {
  return Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': a, 'hand@s2': b, discard, stock: stockTop }, 'stock');
}

describe('rummy: a turn (R3) and going out (R6)', () => {
  it('draw, meld, lay off, then discard; the card taken from the pile cannot go straight back', () => {
    const g = table(['7d', '7h', '9c', '2s'], ['Kd', 'Qd', '3c'], ['7c'], ['5h']);
    g.play('s1', 'discard');
    expect(g.slots('hand@s1')).toContain('7c');
    const opts = g.options('s1') as unknown[];
    const meld = opts.find((o) => Array.isArray(o) && o.length === 3);
    expect(meld).toBeDefined();
    g.play('s1', meld as never);
    expect(g.slots('meld1')).toHaveLength(3);
    g.play('s1', 'discard');
    expect(g.options('s1')).not.toContain('7c');
  });
  it('going out wins the value of the other hands', () => {
    const g = table(['4s', '5s', '6s'], ['Kd', 'Qd', '3c'], ['9h'], ['Ah']);
    g.play('s1', 'stock');
    const run = (g.options('s1') as unknown[]).find((o) => Array.isArray(o) && o.length === 3);
    g.play('s1', run as never);
    g.play('s1', 'discard');
    g.play('s1', 'Ah');
    expect(g.state.result?.winners).toEqual(['s1']);
    expect(g.counter('points', 's1')).toBe(23);
  });
});
