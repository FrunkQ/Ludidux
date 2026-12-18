import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import gin from '../../../packs/gin-rummy/pack.js';
import { compareGin } from './compare-gin.js';

const games = gunzipSync(readFileSync(new URL('../../../tools/openspiel/fixtures/gin-gin-200.jsonl.gz', import.meta.url)))
  .toString('utf8')
  .split('\n')
  .filter(Boolean)
  .slice(0, 4);

describe('compareGin', () => {
  it('the reference pack agrees with OpenSpiel', () => {
    const r = compareGin(gin, games.join('\n'));
    expect(r.gameAgreement).toBe(1);
    expect(r.firstDiffs).toEqual([]);
  });

  it('a difference says where it happened: decision number, moves before it, stock left', () => {
    // OpenSpiel's record doctored: an extra legal move at the 6th decision of each game.
    const doctored = games.map((l) => {
      const g = JSON.parse(l) as { steps: ({ chance: number } | { legal: string[] })[] };
      const decisions = g.steps.filter((s): s is { legal: string[] } => !('chance' in s));
      decisions[5].legal = [...decisions[5].legal, 'Zz'];
      return JSON.stringify(g);
    });
    const r = compareGin(gin, doctored.join('\n'), { maxDiffs: 2 });
    expect(r.gameAgreement).toBe(0);
    expect(r.firstDiffs).toHaveLength(2);
    const d = r.firstDiffs[0] as { step: number; before: string[]; stock: number; theirs: string[] };
    expect(d.step).toBe(5);
    expect(d.before).toHaveLength(4);
    expect(d.theirs).toContain('Zz');
    expect(d.stock).toBeGreaterThan(0);
  });
});
