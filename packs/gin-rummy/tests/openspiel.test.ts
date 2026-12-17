import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compareGin } from '../../../packages/workbench/src/compare-gin.js';
import pack from '../pack.js';

describe('gin rummy: move by move against OpenSpiel', () => {
  for (const f of ['gin-random-200', 'gin-knocky-200', 'gin-greedy-200', 'gin-gin-200']) {
    it(`${f}: first 25 games agree at every step`, () => {
      const text = gunzipSync(readFileSync(new URL(`../../../tools/openspiel/fixtures/${f}.jsonl.gz`, import.meta.url))).toString('utf8');
      const r = compareGin(pack, text.split('\n').slice(0, 25).join('\n'));
      expect(r.errors).toBe(0);
      expect(r.gameAgreement).toBe(1);
      expect(r.transitionAccuracy).toBe(1);
    });
  }
});
