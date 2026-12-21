// Triggered abilities: when X happens, do Y. Cards in a tableau are the usual
// case; the cross-use cases are a die on a player board, a tile in a row and a
// reaction card held in hand.
import { describe, expect, it } from 'vitest';
import { Runtime, applyAnswer, legalAnswers, newGame, type ComponentDef, type GameState, type Stmt, type ZoneDef } from '@ludidux/core';
import { adjust, transfer, cards, emit, filter, counter, definePack, endGame, eq, field, first, flat, gt, list, lit, map, move, mul, prop, seats, seq, setCounter, sideOf, top, typeOf, zone, abilities, type Comp, type Seat, type E } from '../index.js';

const Z = (name: string, extra: Partial<ZoneDef> = {}): ZoneDef => ({ name, shape: 'set', visibility: 'public', ...extra });
const ZONES: ZoneDef[] = [Z('supply', { shape: 'stack', visibility: 'hidden' }), Z('tableau', { perSeat: true }), Z('hand', { perSeat: true, visibility: 'owner' }), Z('row')];
const S1 = lit('s1') as E<Seat>, S2 = lit('s2') as E<Seat>;
const card = (slot: string, props: Record<string, number>, zoneName = 'supply', type = 'card'): ComponentDef => ({ slot, type, count: 1, zone: zoneName, props });

function game(opts: { abilities: abilities.Ability[]; components: ComponentDef[]; flow: (A: ReturnType<typeof abilities.define>) => Stmt; order?: 'choose' | 'listed'; zones?: ZoneDef[] }) {
  const A = abilities.define({ zones: opts.zones ?? ZONES, inPlay: ['tableau'], abilities: opts.abilities, order: opts.order, maxSeats: 4 });
  const pack = definePack({
    id: 'ldx.test-abilities', version: '0', players: { min: 2, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones ?? ZONES, components: opts.components,
    counters: [{ name: 'coins', perSeat: true }, { name: 'points', perSeat: true }, { name: 'log', kind: 'bookkeeping' }, { name: 'log2', kind: 'bookkeeping' }],
    vars: A.vars, triggers: A.triggers, hooks: { ...A.hooks },
    flow: seq(opts.flow(A), endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s = newGame(rt, 'abilities', 2);
  const idOf = (slot: string) => Object.values(s.components).find((c) => c.slot === slot)!.id;
  const slotOf = (id: string) => s.components[id].slot;
  const answer = (seat: string, pick: (choice: unknown) => boolean) => {
    const a = legalAnswers(s, seat).find((x) => pick(x.choice));
    if (!a) throw new Error(`no answer for ${seat}: ${JSON.stringify(legalAnswers(s, seat).map((x) => x.choice))}`);
    applyAnswer(rt, s, a);
  };
  const choices = (seat: string) => legalAnswers(s, seat).map((x) => x.choice);
  const c = (name: string, seat?: string) => s.counters[seat ? `${name}@${seat}` : name] ?? 0;
  return { rt, s: s as GameState, idOf, slotOf, answer, choices, c };
}

/** Coins come from the supply, points from nowhere (scored). */
const transfer_ = (counter: 'coins' | 'points', seat: E<Seat>, n: number | E<number>) => transfer(n, counter, counter === 'coins' ? 'supply' : 'nowhere', seat);

/** Put supply cards into a seat's tableau by slot. */
const play = (slots: string[], seat: E<Seat>) => seq(...slots.map((sl) => move(first(filter(cards(zone('supply')), (c) => eq(prop(c, 'n'), Number(sl.slice(1))))) as E<Comp>, zone('tableau', seat))));

describe('triggered abilities', () => {
  it('fires abilities of cards in play when the event happens, and not of cards elsewhere', () => {
    const g = game({
      abilities: [{ id: 'coin-on-gain', on: 'gain', cards: (c) => eq(prop(c, 'gainBonus'), 1), do: (it) => transfer_('coins', it.owner, 1) }],
      components: [card('a1', { n: 1, gainBonus: 1 }), card('a2', { n: 2, gainBonus: 1 }), card('a3', { n: 3, gainBonus: 1 })],
      order: 'listed',
      flow: (A) => seq(play(['a1'], S1), play(['a2'], S2), A.turnStart(S1), A.fire('gain', { seat: S1 })),
    });
    // a1 (seat 1) and a2 (seat 2) are in play; a3 stays in the supply.
    expect(g.c('coins', 's1')).toBe(1);
    expect(g.c('coins', 's2')).toBe(1);
  });

  it('lets the owner choose the order when two of theirs fire at once', () => {
    // double then +1 gives 2*0+1 = 1; +1 then double gives 2.
    const abs: abilities.Ability[] = [
      { id: 'double', on: 'score', cards: (c) => eq(prop(c, 'n'), 1), do: () => setCounter('log', null, mul(counter('log'), 2)) },
      { id: 'plus', on: 'score', cards: (c) => eq(prop(c, 'n'), 2), do: () => adjust('log', null, 1) },
    ];
    const run = (first_: string) => {
      const g = game({ abilities: abs, components: [card('a1', { n: 1 }), card('a2', { n: 2 })], flow: (A) => seq(play(['a1', 'a2'], S1), A.turnStart(S1), A.fire('score')) });
      expect(g.choices('s1')).toHaveLength(2);
      g.answer('s1', (ch) => (ch as unknown[])[1] === first_);
      return g.c('log');
    };
    expect(run('plus')).toBe(2);
    expect(run('double')).toBe(1);
  });

  it('resolves the player whose turn it is first, then round the table', () => {
    const g = game({
      abilities: [{ id: 'stamp', on: 'tick', cards: () => lit(true), do: (it) => setCounter('log', null, { k: 'op', op: '+', args: [mul(counter('log'), 10), { k: 'cond', c: eq(it.owner, S1), a: lit(1), b: lit(2) }] } as never) }],
      components: [card('a1', { n: 1 }), card('a2', { n: 2 })],
      flow: (A) => seq(play(['a1'], S1), play(['a2'], S2), A.turnStart(S2), A.fire('tick')),
    });
    expect(g.c('log')).toBe(21);
  });

  it('keeps a once-per-turn limit and clears it at the next turn start', () => {
    const g = game({
      abilities: [{ id: 'once', on: 'gain', once: 'turn', cards: () => lit(true), do: (it) => transfer_('coins', it.owner, 1) }],
      components: [card('a1', { n: 1 })],
      flow: (A) => seq(play(['a1'], S1), A.turnStart(S1), A.fire('gain'), A.fire('gain'), A.turnStart(S2), A.fire('gain'), A.fire('gain')),
    });
    expect(g.c('coins', 's1')).toBe(2);
  });

  it('asks before a "you may" reaction from hand, only in another player\'s turn', () => {
    const g = game({
      abilities: [{ id: 'block', on: 'attack', in: ['hand'], whose: 'others', may: true, cards: (c) => eq(prop(c, 'blocks'), 1), do: (it) => transfer_('points', it.owner, 5) }],
      components: [card('a1', { n: 1, blocks: 1 }, 'supply')],
      flow: (A) => seq(move(top(zone('supply')), zone('hand', S2)), A.turnStart(S2), A.fire('attack'), A.turnStart(S1), A.fire('attack')),
    });
    // Seat 2's own attack: nothing. Seat 1 attacks: seat 2 is asked.
    expect(g.choices('s2')).toEqual(['use', 'skip']);
    expect(g.choices('s1')).toEqual([]);
    g.answer('s2', (ch) => ch === 'use');
    expect(g.c('points', 's2')).toBe(5);
  });

  it('resolves a chain at once: an ability that fires another event finishes that before going on', () => {
    // a1 on gain: +1 coin then fires bonus. a2 on bonus: log = coins (seat 1) * 10. a3 on gain: +100 coins.
    const g = game({
      abilities: [
        { id: 'gain-then-bonus', on: 'gain', cards: (c) => eq(prop(c, 'n'), 1), do: (it) => seq(transfer_('coins', it.owner, 1), emit('bonus', { seat: it.owner })) },
        { id: 'big', on: 'gain', cards: (c) => eq(prop(c, 'n'), 3), do: (it) => transfer_('coins', it.owner, 100) },
        { id: 'bonus', on: 'bonus', cards: (c) => eq(prop(c, 'n'), 2), when: (it) => eq(it.event('seat'), it.owner), do: (it) => setCounter('log', null, mul(counter('coins', it.owner), 10)) },
      ],
      order: 'listed',
      components: [card('a1', { n: 1 }), card('a2', { n: 2 }), card('a3', { n: 3 })],
      flow: (A) => seq(play(['a1', 'a2', 'a3'], S1), A.turnStart(S1), A.fire('gain')),
    });
    // The bonus saw 1 coin, before "big" resolved.
    expect(g.c('log')).toBe(10);
    expect(g.c('coins', 's1')).toBe(101);
  });

  it('fixes which abilities fire when the event happens: a card played during resolution does not join in', () => {
    const g = game({
      abilities: [
        { id: 'play-more', on: 'gain', cards: (c) => eq(prop(c, 'n'), 1), do: () => play(['a2'], S1) },
        { id: 'coin', on: 'gain', cards: (c) => eq(prop(c, 'n'), 2), do: (it) => transfer_('coins', it.owner, 1) },
      ],
      order: 'listed',
      components: [card('a1', { n: 1 }), card('a2', { n: 2 })],
      flow: (A) => seq(play(['a1'], S1), A.turnStart(S1), A.fire('gain'), A.fire('gain')),
    });
    // First gain puts a2 into play but it does not fire; the second gain fires it.
    expect(g.c('coins', 's1')).toBe(1);
  });

  it('cross-use: a die on a player board fires when a six is rolled, a tile in a shared row works for whoever\'s turn it is', () => {
    const zones = [...ZONES, Z('board', { perSeat: true })];
    const g = game({
      zones,
      abilities: [
        { id: 'six', on: 'rolled', in: ['board'], cards: (c) => eq(typeOf(c), 'die'), when: (it) => eq(sideOf(it.self), 5), do: (it) => transfer_('points', it.owner, 3) },
        { id: 'row-tile', on: 'rolled', in: ['row'], cards: (c) => eq(prop(c, 'n'), 9), do: (it) => transfer_('coins', it.owner, 1) },
      ],
      order: 'listed',
      components: [
        { slot: 'd1', type: 'die', count: 1, zone: 'supply', faces: [{}, {}, {}, {}, {}, {}], props: { n: 7 } } as ComponentDef,
        card('t9', { n: 9 }, 'row', 'tile'),
      ],
      flow: (A) => seq(move(top(zone('supply')), zone('board', S1)), { k: 'flip', comps: top(zone('board', S1)), side: lit(5) } as Stmt, A.turnStart(S2), A.fire('rolled')),
    });
    expect(g.c('points', 's1')).toBe(3);
    // The row tile belongs to nobody, so it works for the player whose turn it is.
    expect(g.c('coins', 's2')).toBe(1);
  });

  it('ongoing effects: totals and counts over what a seat has in play', () => {
    const g = game({
      abilities: [],
      components: [card('a1', { n: 1, handSize: 1, red: 1 }), card('a2', { n: 2, handSize: 2 }), card('a3', { n: 3, handSize: 5, red: 1 })],
      flow: (A) => seq(play(['a1', 'a2'], S1), play(['a3'], S2), setCounter('log', null, A.total(S1, 'handSize')), setCounter('log2', null, A.counting(S1, (c) => eq(prop(c, 'red'), 1)))),
    });
    expect(g.c('log')).toBe(3);
    expect(g.c('log2')).toBe(1);
  });

  it('powers a player uses on their turn: offered with a pass, limited once per turn', () => {
    const g = game({
      abilities: [{ id: 'tap', on: 'action', once: 'turn', cards: (c) => gt(prop(c, 'n'), 0), do: (it) => transfer_('coins', it.owner, prop(it.self, 'n')) }],
      components: [card('a1', { n: 1 }), card('a2', { n: 2 })],
      flow: (A) => seq(play(['a1', 'a2'], S1), A.turnStart(S1), A.useAny(S1)),
    });
    expect(g.choices('s1')).toHaveLength(3);
    g.answer('s1', (ch) => Array.isArray(ch) && g.slotOf(ch[0] as string) === 'a2');
    // a2 is used up this turn: a1 and pass are left.
    expect(g.choices('s1')).toHaveLength(2);
    g.answer('s1', (ch) => ch === 'pass');
    expect(g.c('coins', 's1')).toBe(2);
    expect(g.s.result).toBeTruthy();
  });

  it('field and flat read event data and join lists', () => {
    const g = game({
      abilities: [],
      components: [card('a1', { n: 1 })],
      flow: () => seq(setCounter('log', null, field(lit({ amount: 7 }) as never, 'amount')), setCounter('log2', null, { k: 'count', of: flat(map(list(lit(1), lit(2)), (i) => list(i, i))) } as never)),
    });
    expect(g.c('log')).toBe(7);
    expect(g.c('log2')).toBe(4);
  });
});
