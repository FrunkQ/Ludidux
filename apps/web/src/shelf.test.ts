import { describe, expect, it } from 'vitest';
import { packs } from '../../../packs/registry.js';
import { SHELF, humanise, shelfName } from './shelf.js';

describe('game shelf', () => {
  it('describes every registered pack, so each box has a kind and a line', () => {
    const missing = Object.values(packs).filter((p) => !SHELF[p.id]).map((p) => p.id);
    expect(missing).toEqual([]);
  });

  it('gives every pack a distinct name', () => {
    const names = Object.entries(packs).map(([k, p]) => shelfName(p, k));
    expect(new Set(names).size).toBe(names.length);
  });

  it('names packs with no shelf name from their neutral id', () => {
    expect(humanise('ldx.seventeen-piles')).toBe('Seventeen Piles');
    expect(humanise('local-agents-quests')).toBe('Agents Quests');
  });
});
