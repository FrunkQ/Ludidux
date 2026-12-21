import { describe, expect, it } from 'vitest';
import { menuIds, renderMenu } from '@ludidux/kit';
import { CASES, fakePick, recognition } from './menu-recognition.js';

describe('helper menu recognition cases', () => {
  it('name only real menu rows', () => {
    const ids = new Set(menuIds());
    for (const c of CASES) for (const r of c.right) expect(ids, c.rule).toContain(r);
  });
  it('can leave the recognition words out, and the free stand-in runs both ways', async () => {
    expect(renderMenu({ recognition: false })).not.toMatch(/Also called/);
    const without = await recognition(fakePick, false);
    const withWords = await recognition(fakePick, true);
    expect(withWords.of).toBe(CASES.length);
    // The word-overlap stand-in is only a dry run; it says nothing about how a model does.
    expect(without.of).toBe(CASES.length);
  });
});
