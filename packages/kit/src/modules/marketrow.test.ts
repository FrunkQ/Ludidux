// Market rows and displays. Each case runs a tiny pack through the referee's
// Scenario; the cross-use cases are a row of dice rolled as they come out of a
// pool, and a tiered display of tiles.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import type { ComponentDef, CounterDef, GamePack, Stmt, ZoneDef } from '@ludidux/core';
import { $, count, definePack, endGame, eq, filter, ge, lit, prop, rollFace, seats, seq, top, transfer, zone, market, resources, type Comp, type E, type Seat } from '../index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;
const Z = (name: string, extra: Partial<ZoneDef> = {}): ZoneDef => ({ name, shape: 'stack', visibility: 'hidden', ...extra });
const hand: ZoneDef = { name: 'hand', shape: 'set', visibility: 'public', perSeat: true };
/** k cards c1..ck; the last one listed is on top of its zone. */
const deckOf = (k: number, zoneName = 'deck', props: (i: number) => Record<string, number> = (i) => ({ cost: i })): ComponentDef[] =>
  Array.from({ length: k }, (_, i) => ({ slot: `${zoneName === 'deck' ? 'c' : zoneName}${i + 1}`, type: 'card', count: 1, zone: zoneName, props: props(i + 1) }));
const coins: CounterDef[] = [{ name: 'coins', perSeat: true, initial: 10, supply: 'bank' }, { name: 'bank', initial: 50 }];

function play(opts: { zones: ZoneDef[]; components: ComponentDef[]; flow: Stmt; counters?: CounterDef[] }) {
  const pack: GamePack = definePack({
    id: 'ldx.test-market-row', version: '0', players: { min: 2, max: 2 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones, components: opts.components, counters: opts.counters ?? coins, flow: seq(opts.flow, endGame(seats())),
  });
  const g = Scenario.given(pack, { seats: 2 });
  /** What is on show: slot names by "line.slot". */
  const shown = (zoneName = 'row') => {
    const out: Record<string, string> = {};
    for (const id of g.state.zones[zoneName].items) out[g.state.pos[id].join('.')] = g.state.components[id].slot;
    return out;
  };
  return { g, shown };
}

describe('market row: a face-up row that refills', () => {
  it('deals the row, and refills the gap where an item was taken (the others stay put)', () => {
    const row = market.row({ from: zone('deck'), size: 3 });
    const { g, shown } = play({
      zones: [Z('deck'), ...row.zones(), hand],
      components: deckOf(6),
      flow: seq(row.refill(), row.choose(S('s1'), 'pick'), row.take($<Comp>('pick'), zone('hand', S('s1')))),
    });
    expect(g.prompt('s1')).toBeDefined();
    g.play('s1', 'c5');
    expect(g.slots('hand@s1')).toEqual(['c5']);
    // c6 c5 c4 were dealt to slots 1-3; c3 fills slot 2 where c5 was.
    expect(shown()).toEqual({ '1.1': 'c6', '1.2': 'c3', '1.3': 'c4' });
  });

  it('slides toward the cheap end and adds at the far end; price grows by slot; paid through transfer', () => {
    const row = market.row({ from: zone('deck'), size: 4, fill: 'slide', costs: [0, 1, 2, 3], costProp: null });
    const { g, shown } = play({
      zones: [Z('deck'), ...row.zones(), hand],
      components: deckOf(8),
      flow: seq(row.refill(), row.choose(S('s1'), 'pick'), row.buy(S('s1'), $<Comp>('pick'), zone('hand', S('s1')), { counter: 'coins' })),
    });
    g.play('s1', 'c6'); // slot 3: costs 2
    expect([g.counter('coins', 's1'), g.counter('bank')]).toEqual([8, 52]);
    expect(shown()).toEqual({ '1.1': 'c8', '1.2': 'c7', '1.3': 'c5', '1.4': 'c4' });
  });

  it('price = printed cost + slot cost; only what a seat can pay for is offered', () => {
    const row = market.row({ from: zone('deck'), size: 3, costs: [0, 2, 4] });
    const { g } = play({
      zones: [Z('deck'), ...row.zones(), hand],
      components: deckOf(3, 'deck', (i) => ({ cost: i * 3 })), // c1 3, c2 6, c3 9 -> slots: c3 9+0, c2 6+2, c1 3+4
      flow: seq(row.refill(), row.choose(S('s1'), 'x', { where: (c) => ge(lit(8) as E<number>, row.price(c)) })),
    });
    expect(g.options('s1').sort()).toEqual(['c1', 'c2']);
  });

  it('coins on the items passed over: pay one onto each, the taker collects what is on the item taken', () => {
    const row = market.row({ from: zone('deck'), size: 4, fill: 'slide', costProp: null, fee: { counter: 'coins' } });
    const take = (seat: string) => seq(row.choose(S(seat), 'pick'), row.buy(S(seat), $<Comp>('pick'), zone('hand', S(seat))));
    const { g, shown } = play({
      zones: [Z('deck'), ...row.zones(), hand],
      components: deckOf(8),
      flow: seq(row.refill(), take('s1'), take('s2')),
    });
    g.play('s1', 'c5'); // slot 4: one coin each onto c8, c7, c6
    expect(g.counter('coins', 's1')).toBe(7);
    expect(shown()).toEqual({ '1.1': 'c8', '1.2': 'c7', '1.3': 'c6', '1.4': 'c4' });
    g.play('s2', 'c7'); // slot 2: one coin onto c8, collects the coin on c7
    expect(g.counter('coins', 's2')).toBe(10);
    const onCards = Object.values(g.state.components).reduce((n, c) => n + (c.marks?.coin ?? 0), 0);
    expect(g.counter('coins', 's1') + g.counter('coins', 's2') + onCards).toBe(20);
    expect(g.state.components[g.state.zones.row.items.find((id) => g.state.components[id].slot === 'c8')!].marks?.coin).toBe(2);
  });

  it('the deck running out: stop with an empty slot, or reshuffle the discards', () => {
    const row = market.row({ from: zone('deck'), size: 4 });
    expect(Object.keys(play({ zones: [Z('deck'), ...row.zones()], components: deckOf(3), flow: row.refill() }).shown())).toHaveLength(3);
    const again = market.row({ from: zone('deck'), size: 4, whenEmpty: { refill: zone('discard') } });
    const { shown } = play({ zones: [Z('deck'), Z('discard'), ...again.zones()], components: [...deckOf(3), ...deckOf(2, 'discard')], flow: again.refill() });
    expect(Object.keys(shown())).toHaveLength(4);
  });

  it('wipes and deals again while too many wilds show (at most max times), and drops the cheap end each round', () => {
    const row = market.row({ from: zone('deck'), size: 3, fill: 'slide' });
    const wilds = count(filter(row.items(), (c) => eq(prop(c, 'wild'), 1)));
    // Top of the deck first: w w w | w w x | a b c ... the first two deals have three wilds or two; rule wipes at 3.
    const comps = ['c', 'b', 'a', 'x', 'w4', 'w3', 'w2', 'w1', 'w0'].map((slot) => ({ slot, type: 'card', count: 1, zone: 'deck', props: { wild: slot.startsWith('w') ? 1 : 0 } }));
    const { g, shown } = play({
      zones: [Z('deck'), Z('discard', { visibility: 'public' }), ...row.zones()],
      components: comps,
      flow: seq(row.refill(), row.wipeWhile(ge(wilds, 2), zone('discard')), row.drop(zone('discard'))),
    });
    // Deal 1: w0 w1 w2 (3 wilds) -> wipe; deal 2: w3 w4 x (2 wilds) -> wipe; deal 3: a b c. Then a drops, b c slide down, nothing left to add.
    expect(g.slots('discard')).toEqual(['w0', 'w1', 'w2', 'w3', 'w4', 'x', 'a']);
    expect(shown()).toEqual({ '1.1': 'b', '1.2': 'c' });
  });

  it('wipeWhile stops after max deals even if the condition still holds', () => {
    const row = market.row({ from: zone('deck'), size: 1 });
    const { g } = play({ zones: [Z('deck'), Z('discard'), ...row.zones()], components: deckOf(9), flow: seq(row.refill(), row.wipeWhile(lit(true) as E<boolean>, zone('discard'), { max: 2 })) });
    expect(g.slots('discard')).toHaveLength(2);
  });
});

describe('paying a market price in several resources', () => {
  it('the resources helper pays the printed costs, the slot cost is paid in wood', () => {
    const R = resources.define({ kinds: [{ name: 'wood', initial: 5 }, { name: 'ore', initial: 5 }] });
    const row = market.row({ from: zone('deck'), size: 3, costs: [0, 1, 2], costProp: null });
    const { g } = play({
      zones: [Z('deck'), ...row.zones(), hand],
      counters: R.counters(),
      components: deckOf(4, 'deck', (i) => ({ cost_ore: i })),
      flow: seq(row.refill(), row.buy(S('s1'), row.slot(3), zone('hand', S('s1')), { pay: (extra, c) => R.pay(S('s1'), { ...R.costOf(c), wood: extra }) })),
    });
    // Slot 3 holds c2 (cost_ore 2) at a slot cost of 2.
    expect(g.slots('hand@s1')).toEqual(['c2']);
    expect([g.counter('ore', 's1'), g.counter('wood', 's1')]).toEqual([3, 3]);
  });
});

describe('reserve an item for later', () => {
  it('reserves face up (still known to all), refills, gives a reward, and refuses once the reserve is full', () => {
    const row = market.row({ from: zone('deck'), size: 3 });
    const { g, shown } = play({
      zones: [Z('deck'), ...row.zones(), market.reserveZone()],
      components: deckOf(8),
      flow: seq(
        row.refill(),
        row.reserve(S('s1'), row.slot(2), { limit: 1, then: transfer(1, 'coins', 'supply', S('s1')) }),
        row.reserve(S('s1'), row.slot(1), { limit: 1 }),
        market.reserveTop(S('s2'), zone('deck')),
      ),
    });
    expect(g.slots('reserved@s1')).toEqual(['c7']);
    expect(g.counter('coins', 's1')).toBe(11);
    expect(shown()).toEqual({ '1.1': 'c8', '1.2': 'c5', '1.3': 'c6' });
    expect(g.visibleSlots('s2', 'reserved@s1')).toEqual(['c7']);
    // A blind reserve from the deck stays hidden from the other seat.
    expect(g.slots('reserved@s2')).toEqual(['c4']);
    expect(g.visibleSlots('s1', 'reserved@s2')).toEqual([null]);
  });

  it('pays only the printed cost for an item bought from the reserve', () => {
    const row = market.row({ from: zone('deck'), size: 2, costs: [2, 2] });
    const { g } = play({
      zones: [Z('deck'), ...row.zones(), market.reserveZone(), hand],
      components: deckOf(4, 'deck', () => ({ cost: 3 })),
      flow: seq(row.refill(), row.reserve(S('s1'), row.slot(1)), row.buy(S('s1'), row.slot(1), zone('hand', S('s1')), { counter: 'coins' }), row.buy(S('s1'), top(zone('reserved', S('s1'))), zone('hand', S('s1')), { counter: 'coins' })),
    });
    // Slot 1 bought at 3 + 2, the reserved card at 3.
    expect(g.counter('coins', 's1')).toBe(10 - 5 - 3);
    expect(g.slots('hand@s1')).toHaveLength(2);
  });
});

describe('tiered display and cross-use', () => {
  it('tiles: each level refills from its own stack, with costs by level', () => {
    const tiles = (lvl: number, k: number): ComponentDef[] => Array.from({ length: k }, (_, i) => ({ slot: `t${lvl}-${i + 1}`, type: 'tile', shape: 'square', count: 1, zone: `level${lvl}`, props: {} }));
    const display = market.tiers([{ from: zone('level1'), size: 2, costs: [1, 1] }, { from: zone('level2'), size: 2, costs: [4, 4] }], { costProp: null });
    const { g, shown } = play({
      zones: [Z('level1'), Z('level2'), ...display.zones(), hand],
      components: [...tiles(1, 4), ...tiles(2, 4)],
      flow: seq(display.refill(), display.choose(S('s1'), 'pick'), display.buy(S('s1'), $<Comp>('pick'), zone('hand', S('s1')), { counter: 'coins' })),
    });
    expect(shown('tiers')).toEqual({ '1.1': 't1-4', '1.2': 't1-3', '2.1': 't2-4', '2.2': 't2-3' });
    g.play('s1', 't2-3');
    expect(g.counter('coins', 's1')).toBe(6);
    expect(shown('tiers')['2.2']).toBe('t2-2');
    expect(shown('tiers')['1.2']).toBe('t1-3');
  });

  it('dice: a row of dice rolled as they come out of the pool; a taken die keeps its face', () => {
    const die = (i: number): ComponentDef => ({ slot: `d${i}`, type: 'die', shape: 'die', count: 1, zone: 'pool', faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } })) } as ComponentDef);
    const row = market.row({ name: 'dicerow', from: zone('pool'), size: 3, onFill: (d) => rollFace(d) });
    const { g, shown } = play({
      zones: [Z('pool', { visibility: 'public' }), ...row.zones(), hand],
      components: [1, 2, 3, 4, 5].map(die),
      flow: seq(row.refill(), row.choose(S('s1'), 'pick'), row.take($<Comp>('pick'), zone('hand', S('s1')))),
    });
    const taken = g.options('s1')[0] as string;
    const id = Object.values(g.state.components).find((c) => c.slot === taken)!.id;
    const face = g.state.components[id].props.pips;
    g.play('s1', taken);
    expect(g.state.components[id].props.pips).toBe(face);
    expect(Object.keys(shown('dicerow'))).toHaveLength(3);
    for (const d of g.state.zones.dicerow.items) expect(g.state.components[d].props.pips).toBeGreaterThanOrEqual(1);
  });
});
