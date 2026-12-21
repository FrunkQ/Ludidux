// Tracks with bonuses. Each case uses a different kind of track: a per-seat
// fame ladder, a shared temperature track, a score track that is the score
// itself and goes round again, a time track that sets turn order.
import { describe, expect, it } from 'vitest';
import { Runtime, newGame, type CounterDef, type GameState, type Stmt, type VarDef } from '@ludidux/core';
import { counter, definePack, endGame, seats, lit, seatOrder, eachSeat, seq, transfer, ending, tracks, type E, type Seat } from '../index.js';

const Q = (name: string): CounterDef => ({ name, perSeat: true, initial: 0, min: 0, max: 9999 });
const S = (id: string) => lit(id) as unknown as E<Seat>;

function play(T: tracks.Track | tracks.Track[], flow: Stmt, opts: { counters?: CounterDef[]; vars?: VarDef[]; seats?: number } = {}) {
  const Ts = Array.isArray(T) ? T : [T];
  const pack = definePack({
    id: 'ldx.test-tracks', version: '0', players: { min: 1, max: 6 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: [], components: [],
    counters: [...(opts.counters ?? [Q('vp'), Q('coins')]), ...Ts.flatMap((t) => t.counters())],
    vars: [...Ts.flatMap((t) => t.vars()), ...(opts.vars ?? [])], flow: seq(flow, endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s = newGame(rt, 'tracks', opts.seats ?? 3) as GameState;
  const c = (name: string) => s.seats.map((x) => s.counters[`${name}@${x}`] ?? s.counters[`${name}:${x}`] ?? 0);
  const events = (name: string) => s.log.filter((e) => e.op === 'event' && e.data.event === name);
  return { s, c, events };
}

const vp = (n: number) => (s: E<Seat>) => transfer(n, 'vp', 'nowhere', s);

describe('a marker per seat, bonuses at spaces', () => {
  it('gives a reach bonus once per seat, even after dropping back and returning; each-pass bonuses come again', () => {
    const fame = tracks.define({ name: 'fame', last: 10, spaces: [{ at: 3, then: vp(1) }, { at: 3, when: 'each pass', then: (s) => transfer(1, 'coins', 'nowhere', s) }] });
    const g = play(fame, seq(
      fame.advance(S('s1'), 4), fame.retreat(S('s1'), 2), fame.advance(S('s1'), 2),
      fame.advance(S('s2'), 2),
    ));
    expect(g.c('fame')).toEqual([4, 2, 0]);
    expect(g.c('vp')).toEqual([1, 0, 0]);
    expect(g.c('coins')).toEqual([2, 0, 0]);
  });

  it('lets only the first seat to reach a space claim the big bonus; later seats get the smaller one', () => {
    const fame = tracks.define({ name: 'fame', last: 10, spaces: [{ at: 5, first: 'only', then: vp(5), later: vp(2), label: 'first to 5' }] });
    const g = play(fame, seq(fame.advance(S('s2'), 6), fame.advance(S('s1'), 5), fame.advance(S('s3'), 4)));
    expect(g.c('vp')).toEqual([2, 5, 0]);
    expect(g.events('trackBonus').map((e) => e.data.bonus)).toEqual(['first to 5', 'first to 5']);
  });

  it('stops at the last space; steps past the end score instead', () => {
    const lvl = tracks.define({ name: 'level', first: 1, last: 5, spaces: [{ at: 5, then: vp(3) }], past: (s, extra) => transfer(extra, 'vp', 'nowhere', s) });
    const g = play(lvl, seq(lvl.advance(S('s1'), 3), lvl.advance(S('s1'), 4), lvl.advance(S('s1'), 2)));
    // 1 -> 4, then 4 -> 5 (bonus 3) with 3 past the end, then 2 more past the end.
    expect(g.c('level')).toEqual([5, 1, 1]);
    expect(g.c('vp')).toEqual([3 + 3 + 2, 0, 0]);
  });

  it('lands exactly, drops below, and reads the number printed on the space', () => {
    const rep = tracks.define({
      name: 'rep', last: 6, start: 3, values: [0, 0, 1, 1, 2, 2, 3],
      spaces: [{ at: 5, when: 'land', then: vp(1) }, { at: 2, when: 'drop below', then: (s) => transfer(1, 'coins', s, 'supply', 'partial') }],
    });
    const g = play(rep, seq(
      rep.advance(S('s1'), 3), rep.retreat(S('s1'), 1),   // 3 -> 6 passes 5: no landing; back to 5 is down
      rep.advance(S('s2'), 2),                             // 3 -> 5 lands
      transfer(2, 'coins', 'nowhere', S('s3')), rep.moveTo(S('s3'), 0),   // 3 -> 0 drops below 2
      transfer(rep.value(S('s1')), 'vp', 'nowhere', S('s1')),          // s1 on 5: income 2
    ));
    expect(g.c('rep')).toEqual([5, 5, 0]);
    expect(g.c('vp')).toEqual([2, 1, 0]);
    expect(g.c('coins')).toEqual([0, 0, 1]);
  });
});

describe('one shared marker', () => {
  it('gives whoever raised it the bonuses and a point per step, stops at the top and can end the game', () => {
    const heat = tracks.define({
      name: 'heat', last: 8, perSeat: false,
      spaces: [{ at: 4, then: (s) => transfer(2, 'coins', 'nowhere', s) }],
      eachStep: (s, steps) => transfer(steps, 'vp', 'nowhere', s),
    });
    const g = play(heat, seq(
      ending.rounds({ turn: (s) => seq(heat.advance(s, 2), ending.triggerWhen(heat.atEnd(), 'end of round', s)) }),
      ending.end([(s) => counter('vp', s)]),
    ), { vars: ending.vars() });
    // Raises: s1 0->2, s2 2->4 (bonus), s3 4->6, s1 6->8 (top), s2 and s3 cannot raise it.
    expect(g.s.counters['heat']).toBe(8);
    expect(g.c('vp')).toEqual([4, 2, 2]);
    expect(g.c('coins')).toEqual([0, 2, 0]);
    expect(g.events('trackMoved')).toHaveLength(4);
    expect(g.s.result!.winners).toEqual(['s1']);
  });
});

describe('a score track that is the score itself', () => {
  it('moves the points through transfer and pays a lap bonus every 10 spaces, more than one in a big move', () => {
    const score = tracks.define({ name: 'score', counter: 'vp', quantity: true, last: 9, end: 'loop', spaces: [{ every: 10, when: 'each pass', then: (s) => transfer(1, 'coins', 'nowhere', s) }] });
    const g = play(score, seq(score.advance(S('s1'), 7), score.advance(S('s1'), 25), score.retreat(S('s1'), 5), score.advance(S('s1'), 4)));
    // 0 -> 7 -> 32 (passes 10, 20, 30) -> 27 -> 31 (passes 30 again).
    expect(g.c('vp')).toEqual([31, 0, 0]);
    expect(g.c('coins')).toEqual([4, 0, 0]);
    expect(g.s.log.filter((e) => e.op === 'counter' && String(e.data.key).startsWith('vp')).length).toBe(4);
  });

  it('pays a reach bonus at every 5th space only the first time', () => {
    const score = tracks.define({ name: 'score', counter: 'vp', quantity: true, last: 49, end: 'loop', spaces: [{ every: 5, then: (s) => transfer(1, 'coins', 'nowhere', s) }] });
    const g = play(score, seq(score.advance(S('s1'), 12), score.retreat(S('s1'), 8), score.advance(S('s1'), 11)));
    // 0 -> 12 (5, 10) -> 4 -> 15 (only 15 is new).
    expect(g.c('coins')).toEqual([3, 0, 0]);
  });
});

describe('turn order from a track', () => {
  it('orders seats by position, ties by who got there first or last', () => {
    const time = tracks.define({ name: 'time', last: 20 });
    const steps = seq(time.advance(S('s3'), 4), time.advance(S('s1'), 4), time.advance(S('s2'), 6));
    const record = (ties: 'first arrived first' | 'last arrived first', lowest: boolean) => {
      const g = play(time, seq(steps, eachSeat(seatOrder(time.order({ ties, lowest })), (s) => transfer(1, 'vp', 'nowhere', s))));
      return g.s.log.filter((e) => e.op === 'counter' && String(e.data.key).startsWith('vp')).map((e) => String(e.data.key).replace(/^vp[@:]/, ''));
    };
    expect(record('first arrived first', false)).toEqual(['s2', 's3', 's1']);
    expect(record('last arrived first', true)).toEqual(['s1', 's3', 's2']);
  });
});
