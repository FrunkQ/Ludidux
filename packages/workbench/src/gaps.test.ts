import { describe, expect, it } from 'vitest';
import { packs } from '../../../packs/registry.js';
import { gapReport, gapText, isGap } from './gaps.js';
import { doubleCheck, FakeJudge, helperRepairPrompt } from './pipeline/helper-check.js';
import { auditScripts, scriptCounts } from './scripts.js';

describe('script audit, double check and gap report', () => {
  it('audits a pack: component handling found from code and playouts, helper blocks skipped', () => {
    const a = auditScripts(packs['seven-columns'], { games: 2 });
    const apply = a.find((x) => x.name === 'apply')!;
    expect(apply.kind).toBe('component handling');
    expect(apply.signals.moves).toBe(true);
    expect(apply.calls).toBeGreaterThan(0);
    expect(auditScripts(packs.draughts, { games: 0 })).toEqual([]); // all its script blocks come from board.define
    expect(scriptCounts(a).scripts).toBe(2); // won and home became count blocks
  });
  it('asks only about component handling; a yes is sent back, no and unknown are gaps', async () => {
    const a = auditScripts(packs['hearts-trick'], { games: 0 });
    const asked: string[] = [];
    const judge = new FakeJudge((q) => {
      asked.push(q.name);
      return q.name === 'trickWinner' ? { answer: 'yes', helper: 'tricks', how: 'tricks.trickWinner(api, null)' } : q.name === 'legal' ? { answer: 'no' } : { answer: 'unknown' };
    });
    const checked = await doubleCheck(a, judge);
    expect(asked).not.toContain('isHeart');
    expect(asked).toContain('trickWinner');
    const tw = checked.find((c) => c.name === 'trickWinner')!;
    expect(isGap(tw)).toBe(false);
    expect(helperRepairPrompt([tw])).toMatch(/"trickWinner": helper tricks/);
    expect(isGap(checked.find((c) => c.name === 'legal')!)).toBe(true);
    const r = gapReport([{ source: 'run-1', game: 'hearts-trick', tier: 'test', scripts: checked }]);
    expect(r.totals.sentBack).toBe(1);
    expect(r.groups.flatMap((g) => g.entries.map((e) => e.block))).not.toContain('trickWinner');
    expect(gapText(r)).toMatch(/legal/);
  });
  it('counts a gap across games under the helper it names', () => {
    const src = ['open-melds', 'seven-columns', 'wild-eights'].map((g) => ({ source: `pack:${g}`, game: g, tier: 'hand', scripts: auditScripts(packs[g], { games: 0 }) }));
    const r = gapReport(src);
    const none = r.groups.find((g) => g.helper === 'none')!;
    expect(none.games.sort()).toEqual(['open-melds', 'seven-columns', 'wild-eights']);
    // A gap can name a helper that is built (it did not stretch far enough): the menu row says so.
    const order = r.groups.find((g) => g.helper === 'deck-order')!;
    expect(order.games).toEqual(['seven-columns']);
    expect(order.menu?.built).not.toBe(false);
  });
});
