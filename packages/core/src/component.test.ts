// One component kind: sides, turns, tokens and zones that belong to a
// component work the same for every component (a tile is a thick card), and
// keep the sealed and determinized copies honest.
import { describe, expect, it } from 'vitest';
import { canonical, keyedInt } from '@ludidux/graph';
import {
  $, R, best, cards, chooseComponent, clockwise, definePack, eachSeat, endGame, flip, forEach, isEmpty, loop, mark, marksOf, move,
  prompt, seats, seq, shuffle, sideOf, sum, top, tuck, turnBy, turnOf, when, zone, prop, and, eq, lintPack, filter, not, lit,
  type Comp,
} from '@ludidux/kit';
import { simulate } from '@ludidux/referee';
import { Runtime, applyAnswer, canSee, determinize, evaluate, legalAnswers, newGame, run, seal, unseal, view, type GameState } from './index.js';

const pick = $<Comp>('c');

/** A small test game: two cards each, a card tucked under each; play a card, flip it, turn it, put an egg on it. */
const pack = definePack({
  id: 'ldx.test-component-state',
  version: '0.0.1',
  players: { min: 2, max: 3 },
  rules: [{ id: 'R1', ref: 'test' }],
  zones: [
    { name: 'deck', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'play', shape: 'row', visibility: 'public', perSeat: true },
    // Public cards tucked under hidden ones: the tucked card shows, the card above it does not.
    { name: 'under', shape: 'stack', visibility: 'public', on: ['card'] },
  ],
  components: [
    ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n'].map((slot, i) => ({
      slot, type: 'card', count: 1, props: { v: i + 1 }, back: { props: { v: 20 + i } }, zone: 'deck',
    })),
  ],
  flow: R('R1', seq(
    shuffle(zone('deck')),
    eachSeat(clockwise(), (s) => seq(move(top(zone('deck')), zone('hand', s)), move(top(zone('deck')), zone('hand', s)))),
    eachSeat(clockwise(), (s) => forEach(cards(zone('hand', s)), (c) => tuck(top(zone('deck')), 'under', c))),
    loop(
      eachSeat(clockwise(), (s) => seq(
        prompt(s, chooseComponent(cards(zone('hand', s))), 'c', { ifNone: 'skip' }),
        when(and(eq(sideOf(pick), 0), eq(turnOf(pick), 0)), seq(
          move(pick, zone('play', s)),
          flip(pick),
          turnBy(pick),
          mark(pick, 'egg', 1),
        )),
      )),
      { until: isEmpty(filter(seats(), (x) => not(isEmpty(cards(zone('hand', x)))))), max: 4 },
    ),
    endGame(best(seats(), (s) => sum(cards(zone('play', s)), (c) => prop(c, 'v')))),
  )),
});

function walk(games: number, check: (rt: Runtime, s: GameState) => void) {
  const rt = new Runtime(pack);
  for (let g = 0; g < games; g++) {
    const s = newGame(rt, `cs-${g}`, 3);
    run(rt, s);
    for (let step = 0; !s.result && step < 100; step++) {
      check(rt, s);
      const seat = s.prompts[0].seat;
      const legal = legalAnswers(s, seat);
      applyAnswer(rt, s, legal[keyedInt(`pick-${g}`, 'a', step, legal.length)]);
    }
    check(rt, s);
  }
}
const noLog = (v: ReturnType<typeof view>) => ({ ...v, log: [] });

describe('one component kind', () => {
  it('flip shows the back props, turns count in steps of the shape, tokens add up, and riders follow their card', () => {
    const rt = new Runtime(pack);
    const s = newGame(rt, 'one', 2);
    const p = s.prompts[0];
    const c = p.options[0] as string;
    const rider = s.zones[`under@${c}`].items[0];
    expect(rider).toBeDefined();
    applyAnswer(rt, s, { seat: p.seat, prompt: p.id, choice: c });
    const comp = s.components[c];
    expect(s.where[c]).toBe(`play@${p.seat}`);
    expect(comp.side).toBe(1);
    expect(comp.props.v).toBe(rt.compDefs.get(comp.slot)!.back!.props!.v);
    expect(comp.turn).toBe(1);
    expect(comp.marks).toEqual({ egg: 1 });
    // The tucked card is still under it, in its own zone.
    expect(s.zones[`under@${c}`].items).toEqual([rider]);
    // Everyone sees how it lies.
    const other = s.seats.find((x) => x !== p.seat)!;
    const seen = view(rt, s, other).zones[`play@${p.seat}`].items![0];
    expect(seen).toMatchObject({ id: c, side: 1, turn: 1, marks: { egg: 1 } });
  });

  it('leaving its zone straightens a component and takes its tokens off; it keeps its side', () => {
    const rt = new Runtime(pack);
    const s = newGame(rt, 'two', 2);
    const p = s.prompts[0];
    const c = p.options[0] as string;
    applyAnswer(rt, s, { seat: p.seat, prompt: p.id, choice: c });
    expect(s.components[c].turn).toBe(1);
    // Run one move block on that position.
    const rt2 = new Runtime({ ...pack, flow: seq(move(lit(c) as never, zone('deck')), endGame(seats())) });
    const u = structuredClone(s);
    u.stack = [{ node: 'flow', pc: 0, env: {} }];
    u.prompts = [];
    run(rt2, u);
    expect(u.where[c]).toBe('deck');
    expect(u.components[c].turn).toBeUndefined();
    expect(u.components[c].marks).toBeUndefined();
    expect(u.components[c].side).toBe(1);
  });

  it('a zone can keep the turn and tokens of what enters it', () => {
    const keeping = {
      ...pack,
      zones: pack.zones.map((z) => (z.name === 'deck' ? { ...z, keep: ['turn', 'marks'] as ('turn' | 'marks')[] } : z)),
    };
    const rt = new Runtime(keeping);
    const s = newGame(rt, 'two', 2);
    const p = s.prompts[0];
    const c = p.options[0] as string;
    applyAnswer(rt, s, { seat: p.seat, prompt: p.id, choice: c });
    const rt2 = new Runtime({ ...keeping, flow: seq(move(lit(c) as never, zone('deck')), endGame(seats())) });
    const u = structuredClone(s);
    u.stack = [{ node: 'flow', pc: 0, env: {} }];
    u.prompts = [];
    run(rt2, u);
    expect(u.where[c]).toBe('deck');
    expect(u.components[c].turn).toBe(1);
    expect(u.components[c].marks).toEqual({ egg: 1 });
  });

  it('reads side, turn and tokens in expressions', () => {
    const rt = new Runtime({ ...pack, flow: endGame(seats()) });
    const s = newGame(rt, 'x', 2);
    const id = s.zones.deck.items[0];
    s.components[id].turn = 2;
    s.components[id].marks = { egg: 3 };
    const c = lit(id) as never;
    expect(evaluate(rt, s, turnOf(c))).toBe(2);
    expect(evaluate(rt, s, marksOf(c, 'egg'))).toBe(3);
    expect(evaluate(rt, s, sideOf(c))).toBe(0);
  });

  it('sealed copies hide tucked-under hosts and do not change with hidden information', () => {
    walk(6, (rt, s) => {
      for (const seat of s.seats) {
        const { state } = seal(rt, s, seat);
        for (const [id, c] of Object.entries(state.components)) {
          if (/^x\d+$/.test(id)) expect(c.slot === '' && Object.keys(c.props).length === 0 && c.side === undefined).toBe(true);
          else expect(canSee(s, seat, id)).toBe(true);
        }
        // No zone name carries a real id the seat cannot see.
        for (const z of Object.keys(state.zones)) {
          const host = z.split('@')[1];
          if (host && /^c\d+$/.test(host)) expect(canSee(s, seat, host)).toBe(true);
        }
        const a = canonical(state);
        const b = canonical(seal(rt, determinize(s, seat, 'elsewhere'), seat).state);
        expect(b).toBe(a);
        const u = unseal(rt, seal(rt, s, seat), 'phone');
        expect(noLog(view(rt, u, seat))).toEqual(noLog(view(rt, s, seat)));
      }
    });
  });

  it('passes the referee', () => {
    const r = simulate(pack, { seats: 3, games: 150, seed: 'cs', sealedEvery: 1 });
    expect(r.failed).toEqual([]);
  });

  it('lints shapes and edges', () => {
    const bad = lintPack({
      ...pack,
      components: [
        { slot: 'p', type: 'card', count: 1, shape: 'polyomino' },
        { slot: 'q', type: 'card', count: 1, shape: 'square', edges: [{ kind: 'road', ports: [1, 12] }, { kind: 'x', ports: [1] }] },
      ],
    }).map((i) => i.code);
    expect(bad).toEqual(expect.arrayContaining(['polyomino-cells', 'edge-port', 'edge-port-twice']));
  });
});

