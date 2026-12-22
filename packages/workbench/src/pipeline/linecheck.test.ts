import { describe, expect, it } from 'vitest';
import { FakeCardJudge } from './cardcheck.js';
import { checkPlayouts, checkQuotes, classApi, doubtsFinding, itemTestsFixAsk, tscErrorsByFile, itemTestsAsk, parseQuotes, quotesAsk, testDoubts, testSlot } from './linecheck.js';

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
    const d = await checkQuotes(items, { 'card-1': 'gain(me, F, 2)', 'card-2': 'gain(me, G, 4)', 'card-3': '' }, judge);
    expect(d.map((x) => [x.slot, x.check])).toEqual([['card-3', 'quote'], ['card-1', 'quote']]);
    expect(d[0].reason).toBe('no code carries this item out');
  });
  it('an item the reply never reached is not doubted', async () => {
    const judge = new FakeCardJudge(() => 'yes');
    expect(await checkQuotes(items, { 'card-1': 'gain(me, F, 2)' }, judge)).toEqual([]);
  });
  it('shared code quoted once under @name is expanded; a reply cut off mid-block keeps its finished entries', () => {
    expect(parseQuotes('```quotes\n{"@S1": "dispatch(c)", "card-1": "@S1 | row 1", "card-2": "@S1"}\n```')).toEqual({ 'card-1': 'dispatch(c) | row 1', 'card-2': 'dispatch(c)' });
    expect(parseQuotes('Here.\n```quotes\n{\n "@S1": "share()",\n "card-1": "@S1 | a(\\"x\\")",\n "card-2": "half of a quo')).toEqual({ 'card-1': 'share() | a("x")' });
    expect(quotesAsk(items)).toContain('ONCE under a name starting with @');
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
  it('lists a class API from its source (public members only, with their comment) and reads tsc errors by file', () => {
    const src = `export class Thing {\n  readonly session: Session;\n  private constructor() {}\n  /** Make one. */\n  static given(pack: GamePack): Thing {\n    return new Thing();\n  }\n  /** Change state, then re-ask. */\n  rig(fn: (s: State) => void): this {\n    return this;\n  }\n  private hidden(): void {}\n  counter(name: string, seat?: string): number {\n    return 0;\n  }\n}\n`;
    expect(classApi(src, 'Thing').split('\n')).toEqual([
      '- readonly session: Session',
      '- static given(pack: GamePack): Thing  // Make one.',
      '- rig(fn: (s: State) => void): this  // Change state, then re-ask.',
      '- counter(name: string, seat?: string): number',
    ]);
    const by = tscErrorsByFile('runs/x/cand-items/itemtests/items-0.test.ts(14,7): error TS2339: Property \'hold\' does not exist on type \'Scenario\'.\nother.ts(1,1): error TS1: x\n');
    expect([...by.keys()]).toEqual(['runs/x/cand-items/itemtests/items-0.test.ts', 'other.ts']);
    expect(by.get('other.ts')).toEqual(['line 1: TS1: x']);
    expect(itemTestsFixAsk('code', ['line 1: TS1: x'], '- api')).toContain('```ts items.test.ts');
  });
  it('playout summaries are judged against the line, and the finding groups every reason by item', async () => {
    const d = await checkPlayouts(items, { 'card-1': 'When chosen: the chooser gains 2 fighter.', 'card-2': 'When chosen: the chooser gains 4 gold.' }, new FakeCardJudge((q) => (q.slot === 'card-1' ? 'no' : 'yes')));
    expect(d.map((x) => x.slot)).toEqual(['card-1']);
    const f = doubtsFinding([...d, { slot: 'card-1', check: 'quote', reason: 'no code' }], Object.fromEntries(items.map((i) => [i.slot, i.line])));
    expect(f).toContain('- card-1 (Effects: you gain 2 fighter; each opponent gain 1 fighter.): playout:');
    expect(f).toContain('quote: no code');
  });
});
