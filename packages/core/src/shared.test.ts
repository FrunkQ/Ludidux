// Dice as components with faces, and zones shared by a set of seats (a board
// between two players). Code checks capability (has faces, has owners), never type.
import { describe, expect, it } from 'vitest';
import {
  $, R, add, best, cards, chooseZone, clockwise, counter, definePack, eachSeat, endGame, faceOf, gt, isEmpty, list, loop, move, prop,
  transfer, prompt, rollFace, seats, seq, setFace, shuffle, sum, top, when, zone, zonesOf, ownersOf, count, lit, lintPack,
  type Seat,
} from '@ludidux/kit';
import { simulate } from '@ludidux/referee';
import { Runtime, applyAnswer, canSee, evaluate, newGame, type GameState } from './index.js';

const castle = $<never>('where');

const pack = definePack({
  id: 'ldx.test-shared-and-dice',
  version: '0.0.1',
  players: { min: 2, max: 5 },
  rules: [{ id: 'R1', ref: 'test' }],
  zones: [
    { name: 'deck', shape: 'stack', visibility: 'hidden' },
    { name: 'pool', shape: 'set', visibility: 'public' },
    // A public board between each pair of neighbours, and a secret pile each pair shares.
    { name: 'castle', shape: 'set', visibility: 'public', shared: 'neighbours' },
    { name: 'secret', shape: 'stack', visibility: 'owner', shared: 'neighbours' },
  ],
  components: [
    ...[0, 1, 2].map((i) => ({
      slot: `die-${i}`, type: 'die', count: 1, shape: 'die' as const, zone: 'pool',
      faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } })),
    })),
    ...Array.from({ length: 12 }, (_, i) => ({ slot: `room-${i}`, type: 'room', count: 1, shape: 'square' as const, props: { v: i % 4 }, zone: 'deck' })),
  ],
  counters: [{ name: 'score', perSeat: true }],
  flow: R('R1', seq(
    shuffle(zone('deck')),
    loop(
      eachSeat(clockwise(), (s: ReturnType<typeof $<Seat>>) => seq(
        rollFace(cards(zone('pool'))),
        when(isEmpty(cards(zone('deck'))), endGame(best(seats(), (x) => counter('score', x)))),
        prompt(s, chooseZone(zonesOf('castle', s)), 'where'),
        move(top(zone('deck')), castle),
        when(gt(faceOf(top(zone('pool'))), 3), move(top(zone('deck')), zone('secret', { seats: ownersOf(castle) }))),
        transfer(add(sum(cards(zone('pool')), (d) => prop(d, 'pips')), count(cards(castle))), 'score', 'nowhere', s),
      )),
      { label: 'game' },
    ),
  )),
});

describe('dice are components with faces', () => {
  it('start on face 0, roll to a random face (props follow), and set to a face', () => {
    const rt = new Runtime(pack);
    const s = newGame(rt, 'dice', 3);
    const dice = s.zones.pool.items;
    // Rolled once before the first prompt.
    for (const d of dice) expect(s.components[d].props.pips).toBe((s.components[d].side ?? 0) + 1);
    const faces = new Set<number>();
    for (let g = 0; g < 30; g++) {
      const t = newGame(rt, `dice-${g}`, 2);
      for (const d of t.zones.pool.items) faces.add(t.components[d].props.pips as number);
    }
    expect([...faces].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    const rt2 = new Runtime({ ...pack, flow: seq(setFace(cards(zone('pool')), 4), endGame(seats())) });
    const u = newGame(rt2, 'set', 2);
    for (const d of u.zones.pool.items) expect(u.components[d].props.pips).toBe(5);
    expect(evaluate(rt2, u, faceOf(lit(u.zones.pool.items[0]) as never))).toBe(4);
  });
});

describe('zones shared by a set of seats', () => {
  it('neighbours share one board per pair round the table (one with two seats)', () => {
    const rt = new Runtime(pack);
    const names = (s: GameState) => Object.keys(s.zones).filter((z) => z.startsWith('castle@')).sort();
    expect(names(newGame(rt, 'a', 2))).toEqual(['castle@s1+s2']);
    expect(names(newGame(rt, 'a', 4))).toEqual(['castle@s1+s2', 'castle@s1+s4', 'castle@s2+s3', 'castle@s3+s4']);
    const s = newGame(rt, 'a', 4);
    expect(evaluate(rt, s, zonesOf('castle', lit('s1') as never))).toEqual(['castle@s1+s2', 'castle@s1+s4']);
    expect(evaluate(rt, s, zone('castle', { seats: list(lit('s4') as never, lit('s1') as never) as never }))).toBe('castle@s1+s4');
    expect(evaluate(rt, s, ownersOf(lit('castle@s1+s4') as never))).toEqual(['s1', 's4']);
  });

  it('a seat chooses among the boards it shares; an owner-only shared pile is seen by both owners only', () => {
    const rt = new Runtime(pack);
    const s = newGame(rt, 'b', 3);
    expect(s.prompts[0].options).toEqual(['castle@s1+s2', 'castle@s1+s3']);
    let seen = false;
    for (let i = 0; i < 40 && !s.result; i++) {
      const p = s.prompts[0];
      applyAnswer(rt, s, { seat: p.seat, prompt: p.id, choice: p.options[i % p.options.length] });
      for (const z of Object.values(s.zones).filter((z) => z.name === 'secret'))
        for (const id of z.items) {
          seen = true;
          for (const seat of s.seats) expect(canSee(s, seat, id)).toBe(z.owners!.includes(seat));
        }
    }
    expect(seen).toBe(true);
  });

  it('passes the referee at every player count', () => {
    for (const seatsN of [2, 3, 4, 5]) {
      const r = simulate(pack, { seats: seatsN, games: 100, seed: 'sh', sealedEvery: 1 });
      expect(r.failed, `${seatsN} seats`).toEqual([]);
    }
  });

  it('lints zones and faces', () => {
    const codes = lintPack({
      ...pack,
      flow: seq(move(top(zone('deck')), zone('castle')), endGame(seats())),
      components: [{ slot: 'x', type: 'die', count: 1, faces: [{}], back: {} }],
    }).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['zone-needs-seats', 'faces-and-back', 'faces-one']));
  });
});

