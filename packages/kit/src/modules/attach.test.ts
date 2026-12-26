// Split cards (uses) and cards attached round a host (attach), and the holes
// they filled: abilities and ownership of attached cards.
import { describe, expect, it } from 'vitest';
import { Runtime, applyAnswer, legalAnswers, newGame, type ComponentDef, type Stmt, type ZoneDef } from '@ludidux/core';
import { $, abilities, attach, cards, chooseOption, cond, count, definePack, endGame, eq, filter, first, flat, isNull, let_, list, lit, move, not, prompt, prop, scoring, seats, seq, setCounter, transfer, uses, zone, type Comp, type E, type Num, type Seat } from '../index.js';

const S1 = lit('s1') as E<Seat>, S2 = lit('s2') as E<Seat>;
const A = attach.define({ hosts: ['area'], types: ['host', 'guest'] });
const ZONES: ZoneDef[] = [
  { name: 'deck', shape: 'stack', visibility: 'hidden' }, { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
  { name: 'area', shape: 'row', visibility: 'public', perSeat: true }, ...A.zones(),
];
const COMPS: ComponentDef[] = [
  { slot: 'h1', type: 'host', count: 1, zone: 'deck', shape: 'square', props: { n: 1 } }, { slot: 'h2', type: 'host', count: 1, zone: 'deck', props: { n: 2 } },
  ...[3, 4, 5, 6].map((n) => uses.card({ slot: `g${n}`, type: 'guest', count: 1, zone: 'deck', props: { n }, uses: [{ side: 1, cost: 1, bird: 1 }, { side: 2, cost: 5, bat: 1 }] })),
];
const nth = (n: number) => first(filter(flat(list(cards(zone('deck')), cards(zone('hand', S1)), cards(zone('area', S1)), cards(zone('area', S2)), A.attached(S1), A.attached(S2))), (c) => eq(prop(c, 'n'), n))) as E<Comp>;
const COUNTERS = ['a', 'b', 'c', 'd'];

function game(flow: Stmt, B?: ReturnType<typeof abilities.define>, more: ComponentDef[] = []) {
  const pack = definePack({
    id: 'ldx.test-attach', version: '0', players: { min: 2, max: 2 }, rules: [{ id: 'R1', ref: 'test' }], zones: ZONES, components: [...COMPS, ...more],
    counters: [...COUNTERS.map((name) => ({ name, kind: 'bookkeeping' as const })), { name: 'coins', perSeat: true }],
    vars: B?.vars ?? [], triggers: B?.triggers ?? [], hooks: { ...B?.hooks }, flow: seq(flow, endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s = newGame(rt, 'attach', 2);
  const id = (slot: string) => Object.values(s.components).find((c) => c.slot === slot)!.id;
  return { s, id, options: () => legalAnswers(s, 's1').map((a) => a.choice), pick: (c: unknown) => applyAnswer(rt, s, legalAnswers(s, 's1').find((a) => a.choice === c)!) };
}
const set = (name: string, n: E<Num>) => setCounter(name, null, n);
const put = (n: number, side: string, host: number, use: number) => seq(let_('g', nth(n)), move($<Comp>('g'), zone(side, { of: nth(host) })), uses.show($<Comp>('g'), use));
const blank = (n: E<Num>) => cond<Num>(isNull(n), -1, n);

describe('uses: one card, several uses', () => {
  it('every use is readable in hand, only the chosen one in play, all again back in hand', () => {
    const g = game(seq(
      move(nth(3), zone('hand', S1)), move(nth(1), zone('area', S1)), let_('g', nth(3)),
      set('a', prop($<Comp>('g'), 'use2_cost')), move($<Comp>('g'), zone('bottom', { of: nth(1) })), uses.show($<Comp>('g'), 2),
      set('b', prop($<Comp>('g'), 'cost')), set('c', blank(prop($<Comp>('g'), 'bird'))),
      move($<Comp>('g'), zone('hand', S1)), set('d', prop($<Comp>('g'), 'use1_bird')),
    ));
    expect(COUNTERS.map((c) => g.s.counters[c])).toEqual([5, 5, -1, 1]);
    expect(g.s.components[g.id('g3')].side).toBeUndefined();
  });
  it('asks for a use only when more than one is allowed', () => {
    const play = (limit: number) => seq(move(nth(3), zone('hand', S1)), uses.choose(S1, { from: cards(zone('hand', S1)), allowed: (read) => ({ k: 'op', op: '<=', args: [read('cost'), lit(limit)] }) as E<boolean> }, (c, use) => seq(move(c, zone('area', S1)), uses.show(c, use))), prompt(S1, chooseOption(list(lit('end'))), 'e'));
    const one = game(play(1));
    one.pick(one.id('g3'));
    expect(one.options()).toEqual(['end']);
    expect(one.s.components[one.id('g3')].side).toBe(1);
    const two = game(play(9));
    two.pick(two.id('g3'));
    expect(two.options()).toEqual([1, 2]);
  });
});

describe('attach: places round a host', () => {
  it('offers only free places on the right side, and works on a tile as host', () => {
    const g = game(seq(move(nth(1), zone('area', S1)), move(nth(2), zone('area', S1)), put(3, 'top', 1, 1), A.attach(S1, nth(4), { use: 1, side: (read) => read('side') })));
    expect(g.options()).toEqual([`top@${g.id('h2')}`]);
  });
  it('reads neighbours for scoring: full, across, sharing, isOn, all', () => {
    const g = game(seq(
      move(nth(1), zone('area', S1)), put(3, 'top', 1, 1), put(4, 'bottom', 1, 2), put(5, 'left', 1, 1),
      set('a', cond<Num>(A.full(nth(1)), 1, 0)), put(6, 'right', 1, 1), set('b', cond<Num>(A.full(nth(1)), 1, 0)),
      set('c', prop(first(A.across(nth(5), 'left', 'right')), 'n')), set('d', count(A.all(S1))),
    ));
    expect(COUNTERS.map((c) => g.s.counters[c])).toEqual([0, 1, 6, 5]);
  });
});

describe('attached cards belong to whoever has the host', () => {
  it('their abilities fire for that player, and ongoing counts include them', () => {
    const B = abilities.define({ zones: ZONES, inPlay: ['area', ...A.sideNames], abilities: [{ id: 'coin', on: 'tick', cards: (c) => eq(prop(c, 'bird'), 1), do: (it) => transfer(1, 'coins', 'supply', it.owner) }] });
    // Seat 1's turn, but the guest is on seat 2's host.
    const g = game(seq(move(nth(1), zone('area', S2)), put(3, 'top', 1, 1), B.turnStart(S1), B.fire('tick'), set('a', B.counting(S2, () => lit(true) as E<boolean>)), set('b', B.total(S2, 'bird'))), B);
    expect(g.s.counters['coins@s1'] ?? 0).toBe(0);
    expect(g.s.counters['coins@s2']).toBe(1);
    expect([g.s.counters.a, g.s.counters.b]).toEqual([2, 1]);
  });
});

describe('scoring sets spread over several hosts', () => {
  it('collects from every host a player has, splits into as many sets as it can, and leaves out the other player', () => {
    const more: ComponentDef[] = [[1, 7], [2, 8], [3, 9], [1, 10], [2, 11], [1, 12]].map(([moth, n]) => uses.card({ slot: `m${n}`, type: 'guest', count: 1, zone: 'deck', props: { n }, uses: [{ side: 1, moth }, { side: 2, moth: 9 }] }));
    const onTo = (n: number, host: number, side: string) => put(n, side, host, 1);
    const g = game(seq(
      move(nth(1), zone('area', S1)), move(nth(2), zone('area', S1)), move(nth(13), zone('area', S2)),
      onTo(7, 1, 'top'), onTo(8, 1, 'left'), onTo(9, 2, 'top'), onTo(10, 2, 'right'), onTo(11, 2, 'bottom'), onTo(12, 13, 'top'),
      // Two sets: 1-2-3 (6 points) and 1-2 (3 points). The third kind 1 lies with the other player.
      set('a', scoring.differentSets(filter(A.attached(S1), (c) => not(isNull(prop(c, 'moth')))), (c) => prop(c, 'moth'), [0, 1, 3, 6])),
      set('b', scoring.differentSets(filter(A.attached(S2), (c) => not(isNull(prop(c, 'moth')))), (c) => prop(c, 'moth'), [0, 1, 3, 6])),
    ), undefined, [...more, { slot: 'h13', type: 'host', count: 1, zone: 'deck', props: { n: 13 } }]);
    expect([g.s.counters.a, g.s.counters.b]).toEqual([9, 1]);
  });
});
