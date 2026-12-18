import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

describe('patience: moves (R2, R3, R5)', () => {
  it('lays out seven columns with one face-up card each and 24 in the stock', () => {
    const g = Scenario.given(pack, { seats: 1 });
    for (let n = 1; n <= 7; n++) {
      expect(g.slots(`up${n}`)).toHaveLength(1);
      expect(g.slots(`down${n}`)).toHaveLength(n - 1);
    }
    expect(g.slots('stock')).toHaveLength(24);
    expect(g.visibleSlots('s1', 'down7')?.every((x) => x === null)).toBe(true);
  });
  it('red on black one lower; an ace goes home; a face-down card turns up when its column empties', () => {
    const g = Scenario.given(pack, { seats: 1 }).arrange({ up1: ['Ah'], up2: ['8s'], up3: ['7d'], up4: ['Kc'], up5: ['2c'], up6: ['3d'], up7: ['9h'], down2: ['5c'], waste: ['Qd'] }, 'stock');
    const opts = g.options('s1') as string[];
    expect(opts).toContain('1>f');
    expect(opts).toContain('3.0>2');
    expect(opts).toContain('w>4');
    expect(opts).not.toContain('7.0>2');
    g.play('s1', '3.0>2');
    expect(g.slots('up2')).toEqual(['8s', '7d']);
    // Column 3 had nothing face down: it stays empty and only a king may go there.
    g.play('s1', '2.0>7');
    expect(g.slots('up2')).toEqual(['5c']);
    expect(g.slots('up7')).toEqual(['9h', '8s', '7d']);
  });
  it('redeal turns the waste back into the stock in the same order, at most twice', () => {
    const g = Scenario.given(pack, { seats: 1 }).arrange({ stock: [], waste: ['2s', '3s', '4s'] }, 'down7');
    g.play('s1', 'redeal');
    expect(g.slots('stock')).toEqual(['4s', '3s', '2s']);
    g.play('s1', 'draw');
    expect(g.slots('waste')).toEqual(['2s']);
  });
});
