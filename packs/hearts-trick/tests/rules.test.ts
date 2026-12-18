import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

const suit = (s: string, ranks: string) => [...ranks].map((r) => `${r}${s}`);
// s1: all clubs + Qs; s2: all diamonds; s3: spades but Qs; s4: all hearts.
const H1 = [...suit('c', 'A23456789TJQK').slice(0, 12), 'Qs'];
const H2 = [...suit('d', 'A23456789TJQ'), 'Ah'];
const H3 = [...suit('s', 'A23456789TJK'), 'Kc'];
const H4 = [...suit('h', '23456789TJQK'), 'Kd'];

function dealt(h1 = H1, h2 = H2, h3 = H3, h4 = H4) {
  return Scenario.given(pack, { seats: 4 }).arrange({ 'hand@s1': h1, 'hand@s2': h2, 'hand@s3': h3, 'hand@s4': h4 }, 'stock');
}
/** Everyone passes the given three cards left. */
function passAll(g: Scenario, picks: Record<string, string[]>) {
  for (const [s, cs] of Object.entries(picks)) for (const c of cs) g.play(s, c);
  return g;
}

describe('hearts: passing (R2) and the opening lead (R3)', () => {
  it('three cards go left; the two of clubs is led at once by its new holder', () => {
    const g = passAll(dealt(), { s1: ['2c', '3c', '4c'], s2: ['2d', '3d', '4d'], s3: ['2s', '3s', '4s'], s4: ['2h', '3h', '4h'] });
    expect(g.slots('hand@s2')).toEqual(expect.arrayContaining(['3c', '4c']));
    expect(g.slots('trick')).toEqual(['2c']);
    // s2 led it, so s3 plays next and must follow clubs with its only club.
    expect(g.options('s3')).toEqual(['Kc']);
  });
});

describe('hearts: following and the first trick (R4)', () => {
  it('on the first trick a player without the suit may not throw hearts or the queen of spades', () => {
    const g = passAll(dealt(), { s1: ['5c', '6c', '7c'], s2: ['2d', '3d', '4d'], s3: ['2s', '3s', '4s'], s4: ['2h', '3h', '4h'] });
    // s1 kept the 2c and leads it; s2 has no clubs (holds diamonds + s1's three clubs, so must follow).
    expect(new Set(g.options('s2'))).toEqual(new Set(['5c', '6c', '7c']));
    g.play('s2', '7c');
    g.play('s3', 'Kc');
    // s4 holds hearts, the king of diamonds and s3's three low spades: no clubs, and no hearts on the first trick.
    expect(new Set(g.options('s4'))).toEqual(new Set(['2s', '3s', '4s', 'Kd']));
  });
});

describe('hearts: hearts broken (R5) and scoring (R7)', () => {
  it('hearts cannot be led until broken', () => {
    const g = passAll(dealt(), { s1: ['5c', '6c', '7c'], s2: ['Ah', '2d', '3d'], s3: ['2s', '3s', '4s'], s4: ['2h', '3h', '4h'] });
    g.play('s2', '7c').play('s3', 'Kc');
    expect(new Set(g.options('s4'))).toEqual(new Set(['2s', '3s', '4s', 'Kd']));
    g.play('s4', 'Kd');
    // s3 won with the king of clubs and leads; it holds the ace of hearts but may not lead it yet.
    const opts = g.options('s3') as string[];
    expect(g.slots('hand@s3')).toContain('Ah');
    expect(opts).not.toContain('Ah');
    expect(opts.length).toBeGreaterThan(0);
  });
  it('a whole hand scores 26 points in all, or 78 when someone shoots the moon', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const g = Scenario.given(pack, { seats: 4, seed });
      let guard = 0;
      while (!g.state.result && guard++ < 200) {
        const seat = g.state.seats.find((x) => g.prompt(x));
        g.play(seat!, g.options(seat!)[0]);
      }
      const total = g.state.seats.reduce((t, x) => t + g.counter('points', x), 0);
      expect([26, 78]).toContain(total);
    }
  });
});
