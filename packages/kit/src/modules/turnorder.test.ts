// Turn order and the first player. Each case runs a tiny pack through the
// referee's Scenario and reads whose turn it is from who has a prompt.
// Cross-use: the first player marker is a die in one case and a token in another.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import type { ComponentDef, CounterDef, Stmt, VarDef, ZoneDef } from '@ludidux/core';
import {
  $, adjust, chooseOption, confirm, counter, definePack, endGame, eq, forEach, ge, list, lit, prompt, seats, seq, setCounter, setVar, transfer, v, when, zone,
  turnOrder, type E, type Seat,
} from '../index.js';

const box: ZoneDef = { name: 'box', shape: 'set', visibility: 'public' };
const counters: CounterDef[] = [
  { name: 'track', perSeat: true, initial: 0, kind: 'bookkeeping' },
  { name: 'turns', initial: 0, kind: 'bookkeeping' },
  { name: 'coins', perSeat: true, initial: 5, supply: 'bank' },
  { name: 'bank', initial: 50 },
];

function play(opts: { flow: Stmt; zones?: ZoneDef[]; components?: ComponentDef[]; vars?: VarDef[]; seats?: number; seed?: string }) {
  const pack = definePack({
    id: 'ldx.test-turnorder', version: '0', players: { min: 2, max: 5 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: [box, ...(opts.zones ?? [])], components: opts.components ?? [], counters, vars: opts.vars, flow: seq(opts.flow, endGame(seats())),
  });
  const g = Scenario.given(pack, { seats: opts.seats ?? 3, seed: opts.seed });
  /** The seat whose turn it is (the one seat with a prompt). */
  const who = () => {
    const w = g.state.seats.filter((s) => g.prompt(s));
    expect(w.length).toBe(1);
    return w[0];
  };
  /** Play n turns with this answer, returning who played them. */
  const turns = (n: number, answer: string | true = true) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const s = who();
      out.push(s);
      g.play(s, answer);
    }
    return out;
  };
  return { g, who, turns };
}

const go = (s: E<Seat>) => prompt(s, confirm(), 'ok');
const S = (s: string) => lit(s) as unknown as E<Seat>;

describe('first player marker', () => {
  it('starts with a seat, takes the marker from the box, and passes it to the left each round', () => {
    const T = turnOrder.define({ marker: true });
    const { g, turns } = play({
      zones: T.zones(), vars: T.vars(),
      components: [{ slot: 'starter', type: 'die', count: 1, zone: 'box', faces: [{}, {}, {}, {}, {}, {}] } as ComponentDef],
      flow: seq(T.start(undefined, { markerFrom: zone('box') }), T.round(go), T.passMarker(), T.round(go), T.passMarker('back'), T.round(go)),
    });
    expect(g.slots('firstPlayer@s1')).toEqual(['starter']);
    expect(turns(3)).toEqual(['s1', 's2', 's3']);
    expect(g.slots('firstPlayer@s2')).toEqual(['starter']);
    expect(turns(3)).toEqual(['s2', 's3', 's1']);
    expect(turns(3)).toEqual(['s1', 's2', 's3']);
    expect(g.slots('firstPlayer@s1')).toEqual(['starter']);
    expect(g.state.result).toBeDefined();
  });

  it('a seat takes the marker; the last player becomes first; counterclockwise play', () => {
    const T = turnOrder.define({ direction: -1 });
    const { turns } = play({
      vars: T.vars(), seats: 4,
      flow: seq(T.start(S('s2')), T.round(go), T.setFirst(S('s4')), T.round(go), T.passMarker('last'), T.round(go)),
    });
    expect(turns(4)).toEqual(['s2', 's1', 's4', 's3']);
    expect(turns(4)).toEqual(['s4', 's3', 's2', 's1']);
    expect(turns(4)).toEqual(['s1', 's4', 's3', 's2']);
  });

  it('a random first player is the same for the same seed and moves with the seed', () => {
    const T = turnOrder.define();
    const firsts = ['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => {
      const { who } = play({ vars: T.vars(), seed, flow: seq(T.start('random'), T.round(go)) });
      return who();
    });
    const again = play({ vars: T.vars(), seed: 'a', flow: seq(T.start('random'), T.round(go)) }).who();
    expect(again).toBe(firsts[0]);
    expect(new Set(firsts).size).toBeGreaterThan(1);
  });
});

describe('setting the order', () => {
  const marks = (vals: number[]): Stmt => seq(...vals.map((x, i) => setCounter('track', S(`s${i + 1}`), x)));

  it('by a track, furthest first; ties keep their previous order, or swap round', () => {
    const T = turnOrder.define();
    const U = turnOrder.define({ name: 'other' });
    const { g, turns } = play({
      vars: [...T.vars(), ...U.vars()],
      flow: seq(T.start(), U.start(), marks([2, 5, 2]),
        T.setBy((s) => counter('track', s), { desc: true }), U.setBy((s) => counter('track', s), { desc: true, ties: 'reverse' }),
        T.round(go)),
    });
    expect(g.state.vars['turnOrder']).toEqual(['s2', 's1', 's3']);
    expect(g.state.vars['otherOrder']).toEqual(['s2', 's3', 's1']);
    expect(g.state.vars['turnFirst']).toBe('s2');
    expect(turns(3)).toEqual(['s2', 's1', 's3']);
  });

  it('last place goes first (lowest first); snake order reverses the round; position reads where a seat is', () => {
    const T = turnOrder.define();
    const { g, turns } = play({
      vars: T.vars(),
      flow: seq(T.start(), marks([7, 3, 9]), T.setBy((s) => counter('track', s)), T.round(go), T.reverseOrder(), T.round(go),
        forEach(seats(), (s) => setCounter('track', s, T.position(s))), T.round(go)),
    });
    expect(turns(3)).toEqual(['s2', 's1', 's3']);
    expect(turns(3)).toEqual(['s3', 's1', 's2']);
    expect([g.counter('track', 's1'), g.counter('track', 's2'), g.counter('track', 's3')]).toEqual([2, 3, 1]);
  });

  it('an order worked out elsewhere (picked turn order spaces) is used as given', () => {
    const T = turnOrder.define();
    const { turns } = play({ vars: T.vars(), flow: seq(T.start(), T.setTo(list(S('s3'), S('s1'), S('s2'))), T.round(go)) });
    expect(turns(3)).toEqual(['s3', 's1', 's2']);
  });

  it('open bids in turn order, highest first, ties keep the old order; the winner pays the bid to the supply', () => {
    const T = turnOrder.define();
    const { g, who } = play({
      vars: T.vars(),
      flow: seq(T.start(), T.bid({ max: (s) => counter('coins', s), pay: (s, amount) => transfer(amount, 'coins', s, 'supply') }), T.round(go)),
    });
    expect(who()).toBe('s1');
    expect(g.options('s1')).toEqual([0, 1, 2, 3, 4, 5]);
    g.play('s1', 2).play('s2', 3).play('s3', 2);
    expect(g.state.vars['turnOrder']).toEqual(['s2', 's1', 's3']);
    expect([g.counter('coins', 's1'), g.counter('coins', 's2'), g.counter('coins', 's3')]).toEqual([3, 2, 3]);
    expect(who()).toBe('s2');
  });

  it('sealed bids are made at the same time and stay hidden until everyone has bid', () => {
    const T = turnOrder.define();
    const { g } = play({ vars: T.vars(), flow: seq(T.start(), T.bid({ max: 4, sealed: true, ties: 'reverse' }), T.round(go)) });
    expect(g.state.seats.filter((s) => g.prompt(s)).length).toBe(3);
    g.play('s1', 4);
    // s2 cannot see s1's sealed bid, and no public bid is set yet.
    expect(g.view('s1').vars['turnBidSealed@s1']).toBe(4);
    expect(g.view('s2').vars['turnBidSealed@s1']).toBeUndefined();
    expect(JSON.stringify(g.view('s2').log)).not.toMatch(/"value":4/);
    expect(g.state.vars['turnBid@s1']).toBe(0);
    g.play('s3', 1).play('s2', 1);
    expect(g.state.vars['turnOrder']).toEqual(['s1', 's3', 's2']);
    expect([1, 2, 3].map((i) => g.state.vars[`turnBid@s${i}`])).toEqual([4, 1, 1]);
  });
});

describe('during play', () => {
  it('passing out of the round: turns go round until everyone has passed; the first to pass starts the next round', () => {
    const T = turnOrder.define();
    const act = (s: E<Seat>) => seq(prompt(s, chooseOption(list('act', 'pass')), 'what'), when(eq($('what'), 'pass'), T.pass(s)));
    const { g, who } = play({
      vars: T.vars(),
      flow: seq(T.start(), T.untilAllPass(act), T.setBy((s) => T.passedAt(s)), T.round(go)),
    });
    g.play('s1', 'act').play('s2', 'pass').play('s3', 'act');
    expect(who()).toBe('s1');
    g.play('s1', 'act');
    expect(who()).toBe('s3'); // s2 passed and is left out
    g.play('s3', 'pass');
    expect(g.status('s3')).toBe('passed');
    g.play('s1', 'act').play('s1', 'pass');
    expect(g.state.vars['turnOrder']).toEqual(['s2', 's3', 's1']);
    expect(g.status('s2')).toBe('active');
    expect(who()).toBe('s2');
  });

  it('skip a turn and take an extra turn within rounds', () => {
    const T = turnOrder.define();
    const act = (s: E<Seat>) => seq(prompt(s, chooseOption(list('plain', 'skipNext', 'again')), 'what'),
      when(eq($('what'), 'skipNext'), T.skip(T.next(s))), when(eq($('what'), 'again'), T.extraTurn(s)));
    const { g, turns } = play({ vars: T.vars(), flow: seq(T.start(), T.round(act), T.round(act)) });
    g.play('s1', 'skipNext'); // s2 loses its next turn
    expect(turns(1, 'again')).toEqual(['s3']);
    expect(turns(1, 'plain')).toEqual(['s3']); // the extra turn
    expect(turns(3, 'plain')).toEqual(['s1', 's2', 's3']);
    expect(g.state.result).toBeDefined();
  });

  it('continuous play: reverse direction, skip the next player, go again, choose who goes next', () => {
    const T = turnOrder.define();
    const act = (s: E<Seat>) => seq(
      prompt(s, chooseOption(list('plain', 'reverse', 'skip', 'again', 'give3', 'stop')), 'what'),
      adjust('turns', null, 1),
      when(eq($('what'), 'reverse'), T.reverse()),
      when(eq($('what'), 'skip'), T.skip(T.next(s))),
      when(eq($('what'), 'again'), T.extraTurn(s)),
      when(eq($('what'), 'give3'), T.nextIs(S('s3'))),
      when(eq($('what'), 'stop'), setVar('stop', null, 1)),
    );
    const { g, turns } = play({
      vars: [...T.vars(), { name: 'stop', initial: 0 }], seats: 4,
      flow: seq(T.start(), T.play(act, { until: eq(v('stop'), 1) })),
    });
    expect(turns(1, 'plain')).toEqual(['s1']);
    expect(turns(1, 'reverse')).toEqual(['s2']);
    expect(turns(1, 'plain')).toEqual(['s1']);
    expect(turns(1, 'skip')).toEqual(['s4']); // s3 is skipped
    expect(turns(1, 'plain')).toEqual(['s2']);
    expect(turns(1, 'again')).toEqual(['s1']);
    expect(turns(1, 'give3')).toEqual(['s1']);
    expect(turns(1, 'plain')).toEqual(['s3']);
    expect(turns(1, 'stop')).toEqual(['s2']);
    expect(g.state.result).toBeDefined();
    expect(g.counter('turns')).toBe(9);
  });

  it('seats that are out are left out of rounds, the marker and continuous play', () => {
    const T = turnOrder.define();
    const out = (s: E<Seat>) => ({ k: 'setStatus', seat: s, status: 'out' }) as Stmt;
    const { g, turns } = play({
      vars: T.vars(), seats: 4,
      flow: seq(T.start(), out(S('s2')), T.round(go), T.passMarker(), T.round(go)),
    });
    expect(turns(3)).toEqual(['s1', 's3', 's4']);
    expect(g.state.vars['turnFirst']).toBe('s3');
    expect(turns(3)).toEqual(['s3', 's4', 's1']);
  });
});



describe('referee', () => {
  it('a small game using every part passes the referee at 2 to 5 seats (secrecy, sealed copies, determinism)', async () => {
    const { simulate } = await import('@ludidux/referee');
    const { best, R } = await import('../index.js');
    const T = turnOrder.define({ marker: true });
    const act = (s: E<Seat>) => seq(
      prompt(s, chooseOption(list('score', 'pass', 'skipNext', 'again', 'reverse')), 'what'),
      when(eq($('what'), 'score'), transfer(1, 'vp', 'nowhere', s)),
      when(eq($('what'), 'pass'), T.pass(s)),
      when(eq($('what'), 'skipNext'), T.skip(T.next(s))),
      when(eq($('what'), 'again'), T.extraTurn(s)),
      when(eq($('what'), 'reverse'), T.reverse()),
    );
    const pack = definePack({
      id: 'ldx.test-turnorder-ref', version: '0', players: { min: 2, max: 5 }, rules: [{ id: 'R1', ref: 'test' }, { id: 'R2', ref: 'test' }, { id: 'R3', ref: 'test' }],
      zones: [box, ...T.zones()], vars: T.vars(),
      components: [{ slot: 'starter', type: 'token', count: 1, zone: 'box' }],
      counters: [...counters, { name: 'vp', perSeat: true, initial: 0 }],
      scoreCounter: 'vp',
      flow: seq(
        T.start('random', { markerFrom: zone('box') }),
        R('R1', seq(T.bid({ max: (s) => counter('coins', s), sealed: true, pay: (s, n) => transfer(n, 'coins', s, 'supply') }))),
        R('R2', seq(T.untilAllPass(act, { max: 6 }), T.setBy((s) => T.passedAt(s)), T.round(act), T.passMarker(), T.reverseOrder(), T.round(act))),
        R('R3', T.play((s) => seq(act(s), adjust('turns', null, 1)), { until: ge(counter('turns'), 8), max: 50 })),
        endGame(best(seats(), (s) => counter('vp', s))),
      ),
    });
    for (const n of [2, 3, 4, 5]) {
      const r = simulate(pack, { seats: n, games: 60, seed: `to${n}`, sealedEvery: 1, secrecyEvery: 1 });
      expect(r.failed, `${n} seats`).toEqual([]);
      expect(r.stats.rulesNeverFired).toEqual([]);
    }
  });
});
