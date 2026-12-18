// Edge matching works on any component with edges: square tiles, cards, hexes,
// and either side of a two-sided component.
import { describe, expect, it } from 'vitest';
import { Runtime, newGame, type ComponentDef, type GameState } from '@ludidux/core';
import { definePack, endGame, seats } from '../index.js';
import * as T from './tiles.js';

function table(components: ComponentDef[]) {
  const pack = definePack({
    id: 'ldx.test-edges', version: '0', players: { min: 2, max: 2 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: [{ name: 'board', shape: 'grid', visibility: 'public' }, { name: 'pile', shape: 'set', visibility: 'public' }],
    components: components.map((c) => ({ zone: 'pile', ...c })), flow: endGame(seats()),
  });
  const rt = new Runtime(pack);
  const s = newGame(rt, 'edges', 2);
  const src = { state: s, pack: rt.graph };
  const id = (slot: string) => Object.values(s.components).find((c) => c.slot === slot)!.id;
  const lay = (slot: string, x: number, y: number, turn = 0) => {
    const c = id(slot);
    s.zones.pile.items.splice(s.zones.pile.items.indexOf(c), 1);
    s.zones.board.items.push(c);
    s.where[c] = 'board';
    s.pos[c] = [x, y];
    if (turn) s.components[c].turn = turn;
  };
  return { s: s as GameState, src, id, lay };
}

describe('edge matching on any component', () => {
  it('cards may lie crosswise on a grid, unless the rules allow fewer turns', () => {
    // A card with a path from its north centre to its south centre, the rest blank.
    const path = { kind: 'path', ports: [1, 7] };
    const { src, id, lay } = table([
      { slot: 'start', type: 'card', count: 1, edges: [path] },
      { slot: 'next', type: 'card', count: 1, edges: [{ kind: 'path', ports: [1] }] },
    ]);
    lay('start', 0, 0);
    const b = T.board(src, 'board');
    const spots = T.placements(src, b, id('next'));
    expect(new Set(spots.map((p) => p[2]))).toEqual(new Set([0, 1, 2, 3]));
    // Beside the start card (east), its blank side must meet blank: the path may point anywhere but west.
    expect(spots.filter(([x, y]) => x === 1 && y === 0).map((p) => p[2])).toEqual([0, 1, 2]);
    // Below it the path must meet the start card's south end: only upright fits there.
    expect(spots.filter(([x, y]) => x === 0 && y === 1)).toEqual([[0, 1, 0]]);
    // Rules that keep cards upright or upside down.
    const upright = T.placements(src, b, id('next'), { turns: [0, 2] });
    expect(new Set(upright.map((p) => p[2]))).toEqual(new Set([0, 2]));
  });

  it('hexes match on all six sides and turn in sixths', () => {
    // A road leaving through the east side (points 3 4 5, centre 4).
    const road = { kind: 'road', ports: [4] };
    const { src, id, lay } = table([
      { slot: 'a', type: 'tile', count: 1, shape: 'hex', edges: [road] },
      { slot: 'b', type: 'tile', count: 1, shape: 'hex', edges: [road] },
    ]);
    lay('a', 0, 0);
    const spots = T.placements(src, T.board(src, 'board'), id('b'));
    expect(new Set(spots.map(([x, y]) => `${x},${y}`)).size).toBe(6);
    // East of a (axial [1, 0]) b must point its road west: three sixths round.
    expect(spots.filter(([x, y]) => x === 1 && y === 0)).toEqual([[1, 0, 3]]);
    expect(T.facingPort(4, 'hex')).toBe(13);
    lay('b', 1, 0, 3);
    const rs = [...T.regions(T.board(src, 'board')).values()].filter((r) => r.kind === 'road');
    expect(rs).toHaveLength(1);
    expect(rs[0].tiles).toHaveLength(2);
    expect(rs[0].open).toBe(0);
  });

  it('a flipped component matches with its back edges', () => {
    const { s, src, id, lay } = table([
      { slot: 'start', type: 'tile', count: 1, shape: 'square', edges: [{ kind: 'river', ports: [3, 4, 5] }] },
      { slot: 'two', type: 'tile', count: 1, shape: 'square', edges: [{ kind: 'road', ports: [10] }], back: { edges: [{ kind: 'river', ports: [9, 10, 11] }] } },
    ]);
    lay('start', 0, 0);
    const east = (all: number[][]) => all.filter(([x, y]) => x === 1 && y === 0);
    expect(east(T.placements(src, T.board(src, 'board'), id('two')))).toEqual([]);
    s.components[id('two')].side = 1;
    expect(east(T.placements(src, T.board(src, 'board'), id('two')))).toEqual([[1, 0, 0]]);
  });
});
