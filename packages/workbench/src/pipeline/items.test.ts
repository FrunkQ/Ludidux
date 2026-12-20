import { describe, expect, it } from 'vitest';
import { classify, FakeItemJudge, fixAsk, itemBatches, itemsAsk, ITEM_QUESTIONS, parseItems, renderItem, validateItems, type Answer, type ItemVerdict } from './items.js';

const verdict = (given: Partial<Record<string, Answer>>): ItemVerdict => ({ answers: Object.fromEntries(ITEM_QUESTIONS.map((q) => [q.id, given[q.id] ?? 'yes'])) as Record<string, Answer>, model: 'fake', usd: 0 });

describe('item ingestion', () => {
  it('batches items, 12 a call by default', () => {
    expect(itemBatches(Array.from({ length: 30 }, (_, i) => i)).map((b) => b.length)).toEqual([12, 12, 6]);
  });
  it('the 3c ask carries the brief and every item', () => {
    const a = itemsAsk('BRIEF TEXT', [{ slot: 'card-1', note: 'Take 2 fighters.' }, { slot: 'card-2', note: 'Pay 2 gold: 4 rogues.' }]);
    expect(a).toContain('BRIEF TEXT');
    expect(a).toContain('- card-1: Take 2 fighters.');
    expect(a).toContain('```items');
  });
  it('reads structured lines and writes them in plain words', () => {
    const text = 'Here:\n```items\n[{"slot":"card-1","timing":"when played","cost":"none","effects":[{"what":"fighter","change":"gain","amount":"2","who":"you"},{"what":"fighter","change":"gain","amount":"1","who":"each opponent"}],"choices":"none","conditions":"none","lasts":"once"}, {"nope": 1}]\n```';
    const lines = parseItems(text);
    expect(lines).toHaveLength(1);
    expect(renderItem(lines[0])).toBe('Timing: when played. Effects: you gain 2 fighter; each opponent gain 1 fighter. Lasts: once.');
    expect(parseItems('no block')).toEqual([]);
    expect(parseItems('```items\nnot json\n```')).toEqual([]);
  });
  it('routes verdicts: a detailed no is fixed, a don\'t-know or a contradiction goes to the person', () => {
    expect(classify(verdict({}))).toEqual({ status: 'ok', failed: [] });
    expect(classify(verdict({ Q3: 'no', Q7: 'no' }))).toEqual({ status: 'fix', failed: ['Q3', 'Q7'] });
    expect(classify(verdict({ Q1: 'no' })).status).toBe('fix');
    expect(classify(verdict({ Q5: 'unknown' })).status).toBe('ask');
    expect(classify(verdict({ Q7: 'no' })).status).toBe('ask');
  });
  it('validates every item; lines never written are missing, and the fix ask names the failed questions', async () => {
    const items = [{ slot: 'a', note: 'Take 2 fighters. Each opponent takes 1 fighter.' }, { slot: 'b', note: 'Take 4 gold.' }, { slot: 'c', note: 'Take 1 wizard.' }];
    const judge = new FakeItemJudge((_card, _ours, slot) => (slot === 'a' ? { Q3: 'no', Q7: 'no' } : {}));
    const checks = await validateItems(items, { a: 'Effects: you gain 2 fighter.', b: 'Effects: you gain 4 gold.' }, judge);
    expect(checks.map((c) => c.status)).toEqual(['fix', 'ok', 'missing']);
    const ask = fixAsk(checks);
    expect(ask).toContain('- a: the item says "Take 2 fighters. Each opponent takes 1 fighter."');
    expect(ask).toContain('Q3 (Are the same players affected');
    expect(ask).toContain('- c: no line was written');
    expect(ask).not.toContain('- b:');
  });
});
