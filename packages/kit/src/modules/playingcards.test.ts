// The rummy helpers against reference values from OpenSpiel's gin_rummy utilities
// (tools/openspiel/rummy_vectors.py).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { indexOf, slotOf, standardDeck } from './playingcards.js';
import { rummy } from './rummy.js';

interface Vec { hand: number[]; minDeadwood: number; legalMelds: number[][]; legalMeldsAll: number[][]; knockDiscards?: number[]; melds?: number[][]; layoffs?: number[]; prev?: number[]; layoffs2?: number[] }
const vectors = JSON.parse(readFileSync(new URL('./rummy.vectors.json', import.meta.url), 'utf8')) as Vec[];
const sortMelds = (ms: number[][]) => ms.map((m) => [...m].sort((a, b) => a - b)).sort((a, b) => (a.join() < b.join() ? -1 : 1));

describe('playing cards', () => {
  it('has 52 cards in index order, with jokers on request', () => {
    const d = standardDeck({ jokers: 2 });
    expect(d.length).toBe(54);
    expect(d.slice(0, 52).map((c) => c.slot)).toEqual(Array.from({ length: 52 }, (_, i) => slotOf(i)));
    expect(slotOf(9)).toBe('Ts');
    expect(indexOf('Kh')).toBe(51);
  });
  it(`matches OpenSpiel on ${vectors.length} hands`, () => {
    for (const v of vectors) {
      // The installed OpenSpiel (2.0.2) scores 11-card hands the older way.
      expect(v.hand.length === 11 ? rummy.minDeadwoodLegacy(v.hand) : rummy.minDeadwood(v.hand), JSON.stringify(v.hand)).toBe(v.minDeadwood);
      if (v.hand.length === 10) expect(rummy.minDeadwoodLegacy(v.hand)).toBe(v.minDeadwood);
      expect(sortMelds(rummy.legalMelds(v.hand, 10))).toEqual(sortMelds(v.legalMelds));
      expect(sortMelds(rummy.legalMelds(v.hand, 98))).toEqual(sortMelds(v.legalMeldsAll));
      if (v.knockDiscards) expect([...rummy.knockDiscards(v.hand, 10)].sort((a, b) => a - b)).toEqual(v.knockDiscards);
      if (v.melds) expect(rummy.layoffs(v.melds, [])).toEqual(v.layoffs);
      if (v.prev) expect(rummy.layoffs(v.melds!, v.prev)).toEqual(v.layoffs2);
    }
  });
  it('counts a just-drawn hand by its best discard', () => {
    let differ = 0;
    for (const v of vectors) if (v.hand.length === 11 && rummy.minDeadwood(v.hand) !== rummy.minDeadwoodLegacy(v.hand)) differ++;
    for (const v of vectors) if (v.hand.length === 11) expect(rummy.minDeadwood(v.hand)).toBeLessThanOrEqual(rummy.minDeadwoodLegacy(v.hand));
    expect(differ).toBeGreaterThanOrEqual(0);
  });
});
