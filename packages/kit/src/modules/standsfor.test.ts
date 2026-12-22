// What a component stands for: one idea behind wilds, two-kind components and "counts as". Tried on tiles, dice, tokens,
// pieces and cards alike, on resources held as numbers, and in final scoring.
import { describe, expect, it } from 'vitest';
import { Runtime, applyAnswer, legalAnswers, newGame, type ComponentDef, type GameState, type Stmt, type VarDef, type ZoneDef } from '@ludidux/core';
import { and, attach, cards, chooseOption, cond, count, counter, definePack, endGame, eq, filter, first, flat, gt, isNull, list, lit, move, prompt, prop, resources, scoring, seats, seq, setCounter, standsFor, tuck, zone, type Comp, type CounterDef, type E, type GamePack, type List, type Num, type Seat } from '../index.js';
import { bestGroups, type GroupsConfig } from './scoring.js';
import { fewestMissing } from './standsfor.js';

const S1 = lit('s1') as E<Seat>, S2 = lit('s2') as E<Seat>;
const FLAGS = ['a', 'b', 'c', 'd', 'e'];
const pub = (name: string, perSeat = false): ZoneDef => ({ name, shape: 'set', visibility: 'public', ...(perSeat ? { perSeat } : {}) });
const yes = (e: E<boolean>) => cond<Num>(e, 1, 0);
const set = (name: string, n: E<Num>) => setCounter(name, null, n);
const stop = prompt(S1, chooseOption(list(lit('end'))), 'end');

function game(o: { components?: ComponentDef[]; zones?: ZoneDef[]; counters?: CounterDef[]; vars?: VarDef[]; hooks?: GamePack['hooks']; flow: Stmt }) {
  const pack = definePack({
    id: 'ldx.test-stands', version: '0', players: { min: 2, max: 2 }, rules: [{ id: 'R1', ref: 'test' }], zones: [pub('box'), pub('mine', true), pub('paid'), ...(o.zones ?? [])],
    components: o.components ?? [{ slot: 'x', type: 'card', count: 1, zone: 'box' }], counters: [...FLAGS.map((name) => ({ name, kind: 'bookkeeping' as const })), { name: 'round', kind: 'bookkeeping' }, ...(o.counters ?? [])],
    vars: o.vars, hooks: o.hooks, flow: seq(o.flow, endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s: GameState = newGame(rt, 'stands', 2);
  const name = (c: unknown) => (typeof c === 'string' && c in s.components ? s.components[c].slot : c);
  const options = () => legalAnswers(s, 's1').map((a) => name(a.choice));
  const pick = (...cs: unknown[]) => { for (const c of cs) { const a = legalAnswers(s, 's1').find((x) => name(x.choice) === c); if (!a) throw new Error(`cannot answer ${String(c)}: ${options().join(', ')}`); applyAnswer(rt, s, a); } };
  return { s, options, pick, flags: () => FLAGS.map((f) => s.counters[f] ?? 0), in: (z: string) => s.zones[z].items.map((c) => s.components[c].slot).sort() };
}

// One of each sort of component: kind 1 tile, kind 2 die, kind 1-or-2 token, wild piece, kind 3 card.
const COMPS: ComponentDef[] = [
  { slot: 'tile1', type: 'tile', count: 1, zone: 'box', props: { kind: 1 } },
  { slot: 'die2', type: 'die', count: 1, zone: 'box', faces: [{ props: { kind: 2 } }, { props: { kind: 3 } }] },
  { slot: 'token12', type: 'token', count: 1, zone: 'box', props: { kind: 1, second: 2 } },
  { slot: 'wild', type: 'piece', count: 1, zone: 'box', props: { wild: 1 } },
  { slot: 'card3', type: 'card', count: 1, zone: 'box', props: { kind: 3, units: 3 } },
];
const W = standsFor.define({
  kinds: 3, own: (c) => prop(c, 'kind'), any: (c) => eq(prop(c, 'wild'), 1), worth: (c) => prop(c, 'units'),
  also: [{ which: (c) => gt(cond<Num>(isNull(prop(c, 'second')), 0, prop(c, 'second')), 0), as: (c) => prop(c, 'second') }],
});
const mine = (...slots: string[]) => COMPS.filter((c) => slots.includes(c.slot)).map((c) => ({ ...c, zone: 'box' }));
const all = cards(zone('box'));
const pack = (slots: string[], flow: Stmt) => game({ components: mine(...slots), hooks: { ...W.hooks }, vars: W.vars(), flow });

describe('standsFor: one component, a set of kinds, one chosen as it is used', () => {
  it('works the same for a tile, a die, a token, a piece and a card', () => {
    const g = pack(COMPS.map((c) => c.slot), seq(set('a', count(W.of(S1, all, 1))), set('b', count(W.of(S1, all, 2))), set('c', count(W.of(S1, all, 3)))));
    expect(g.flags().slice(0, 3)).toEqual([3, 3, 2]);
  });
  it('asks which kind only when there is a choice', () => {
    const ask = (slots: string[]) => pack(slots, seq(W.choose(S1, first(all) as E<Comp>, (k) => set('a', k)), stop));
    expect(ask(['tile1']).flags()[0]).toBe(1);
    const g = ask(['token12']);
    expect(g.options()).toEqual([1, 2]);
    g.pick(2);
    expect(g.flags()[0]).toBe(2);
    expect(ask(['wild']).options()).toEqual([1, 2, 3]);
  });
  it('uses each component once, and offers only payments that leave the rest payable', () => {
    const g = pack(['tile1', 'token12', 'wild'], seq(
      set('a', yes(W.canPay(S1, all, { 1: 1, 2: 1 }))), set('b', yes(W.canPay(S1, all, { 1: 2, 2: 2 }))), set('c', W.short(S1, all, { 1: 2, 2: 2 })), set('d', yes(W.canPay(S1, all, { 3: 2 }))),
      W.pay(S1, all, { 1: 1, 2: 1, 3: 1 }, zone('paid')), stop,
    ));
    expect(g.flags().slice(0, 4)).toEqual([1, 0, 1, 0]);
    expect(g.options()).toEqual(['tile1']); // the token must stay for kind 2 and the wild for kind 3
    g.pick('tile1', 'token12', 'wild', 'end');
    expect(g.in('paid')).toEqual(['tile1', 'token12', 'wild']);
  });
  it('one may be worth any number of units, all towards one kind', () => {
    const g = pack(['card3', 'wild'], seq(set('a', yes(W.canPay(S1, all, { 3: 4 }))), set('b', yes(W.canPay(S1, all, { 3: 5 }))), set('c', yes(W.canPay(S1, all, { 3: 2, 1: 1 }))), set('d', yes(W.canPay(S1, all, { 3: 2, 1: 1, 2: 1 }))), W.pay(S1, all, { 3: 3 }, zone('paid')), stop));
    expect(g.flags().slice(0, 4)).toEqual([1, 0, 1, 0]);
    expect(g.options()).toEqual(['wild', 'card3']);
    g.pick('card3');
    expect(g.options()).toEqual(['end']); // its three units pay the lot
  });
  it('"ignore one requirement" lowers the need: the player says which', () => {
    const g = pack(['tile1'], seq(set('a', yes(W.canPay(S1, all, { 1: 1, 2: 1 }))), set('b', yes(W.canPay(S1, all, { 1: 1, 2: 1 }, { ignore: 1 }))), W.pay(S1, all, { 1: 1, 2: 1 }, zone('paid'), { ignore: 1 }), stop));
    expect(g.flags().slice(0, 2)).toEqual([0, 1]);
    expect(g.options()).toEqual([2]); // ignoring kind 1 would leave kind 2 unpaid
    g.pick(2, 'tile1');
    expect([g.options(), g.in('paid')]).toEqual([['end'], ['tile1']]);
  });
  it('conditions: only in a round, only in a place, only beside something, a wild that cannot be every kind', () => {
    const A = attach.define({ hosts: ['mine'], types: ['tile', 'die', 'token', 'piece', 'card'], sides: ['beside'] });
    const C = standsFor.define({ kinds: 3, own: (c) => prop(c, 'kind'), also: [
      { which: (c) => eq(prop(c, 'kind'), 2), as: 1, when: () => eq(counter('round'), 2) },
      { which: (c) => and(eq(prop(c, 'wild'), 1), eq({ k: 'zoneOf', comp: c } as E<unknown>, zone('mine', S1) as E<unknown>)), as: [1, 2] },
      { which: (c) => gt(count(filter(A.on(c), (x) => eq(prop(x, 'kind'), 3))), 0), as: 3 },
    ] });
    const by = (slot: number, name = 'kind', from: E<List<Comp>> = flat(list<List<Comp>>(all, cards(zone('mine', S1))))) => first(filter(from, (c) => eq(prop(c, name), slot))) as E<Comp>;
    const held = flat(list<List<Comp>>(all, cards(zone('mine', S1))));
    const g = game({ components: COMPS, zones: A.zones(), flow: seq(
      set('a', count(C.of(S1, held, 1))), set('round', lit(2) as E<Num>), set('b', count(C.of(S1, held, 1))),
      move(by(1, 'wild'), zone('mine', S1)), set('c', count(C.of(S1, held, 1))), set('d', yes(C.is(by(1, 'wild'), 3, S1))),
      move(by(2), zone('mine', S1)), tuck(by(3), 'beside', by(2)), set('e', yes(C.is(by(2), 3, S1))),
    ) });
    expect(g.flags()).toEqual([2, 3, 4, 0, 1]);
  });
  it('a marker placed with it fixes what it was named as; borrowed components are only a longer list', () => {
    const F = standsFor.define({ kinds: 3, own: (c) => prop(c, 'kind'), any: (c) => eq(prop(c, 'wild'), 1), fixed: (c) => prop(first(cards(zone('named', { of: c }))), 'kind') });
    const wild = first(filter(cards(zone('mine', S2)), (c) => eq(prop(c, 'wild'), 1))) as E<Comp>;
    const g = game({ components: COMPS, zones: [{ ...pub('named'), on: ['tile', 'die', 'token', 'piece', 'card'] }], flow: seq(
      move(first(filter(all, (c) => eq(prop(c, 'wild'), 1))), zone('mine', S2)), set('a', count(F.options(wild, S1))),
      tuck(first(filter(all, (c) => eq(prop(c, 'kind'), 2))), 'named', wild), set('b', count(F.options(wild, S1))), set('c', yes(F.is(wild, 2, S1))),
      set('d', count(F.of(S1, flat(list<List<Comp>>(all, cards(zone('mine', S2)))), 2))),
    ) });
    expect(g.flags().slice(0, 4)).toEqual([3, 1, 1, 1]);
  });
});

describe('resources held as numbers: the same idea', () => {
  const K = [{ name: 'wood', initial: 1 }, { name: 'brick', initial: 0 }, { name: 'hybrid', initial: 1 }, { name: 'stone', initial: 2 }];
  const R = resources.define({ kinds: K, wild: { name: 'gold', initial: 1 }, standsFor: { hybrid: { as: ['wood', 'brick'] }, stone: { as: ['wood'], when: () => eq(counter('round'), 2) } } });
  const left = (g: ReturnType<typeof game>) => ['wood', 'brick', 'hybrid', 'stone', 'gold'].map((k) => g.s.counters[`${k}@s1`]);
  it('a two-kind resource pays once; a kind may stand for another only while something is so', () => {
    const g = game({ counters: R.counters(), flow: seq(
      set('a', yes(R.has(S1, { wood: 2, brick: 1 }))), set('b', yes(R.has(S1, { wood: 2, brick: 2 }))), set('c', yes(R.has(S1, { wood: 4 }))), set('round', lit(2) as E<Num>), set('d', yes(R.has(S1, { wood: 5 }))), set('e', yes(R.has(S1, { wood: 1, any: 5 }))),
    ) });
    expect(g.flags()).toEqual([1, 0, 0, 1, 0]);
  });
  it('asks which to use when there is a choice, never leaving the rest unpayable', () => {
    const g = game({ counters: R.counters(), flow: seq(R.pay(S1, { wood: 2 }), stop) });
    expect(g.options()).toEqual([0, 1]); // how many of the hybrid; the gold pays otherwise
    g.pick(0);
    expect(left(g)).toEqual([0, 0, 1, 2, 0]);
    const h = game({ counters: R.counters(), flow: seq(R.pay(S1, { wood: 2, brick: 1 }), stop) });
    h.pick(1); // hybrid for wood, so gold must go for brick
    expect(left(h)).toEqual([0, 0, 0, 2, 0]);
  });
});

describe('scoring.groups: once or many times', () => {
  const cfg = { kinds: 3, each: [0, 1, 3, 6, 10] };
  it('many: it scores in every group it fits; once: the best way of sharing out', () => {
    const items: [number[], number][] = [[[1], 1], [[1], 1], [[2], 1], [[1, 2], 1], [[1, 2, 3], 1]];
    expect(bestGroups({ ...cfg, counts: 'many' }, items)).toBe(10 + 6 + 1);
    expect(bestGroups({ ...cfg, counts: 'once' }, items)).toBe(10 + 1);
  });
  it('sets, complete sets and worth', () => {
    expect(bestGroups({ kinds: 3, counts: 'once', sets: [0, 1, 3, 7] }, [[[1], 1], [[1, 2], 1], [[1, 3], 1]])).toBe(7);
    expect(bestGroups({ kinds: 3, counts: 'once', full: [{ kinds: [1, 2], points: 5 }] }, [[[1], 2], [[1, 2], 2]])).toBe(10);
  });
  it('refuses to guess which', () => {
    expect(() => scoring.groups({ ...cfg } as GroupsConfig)).toThrow(/'once' or 'many'/);
  });
  it('scores components in a pack, whatever they are', () => {
    const once = scoring.groups({ ...cfg, counts: 'once' }), many = scoring.groups({ ...cfg, counts: 'many', name: 'many' });
    const g = game({ components: COMPS, hooks: { ...once.hooks, ...many.hooks }, flow: seq(set('a', once.points(all, (c) => W.options(c, S1))), set('b', many.points(all, (c) => W.options(c, S1))), set('c', many.points(all, (c) => W.options(c, S1), { worth: (c) => W.worth(c, S1) }))) });
    // Kind 1: tile, token, wild; kind 2: die, token, wild; kind 3: card, wild (the card is worth 3).
    expect(g.flags().slice(0, 3)).toEqual([8, 15, 22]);
  });
});

// The sums against trying every way, over a few hundred small cases from a fixed sequence.
describe('checked against trying every way', () => {
  let n = 7;
  const rnd = (k: number) => (n = (n * 1103515245 + 12345) % 2147483648) % k;
  const items = (most: number): [number[], number][] => Array.from({ length: rnd(most + 1) }, () => [[1, 2, 3].filter(() => rnd(2)), 1 + rnd(3)]);
  const every = (l: [number[], number][], f: (got: number[]) => void, got = [0, 0, 0], i = 0): void => {
    if (i === l.length) return f(got);
    for (const k of l[i][0].length ? l[i][0] : [0]) every(l, f, got.map((g, j) => g + (j === k - 1 ? l[i][1] : 0)), i + 1);
  };
  it('fewestMissing and bestGroups agree with it', () => {
    for (let t = 0; t < 300; t++) {
      const l = items(6), need = [rnd(4), rnd(4), rnd(4)];
      let miss = 99, best = -99;
      const conf: GroupsConfig = { kinds: 3, counts: 'once', each: [0, 1, 4, 5], sets: [0, 0, 2, 6] };
      every(l, (got) => {
        miss = Math.min(miss, need.reduce((a, b, i) => a + Math.max(0, b - got[i]), 0));
        best = Math.max(best, bestGroups(conf, got.map((g, i) => [[i + 1], g])));
      });
      expect(fewestMissing(l, need)).toBe(miss);
      expect(bestGroups(conf, l)).toBe(best);
    }
  });
  it('resources with standsFor: has() agrees with it, and every payment offered can be finished', () => {
    const names = ['p', 'q', 'r', 'pq', 'any'];
    for (let t = 0; t < 40; t++) {
      const have = names.map(() => rnd(3)), need = [rnd(3), rnd(3), rnd(3)];
      const R = resources.define({ kinds: names.map((name, i) => ({ name, initial: have[i] })), standsFor: { pq: { as: ['p', 'q'] }, any: { as: ['p', 'q', 'r'] } } });
      const cost = { p: need[0], q: need[1], r: need[2] };
      const reach = [[1], [2], [3], [1, 2], [1, 2, 3]];
      const can = fewestMissing(have.flatMap((h, i) => Array.from({ length: h }, (): [number[], number] => [reach[i], 1])), need) === 0;
      const g = game({ counters: R.counters(), flow: seq(set('a', yes(R.has(S1, cost))), stop) });
      expect(g.flags()[0]).toBe(can ? 1 : 0);
      if (!can) continue;
      const p = game({ counters: R.counters(), flow: seq(R.pay(S1, cost, { wilds: t % 2 ? 'choose' : 'shortfall' }), stop) });
      while (p.options()[0] !== 'end') p.pick(p.options()[rnd(p.options().length)]);
      expect(names.reduce((a, k, i) => a + have[i] - (p.s.counters[`${k}@s1`] ?? 0), 0)).toBe(need[0] + need[1] + need[2]);
    }
  });
});
