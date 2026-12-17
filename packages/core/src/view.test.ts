import { describe, expect, it } from 'vitest';
import { definePack, endGame, seats, seq } from '@ludidux/kit';
import { Runtime, newGame, view } from './index.js';

describe('seat view', () => {
  it('marks a zone whose order the rules fix, and only that one', () => {
    const pack = definePack({
      id: 'test.fixed-order',
      version: '0.0.0',
      players: { min: 2, max: 2 },
      rules: [],
      zones: [
        { name: 'hand', shape: 'row', visibility: 'owner', perSeat: true, fixedOrder: true },
        { name: 'tableau', shape: 'set', visibility: 'owner', perSeat: true },
      ],
      components: [],
      flow: seq(endGame(seats())),
    });
    const rt = new Runtime(pack);
    const v = view(rt, newGame(rt, 'x', 2), 's1');
    expect(v.zones['hand@s1'].fixedOrder).toBe(true);
    expect('fixedOrder' in v.zones['tableau@s1']).toBe(false);
  });
});
