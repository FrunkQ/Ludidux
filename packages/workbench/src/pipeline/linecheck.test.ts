import { describe, expect, it } from 'vitest';
import { FakeCardJudge } from './cardcheck.js';
import { checkPlayouts, checkQuotes, doubtsFinding, itemTestsAsk, parseQuotes, quotesAsk, testDoubts, testSlot } from './linecheck.js';

const items = [
  { slot: 'card-1', line: 'Effects: you gain 2 fighter; each opponent gain 1 fighter.' },
  { slot: 'card-2', line: 'Effects: you gain 4 gold.' },
  { slot: 'card-3', line: 'Effects: you gain 1 wizard.' },
];

describe('line-to-code checks', () => {
  it('asks for verbatim code per item and reads the quotes back', () => {
    expect(quotesAsk(items)).toContain('- card-2: Effects: you gain 4 gold.');
    expect(quotesAsk(items)).toContain('```quotes');
    expect(parseQuotes('```quotes\n{"card-1": "gain(me, F, 2)", "card-2": 3}\n```')).toEqual({ 'card-1': 'gain(me, F, 2)' });
    expect(parseQuotes('none')).toEqual({});
  });
  it('an item with no quoted code is doubted without asking the judge; a judged "no" is doubted with its line', async () => {
    const judge = new FakeCardJudge((q) => (q.slot === 'card-1' ? 'no' : 'yes'));
    const d = await checkQuotes(items, { 'card-1': 'gain(me, F, 2)', 'card-2': 'gain(me, G, 4)' }, judge);
    expect(d.map((x) => [x.slot, x.check])).toEqual([['card-3', 'quote'], ['card-1', 'quote']]);
    expect(d[0].reason).toBe('no code carries this item out');
  });
  it('item tests: the ask carries the example and the lines; failures name their item; tests the gold pack fails are dropped', () => {
    const ask = itemTestsAsk(items, 'EXAMPLE TESTS', { zones: [] });
    expect(ask).toContain('EXAMPLE TESTS');
    expect(ask).toContain("it('intrigue-07: ...')");
    expect(testSlot('card-12: takes 2 fighters')).toBe('card-12');
    expect(testSlot('no slot here')).toBeNull();
    const r = testDoubts([{ name: 'card-1: gives the opponent one', error: 'expected 1, got 0' }, { name: 'card-2: four gold', error: 'x' }], new Set(['card-2: four gold']));
    expect(r.doubts.map((d) => d.slot)).toEqual(['card-1']);
    expect(r.dropped).toEqual(['card-2: four gold']);
    expect(testDoubts([{ name: 'card-2: four gold', error: 'x' }], null).doubts).toHaveLength(1);
  });
  it('playout summaries are judged against the line, and the finding groups every reason by item', async () => {
    const d = await checkPlayouts(items, { 'card-1': 'When chosen: the chooser gains 2 fighter.', 'card-2': 'When chosen: the chooser gains 4 gold.' }, new FakeCardJudge((q) => (q.slot === 'card-1' ? 'no' : 'yes')));
    expect(d.map((x) => x.slot)).toEqual(['card-1']);
    const f = doubtsFinding([...d, { slot: 'card-1', check: 'quote', reason: 'no code' }], Object.fromEntries(items.map((i) => [i.slot, i.line])));
    expect(f).toContain('- card-1 (Effects: you gain 2 fighter; each opponent gain 1 fighter.): playout:');
    expect(f).toContain('quote: no code');
  });
});
