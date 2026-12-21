import { describe, expect, it } from 'vitest';
import { clockwise, lit, adjust, definePack, eachSeat, endGame, eq, ne, seats, seq, when, let_, $, type E, type Seat } from '@ludidux/kit';
import { Runtime, newGame, run } from './index.js';

describe('interpreter bindings', () => {
  it('keeps a seat bound by eachSeat visible inside a bare if body, even when an outer eachSeat used the same name', () => {
    // Outer and inner eachSeat both bind "seat1"; the inner body is a bare if, whose frame pops before its branch runs.
    const inner = eachSeat(clockwise(), (o) => when(ne(o, $<Seat>('me')), adjust('hits', o, 1)));
    const pack = definePack({
      id: 'test.bindings',
      version: '0.0.0',
      players: { min: 3, max: 3 },
      rules: [],
      zones: [],
      components: [],
      counters: [{ name: 'hits', perSeat: true, kind: 'bookkeeping' }],
      flow: seq(eachSeat(clockwise(), (s) => seq(let_('me', s), when(eq(s, lit('s1') as unknown as E<Seat>), inner))), endGame(seats())),
    });
    const rt = new Runtime(pack);
    const s = newGame(rt, 'x', 3);
    run(rt, s);
    // Only s1's turn runs the inner loop: it hits the two other seats, never itself.
    expect(['s1', 's2', 's3'].map((x) => s.counters[`hits@${x}`] ?? 0)).toEqual([0, 1, 1]);
  });
});
