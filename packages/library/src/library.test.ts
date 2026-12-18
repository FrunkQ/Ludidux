import { describe, expect, it } from 'vitest';
import { library, faceSvg } from './index.js';

describe('library', () => {
  it('every asset item with a face has its art', () => {
    for (const g of Object.values(library))
      for (const item of g.assets.items) if (item.face) expect(g.art[item.face.key], item.id).toMatch(/^<svg[\s\S]*<\/svg>$/);
  });
  it('asset packs name their rule pack and link each piece to a slot', () => {
    for (const [id, g] of Object.entries(library)) {
      expect(g.assets.rulePack).toBe(id);
      expect(g.assets.items.filter((i) => i.kind === 'piece').every((i) => i.slot)).toBe(true);
    }
  });
  it('chess faces come from kind and side props', () => {
    expect(faceSvg('ldx.chess', { kind: 6, side: 2 })).toContain('dark king');
    expect(faceSvg('ldx.chess', { kind: 1, side: 1, spare: 1 })).toContain('light pawn');
    expect(faceSvg('ldx.chess', { kind: 9, side: 1 })).toBeUndefined();
  });
  it('reads chess moves as squares', () => {
    const b = library['ldx.chess'].board!;
    expect(b.moveSquares!('e2e4')).toEqual({ from: [4, 1], to: [4, 3], extra: undefined });
    expect(b.moveSquares!('e7e8q')).toEqual({ from: [4, 6], to: [4, 7], extra: 'q' });
    expect(b.moveSquares!(['x'])).toBeUndefined();
  });
});
