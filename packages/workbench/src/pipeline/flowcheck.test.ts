import { describe, expect, it } from 'vitest';
import { $, cards, chooseComponent, drafting, eq, isNull, lit, move, moveAll, not, prompt, prop, seq, top, when, zone, type Comp, type E, type GamePack, type Seat } from '@ludidux/kit';
import { flowMismatches, itemFlows, placesNamed, zonePlaces } from './flowcheck.js';

const me = lit('s1') as unknown as E<Seat>;
const played = $<Comp>('played');
// A neutral game: event cards dispatched on an fx prop, a hidden goal deck and a face-up goal row.
const pack = (events: [number, GamePack['flow']][]): GamePack => ({
  id: 'ldx.flow-test',
  version: '0.0.1',
  players: { min: 2, max: 4 },
  rules: [{ id: 'R1', ref: 'p.1' }],
  zones: [
    { name: 'goals', shape: 'stack', visibility: 'hidden' },
    { name: 'row', shape: 'row', visibility: 'public' },
    { name: 'events', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'kept', shape: 'row', visibility: 'public', perSeat: true },
    drafting.offerZone('offer'),
  ],
  components: [
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ slot: `goal-${n}`, type: 'goal', count: 1, zone: 'goals', props: { n } })),
    ...events.map(([fx], i) => ({ slot: `event-${i + 1}`, type: 'event', count: 1, zone: 'events', props: { fx } })),
  ],
  flow: seq(
    move(top(zone('goals')), zone('row')),
    move(top(zone('events')), zone('hand', me)),
    prompt(me, chooseComponent(cards(zone('hand', me))), 'played'),
    ...events.map(([fx, body]) => when(eq(prop(played, 'fx'), fx), body)),
  ),
});
const takeFrom = (z: string) => seq(prompt(me, chooseComponent(cards(zone(z))), 'pick'), when(not(isNull($('pick'))), move($<Comp>('pick'), zone('kept', me))));

describe('static from/to check: where an item takes things from, read from its code', () => {
  it('reads each item code under its own guard and classes the zones it takes from', () => {
    const f = itemFlows(pack([[1, takeFrom('row')], [2, move(top(zone('goals')), zone('kept', me))]]));
    expect(f.find((x) => x.slot === 'event-1')).toMatchObject({ found: true, takesFrom: ['a face-up display'] });
    expect(f.find((x) => x.slot === 'event-2')).toMatchObject({ found: true, takesFrom: ['the deck'] });
    expect(f.find((x) => x.slot === 'goal-1')?.found).toBe(false);
  });
  it('flags code that takes from a display when the words draw from the deck, and not the other way round', () => {
    const p = pack([[1, takeFrom('row')], [2, move(top(zone('goals')), zone('kept', me))]]);
    const words = new Map([['event-1', 'Draw a goal from the deck.'], ['event-2', 'Draw a goal from the deck.']]);
    expect(flowMismatches(itemFlows(p), words, zonePlaces(p))).toEqual([{ slot: 'event-1', codeOnly: ['a face-up display'], wordsOnly: ['the deck'] }]);
  });
  it('a place named by its zone name counts as named', () => {
    const p = pack([[1, takeFrom('row')]]);
    expect(placesNamed('Take a goal from the row.', zonePlaces(p))).toContain('a face-up display');
    expect(flowMismatches(itemFlows(p), new Map([['event-1', 'Take a goal from the row.']]), zonePlaces(p))).toEqual([]);
  });
  it('an offer passed round the table counts as coming from where it was filled', () => {
    const share = drafting.passAround({ starter: me, kept: 'kept', draw: { from: zone('goals'), n: 2 }, leftovers: { to: zone('goals') } });
    const p = pack([[1, share]]);
    expect(itemFlows(p).find((x) => x.slot === 'event-1')?.takesFrom).toEqual(['the deck']);
    expect(flowMismatches(itemFlows(p), new Map([['event-1', 'Draw goals from the deck, keep one, pass the rest on.']]), zonePlaces(p))).toEqual([]);
  });
  it('emptying a display and refilling it is not an offer (the display stays the source)', () => {
    const reset = seq(moveAll(zone('row'), zone('goals')), move(top(zone('goals')), zone('row')), takeFrom('row'));
    expect(itemFlows(pack([[1, reset]])).find((x) => x.slot === 'event-1')?.takesFrom).toEqual(['a face-up display']);
  });
  it('inside an item code, branches for other items are not its own', () => {
    // Event 2 draws, then lets you play another event: the whole event dispatch again, under fx guards.
    const again = seq(prompt(me, chooseComponent(cards(zone('hand', me))), 'played'), when(eq(prop(played, 'fx'), 1), takeFrom('row')));
    const p = pack([[1, takeFrom('row')], [2, seq(move(top(zone('goals')), zone('kept', me)), again)]]);
    expect(itemFlows(p).find((x) => x.slot === 'event-2')?.takesFrom).toEqual(['the deck']);
  });
});
