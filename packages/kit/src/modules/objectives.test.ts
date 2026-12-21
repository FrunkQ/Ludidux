// Objectives, goals and quests. Each part has a cross-use case on something
// that is not a card: secret objectives as tiles, a requirement met by dice
// showing faces, progress tokens on a goal token, shared goals as board tiles.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import type { ComponentDef, CounterDef, Stmt, ZoneDef } from '@ludidux/core';
import {
  definePack, endGame, eq, lit, lintPack, prop, seats, seq, zone, counter, top, prompt, confirm, transfer,
  objectives, resources, scoring, type E, type Seat,
} from '../index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;
const me = S('s1'), you = S('s2');
const Z = (name: string, extra: Partial<ZoneDef> = {}): ZoneDef => ({ name, shape: 'stack', visibility: 'hidden', ...extra });
const vp: CounterDef = { name: 'vp', perSeat: true, initial: 0, min: 0 };
const comp = (slot: string, type: string, zoneName: string, props: Record<string, number> = {}): ComponentDef => ({ slot, type, count: 1, zone: zoneName, props });

function play(opts: { zones: ZoneDef[]; components: ComponentDef[]; flow: Stmt; counters?: CounterDef[]; seats?: number }) {
  const pack = definePack({
    id: 'ldx.test-objectives', version: '0', players: { min: 2, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones, components: opts.components, counters: opts.counters ?? [vp], flow: seq(opts.flow, endGame(seats())),
  });
  return { pack, g: Scenario.given(pack, { seats: opts.seats ?? 2 }) };
}

describe('held goals: quests and contracts', () => {
  const R = resources.define({ kinds: [{ name: 'wood', initial: 3 }, { name: 'ore', initial: 1 }], wild: { name: 'gold', initial: 0 } });
  const Q = objectives.held({
    zones: { active: 'quests', done: 'questsDone' },
    needs: objectives.need.resources(R, { pay: true }),
    reward: objectives.reward.all(objectives.reward.points('vp'), objectives.reward.resources(R)),
    limit: 2,
  });
  const quests = [
    comp('q1', 'card', 'deck', { need_wood: 2, vp: 4, reward_ore: 1 }),
    comp('q2', 'card', 'deck', { need_ore: 2, vp: 6 }),
    comp('q3', 'card', 'deck', { need_wood: 1, need_any: 1, vp: 3 }),
  ];

  it('takes quests up to the limit, offers only the ones it can complete, pays to the supply and gains the reward', () => {
    const { g, pack } = play({
      zones: [Z('deck'), ...Q.zones()], components: quests, counters: [vp, ...R.counters()],
      flow: seq(Q.take(me, top(zone('deck'))), Q.take(me, top(zone('deck'))), Q.take(me, top(zone('deck'))), Q.completeOne(me)),
    });
    expect(lintPack(pack).filter((i) => i.code === 'counter-needs-transfer')).toEqual([]);
    // q3, q2 taken; q1 stays in the deck (limit 2). Only q3 can be paid (q2 needs 2 ore).
    expect(g.slots('quests@s1').sort()).toEqual(['q2', 'q3']);
    expect(g.slots('deck')).toEqual(['q1']);
    expect(g.options('s1')).toEqual(['q3']);
    g.play('s1', 'q3');
    // need_any: 1 is paid in kinds of the payer's choice: wood left 2, ore 1 -> how many wood (0..1).
    g.play('s1', 1);
    expect(g.slots('questsDone@s1')).toEqual(['q3']);
    expect([g.counter('wood', 's1'), g.counter('ore', 's1'), g.counter('vp', 's1')]).toEqual([1, 1, 3]);
  });

  it('completeAll finishes every quest it can, one after another, re-checking what is left to pay', () => {
    const { g } = play({
      zones: [Z('deck'), ...Q.zones()], components: quests.slice(0, 1).concat(comp('q4', 'card', 'deck', { need_wood: 2, vp: 1 })), counters: [vp, ...R.counters()],
      flow: seq(Q.take(me, top(zone('deck'))), Q.take(me, top(zone('deck'))), Q.completeAll(me)),
    });
    // 3 wood: the first quest paid (2 wood) leaves 1, so the second cannot be done.
    expect(g.slots('questsDone@s1').length).toBe(1);
    expect(g.slots('quests@s1').length).toBe(1);
    expect(g.counter('wood', 's1')).toBe(1);
  });

  it("optional: the seat may complete none", () => {
    const { g } = play({
      zones: [Z('deck'), ...Q.zones()], components: quests, counters: [vp, ...R.counters()],
      flow: seq(Q.take(me, top(zone('deck'))), Q.completeOne(me, { optional: true })),
    });
    expect(g.options('s1')).toEqual([[], ['q3']]);
    g.play('s1', []);
    expect(g.slots('quests@s1')).toEqual(['q3']);
    expect(g.counter('vp', 's1')).toBe(0);
  });
});

describe('held goals: secret objectives dealt at the start, scored at the end (tiles and dice)', () => {
  // Objective tiles: "have at least `need` dice showing the tile's face". Dice sit in each seat's pool.
  const O = objectives.held({
    secret: true,
    needs: objectives.need.items({ zone: 'pool', where: (d, g) => eq(prop(d, 'pips'), prop(g, 'face')) }),
  });
  const die = (slot: string, face: number): ComponentDef => ({ slot, type: 'die', count: 1, zone: 'box', props: { pips: face } });
  const tiles = [
    comp('t1', 'tile', 'objs', { face: 6, need: 2, vp: 5 }),
    comp('t2', 'tile', 'objs', { face: 1, need: 1, vp: 2 }),
    comp('t3', 'tile', 'objs', { face: 3, need: 1, vp: 4 }),
    comp('t4', 'tile', 'objs', { face: 2, need: 1, vp: 9 }),
  ];
  const zones = [Z('objs'), { name: 'pool', shape: 'set', visibility: 'public', perSeat: true } as ZoneDef, Z('box', { shape: 'set' }), ...O.zones()];

  it('draw 3, keep at least 2: only the holder sees them, the rest go to the bottom', () => {
    const { g } = play({ zones, components: tiles, flow: O.deal(me, zone('objs'), 3, { keep: 2 }) });
    expect(g.visibleSlots('s2', 'goalOffer@s1')).toEqual([null, null, null]);
    g.play('s1', 't4');
    g.play('s1', 't2');
    // A third is optional: stop.
    expect(g.options('s1')).toEqual([[], ['t3']]);
    g.play('s1', []);
    expect(g.slots('goals@s1').sort()).toEqual(['t2', 't4']);
    expect(g.visibleSlots('s2', 'goals@s1')).toEqual([null, null]);
    expect(g.slots('objs')).toEqual(['t3', 't1']);
  });

  it('end scoring: met ones score, unfinished ones lose their points (destination tickets)', () => {
    const { g } = play({
      zones, components: [...tiles, die('d1', 6), die('d2', 6), die('d3', 1)],
      counters: [{ name: 'vp', perSeat: true, initial: 0, min: -99 }],
      flow: seq(prompt(me, confirm(), 'go'), scoring.awardAll('vp', (s) => O.endPoints(s, { metAtEnd: true, unfinished: 'lose' }))),
    });
    g.arrange({ 'goals@s1': ['t1', 't2', 't3'], 'pool@s1': ['d1', 'd2', 'd3'] }, 'objs');
    g.play('s1', true);
    // t1 (two sixes) 5 + t2 (a one) 2 - t3 (no three) 4 = 3.
    expect(g.counter('vp', 's1')).toBe(3);
  });
});

describe('held goals: progress tokens on a goal (tokens as goals)', () => {
  const P = objectives.held({ needs: objectives.need.progress(), reward: objectives.reward.points('vp') });
  it('advance puts progress on it; completeAll finishes it the moment the steps are reached', () => {
    const { g } = play({
      zones: [Z('box', { shape: 'set' }), ...P.zones()],
      components: [comp('g1', 'token', 'box', { steps: 2, vp: 7 })],
      flow: seq(
        P.take(me, top(zone('box'))),
        P.advance(top(zone('goals', me))), P.completeAll(me),
        prompt(me, confirm(), 'look'),
        P.advance(top(zone('goals', me))), P.completeAll(me),
      ),
    });
    expect(g.slots('goals@s1')).toEqual(['g1']);
    g.play('s1', true);
    expect(g.slots('goalsDone@s1')).toEqual(['g1']);
    expect(g.counter('vp', 's1')).toBe(7);
  });
});

describe('held goals: one test per kind of goal', () => {
  const K = objectives.held({
    needs: objectives.need.byKind('kind', {
      1: objectives.need.amount((s) => counter('vp', s), 'need'),
      2: objectives.need.items({ zone: 'pool', atLeast: 2 }),
    }),
  });
  it('reads the kind printed on the goal; unknown kinds are never met', () => {
    const { g } = play({
      zones: [Z('box', { shape: 'set' }), { name: 'pool', shape: 'set', visibility: 'public', perSeat: true }, ...K.zones()],
      components: [comp('a', 'card', 'box', { kind: 1, need: 0 }), comp('b', 'card', 'box', { kind: 2 }), comp('c', 'card', 'box', { kind: 3 }), comp('x', 'cube', 'box'), comp('y', 'cube', 'box')],
      flow: seq(prompt(me, confirm(), 'go'), K.completeAll(me)),
    });
    g.arrange({ 'goals@s1': ['a', 'b', 'c'], 'pool@s1': ['x', 'y'] }, 'box');
    g.play('s1', true);
    expect(g.slots('goalsDone@s1').sort()).toEqual(['a', 'b']);
    expect(g.slots('goals@s1')).toEqual(['c']);
  });
});

describe('shared goals: milestones and public objectives (board tiles)', () => {
  const tileGoals = [comp('m1', 'tile', 'goals', { need: 3, vp: 5 }), comp('m2', 'tile', 'goals', { need: 1, vp: 2 })];
  const zones = [Z('goals', { shape: 'set', visibility: 'public' })];
  const C: CounterDef[] = [vp, { name: 'cities', perSeat: true, initial: 3, min: 0 }];
  const needs = objectives.need.amount((s) => counter('cities', s));

  it("'first': the first seat claims it and nobody after; a total limit caps all claims", () => {
    const M = objectives.shared({ zone: 'goals', needs, claim: 'first', counter: 'vp', totalLimit: 1 });
    const { g } = play({ zones, components: tileGoals, counters: C, flow: seq(M.claimOne(me), M.claimOne(you)) });
    expect(g.options('s1').sort()).toEqual(['m1', 'm2']);
    g.play('s1', 'm1');
    // s2 also has 3 cities, but the one claim allowed is used: nothing is asked.
    expect(g.prompt('s2')).toBeUndefined();
    expect([g.counter('vp', 's1'), g.counter('vp', 's2')]).toEqual([5, 0]);
  });

  it("'ranked': prizes fall by the order of claiming; a seat claims each goal once; end points read the claims", () => {
    const M = objectives.shared({ zone: 'goals', needs, claim: 'ranked', prizes: [5, 3], counter: 'vp' });
    const L = objectives.shared({ zone: 'goals', needs, claim: 'ranked', prizes: [5, 3] });
    const { g } = play({
      zones, components: tileGoals, counters: [...C, { name: 'later', perSeat: true, initial: 0, min: 0 }],
      flow: seq(M.claimAllSeats(), M.claimAll(me), scoring.awardAll('later', (s) => L.endPoints(s))),
    });
    // s1 claims m1 then m2 (5 + 5), s2 second on both (3 + 3); s1 cannot claim again.
    expect([g.counter('vp', 's1'), g.counter('vp', 's2')]).toEqual([10, 6]);
    expect([g.counter('later', 's1'), g.counter('later', 's2')]).toEqual([10, 6]);
  });

  it("scored only at the end: 'most' of what each goal measures, with the scoring helper's tie rules", () => {
    const M = objectives.shared({ zone: 'goals', needs, claim: 'each' });
    const { g } = play({
      zones, components: [comp('aw', 'tile', 'goals', { vp: 0 })], counters: [vp, { name: 'cities', perSeat: true, initial: 0, min: 0 }],
      seats: 3,
      flow: seq(
        transfer(4, 'cities', 'nowhere', me), transfer(2, 'cities', 'nowhere', you), transfer(2, 'cities', 'nowhere', S('s3')),
        scoring.awardAll('vp', (s) => M.atEnd(s, { most: (t) => counter('cities', t), prizes: [5, 2], ties: 'split' })),
      ),
    });
    // s1 first (5); s2 and s3 tie for second: (2 + 0) / 2 = 1 each.
    expect([g.counter('vp', 's1'), g.counter('vp', 's2'), g.counter('vp', 's3')]).toEqual([5, 1, 1]);
  });
});
