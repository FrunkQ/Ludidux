// Resources and costs. Each part has a cross-use case: the same call paying
// with coins (counters), with cards of a colour (wild cards counting as any),
// with dice showing a face, and gaining gem tokens from a bank zone.
import { describe, expect, it } from 'vitest';
import { Runtime, applyAnswer, legalAnswers, newGame, type ComponentDef, type GameState, type Stmt, type ZoneDef } from '@ludidux/core';
import { cards, chooseComponent, definePack, div, endGame, moveAll, lintPack, lit, prompt, seats, seq, when, zone, resources, type CounterDef, type E, type Seat } from '../index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;
const me = S('s1'), you = S('s2');

function game(opts: { counters?: CounterDef[]; zones?: ZoneDef[]; components?: ComponentDef[]; flow: Stmt; seats?: number }) {
  const pack = definePack({
    id: 'ldx.test-resources', version: '0', players: { min: 1, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones ?? [{ name: 'box', shape: 'stack', visibility: 'hidden' }],
    components: opts.components ?? [{ slot: 'x', type: 'card', count: 1, zone: 'box' }],
    counters: opts.counters, flow: seq(opts.flow, endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s: GameState = newGame(rt, 'res', opts.seats ?? 2);
  const c = (name: string, seat?: string) => s.counters[seat ? `${name}@${seat}` : name] ?? 0;
  const options = (seat: string) => legalAnswers(s, seat).map((a) => a.choice);
  const answer = (seat: string, pick: (choice: unknown) => boolean) => {
    const a = legalAnswers(s, seat).find((x) => pick(x.choice));
    if (!a) throw new Error(`no answer for ${seat}: ${JSON.stringify(options(seat))}`);
    applyAnswer(rt, s, a);
  };
  const slots = (z: string) => s.zones[z].items.map((id) => s.components[id].slot).sort();
  const slotOf = (id: unknown) => s.components[id as string].slot;
  return { pack, s, c, options, answer, slots, slotOf };
}

describe('resources: costs and paying', () => {
  const R = resources.define({ kinds: [{ name: 'wood', initial: 2 }, { name: 'ore', initial: 1 }], wild: { name: 'gold', initial: 1 } });
  it('declares its counters, and a pack using it has no quantity changed outside transfer', () => {
    const g = game({ counters: R.counters(), flow: seq(R.pay(me, { wood: 1 }), R.gain(me, { ore: 1 }), R.trade(me, { rate: 2 })) });
    expect(R.counters().map((d) => d.name)).toEqual(['wood', 'ore', 'gold']);
    expect(lintPack(g.pack).filter((i) => i.code === 'counter-needs-transfer')).toEqual([]);
  });
  it('wild covers what is missing; has() says whether the seat can pay', () => {
    const g = game({ counters: [...R.counters(), { name: 'ok', kind: 'bookkeeping' }], flow: seq(
      when(R.has(me, { wood: 2, ore: 2 }), R.pay(me, { wood: 2, ore: 2 })),
      when(R.has(me, { wood: 1 }), R.pay(me, { wood: 1 })),
    ) });
    // 2 wood paid, 1 ore + 1 gold for the 2 ore; then nothing left for wood.
    expect([g.c('wood', 's1'), g.c('ore', 's1'), g.c('gold', 's1')]).toEqual([0, 0, 0]);
  });
  it("'any' is paid in kinds of the payer's choice, after the named kinds", () => {
    const g = game({ counters: R.counters(), flow: R.pay(me, { wood: 1, any: 2 }) });
    // wood left 1, ore 1, gold 1: the payer says how many wood (0 or 1), then ore, the rest is forced.
    expect(g.options('s1')).toEqual([0, 1]);
    g.answer('s1', (x) => x === 0);
    // Choosing no wood leaves the ore and the gold forced: no more questions.
    expect(g.options('s1')).toEqual([]);
    expect([g.c('wood', 's1'), g.c('ore', 's1'), g.c('gold', 's1')]).toEqual([1, 0, 0]);
  });
  it("wilds: 'choose' lets the payer spend a wild while holding the real thing", () => {
    const g = game({ counters: R.counters(), flow: R.pay(me, { wood: 1 }, { wilds: 'choose' }) });
    expect(g.options('s1')).toEqual([0, 1]);
    g.answer('s1', (x) => x === 1);
    expect([g.c('wood', 's1'), g.c('gold', 's1')]).toEqual([2, 0]);
  });
  it('pays another seat (rent, tolls), and works an amount out once ("discard half")', () => {
    const g = game({ counters: R.counters(), flow: seq(R.pay(me, { wood: 2 }, { to: you }), R.pay(you, { any: div(R.total(you), 2) })) });
    expect(g.c('wood', 's2')).toBe(4);
    // s2 holds 4 wood, 1 ore, 1 gold = 6: pays 3, not a moving target.
    while (g.options('s2').length) g.answer('s2', () => true);
    expect(g.c('wood', 's2') + g.c('ore', 's2') + g.c('gold', 's2')).toBe(3);
  });
  it('costs printed on components: only what the seat can afford is offered', () => {
    const shop: ComponentDef[] = [
      { slot: 'cheap', type: 'card', count: 1, zone: 'row', props: { cost_wood: 1 } },
      { slot: 'dear', type: 'card', count: 1, zone: 'row', props: { cost_wood: 2, cost_ore: 3 } },
      { slot: 'any', type: 'card', count: 1, zone: 'row', props: { cost_any: 4 } },
    ];
    const g = game({ counters: R.counters(), zones: [{ name: 'row', shape: 'row', visibility: 'public' }], components: shop,
      flow: prompt(me, chooseComponent(R.affordable(me, cards(zone('row')), (c) => R.costOf(c))), 'buy') });
    expect(g.options('s1').map(g.slotOf).sort()).toEqual(['any', 'cheap']);
  });
});

describe('resources: gaining, a supply that runs out, limits', () => {
  const R = resources.define({ kinds: [{ name: 'ore', supply: 5 }, 'wood'], cap: { of: { wood: 3 }, total: 4 } });
  it('gains from a limited supply: partial takes what is left, skip takes none', () => {
    const g = game({ counters: R.counters(), flow: seq(R.gain(me, { ore: 4 }), R.gain(you, { ore: 3 }, { short: 'skip' }), R.gain(you, { ore: 3 })) });
    expect([g.c('ore', 's1'), g.c('ore', 's2'), g.c('ore-supply')]).toEqual([4, 1, 0]);
  });
  it("everyone gains at once: 'none' when the supply cannot cover all, 'noneUnlessOne' gives a lone seat what is left", () => {
    const owed = () => 3;
    expect(game({ counters: R.counters(), flow: R.shareOut('ore', seats(), owed, { whenShort: 'none' }) }).c('ore-supply')).toBe(5);
    const lone = game({ counters: R.counters(), flow: seq(R.gain(me, { ore: 4 }), R.shareOut('ore', lit(['s2']) as never, () => 3, { whenShort: 'noneUnlessOne' })) });
    expect([lone.c('ore', 's2'), lone.c('ore-supply')]).toEqual([1, 0]);
    const inOrder = game({ counters: R.counters(), flow: R.shareOut('ore', seats(), owed) });
    expect([inOrder.c('ore', 's1'), inOrder.c('ore', 's2')]).toEqual([3, 2]);
  });
  it('a per-kind limit keeps the excess in the supply; a total limit makes the seat discard down, choosing what goes', () => {
    const g = game({ counters: R.counters(), flow: seq(R.gain(me, { wood: 5, ore: 3 }), R.discardDownTo(me)) });
    expect(g.c('wood', 's1')).toBe(3);
    // 6 held, limit 4: discard 2; ore first (0..2), then wood is forced.
    expect(g.options('s1')).toEqual([0, 1, 2]);
    g.answer('s1', (x) => x === 2);
    expect([g.c('ore', 's1'), g.c('wood', 's1'), g.c('ore-supply')]).toEqual([1, 3, 4]);
  });
});

describe('resources: trading and converting', () => {
  const R = resources.define({ kinds: [{ name: 'wheat', initial: 5 }, 'ore', 'vp'] });
  it('trades with the bank at a rate until done, with an improved rate for one kind', () => {
    const g = game({ counters: R.counters(), flow: R.trade(me, { rate: (k) => (k === 'wheat' ? 2 : 4), get: ['ore'] }) });
    expect(g.options('s1')).toEqual(['wheat>ore', 'done']);
    g.answer('s1', (x) => x === 'wheat>ore');
    g.answer('s1', (x) => x === 'wheat>ore');
    expect(g.options('s1')).toEqual(['done']);
    g.answer('s1', (x) => x === 'done');
    expect([g.c('wheat', 's1'), g.c('ore', 's1')]).toEqual([1, 2]);
  });
  it('exchange pays then gains, only when affordable (convert wheat into points)', () => {
    const g = game({ counters: R.counters(), flow: seq(R.exchange(me, { wheat: 2 }, { vp: 1 }, { from: 'nowhere' }), R.exchange(you, { wheat: 9 }, { vp: 1 })) });
    expect([g.c('wheat', 's1'), g.c('vp', 's1'), g.c('wheat', 's2'), g.c('vp', 's2')]).toEqual([3, 1, 5, 0]);
  });
  it('gain one of your choice', () => {
    const g = game({ counters: R.counters(), flow: seq(R.choice(me, 'k', { from: ['wheat', 'ore'] }), R.forChosen('k', (k) => R.gain(me, { [k]: 1 }), { from: ['wheat', 'ore'] })) });
    g.answer('s1', (x) => x === 'ore');
    expect(g.c('ore', 's1')).toBe(1);
  });
});

describe('cross-use: resources held as components', () => {
  it('pays with cards of a colour, wild cards counting as any colour (route claiming)', () => {
    const R = resources.define({ kinds: [{ name: 'red', zone: 'hand', where: { colour: 1 }, supplyZone: 'discard' }, { name: 'blue', zone: 'hand', where: { colour: 2 }, supplyZone: 'discard' }], wild: { name: 'loco', zone: 'hand', where: { colour: 0 }, supplyZone: 'discard' } });
    const hand: ComponentDef[] = [
      ...[1, 2, 3].map((i) => ({ slot: `red${i}`, type: 'card', count: 1, zone: 'box', props: { colour: 1 } })),
      { slot: 'blue1', type: 'card', count: 1, zone: 'box', props: { colour: 2 } },
      { slot: 'loco1', type: 'card', count: 1, zone: 'box', props: { colour: 0 } },
    ];
    const zones: ZoneDef[] = [{ name: 'box', shape: 'stack', visibility: 'hidden' }, { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true }, { name: 'discard', shape: 'stack', visibility: 'public' }];
    const g = game({ zones, components: hand, flow: seq(moveAll(zone('box'), zone('hand', me)), when(R.has(me, { red: 2 }), R.pay(me, { red: 2 })), when(R.has(me, { blue: 2 }), R.pay(me, { blue: 2 }))) });
    // The seat picks which two of its three red cards go, one at a time.
    g.answer('s1', (x) => g.slotOf(x) === 'red3');
    g.answer('s1', (x) => g.slotOf(x) === 'red1');
    // Two blue: one blue and the wild, the only cards that can go, so nothing is asked.
    expect(g.options('s1')).toEqual([]);
    expect(g.slots('discard')).toEqual(['blue1', 'loco1', 'red1', 'red3']);
    expect(g.slots('hand@s1')).toEqual(['red2']);
  });
  it('spends dice showing a face, and gains gem tokens from a bank zone that runs out', () => {
    const R = resources.define({ kinds: [{ name: 'six', zone: 'pool', where: { pips: 6 }, supplyZone: 'used' }, { name: 'gem', zone: 'gems', supplyZone: 'bank' }] });
    const zones: ZoneDef[] = [
      { name: 'pool', shape: 'set', visibility: 'public', perSeat: true }, { name: 'gems', shape: 'set', visibility: 'public', perSeat: true },
      { name: 'used', shape: 'set', visibility: 'public' }, { name: 'box', shape: 'stack', visibility: 'hidden' }, { name: 'bank', shape: 'stack', visibility: 'public' },
    ];
    const faces = [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } }));
    const comps: ComponentDef[] = [
      { slot: 'd1', type: 'die', count: 1, zone: 'box', shape: 'die', faces },
      { slot: 'd2', type: 'die', count: 1, zone: 'box', shape: 'die', faces },
      { slot: 'g', type: 'gem', count: 3, zone: 'bank', shape: 'token' },
    ];
    const g = game({ zones, components: comps, flow: seq(
      moveAll(zone('box'), zone('pool', me)),
      { k: 'flip', comps: cards(zone('pool', me)), side: { k: 'lit', v: 5 } } as Stmt,
      R.exchange(me, { six: 1 }, { gem: 2 }), R.gain(you, { gem: 2 }),
    ) });
    g.answer('s1', () => true);
    expect([g.slots('used').length, g.slots('gems@s1').length, g.slots('gems@s2').length, g.slots('bank').length]).toEqual([1, 2, 1, 0]);
  });
});
