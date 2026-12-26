import { describe, expect, it } from 'vitest';
import gin from '../../../packs/gin-rummy/pack.js';
import { compareGin } from './compare-gin.js';
import { searchGames } from './gin-search-trajectories.js';

describe('gin search trajectories', () => {
  it('search games and the worlds the planner imagines replay exactly on the pack that made them', async () => {
    const r = await searchGames(gin, { games: 1, worlds: 1, samples: 2, depth: 4, maxCandidates: 2, seed: 't' });
    expect(r.decisions).toBeGreaterThan(5);
    expect(r.worldGames).toBeGreaterThan(5);
    const c = compareGin(gin, r.lines.map((l) => JSON.stringify(l)).join('\n'));
    expect(c.gameAgreement).toBe(1);
  }, 60_000);
});
