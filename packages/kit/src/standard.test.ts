import { describe, expect, it } from 'vitest';
import { Runtime, newGame, ownerSeat, view, type GamePack } from '@ludidux/core';
import { definePack, endGame, lintPack, seats, seq, standard, R } from './index.js';

const pack = (components: GamePack['components']): GamePack => ({
  id: 'ldx.t', version: '0', players: { min: 2, max: 4 }, rules: [{ id: 'R1', ref: 'p1' }],
  zones: [{ name: 'deck', shape: 'row', visibility: 'public' }, { name: 'box', shape: 'set', visibility: 'public' }],
  components, flow: seq(R('R1', endGame(seats()))),
});

describe('standard parts (Designer\'s Delight Box)', () => {
  it('builds a number deck: colours, values, copies, symbols', () => {
    const d = standard.numberDeck({ colours: 4, values: [0, 9], copies: (v) => (v ? 2 : 1), symbols: { stop: 2 }, plain: { star: 4 } });
    expect(d.reduce((n, c) => n + c.count, 0)).toBe(4 * (1 + 18 + 2) + 4);
    expect(new Set(d.map((c) => c.slot)).size).toBe(d.length);
    expect(d.find((c) => c.slot === 'n3-7')!.props).toEqual({ suit: 3, value: 7 });
    expect(standard.numberDeck({ colours: 10, values: [0, 20] })).toHaveLength(210);
    expect(standard.numberDeck({ colours: ['brown'], values: [1, 1] })[0].props!.suit).toBe(10);
    expect(() => standard.numberDeck({ colours: 11 })).toThrow(/1 to 10/);
    expect(standard.numberRun(1, 104)).toHaveLength(104);
  });
  it('makes pieces for every seat that take their owner\'s colour', () => {
    const p = standard.pieces('meeple', { seats: 4, perSeat: 5 });
    expect(p.map((c) => [c.slot, c.count, c.props!.owner])).toEqual([['meeple-1', 5, 1], ['meeple-2', 5, 2], ['meeple-3', 5, 3], ['meeple-4', 5, 4]]);
    const rt = new Runtime(definePack(pack(p)));
    const c = view(rt, newGame(rt, 'x', 2), 's1').zones.box.items![5];
    if ('hidden' in c) throw new Error('hidden');
    expect(c.look).toEqual({ std: 'meeple', colour: 'owner' });
    expect(ownerSeat(c, null, ['s1', 's2'])).toBe('s2');
    expect(ownerSeat({ props: {}, marks: { by: 1 } }, 's2', ['s1', 's2'])).toBe('s1');
    expect(ownerSeat({ props: {} }, 's2', ['s1', 's2'])).toBe('s2');
  });
  it('refuses a look that is not in the box, and keeps looks out of the pack hash', () => {
    const row = { slot: 'a', type: 'a', count: 1 };
    const bad = lintPack(pack([{ ...row, look: { std: 'dragon' as never, colour: 'mauve' as never } }]));
    expect(bad.filter((i) => i.code === 'look')).toHaveLength(2);
    expect(new Runtime(pack([{ ...row, look: { std: 'cube' } }])).hash).toBe(new Runtime(pack([row])).hash);
  });
});
