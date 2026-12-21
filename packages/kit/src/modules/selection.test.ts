// Action selection and the rondel. Each case runs a tiny pack through the
// referee's Scenario; the last cases play with random players under the
// referee's invariants. Cross-use: roles are tiles in a shared row, actions are
// cards in each seat's own hand, rondel spaces are cards in a row.
import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import type { ComponentDef, CounterDef, Stmt, ZoneDef } from '@ludidux/core';
import {
  add, clockwise, counter, definePack, eachSeat, move, shuffle, top, endGame, ge, lit, mul, prop, repeat, seats, selection, seq, setVar, transfer, v, zone,
  type E, type Seat,
} from '../index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;
const coins: CounterDef[] = [{ name: 'coins', perSeat: true, initial: 5, supply: 'bank' }, { name: 'bank', initial: 100 }];
const comp = (slot: string, type: string, z: string, props: Record<string, number> = {}): ComponentDef => ({ slot, type, count: 1, zone: z, props });
const gain = (s: E<Seat>, n: E<number> | number) => transfer(n as never, 'coins', 'supply', s);
/** Each action adds its number to a trace, so the order things happened in can be read back. */
const trace = (n: E<number>): Stmt => setVar('trace', null, add(mul(v('trace'), 10), n));

function pack(flow: Stmt, zones: ZoneDef[], components: ComponentDef[], vars: { name: string; perSeat?: boolean; initial: number }[]) {
  return definePack({
    id: 'ldx.test-selection', version: '0', players: { min: 2, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
    zones, components, counters: coins, vars: [...vars, { name: 'trace', initial: 0 }], flow: seq(flow, endGame(seats())),
  });
}

describe('role selection in turn', () => {
  const roles: ZoneDef = { name: 'roles', shape: 'row', visibility: 'public' };
  const roleTiles = [comp('r1', 'role', 'roles', { gain: 3 }), comp('r2', 'role', 'roles', { gain: 2 }), comp('r3', 'role', 'roles', { gain: 1 })];

  it('a picked role is gone for the others; the picker acts, then everyone else follows; unpicked roles gain a coin the next picker takes', () => {
    const P = selection.define({
      from: zone('roles'),
      run: (s, c) => gain(s, prop(c, 'gain')),
      follow: (s) => gain(s, 1),
      bonus: { counter: 'coins' },
    });
    const g = Scenario.given(pack(repeat(2, P.round({ now: true })), [roles, ...P.zones()], roleTiles, P.vars()), { seats: 2 });
    g.play('s1', 'r1'); // s1 +3, s2 follows +1
    expect(g.options('s2').length).toBe(2); // r1 is taken
    g.play('s2', 'r3'); // s2 +1, s1 follows +1
    expect([g.counter('coins', 's1'), g.counter('coins', 's2')]).toEqual([9, 7]);
    // Round two: r2 was not picked, so it carries a coin.
    g.play('s1', 'r2'); // +2 +1 bonus, s2 +1
    expect([g.counter('coins', 's1'), g.counter('coins', 's2')]).toEqual([12, 8]);
    g.play('s2', 'r1');
    expect(g.state.result).toBeDefined();
    expect(g.slots('roles').sort()).toEqual(['r1', 'r2', 'r3']);
  });

  it('pick all, then resolve by the number printed on each pick (lowest first)', () => {
    const P = selection.define({ from: zone('roles'), order: (c) => prop(c, 'gain'), run: (_s, c) => trace(prop(c, 'gain')) });
    const g = Scenario.given(pack(P.round(), [roles, ...P.zones()], roleTiles, P.vars()), { seats: 2 });
    g.play('s1', 'r1').play('s2', 'r3');
    expect(g.state.vars['trace']).toBe(13);
  });
});

describe('secret selection from each seat\'s own cards', () => {
  const hand: ZoneDef = { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true };
  const box: ZoneDef = { name: 'box', shape: 'set', visibility: 'hidden' };
  // Each seat has three action cards: init 1..3 (s2's are 4..6), act says which action.
  const actionCards = [1, 2, 3, 4, 5, 6].map((i) => comp(`a${i}`, 'action', 'box', { init: i, act: ((i - 1) % 3) + 1 }));
  const arrange = { 'hand@s1': ['a1', 'a2', 'a3'], 'hand@s2': ['a4', 'a5', 'a6'] };
  /** Three cards each first (so the picks are asked), then arrange says which. */
  const dealt = (flow: Stmt) => seq(eachSeat(clockwise(), (s) => repeat(3, move(top(zone('box')), zone('hand', s)))), flow);

  it('picks are hidden until everyone has picked, then carried out in initiative order', () => {
    const P = selection.define({ from: (s) => zone('hand', s), order: (c) => prop(c, 'init'), run: (_s, c) => trace(prop(c, 'init')) });
    const g = Scenario.given(pack(dealt(P.round({ secret: true })), [hand, box, ...P.zones()], actionCards, P.vars()), { seats: 2 }).arrange(arrange, 'box');
    g.play('s2', 'a4');
    expect(g.visibleSlots('s1', 'picked@s2')).toEqual([null]);
    g.play('s1', 'a3');
    expect(g.state.vars['trace']).toBe(34);
    expect(g.slots('hand@s1').sort()).toEqual(['a1', 'a2', 'a3']); // back to hand
  });

  it('clash none: two seats that chose the same action both lose it; no repeats next round', () => {
    const P = selection.define({
      from: (s) => zone('hand', s), order: (c) => prop(c, 'init'), run: (_s, c) => trace(prop(c, 'init')),
      clash: { same: (c) => prop(c, 'act'), rule: 'none' }, noRepeat: true,
    });
    const g = Scenario.given(pack(dealt(repeat(2, P.round({ secret: true }))), [hand, box, ...P.zones()], actionCards, P.vars()), { seats: 2 }).arrange(arrange, 'box');
    g.play('s1', 'a1').play('s2', 'a4'); // both act 1
    expect(g.state.vars['trace']).toBe(0);
    const a1 = Object.keys(g.state.components).find((id) => g.state.components[id].slot === 'a1');
    expect(g.options('s1')).toHaveLength(2); // a1 was picked last round
    expect(g.options('s1')).not.toContain(a1);
    g.play('s1', 'a2').play('s2', 'a6');
    expect(g.state.vars['trace']).toBe(26);
  });

  it('clash first: only the first in order acts', () => {
    const P = selection.define({ from: (s) => zone('hand', s), order: (c) => prop(c, 'init'), run: (_s, c) => trace(prop(c, 'init')), clash: { same: (c) => prop(c, 'act'), rule: 'first' } });
    const g = Scenario.given(pack(dealt(P.round({ secret: true })), [hand, box, ...P.zones()], actionCards, P.vars()), { seats: 2 }).arrange(arrange, 'box');
    g.play('s1', 'a2').play('s2', 'a5');
    expect(g.state.vars['trace']).toBe(2);
  });
});

describe('rondel', () => {
  const wheel: ZoneDef = { name: 'wheel', shape: 'row', visibility: 'public' };
  const spaces = [1, 2, 3, 4, 5, 6].map((i) => comp(`w${i}`, 'space', 'wheel', { n: i }));
  it('starts anywhere, then moves up to two steps free, a coin for each step more; wraps round', () => {
    const Rd = selection.rondel({
      spaces: zone('wheel'), free: 2,
      canPay: (s, extra) => ge(counter('coins', s), extra),
      pay: (s, extra) => transfer(extra, 'coins', s, 'supply'),
      run: (_s, sp) => trace(prop(sp, 'n')),
    });
    const g = Scenario.given(pack(repeat(3, Rd.turn(S('s1'))), [wheel], spaces, Rd.vars()), { seats: 2 });
    g.play('s1', 5);
    expect(g.options('s1')).toEqual([1, 2, 3, 4, 5]); // 2 free + 3 more with 5 coins (5 steps is the most: once round less one)
    g.play('s1', 4); // 5 -> 3, pays 2
    expect(g.counter('coins', 's1')).toBe(3);
    g.play('s1', 1);
    expect(g.state.vars['trace']).toBe(534);
  });
});

describe('random playouts under the referee', () => {
  it('roles in turn with followers and bonuses; secret picks with clashes and no repeats; a rondel', () => {
    const roles: ZoneDef = { name: 'roles', shape: 'row', visibility: 'public' };
    const hand: ZoneDef = { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true };
    const deck: ZoneDef = { name: 'deck', shape: 'stack', visibility: 'hidden' };
    const wheel: ZoneDef = { name: 'wheel', shape: 'row', visibility: 'public' };
    const P = selection.define({ name: 'role', picked: 'roleTaken', from: zone('roles'), run: (s, c) => gain(s, prop(c, 'gain')), follow: (s) => gain(s, 1), bonus: { counter: 'coins' } });
    const Q = selection.define({ name: 'plan', from: (s) => zone('hand', s), order: (c) => prop(c, 'init'), run: (s, c) => gain(s, prop(c, 'act')), clash: { same: (c) => prop(c, 'act'), rule: 'none' }, noRepeat: true });
    const Rd = selection.rondel({ spaces: zone('wheel'), free: 1, canPay: (s, extra) => ge(counter('coins', s), extra), pay: (s, extra) => transfer(extra, 'coins', s, 'supply'), run: (s, sp) => gain(s, prop(sp, 'n')) });
    const cardsDefs = Array.from({ length: 16 }, (_, i) => comp(`c${i}`, 'action', 'deck', { init: i + 1, act: (i % 3) + 1 }));
    const p = definePack({
      id: 'ldx.test-selection', version: '0', players: { min: 2, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
      zones: [roles, hand, deck, wheel, ...P.zones(), ...Q.zones()],
      components: [...[3, 2, 1, 1, 2].map((n, i) => comp(`r${i}`, 'role', 'roles', { gain: n })), ...cardsDefs, ...[1, 2, 3, 4, 5].map((n) => comp(`w${n}`, 'space', 'wheel', { n }))],
      counters: coins, vars: [...P.vars(), ...Q.vars(), ...Rd.vars()],
      flow: seq(
        shuffle(zone('deck')),
        eachSeat(clockwise(), (s) => repeat(3, move(top(zone('deck')), zone('hand', s)))),
        repeat(2, seq(P.round({ now: true }), Q.round({ secret: true }), eachSeat(clockwise(), (s) => Rd.turn(s)))),
        endGame(seats()),
      ),
    });
    for (const n of [2, 3]) {
      const r = simulate(p, { seats: n, games: 20, seed: 'selection', secrecyEvery: 1, sealedEvery: 1 });
      expect(r.failed).toEqual([]);
      expect(r.stats.answers.min).toBeGreaterThan(4 * n);
    }
  });
});
