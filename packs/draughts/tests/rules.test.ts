import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

const playAll = (g: Scenario, moves: string[]) => {
  moves.forEach((m, i) => g.play(i % 2 === 0 ? 's1' : 's2', m));
  return g;
};
const slotAt = (g: Scenario, cell: string) => {
  const x = 'abcdefgh'.indexOf(cell[0]), y = Number(cell.slice(1)) - 1;
  const id = g.state.zones['board'].items.find((c) => g.state.pos[c][0] === x && g.state.pos[c][1] === y);
  return id ? g.state.components[id].slot : null;
};

describe('draughts', () => {
  it('R1-R3: 12 men each, first player has 7 opening moves', () => {
    const g = Scenario.given(pack, { seats: 2 });
    expect(g.state.zones['board'].items).toHaveLength(24);
    expect(g.options('s1').sort()).toEqual(['a3b4', 'c3b4', 'c3d4', 'e3d4', 'e3f4', 'g3f4', 'g3h4']);
  });

  it('R4: a capture must be taken, and the jumped man leaves the board', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), ['c3d4', 'f6e5']);
    expect(g.options('s1')).toEqual(['d4f6']);
    g.play('s1', 'd4f6');
    expect(slotAt(g, 'e5')).toBeNull();
    expect(g.state.zones['taken@s1'].items).toHaveLength(1);
  });

  it('R7: the game ends; somebody wins or the quiet-move draw applies', () => {
    const g = Scenario.given(pack, { seats: 2 });
    let n = 0;
    while (!g.state.result && n++ < 1000) {
      const seat = g.state.prompts[0].seat;
      g.play(seat, g.options(seat)[0]);
    }
    expect(g.state.result).toBeTruthy();
  });
});
