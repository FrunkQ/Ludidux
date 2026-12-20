import { describe, expect, it } from 'vitest';
import eightRanks from '../../../../packs/eight-ranks/pack.js';
import { cardActivity, cardPlan, checkCards, describeCard, FakeCardJudge, inertCards } from './cardcheck.js';
import { readJsonLoose } from './pipeline.js';

describe('card checks', () => {
  it('playouts record what choosing each card changed', () => {
    const act = cardActivity(eightRanks, { games: 8, seats: 3 });
    expect(act.length).toBeGreaterThan(3);
    for (const a of act) expect(a.acted).toBeLessThanOrEqual(a.chosen);
    const any = act.find((a) => a.acted > 0)!;
    expect(describeCard(any)).toMatch(/^When chosen \(\d+ times\): /);
  });
  it('a card chosen several times that never changed anything is inert; cards with no note are left alone when notes exist', () => {
    const act = [
      { slot: 'a', chosen: 4, acted: 0, typical: [] },
      { slot: 'b', chosen: 4, acted: 3, typical: ['your gold +2 (3 of 4)'] },
      { slot: 'c', chosen: 1, acted: 0, typical: [] },
      { slot: 'd', chosen: 5, acted: 0, typical: [] },
    ];
    expect(inertCards(act, { components: [{ slot: 'a', note: 'gain 2' }, { slot: 'b', note: 'gain 2' }, { slot: 'c', note: 'x' }, { slot: 'd' }] })).toEqual(['a']);
    expect(inertCards(act, {})).toEqual(['a', 'd']);
  });
  it('the judge compares each noted card with what it does; mismatches come back', async () => {
    const sheet = { components: [{ slot: 'a', note: 'You take 2 fighters; one opponent takes 1.' }, { slot: 'b', note: 'You take 4 gold.' }, { slot: 'c' }] };
    const judge = new FakeCardJudge((q) => (q.slot === 'a' ? 'no' : 'yes'));
    const mm = await checkCards(sheet, { a: 'your fighter +2', b: 'your gold +4', c: 'nothing' }, judge);
    expect(mm).toEqual([{ slot: 'a', note: 'You take 2 fighters; one opponent takes 1.', does: 'your fighter +2' }]);
    expect(await checkCards(sheet, { a: 'When chosen (3 times): nothing changed besides the card itself.' }, new FakeCardJudge())).toHaveLength(1);
  });
  it('reads the card plan a spec reply gives', () => {
    expect(cardPlan('Spec...\n```cards\n{"intrigue-12": "take 2 fighters; one opponent takes 1", "x": 3}\n```\n')).toEqual({ 'intrigue-12': 'take 2 fighters; one opponent takes 1' });
    expect(cardPlan('no plan')).toEqual({});
  });
  it('a component sheet written as one object per line is read as one sheet', () => {
    const text = '{"players":{"min":2,"max":5},"zones":[{"name":"deck"}]}\n{"slot":"agent-1","type":"agent","count":5}\n{"slot":"agent-2","type":"agent","count":5}\n{"counters":[{"name":"vp"}]}';
    expect(readJsonLoose(text)).toEqual({ players: { min: 2, max: 5 }, zones: [{ name: 'deck' }], counters: [{ name: 'vp' }], components: [{ slot: 'agent-1', type: 'agent', count: 5 }, { slot: 'agent-2', type: 'agent', count: 5 }] });
    expect(readJsonLoose('{"a": 1}')).toEqual({ a: 1 });
    expect(() => readJsonLoose('{"a": ')).toThrow();
  });
});
