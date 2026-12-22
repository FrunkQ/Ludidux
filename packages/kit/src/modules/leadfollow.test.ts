// The three helpers behind "one card, many jobs" games: limits that move and have exceptions, projects finished with parts, leading and following.
import { describe, expect, it } from 'vitest';
import { Runtime, applyAnswer, legalAnswers, newGame, type ComponentDef, type GameState, type Stmt, type VarDef, type ZoneDef } from '@ludidux/core';
import { abilities, add, cards, chooseOption, cond, count, counter, definePack, endGame, eq, filter, first, flat, isNull, leadFollow, limits, list, lit, move, projects, prompt, prop, seats, seq, setCounter, standsFor, transfer, zone, type Comp, type E, type List, type Num, type Seat } from '../index.js';

const S1 = lit('s1') as E<Seat>, S2 = lit('s2') as E<Seat>;
const FLAGS = ['a', 'b', 'c', 'd'];
const pub = (name: string, perSeat = false): ZoneDef => ({ name, shape: 'set', visibility: 'public', ...(perSeat ? { perSeat } : {}) });
const set = (name: string, n: E<Num>) => setCounter(name, null, n);
const yes = (e: E<boolean>) => cond<Num>(e, 1, 0);

function game(o: { zones: ZoneDef[]; components: ComponentDef[]; flow: Stmt; vars?: VarDef[]; B?: ReturnType<typeof abilities.define>; seats?: number }) {
  const pack = definePack({
    id: 'ldx.test-limits', version: '0', players: { min: 2, max: 3 }, rules: [{ id: 'R1', ref: 'test' }], zones: [pub('box'), ...o.zones], components: o.components,
    counters: [...FLAGS.map((name) => ({ name, kind: 'bookkeeping' as const })), { name: 'level', perSeat: true, kind: 'bookkeeping' as const }, { name: 'rank', perSeat: true }, { name: 'goes', perSeat: true }],
    vars: [...(o.vars ?? []), ...(o.B?.vars ?? [])], triggers: o.B?.triggers ?? [], hooks: { ...o.B?.hooks }, flow: seq(o.flow, endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s: GameState = newGame(rt, 'limits', o.seats ?? 2);
  const id = (slot: string) => Object.values(s.components).find((c) => c.slot === slot)!.id;
  const name = (c: unknown) => (typeof c === 'string' && c in s.components ? s.components[c].slot : c);
  const options = (seat: string) => legalAnswers(s, seat).map((a) => name(a.choice));
  const pick = (seat: string, ...cs: unknown[]) => { for (const c of cs) { const a = legalAnswers(s, seat).find((x) => name(x.choice) === c); if (!a) throw new Error(`${seat} cannot answer ${String(c)}: ${options(seat).join(', ')}`); applyAnswer(rt, s, a); } };
  return { s, id, options, pick, flags: () => FLAGS.map((f) => s.counters[f] ?? 0), in: (z: string) => s.zones[z].items.map((c) => s.components[c].slot).sort() };
}
const stop = prompt(S1, chooseOption(list(lit('end'))), 'end');

describe('limits: at most so many, with exceptions', () => {
  // Any component counts: one is a tile, one a die-like token.
  const comp = (slot: string, kind: number, type = 'card'): ComponentDef => ({ slot, type, count: 1, zone: 'box', props: { kind } });
  const components = [comp('a1', 1), comp('a2', 1, 'tile'), comp('b1', 2), comp('b2', 2, 'token'), comp('free', 4), comp('c1', 3), comp('c2', 3)];
  const byKind = (k: number) => (c: E<Comp>) => eq(prop(c, 'kind'), k);
  const at = (slot: number, k: number, from = zone('box')) => ({ k: 'nth', list: filter(cards(from), byKind(k)), i: lit(slot) }) as unknown as E<Comp>;
  const L = limits.define({
    items: (s) => cards(zone('crew', s)), most: (s) => add(1, counter('level', s)), takes: (c) => cond<Num>(byKind(4)(c), 0, 1),
    share: [{ a: byKind(1), b: byKind(2) }], sameAtMost: { same: (c) => prop(c, 'kind'), most: 2 },
  });
  const zones = [pub('crew', true), pub('out')];
  const take = (k: number) => L.take(S1, at(0, k), zone('crew', S1));

  it('follows a limit that moves', () => {
    const g = game({ zones, components, flow: seq(take(3), set('a', L.room(S1)), take(3), set('b', count(cards(zone('crew', S1)))), setCounter('level', S1, 1), take(3), set('c', L.used(S1)), set('d', L.room(S2))) });
    expect(g.flags()).toEqual([0, 1, 2, 1]);
  });
  it('lets a component that takes no space in when full, and two that share one space', () => {
    const g = game({ zones, components, flow: seq(take(1), take(4), set('a', L.used(S1)), set('b', yes(L.fits(S1, at(0, 3)))), set('c', yes(L.fits(S1, at(0, 2)))), take(2), take(2), set('d', L.used(S1)), stop) });
    expect(g.flags()).toEqual([1, 0, 1, 1]);
    expect(g.in('crew@s1')).toEqual(['a1', 'b1', 'free']);
  });
  it('caps how many are alike whatever the space', () => {
    const g = game({ zones, components: [...components, comp('c3', 3)], flow: seq(setCounter('level', S1, 9), take(3), take(3), set('a', count(L.fitting(S1, cards(zone('box'))))), take(3), set('b', L.used(S1))) });
    expect(g.flags().slice(0, 2)).toEqual([5, 2]);
  });
  it('gives up components after the limit drops, never asking for one that takes no space', () => {
    const g = game({ zones, components, flow: seq(setCounter('level', S1, 3), take(1), take(2), take(1), take(2), take(4), take(3), set('a', L.used(S1)), setCounter('level', S1, 0), set('b', L.over(S1)), L.trim(S1, { to: zone('out') }), stop) });
    expect(g.flags().slice(0, 2)).toEqual([3, 2]);
    expect(g.options('s1')).not.toContain('free');
    // One of a pair frees nothing by itself; its partner then does.
    g.pick('s1', 'a1', 'b1', 'c1');
    expect(g.options('s1')).toEqual(['end']);
    expect(g.in('crew@s1')).toEqual(['a2', 'b2', 'free']);
  });
});

describe('projects: finished when enough matching parts are under them', () => {
  const work = (slot: string, kind: number, need: number, type = 'card'): ComponentDef => ({ slot, type, count: 1, zone: 'box', props: { work: 1, kind, need } });
  const part = (slot: string, kind: number): ComponentDef => ({ slot, type: 'part', count: 1, zone: 'box', props: { kind } });
  const components = [work('w1', 1, 2), work('w2', 1, 1, 'board'), work('w0', 2, 0), part('p1', 1), part('p2', 1), part('p3', 2), { slot: 'site', type: 'site', count: 1, zone: 'sites', props: { kind: 1, plots: 2 } }];
  const all = flat(list<List<Comp>>(cards(zone('box')), cards(zone('hand', S1)), cards(zone('hand', S2)), cards(zone('projects', S1))));
  const works = (n: number, kind = 1) => first(filter(all, (c) => ({ k: 'op', op: 'and', args: [eq(prop(c, 'work'), 1), eq(prop(c, 'need'), n), eq(prop(c, 'kind'), kind)] }) as E<boolean>)) as E<Comp>;
  const partsTo = (s: E<Seat>) => move(filter(cards(zone('box')), (c) => isNull(prop(c, 'work'))), zone('hand', s));
  const base: ZoneDef[] = [pub('sites'), pub('deeds', true), pub('spent'), { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true }];

  it('asks for the project only when several fit, finishes on the last part, and its power then works', () => {
    const P = projects.define({ types: ['card', 'board'], onFinish: (s) => B.fire('built', { seat: s }) });
    const zones = [...base, ...P.zones()];
    const B = abilities.define({ zones, inPlay: [P.names.done], abilities: [{ id: 'up', on: 'built', cards: () => lit(true) as E<boolean>, do: (it) => transfer(1, 'rank', 'supply', it.owner) }] });
    const g = game({ zones, components, B, flow: seq(B.turnStart(S1), partsTo(S1), P.start(S1, works(2)), P.start(S1, works(1)), set('a', count(P.usable(S1, cards(zone('hand', S1))))), P.addOne(S1, cards(zone('hand', S1))), P.addOne(S1, cards(zone('hand', S1))), set('b', P.lacking(first(P.active(S1)) as E<Comp>)), P.addOne(S1, cards(zone('hand', S1))), stop) });
    expect(g.options('s1')).toEqual(['p1', 'p2']); // p3 is another kind
    g.pick('s1', 'p1');
    expect(g.options('s1')).toEqual(['w1', 'w2']);
    g.pick('s1', 'w2');
    expect(g.in('finished@s1')).toEqual(['w2']);
    expect(g.s.counters['rank@s1']).toBe(1);
    g.pick('s1', 'p2'); // only w1 left: not asked
    expect(g.in(`parts@${g.id('w1')}`)).toEqual(['p2']);
    expect(g.options('s1')).toEqual(['end']); // nothing left that fits, so the last addOne asks nothing
    expect(g.flags().slice(0, 2)).toEqual([2, 1]);
  });
  it('one that needs no parts is finished as it is started', () => {
    const P = projects.define({ types: ['card'] });
    const g = game({ zones: [...base, ...P.zones()], components, flow: seq(P.start(S1, works(0, 2)), stop) });
    expect(g.in('finished@s1')).toEqual(['w0']);
  });
  it('takes a foundation from a supply that runs out, reads the need from it, hands it over, and lets another seat help', () => {
    const P = projects.define({
      types: ['card', 'board'], need: (_p, b) => prop(b, 'plots'), spent: () => zone('spent'),
      base: { from: zone('sites'), fits: (b, p) => eq(prop(b, 'kind'), prop(p, 'kind')), to: (s) => zone('deeds', s) },
    });
    const help = P.addOne(S2, cards(zone('hand', S2)), { among: P.active(S1) });
    const g = game({ zones: [...base, ...P.zones()], components, flow: seq(partsTo(S2), P.start(S1, works(1)), set('a', P.lacking(first(P.active(S1)) as E<Comp>)), set('b', yes(P.canStart(works(2)))), P.start(S1, works(2)), help, help, stop) });
    expect(g.flags().slice(0, 2)).toEqual([2, 0]);
    expect(g.in('projects@s1')).toEqual(['w2']);
    g.pick('s2', 'p1', 'p2');
    expect([g.in('finished@s1'), g.in('deeds@s1'), g.in('spent')]).toEqual([['w2'], ['site'], ['p1', 'p2']]);
  });
});

describe('leadFollow: lead with your own card, the others may follow', () => {
  const card = (slot: string, kind: number, owner: number): ComponentDef => ({ slot, type: 'card', count: 1, zone: 'box', props: { owner, ...(kind ? { kind } : { wild: 1 }) } });
  const zones: ZoneDef[] = [pub('pool'), pub('crew', true), { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true }];
  const W = standsFor.define({ kinds: 3, own: (c) => prop(c, 'kind'), any: (c) => eq(prop(c, 'wild'), 1) });
  const make = (over: Partial<Parameters<typeof leadFollow.define>[0]> = {}) => leadFollow.define({
    from: (s) => cards(zone('hand', s)), actions: 3, standsFor: W.options, setAsWild: { size: 2, same: (c) => prop(c, 'kind') },
    run: (s, a) => seq(transfer(1, 'goes', 'supply', s), set('a', a)), extra: (s, a) => count(filter(cards(zone('crew', s)), (c) => eq(prop(c, 'kind'), a))),
    pass: (s) => transfer(1, 'rank', 'supply', s), after: () => zone('pool'), ...over,
  });
  const deal = (n: number) => seq(...Array.from({ length: n }, (_, i) => move(filter(cards(zone('box')), (c) => eq(prop(c, 'owner'), i + 1)), zone('hand', lit(`s${i + 1}`) as E<Seat>))));
  const play = (components: ComponentDef[], F = make(), before: Stmt = seq(), n = 3) => game({ zones: [...zones, ...F.zones()], components, vars: F.vars(), seats: n, flow: seq(deal(n), before, F.turn(S1), stop) });
  const goes = (g: ReturnType<typeof game>) => ['s1', 's2', 's3'].map((s) => g.s.counters[`goes@${s}`] ?? 0);

  it('only matches and wilds may follow; a helper gives a go to a seat that passed; cards are cleared away', () => {
    const g = play([card('l2', 2, 1), card('m2', 2, 2), card('m1', 1, 2), card('w', 0, 2), card('n3', 3, 3), card('help', 2, 9), card('help3', 3, 9)], make(), move(filter(cards(zone('box')), (c) => eq(prop(c, 'owner'), 9)), zone('crew', S3())));
    g.pick('s1', 'play', 'l2');
    g.pick('s2', 'play');
    expect(g.options('s2')).toEqual(['m2', 'w']);
    g.pick('s2', 'm2');
    expect(g.options('s3')).toEqual(['pass']);
    g.pick('s3', 'pass');
    expect(goes(g)).toEqual([1, 1, 1]); // seat 3 by its helper of that action only
    expect([g.in('pool'), g.s.counters['rank@s3'], g.s.counters.a]).toEqual([['l2', 'm2'], 1, 2]);
  });
  it('a wild, or a set of one kind, names any action', () => {
    const wild = play([card('w', 0, 1), card('m3', 3, 2)], make(), seq(), 2);
    wild.pick('s1', 'play', 'w', 3);
    expect(wild.options('s2')).toEqual(['play', 'pass']);
    const two = play([card('x', 1, 1), card('y', 1, 1), card('z', 2, 1), card('p', 2, 2), card('q', 2, 2)], make(), seq(), 2);
    two.pick('s1', 'set');
    expect(two.options('s1')).toEqual(['x', 'y']);
    two.pick('s1', 'x', 'y', 3);
    expect(two.options('s2')).toEqual(['set', 'pass']);
    two.pick('s2', 'set', 'p', 'q');
    expect([goes(two), two.in('pool')]).toEqual([[1, 1, 0], ['p', 'q', 'x', 'y']]);
  });
  it('a leader who passes ends it; one who must lead may pass only with nothing to lead', () => {
    const g = play([card('l', 1, 1), card('m', 1, 2)]);
    g.pick('s1', 'pass');
    expect([g.options('s1'), goes(g), g.s.counters['rank@s1']]).toEqual([['end'], [0, 0, 0], 1]);
    expect(play([card('l', 1, 1)], make({ leaderPass: false })).options('s1')).toEqual(['play']);
    expect(play([card('l', 1, 2)], make({ leaderPass: false })).options('s1')).toEqual(['pass']);
  });
  it('refuses an action with nothing to do', () => {
    expect(() => make({ run: { 1: () => seq(), 2: () => seq() } })).toThrow(/no run for action 3/);
  });
});
function S3(): E<Seat> { return lit('s3') as E<Seat>; }
