import { describe, expect, it } from 'vitest';
import pack, { LAYOUT } from '../../../../packs/three-rooms/pack.js';
import { LayoutModel } from './editor.js';

describe('map layout editor model', () => {
  it('starts from a layout and finds nothing wrong with the example', () => {
    const m = new LayoutModel(pack, LAYOUT);
    expect(m.problems()).toEqual([]);
    expect(m.toLayout()).toEqual(LAYOUT);
  });
  it('turns a tile in place, flags the broken doorway, and undo puts it back', () => {
    const m = new LayoutModel(pack, LAYOUT);
    m.selected = { kind: 'tile', index: 1 };
    m.turn();
    expect(m.layout.tiles[1]).toEqual({ slot: 'tile-2', at: [5, 1], turn: 1 });
    expect(m.problems().join('\n')).toMatch(/overlap|cannot be reached|leads nowhere/);
    m.undo();
    expect(m.layout.tiles[1]).toEqual({ slot: 'tile-2', at: [4, 1] });
    m.redo();
    expect(m.layout.tiles[1].turn).toBe(1);
  });
  it('counts what the pack has, and knows player counts and groups', () => {
    const m = new LayoutModel(pack);
    m.addTile('tile-1', [0, 0]);
    m.addTile('tile-1', [5, 0]);
    expect(m.problems()).toContain('tile-1: 2 used, the pack has 1');
    m.addPiece('brute', [1, 1]);
    m.setPlayers([3, 4]);
    m.setGroup('far-room');
    expect(m.toLayout().pieces).toEqual([{ slot: 'brute', at: [1, 1], players: [3, 4], group: 'far-room' }]);
    m.setPlayers([1, 2, 3, 4]);
    expect(m.toLayout().pieces![0].players).toBeUndefined();
  });
  it('stacking order and code output', () => {
    const m = new LayoutModel(pack, LAYOUT);
    m.selected = { kind: 'tile', index: 0 };
    m.restack('front');
    expect(m.layout.tiles.map((t) => t.slot)).toEqual(['tile-2', 'tile-3', 'tile-1']);
    expect(m.toCode()).toMatch(/^export const LAYOUT: maps.Layout = \{\n  grid: 'square',/);
  });
});
