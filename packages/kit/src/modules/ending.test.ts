// End of game, tie-breaks and scoring patterns. Each helper has a cross-use
// case on something that is not a card: tiles running out, dice drafted into a
// pool, cubes in an area, tokens (marks) on a tile.
import { describe, expect, it } from 'vitest';
import { Runtime, newGame, type ComponentDef, type CounterDef, type GameState, type Stmt, type ZoneDef } from '@ludidux/core';
import {
  add, scoreChange, cards, cond, counter, definePack, endGame, eq, lit, marksOf, mark, prop, seats, seq, setFace, top, move, zone, ge,
  ending, scoring, deckSetup, type Comp, type E, type Num, type Seat, type Val,
} from '../index.js';

const BOX: ZoneDef = { name: 'box', shape: 'set', visibility: 'public' };
const C = (name: string): CounterDef => ({ name, perSeat: true, initial: 0, min: -999, max: 999 });

function play(opts: { flow: Stmt; zones?: ZoneDef[]; components?: ComponentDef[]; counters?: CounterDef[]; seats?: number }) {
  const pack = definePack({
    id: 'ldx.test-ending', version: '0', players: { min: 1, max: 6 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones ?? [], components: opts.components ?? [],
    counters: opts.counters ?? [C('score'), C('turns'), C('money')],
    vars: ending.vars(), flow: opts.flow,
  });
  const rt = new Runtime(pack);
  const s = newGame(rt, 'ending', opts.seats ?? 3) as GameState;
  const c = (name: string) => s.seats.map((x) => s.counters[`${name}@${x}`] ?? s.counters[`${name}:${x}`] ?? 0);
  const events = (name: string) => s.log.filter((e) => e.op === 'event' && e.data.event === name);
  return { s, c, events };
}

const S = (id: string) => lit(id) as unknown as E<Seat>;
/** Scores and money change by transfer (from nowhere, or back to it when negative): plain adjust is for bookkeeping only. */
const change = (c: string, s: E<Seat>, n: Val<Num>) => scoreChange(typeof n === 'number' ? (lit(n) as E<Num>) : n, c, s);
/** Seat s gains its own seat number in points each turn (s1 +1, s2 +2, s3 +3). */
const gain = (s: E<Seat>) => change('score', s, cond(eq(s, S('s1')), 1, cond(eq(s, S('s2')), 2, 3)));
const byScore = [(s: E<Seat>) => counter('score', s)];

describe('end of game: set off now, happens later', () => {
  it('finishes the round once someone reaches a score, so everyone has as many turns', () => {
    const g = play({
      flow: seq(
        ending.rounds({ turn: (s) => seq(change('turns', s, 1), gain(s), ending.triggerWhen(ge(counter('score', s), 5), 'end of round', s)) }),
        ending.end(byScore),
      ),
    });
    // s3 reaches 6 in round 2; s1 and s2 had already played round 2, so nobody plays more.
    expect(g.c('turns')).toEqual([2, 2, 2]);
    expect(g.s.result!.winners).toEqual(['s3']);
    expect(g.events('endTriggered')).toHaveLength(1);
  });

  it('gives every other player one more turn, or everyone one more turn', () => {
    const run = (then: ending.Then) => play({
      flow: seq(
        ending.rounds({ turn: (s) => seq(change('turns', s, 1), gain(s), ending.triggerWhen(ge(counter('score', s), 4), then, s)) }),
        ending.end(byScore),
      ),
    });
    // s2 reaches 4 on its second turn (round 2). Others one more: s3 (round 2) and s1 (round 3).
    expect(run('others one more turn').c('turns')).toEqual([3, 2, 2]);
    expect(run('everyone one more turn').c('turns')).toEqual([3, 3, 2]);
    expect(run('end of turn').c('turns')).toEqual([2, 2, 1]);
    // Play on one more full round after this one.
    expect(run({ rounds: 1 }).c('turns')).toEqual([3, 3, 3]);
    expect(run({ rounds: 1 }).events('lastRound')).toHaveLength(1);
  });

  it('cross-use: ends when a stack of tiles runs out (not a deck of cards)', () => {
    const g = play({
      zones: [{ name: 'stack', shape: 'stack', visibility: 'hidden' }, { name: 'board', shape: 'set', visibility: 'public', perSeat: true }],
      components: Array.from({ length: 5 }, (_, i) => ({ slot: `t${i}`, type: 'tile', shape: 'square' as const, count: 1, zone: 'stack' })),
      flow: seq(
        ending.rounds({ turn: (s) => seq(change('turns', s, 1), move(top(zone('stack')), zone('board', s)), ending.triggerWhen(ending.emptied(zone('stack')), 'end of turn', s)) }),
        ending.end([(s) => adjust0(s)]),
      ),
    });
    expect(g.c('turns')).toEqual([2, 2, 1]);
    expect(g.s.zones['stack'].items).toHaveLength(0);
  });

  it('lasts a fixed number of rounds and announces the last one', () => {
    const g = play({ flow: seq(ending.rounds({ rounds: 4, turn: (s) => change('turns', s, 1) }), ending.end(byScore)) });
    expect(g.c('turns')).toEqual([4, 4, 4]);
    expect(g.events('lastRound').map((e) => e.data.round)).toEqual([4]);
    expect(g.s.vars['endRound']).toBe(4);
  });
});

// A turn that changes nothing: tie-break tests set scores up front.
const adjust0 = (s: E<Seat>) => counter('turns', s);

describe('winners and tie-breaks', () => {
  const setup = (score: number[], money: number[], turns: number[]) =>
    seq(...[0, 1, 2].flatMap((i) => [change('score', S(`s${i + 1}`), score[i]), change('money', S(`s${i + 1}`), money[i]), change('turns', S(`s${i + 1}`), turns[i])]));
  const keys = [(s: E<Seat>) => counter('score', s), (s: E<Seat>) => counter('money', s), { key: (s: E<Seat>) => counter('turns', s), lowest: true }];

  it('cascades: most points, then most money, then fewest turns', () => {
    expect(play({ flow: seq(setup([9, 9, 3], [2, 1, 9], [5, 5, 5]), ending.end(keys)) }).s.result!.winners).toEqual(['s1']);
    expect(play({ flow: seq(setup([9, 9, 3], [2, 2, 9], [6, 5, 5]), ending.end(keys)) }).s.result!.winners).toEqual(['s2']);
  });
  it('shares the win when still tied, or gives it to nobody', () => {
    expect(play({ flow: seq(setup([9, 9, 3], [2, 2, 9], [5, 5, 5]), ending.end(keys)) }).s.result!.winners).toEqual(['s1', 's2']);
    expect(play({ flow: seq(setup([9, 9, 3], [2, 2, 9], [5, 5, 5]), ending.end(keys, { stillTied: 'nobody' })) }).s.result!.winners).toEqual([]);
  });
  it('breaks a last tie by turn order, and lowest score can win', () => {
    const later = { key: (s: E<Seat>) => ending.turnOrder(s, S('s2')) };
    // From s2: s2 0, s3 1, s1 2. s1 and s2 tied: s1 is later in turn order.
    expect(play({ flow: seq(setup([9, 9, 3], [0, 0, 0], [0, 0, 0]), ending.end([keys[0], later])) }).s.result!.winners).toEqual(['s1']);
    expect(play({ flow: seq(setup([9, 9, 3], [0, 0, 0], [0, 0, 0]), ending.end([{ key: keys[0] as never, lowest: true }])) }).s.result!.winners).toEqual(['s3']);
  });
  it('gives the same answer as an expression (winners) for use inside other rules', () => {
    expect(play({ flow: seq(setup([9, 9, 3], [2, 1, 9], [5, 5, 5]), endGame(ending.winners(keys))) }).s.result!.winners).toEqual(['s1']);
  });
});

describe('scoring patterns', () => {
  const score = (pointsOf: (s: E<Seat>) => E<number>, extra: Partial<Parameters<typeof play>[0]> = {}) =>
    play({ ...extra, zones: [...(extra.zones ?? []), BOX], flow: seq(...(extra.zones ? [deckSetup.dealByOwner(zone('box'), extra.zones[0].name)] : []), extra.flow ?? seq(), scoring.awardAll('score', pointsOf), endGame(seats())) }).c('score');

  it('majorities: first and second place, ties split rounded down, all, drop or none', () => {
    const amounts = [5, 5, 2];
    const amt = (s: E<Seat>) => cond(eq(s, S('s1')), amounts[0], cond(eq(s, S('s2')), amounts[1], amounts[2]));
    expect(score((s) => scoring.majority(s, amt, [10, 5]))).toEqual([7, 7, 0]);
    expect(score((s) => scoring.majority(s, amt, [10, 5], { ties: 'all' }))).toEqual([10, 10, 0]);
    expect(score((s) => scoring.majority(s, amt, [10, 5], { ties: 'drop' }))).toEqual([5, 5, 0]);
    expect(score((s) => scoring.majority(s, amt, [10, 5], { ties: 'none' }))).toEqual([0, 0, 0]);
    expect(score((s) => scoring.majority(s, amt, [10, 5, 2]))).toEqual([7, 7, 2]);
    // Fewest loses 6 (points taken away, never below zero by default).
    const ten = seq(...['s1', 's2', 's3'].map((x) => change('score', S(x), 10)));
    expect(score((s) => scoring.majority(s, amt, [-6], { fewest: true }), { flow: ten })).toEqual([10, 10, 4]);
    // Fewer than atLeast takes no place.
    expect(score((s) => scoring.majority(s, amt, [10, 5], { atLeast: 3 }))).toEqual([7, 7, 0]);
  });

  it('majorities read the counter they add to without changing the answer midway', () => {
    const g = play({ flow: seq(change('score', S('s1'), 3), change('score', S('s2'), 3), change('score', S('s3'), 1), scoring.awardAll('score', (s) => scoring.majority(s, (t) => counter('score', t), [4])), endGame(seats())) });
    expect(g.c('score')).toEqual([5, 5, 1]);
  });

  it('cross-use: majority of dice showing a six in each player\'s drafted pool', () => {
    const dice: ComponentDef[] = ['s1', 's1', 's2', 's3', 's3', 's3'].map((owner, i) => ({ slot: `d${i}`, type: 'die', shape: 'die' as const, count: 1, zone: 'box', props: { owner: Number(owner[1]) }, faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } })) }));
    const sixes = (s: E<Seat>) => scoring.each(cards(zone('pool', s)), 1, (d) => eq(prop(d, 'pips'), 6));
    const pts = score((s) => scoring.majority(s, sixes, [5, 2]), {
      zones: [{ name: 'pool', shape: 'set', visibility: 'public', perSeat: true }],
      components: dice,
      // s1 shows two sixes, s2 one, s3 three ones.
      flow: seq(setFace(cards(zone('pool', S('s1'))), 5), setFace(cards(zone('pool', S('s2'))), 5), setFace(cards(zone('pool', S('s3'))), 0)),
    });
    expect(pts).toEqual([5, 2, 0]);
  });

  it('scoring tables: 1/3/6/10, triangle numbers, per so many', () => {
    expect(score((s) => scoring.table(cond(eq(s, S('s1')), 2, cond(eq(s, S('s2')), 4, 9)), [0, 1, 3, 6, 10]))).toEqual([3, 10, 10]);
    expect(score((s) => scoring.table(cond(eq(s, S('s1')), 2, cond(eq(s, S('s2')), 4, 9)), [0, 1, 3, 6, 10], { beyond: 2 }))).toEqual([3, 10, 20]);
    expect(score((s) => scoring.triangle(cond(eq(s, S('s1')), 2, cond(eq(s, S('s2')), 4, 5))))).toEqual([3, 10, 15]);
    expect(score((s) => scoring.per(cond(eq(s, S('s1')), 2, cond(eq(s, S('s2')), 3, 10)), 3, 1))).toEqual([0, 1, 3]);
  });

  it('cross-use: sets of different terrains among tiles, full sets, groups of the same kind', () => {
    // s1: terrain 1 x3, 2 x2, 3 x1. s2: 1 x2. s3: nothing.
    const terrains: [string, number][] = [['s1', 1], ['s1', 1], ['s1', 1], ['s1', 2], ['s1', 2], ['s1', 3], ['s2', 1], ['s2', 1]];
    const tiles: ComponentDef[] = terrains.map(([owner, t], i) => ({ slot: `t${i}`, type: 'tile', shape: 'square' as const, count: 1, zone: 'box', props: { terrain: t, owner: Number(owner[1]) } }));
    const extra = { zones: [{ name: 'board', shape: 'set' as const, visibility: 'public' as const, perSeat: true }], components: tiles };
    const mine = (s: E<Seat>) => cards(zone('board', s));
    const terrain = (c: E<Comp>) => prop(c, 'terrain');
    // Sets of different kinds: {1,2,3} = 6, {1,2} = 3, {1} = 1.
    expect(score((s) => scoring.differentSets(mine(s), terrain, [0, 1, 3, 6]), extra)).toEqual([10, 2, 0]);
    expect(score((s) => scoring.fullSets(mine(s), terrain, [1, 2, 3]), extra)).toEqual([1, 0, 0]);
    expect(score((s) => scoring.fullSets(mine(s), terrain, [1, 2]), extra)).toEqual([2, 0, 0]);
    // Each terrain scored on its own: 3 -> 6, 2 -> 3, 1 -> 1.
    expect(score((s) => scoring.sameKind(mine(s), terrain, [0, 1, 3, 6]), extra)).toEqual([10, 3, 0]);
    // Pairs score 5.
    expect(score((s) => scoring.sameKind(mine(s), terrain, { every: 2, points: 5 }), extra)).toEqual([10, 5, 0]);
  });

  it('cross-use: a bonus per item held, read from a prop, a fixed number, or tokens on it', () => {
    const items: ComponentDef[] = [
      { slot: 'a', type: 'card', count: 1, zone: 'box', props: { vp: 3, owner: 1 } },
      { slot: 'b', type: 'cube', count: 1, zone: 'box', props: { vp: 1, owner: 1 } },
      { slot: 'c', type: 'tile', count: 1, zone: 'box', props: { vp: 0, owner: 2 } },
    ];
    const extra = { zones: [{ name: 'held', shape: 'set' as const, visibility: 'public' as const, perSeat: true, keep: ['marks' as const] }], components: items };
    const held = (s: E<Seat>) => cards(zone('held', s));
    expect(score((s) => scoring.each(held(s), 'vp'), extra)).toEqual([4, 0, 0]);
    expect(score((s) => scoring.each(held(s), 2), extra)).toEqual([4, 2, 0]);
    expect(score((s) => scoring.each(held(s), (c) => marksOf(c, 'egg')), { ...extra, flow: mark(cards(zone('held', S('s2'))), 'egg', 3) })).toEqual([0, 3, 0]);
    expect(score((s) => add(scoring.each(held(s), 'vp'), scoring.each(held(s), 1, (c) => eq(prop(c, 'vp'), 0))), extra)).toEqual([4, 1, 0]);
  });

  it('adds points through another step when the pack has one', () => {
    const calls: string[] = [];
    const via: scoring.Award = (c, s, p) => { calls.push(c); return change('money', s, p); };
    const g = play({ flow: seq(scoring.awardAll('score', () => lit(2) as never, { award: via }), endGame(seats())) });
    expect(g.c('money')).toEqual([2, 2, 2]);
    expect(g.c('score')).toEqual([0, 0, 0]);
    expect(calls.length).toBeGreaterThan(0);
  });
});

