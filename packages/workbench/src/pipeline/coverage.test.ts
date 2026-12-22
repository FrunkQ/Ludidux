import { describe, expect, it } from 'vitest';
import { $, cards, chooseComponent, counter, eq, filter, lit, move, prompt, prop, seq, top, transfer, when, zone, type Comp, type E, type GamePack, type Seat } from '@ludidux/kit';
import { admissions, effectWords, uncoveredItems } from './coverage.js';
import { itemFlows } from './flowcheck.js';

const me = lit('s1') as unknown as E<Seat>;
const played = $<Comp>('played');
// Event cards dispatched on fx; goals scored from their props by shared code.
const pack = (events: [number, GamePack['flow']][]): GamePack => ({
  id: 'ldx.coverage-test',
  version: '0.0.1',
  players: { min: 2, max: 4 },
  rules: [{ id: 'R1', ref: 'p.1' }],
  zones: [
    { name: 'events', shape: 'stack', visibility: 'hidden' },
    { name: 'goals', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'done', shape: 'row', visibility: 'public', perSeat: true },
  ],
  counters: [{ name: 'vp', perSeat: true, min: 0 }],
  components: [
    { slot: 'event-1', type: 'event', count: 1, zone: 'events', props: { fx: 1 } },
    { slot: 'event-2', type: 'event', count: 1, zone: 'events', props: { fx: 2 } },
    { slot: 'goal-1', type: 'goal', count: 1, zone: 'goals', props: { vp: 3 } },
    { slot: 'goal-2', type: 'goal', count: 1, zone: 'goals', props: { vp: 5 } },
  ],
  flow: seq(
    move(top(zone('events')), zone('hand', me)),
    prompt(me, chooseComponent(cards(zone('hand', me))), 'played'),
    ...events.map(([fx, body]) => when(eq(prop(played, 'fx'), fx), body)),
    move(top(zone('goals')), zone('done', me)),
    transfer(prop(top(zone('done', me)), 'vp'), 'vp', 'nowhere', me),
  ),
});
const lines = new Map([['event-1', 'you score 2 vp'], ['event-2', 'you score 4 vp'], ['goal-1', 'you score 3 vp'], ['goal-2', 'you score 5 vp']]);

describe('nothing left out: admissions and items no code carries out', () => {
  it('finds comments that admit a gap, and not ordinary words', () => {
    expect(admissions('// Not encoded yet: the special cards.\nconst x = 1; // TODO later\n/* Known gaps in this encoding */')).toHaveLength(3);
    expect(admissions("// Ask for one card (skipped when there is none).\nconst s = 'not encoded'; // a string, not a comment")).toEqual([]);
  });
  it('an item with code of its own, or whose amounts its props hold, is covered; one with neither is not', () => {
    const p = pack([[1, transfer(2, 'vp', 'nowhere', me)]]);
    expect(uncoveredItems(p, itemFlows(p), lines)).toEqual(['event-2']);
    const full = pack([[1, transfer(2, 'vp', 'nowhere', me)], [2, transfer(4, 'vp', 'nowhere', me)]]);
    expect(uncoveredItems(full, itemFlows(full), lines)).toEqual([]);
  });
  it('a value compared with its literal anywhere (a check for a held card with that prop) covers the item', () => {
    const held = filter(cards(zone('done', me)), (c) => eq(prop(c, 'fx'), 2));
    const p = pack([[1, transfer(2, 'vp', 'nowhere', me)]]);
    const withCheck: GamePack = { ...p, flow: seq(p.flow, when(eq(counter('vp', me), 99), move(held, zone('done', me)))) };
    expect(uncoveredItems(withCheck, itemFlows(withCheck), lines)).toEqual([]);
  });
  it('reads effect words from an items record', () => {
    expect(effectWords({ lines: { a: { effects: [{ who: 'you', change: 'score', amount: '2', what: 'vp' }] }, b: { text: 'none' } } })).toEqual(new Map([['a', 'you score 2 vp'], ['b', 'none']]));
  });
});
