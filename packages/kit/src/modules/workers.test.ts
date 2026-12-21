// Worker placement. Each case runs a tiny pack through the referee's Scenario.
// Cross-use cases: dice as workers on tile spaces (the face shown must reach the
// number printed on the space), cards in a row as action spaces, a neutral
// blocker, temporary workers.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import type { ComponentDef, CounterDef, Stmt, VarDef, ZoneDef } from '@ludidux/core';
import {
  definePack, endGame, eq, faceOf, ge, lit, ne, prop, seats, seq, transfer, zone, top, rollFace, cards, workers,
  type Comp, type E, type Seat,
} from '../index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;
const me = S('s1'), you = S('s2');
const comp = (slot: string, type: string, zoneName: string, props: Record<string, number> = {}, extra: Partial<ComponentDef> = {}): ComponentDef =>
  ({ slot, type, count: 1, zone: zoneName, props, ...extra });
const coins: CounterDef[] = [{ name: 'coins', perSeat: true, initial: 5, supply: 'bank' }, { name: 'bank', initial: 50 }];
const gain = (seat: E<Seat>, space: E<Comp>) => transfer(prop(space, 'gain'), 'coins', 'supply', seat);

function play(opts: { zones: ZoneDef[]; components: ComponentDef[]; flow: Stmt; vars?: VarDef[]; seats?: number }) {
  const pack = definePack({
    id: 'ldx.test-workers', version: '0', players: { min: 2, max: 3 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones, components: opts.components, counters: coins, vars: opts.vars, flow: seq(opts.flow, endGame(seats())),
  });
  const g = Scenario.given(pack, { seats: opts.seats ?? 2 });
  /** Slots of the workers on the space with this slot, oldest first. */
  const on = (space: string) => {
    const id = Object.keys(g.state.components).find((c) => g.state.components[c].slot === space)!;
    return g.slots(`occupants@${id}`);
  };
  return { g, on };
}

/** Two meeples per seat already in their pools (dealt by an owner prop at setup). */
const meeples = [comp('m1a', 'meeple', 'box', { owner: 1 }), comp('m1b', 'meeple', 'box', { owner: 1 }), comp('m2a', 'meeple', 'box', { owner: 2 }), comp('m2b', 'meeple', 'box', { owner: 2 })];
const setupPools = (W: workers.Workers): Stmt => seq(...[1, 2].map((n) => W.hire(S(`s${n}`), zone('box'), { n: 2, where: (w) => eq(prop(w, 'owner'), n) })));
const box: ZoneDef = { name: 'box', shape: 'set', visibility: 'public' };

describe('worker placement: action spaces that block', () => {
  it('takes turns placing; an occupied space is blocked; any-number spaces stay open; the space pays out; recall brings everyone home', () => {
    const W = workers.define({ spaceTypes: ['space'], onPlace: (seat, space) => gain(seat, space) });
    const { g, on } = play({
      zones: [box, W.spaceZone(), ...W.zones()],
      components: [...meeples, comp('wood', 'space', 'spaces', { gain: 1 }), comp('gold', 'space', 'spaces', { gain: 3 }), comp('forest', 'space', 'spaces', { gain: 1, capacity: 0 })],
      flow: seq(setupPools(W), W.rounds(), W.recall()),
    });
    expect(g.options('s1').sort()).toEqual(['forest', 'gold', 'wood']);
    g.play('s1', 'gold');
    expect(g.options('s2').sort()).toEqual(['forest', 'wood']); // gold is taken
    g.play('s2', 'forest');
    g.play('s1', 'forest'); // any number
    expect(g.options('s2').sort()).toEqual(['forest', 'wood']);
    g.play('s2', 'wood');
    expect([g.counter('coins', 's1'), g.counter('coins', 's2')]).toEqual([5 + 3 + 1, 5 + 1 + 1]);
    expect(g.state.result).toBeDefined();
    expect(on('forest')).toEqual([]);
    expect(g.slots('workers@s1').length + g.slots('workers@s2').length).toBe(4);
  });

  it('bumping: a full space takes the newcomer and sends the oldest other worker home; own workers are never bumped', () => {
    const W = workers.define({ spaceTypes: ['space'], bump: { to: 'home' }, onPlace: (seat, space) => gain(seat, space) });
    const { g, on } = play({
      zones: [box, W.spaceZone(), ...W.zones()],
      components: [...meeples, comp('gold', 'space', 'spaces', { gain: 2 })],
      flow: seq(setupPools(W), W.turn(me), W.turn(you), W.turn(me)),
    });
    g.play('s1', 'gold');
    g.play('s2', 'gold'); // bumps s1's worker home
    expect(on('gold').length).toBe(1);
    expect(g.slots('workers@s1').length).toBe(2);
    g.play('s1', 'gold'); // bumps s2's back
    expect(g.slots('workers@s2').length).toBe(2);
    expect(g.counter('coins', 's1')).toBe(9);
  });

  it('perPlayer and onePlayer limits come from the space; allowed closes spaces; pay goes through transfer', () => {
    const W = workers.define({
      spaceTypes: ['space'], capacity: 0,
      pay: (seat, space) => transfer(prop(space, 'fee'), 'coins', seat, 'supply', 'error'),
      allowed: (seat, space) => ne(prop(space, 'closed'), 1),
      onPlace: () => seq(),
    });
    const { g } = play({
      zones: [box, W.spaceZone(), ...W.zones()],
      components: [...meeples, comp('camp', 'space', 'spaces', { perPlayer: 1, fee: 0 }), comp('fort', 'space', 'spaces', { onePlayer: 1, fee: 2 }), comp('shut', 'space', 'spaces', { closed: 1 })],
      flow: seq(setupPools(W), W.turn(me), W.turn(me), W.turn(you)),
    });
    g.play('s1', 'camp');
    expect(g.options('s1')).toEqual(['fort']); // one of mine on camp already
    g.play('s1', 'fort');
    expect(g.counter('coins', 's1')).toBe(3);
    expect(g.options('s2')).toEqual(['camp']); // fort is s1's alone
  });
});

describe('worker placement on other components', () => {
  it('dice as workers on tile spaces: the face must reach the space, the seat picks the die, dice go back to a shared pool', () => {
    const W = workers.define({
      spaceTypes: ['tile'], chooseWorker: true,
      fits: (die, space) => ge(faceOf(die), prop(space, 'need')),
      onPlace: (seat, space) => gain(seat, space),
    });
    const die = (slot: string): ComponentDef => ({ slot, type: 'die', count: 1, zone: 'pool', faces: [1, 2, 3, 4, 5, 6].map((p) => ({ props: { pips: p } })) } as ComponentDef);
    const { g, on } = play({
      zones: [{ name: 'pool', shape: 'set', visibility: 'public' }, W.spaceZone(), ...W.zones()],
      components: [die('d1'), die('d2'), die('d3'), die('d4'), comp('low', 'tile', 'spaces', { need: 1, gain: 1 }), comp('high', 'tile', 'spaces', { need: 7, gain: 9 })],
      flow: seq(
        rollFace(cards(zone('pool'))),
        workers.define({ spaceTypes: ['tile'] }).hire(me, zone('pool'), { n: 2 }),
        W.turn(me),
        W.recall({ to: zone('pool') }),
      ),
    });
    expect(g.options('s1')).toEqual(['low']); // no die shows 7
    g.play('s1', 'low');
    expect(g.prompt('s1')!.options.length).toBe(2); // which die
    g.play('s1', g.options('s1')[0] as string);
    expect(g.counter('coins', 's1')).toBe(6);
    expect(on('low')).toEqual([]);
    expect(g.slots('pool').length).toBe(3);
  });

  it('several at once, resolved later in space order; a neutral blocker closes a space; temporary workers leave at recall', () => {
    const W = workers.define({ spaceTypes: ['card'], capacity: 3, several: true, onPlace: () => seq(), temporaryTo: zone('box') });
    const { g, on } = play({
      zones: [box, { name: 'blockers', shape: 'set', visibility: 'public' }, W.spaceZone('spaces'), ...W.zones()],
      components: [
        comp('w1', 'meeple', 'box', { owner: 1 }), comp('w2', 'meeple', 'box', { owner: 1 }), comp('t1', 'meeple', 'box', { owner: 1, temporary: 1 }),
        comp('blk', 'disc', 'blockers'),
        comp('hunt', 'card', 'spaces', { order: 2, gain: 1 }), comp('mine', 'card', 'spaces', { order: 1, gain: 2 }), comp('shut', 'card', 'spaces', { capacity: 1, order: 3 }),
      ],
      flow: seq(
        W.hire(me, zone('box'), { n: 3 }),
        W.block(top(zone('spaces')), top(zone('blockers'))),
        W.turn(me),
        W.resolve((seat, space, worker) => transfer(prop(space, 'gain'), 'coins', 'supply', seat), { order: (sp) => prop(sp, 'order'), keep: true }),
        W.recall(),
      ),
    });
    expect(g.options('s1').sort()).toEqual(['hunt', 'mine']); // shut holds the blocker
    g.play('s1', 'hunt');
    expect(g.options('s1')).toEqual([1, 2, 3]);
    g.play('s1', 3);
    // resolve: each of the three on hunt collects 1
    expect(g.counter('coins', 's1')).toBe(8);
    expect(on('hunt')).toEqual([]);
    expect(on('shut')).toEqual(['blk']); // neutral stays
    expect(g.slots('workers@s1').sort()).toEqual(['w1', 'w2']);
    expect(g.slots('box')).toContain('t1');
  });

  it('a placement round with passing: a seat may stop early, the round ends when everyone has passed or run out', () => {
    const W = workers.define({ spaceTypes: ['space'], capacity: 0, onPlace: (seat, space) => gain(seat, space) });
    const { g } = play({
      zones: [box, W.spaceZone(), ...W.zones()],
      vars: W.vars(),
      components: [...meeples, comp('wood', 'space', 'spaces', { gain: 1 })],
      flow: seq(setupPools(W), W.rounds({ canPass: true })),
    });
    g.play('s1', 'pass');
    g.play('s2', 'place');
    g.play('s2', 'wood');
    g.play('s2', 'place');
    g.play('s2', 'wood');
    expect(g.state.result).toBeDefined();
    expect([g.counter('coins', 's1'), g.counter('coins', 's2')]).toEqual([5, 7]);
  });
});
