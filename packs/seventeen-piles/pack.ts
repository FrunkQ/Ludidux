// Rule pack ldx.seventeen-piles: a deck-building game for 2 to 4 seats with 17
// supply piles (7 basic, 10 action piles in the recommended first set). See the
// repo README for which published game it fits. Raw rules only: costs, coin
// and point values and effects under neutral ids; no names, text or art.
//
// Encoding notes:
// - In the buy phase every treasure in hand is played at once. The rules let a
//   player hold treasures back; with these piles that never helps, and it keeps
//   the choice count small. (Noted as a simplification for the spec checkpoint.)
// - Optional "any number" choices (discard any number, then draw) are asked one
//   card at a time with a "done" option ([] is done), which is the same choice.

import {
  $, R, add, and, brk, cards, chooseComponent, chooseOption, clockwise, cond, count, counter, definePack, eachSeat, endGame,
  eq, isNull, filter, first, forEach, ge, gt, isEmpty, le, let_, list, lit, loop, move, moveAll, mul, ne, nextSeat, not, or, prompt,
  prop, seats, seatCount, seq, setCounter, setVar, shuffle, sub, sum, top, v, when, zone, adjust, runEffect, range,
  deckbuilding, market, ending, transfer, scoreChange,
  type Comp, type E, type List, type Seat, type Stmt, type ComponentDef,
} from '@ludidux/kit';

const { drawCards, cleanUp, ownedTotal, deckZones } = deckbuilding;
const { pileName, supplyZones, pilesWithin, topsOf, emptyPiles } = market;

// ---------------------------------------------------------------- catalogue

// Basic cards: t = treasure (coins), p = points, m = minus point.
const BASIC: { slot: string; count: number; props: Record<string, number> }[] = [
  { slot: 't1', count: 60, props: { cost: 0, treasure: 1, coins: 1 } },
  { slot: 't2', count: 40, props: { cost: 3, treasure: 1, coins: 2 } },
  { slot: 't3', count: 30, props: { cost: 6, treasure: 1, coins: 3 } },
  { slot: 'p1', count: 24, props: { cost: 2, victory: 1, vp: 1 } },
  { slot: 'p3', count: 12, props: { cost: 5, victory: 1, vp: 3 } },
  { slot: 'p6', count: 12, props: { cost: 8, victory: 1, vp: 6 } },
  { slot: 'm1', count: 30, props: { cost: 0, curse: 1, vp: -1 } },
];

// Action piles, ten each. Ids describe the effect, not a name.
const ACTIONS: Record<string, { cost: number; attack?: number; reaction?: number }> = {
  'a-sift': { cost: 2 }, // +1 action; discard any number, draw that many
  'a-c1a1b1m1': { cost: 5 }, // +1 card +1 action +1 buy +1 coin
  'a-c1a1-t2bonus': { cost: 3 }, // +1 card +1 action; first t2 played this turn gives +1 coin
  'a-m2-hand3': { cost: 4, attack: 1 }, // +2 coins; each other seat discards down to 3
  'a-treasure-up3': { cost: 5 }, // may trash a treasure from hand, gain a treasure costing up to 3 more, to hand
  'a-c2-guard': { cost: 2, reaction: 1 }, // +2 cards; reveal from hand when attacked to be unaffected
  'a-trash-up2': { cost: 4 }, // trash a card from hand, gain a card costing up to 2 more
  'a-c3': { cost: 4 }, // +3 cards
  'a-c1a2': { cost: 3 }, // +1 card +2 actions
  'a-gain4': { cost: 3 }, // gain a card costing up to 4
};

const ALL_SLOTS = [...BASIC.map((b) => b.slot), ...Object.keys(ACTIONS)];

// ---------------------------------------------------------------- helpers

const me = $<Seat>('player');
const hand = (s: E<Seat>) => zone('hand', s);
const discard = (s: E<Seat>) => zone('discard', s);
const play = (s: E<Seat>) => zone('play', s);
const isAction = (c: E<Comp>) => eq(prop(c, 'action'), 1);
const isTreasure = (c: E<Comp>) => eq(prop(c, 'treasure'), 1);
const otherSeats = filter(seats(), (s) => ne(s, me));

/** Ask one card at a time from a list, [] meaning done. Binds the pick (a list of 0 or 1) to `bind`. */
const pickOrDone = (seat: E<Seat>, from: E<List<Comp>>, bind: string, label: string): Stmt =>
  prompt(seat, chooseComponent(from, { min: 0, max: 1 }), bind, { label });

/** Ask for exactly one card (skipped when there is none). */
const pickOne = (seat: E<Seat>, from: E<List<Comp>>, bind: string, label: string): Stmt =>
  prompt(seat, chooseComponent(from), bind, { label, ifNone: 'skip' });

const picked = (bind: string) => first($<List<Comp>>(bind)) as E<Comp>;

// ---------------------------------------------------------------- card effects

const plus = (cardsN: number, actions: number, buys: number, coins: number): Stmt[] => [
  ...(cardsN ? [drawCards(me, cardsN)] : []),
  ...(actions ? [adjust('actions', me, actions)] : []),
  ...(buys ? [adjust('buys', me, buys)] : []),
  ...(coins ? [transfer(coins, 'coins', 'nowhere', me)] : []),
];

const EFFECTS: Record<string, Stmt> = {
  'a-sift': R(
    'C1',
    seq(
      ...plus(0, 1, 0, 0),
      setCounter('sifted', me, 0),
      loop(
        seq(
          pickOrDone(me, cards(hand(me)), 'sift', 'discard'),
          when(isEmpty($<List<Comp>>('sift')), brk('sift')),
          move(picked('sift'), discard(me)),
          adjust('sifted', me, 1),
        ),
        { label: 'sift' },
      ),
      drawCards(me, counter('sifted', me)),
    ),
  ),
  'a-c1a1b1m1': R('C2', seq(...plus(1, 1, 1, 1))),
  'a-c1a1-t2bonus': R('C3', seq(...plus(1, 1, 0, 0), adjust('bonusT2', me, 1))),
  'a-m2-hand3': R(
    'C4',
    seq(
      ...plus(0, 0, 0, 2),
      eachSeat(clockwise(nextSeat(me)), (o) =>
        when(
          ne(o, me),
          seq(
            // Reaction: a seat holding a guard card may reveal it to be unaffected.
            setVar('unaffected', o, 0),
            when(
              gt(count(filter(cards(hand(o)), (c) => eq(prop(c, 'reaction'), 1))), 0),
              R('C6', seq(prompt(o, chooseOption(list(lit('reveal'), lit('no'))), 'react', { label: 'reveal-guard' }), when(eq($('react'), lit('reveal')), setVar('unaffected', o, 1)))),
            ),
            when(
              eq(v('unaffected', o), 0),
              loop(
                seq(
                  when(le(count(cards(hand(o))), 3), brk('down')),
                  prompt(o, chooseComponent(cards(hand(o))), 'drop', { label: 'discard-to-3' }),
                  move($<Comp>('drop'), discard(o)),
                ),
                { label: 'down' },
              ),
            ),
          ),
        ),
      ),
    ),
  ),
  'a-treasure-up3': R(
    'C5',
    seq(
      pickOrDone(me, filter(cards(hand(me)), (c) => isTreasure(c)), 'old', 'trash-treasure'),
      when(
        not(isEmpty($<List<Comp>>('old'))),
        seq(
          let_('limit', add(prop(picked('old'), 'cost'), 3)),
          move(picked('old'), zone('trash')),
          pickOne(me, topsOf(pilesWithin(ALL_SLOTS, { max: $('limit'), where: (t) => eq(prop(t, 'treasure'), 1) })), 'new', 'gain-treasure'),
          move($<Comp>('new'), hand(me)),
        ),
      ),
    ),
  ),
  'a-c2-guard': R('C6', seq(...plus(2, 0, 0, 0))),
  'a-trash-up2': R(
    'C7',
    seq(
      pickOne(me, cards(hand(me)), 'old', 'trash'),
      when(
        not(isNull($('old'))),
        seq(
          let_('limit', add(prop($<Comp>('old'), 'cost'), 2)),
          move($<Comp>('old'), zone('trash')),
          pickOne(me, topsOf(pilesWithin(ALL_SLOTS, { max: $('limit') })), 'new', 'gain'),
          move($<Comp>('new'), discard(me)),
        ),
      ),
    ),
  ),
  'a-c3': R('C8', seq(...plus(3, 0, 0, 0))),
  'a-c1a2': R('C9', seq(...plus(1, 2, 0, 0))),
  'a-gain4': R('C10', seq(pickOne(me, topsOf(pilesWithin(ALL_SLOTS, { max: 4 })), 'new', 'gain'), move($<Comp>('new'), discard(me)))),
};

// ---------------------------------------------------------------- flow

/** Move n cards from the top of a pile to the box (supply size by seat count). */
const trimPile = (slot: string, n: E<number>): Stmt => forEach(range(1, n), () => move(top(zone(pileName(slot))), zone('box')));

const setup: Stmt = seq(
  // Each seat starts with 7 t1 and 3 p1, shuffled, and draws 5.
  R('R1', forEach(seats(), (s) => seq(
    forEach(range(1, 7), () => move(top(zone(pileName('t1'))), zone('deck', s))),
    forEach(range(1, 3), () => move(top(zone(pileName('p1'))), zone('deck', s))),
    shuffle(zone('deck', s)),
    drawCards(s, 5),
  ))),
  // Supply sizes: 8 of each point pile with 2 seats, else 12; minus-point cards 10 per seat after the first.
  R('R2', seq(
    trimPile('p1', sub(sub(24, mul(3, seatCount())), cond(eq(seatCount(), 2), 8, 12))),
    trimPile('p3', cond(eq(seatCount(), 2), 4, 0)),
    trimPile('p6', cond(eq(seatCount(), 2), 4, 0)),
    trimPile('m1', sub(30, mul(10, sub(seatCount(), 1)))),
  )),
);

const actionPhase: Stmt = R(
  'R4',
  loop(
    seq(
      when(or(eq(counter('actions', me), 0), isEmpty(filter(cards(hand(me)), (c) => isAction(c)))), brk('actions')),
      pickOrDone(me, filter(cards(hand(me)), (c) => isAction(c)), 'act', 'play-action'),
      when(isEmpty($<List<Comp>>('act')), brk('actions')),
      let_('card', picked('act')),
      move($<Comp>('card'), play(me)),
      adjust('actions', me, -1),
      runEffect($<Comp>('card')),
    ),
    { label: 'actions' },
  ),
);

const buyPhase: Stmt = seq(
  // Play every treasure; the first t2 also pays each pending bonus (C3).
  R('R5', forEach(filter(cards(hand(me)), (c) => isTreasure(c)), (c) => seq(
    move(c, play(me)),
    transfer(prop(c, 'coins'), 'coins', 'nowhere', me),
    when(and(eq(prop(c, 'coins'), 2), eq(counter('t2Played', me), 0)), R('C3', seq(setCounter('t2Played', me, 1), transfer(counter('bonusT2', me), 'coins', 'nowhere', me)))),
  ))),
  R(
    'R6',
    loop(
      seq(
        when(eq(counter('buys', me), 0), brk('buys')),
        pickOrDone(me, topsOf(pilesWithin(ALL_SLOTS, { max: counter('coins', me) })), 'buy', 'buy'),
        when(isEmpty($<List<Comp>>('buy')), brk('buys')),
        transfer(prop(picked('buy'), 'cost'), 'coins', me, 'nowhere'),
        adjust('buys', me, -1),
        move(picked('buy'), discard(me)),
      ),
      { label: 'buys' },
    ),
  ),
);

const points = (s: E<Seat>) => ownedTotal(s, 'vp');
const gameOver = or(isEmpty(cards(zone(pileName('p6')))), ge(count(emptyPiles(ALL_SLOTS)), 3));

const flow: Stmt = seq(
  setup,
  loop(
    eachSeat(clockwise(), (s) =>
      seq(
        let_('player', s),
        R('R3', seq(setCounter('actions', me, 1), setCounter('buys', me, 1), transfer(counter('coins', me), 'coins', me, 'nowhere'), setCounter('bonusT2', me, 0), setCounter('t2Played', me, 0))),
        actionPhase,
        buyPhase,
        R('R7', cleanUp(me, 5)),
        adjust('turns', me, 1),
        R('R8', when(gameOver, seq(
          forEach(seats(), (x) => scoreChange(points(x), 'vp', x)),
          // Most points wins; tied seats with fewer turns win; still tied, they share the win.
          ending.end([(x) => points(x), { key: (x) => counter('turns', x), lowest: true }]),
        ))),
      ),
    ),
    { label: 'game' },
  ),
);

// ---------------------------------------------------------------- pack

// Every card carries every prop (0 when it does not apply), so sums and tests never meet a gap.
const ZERO = { cost: 0, action: 0, treasure: 0, victory: 0, curse: 0, coins: 0, vp: 0, attack: 0, reaction: 0 };
const components: ComponentDef[] = [
  ...BASIC.map((b) => ({ slot: b.slot, type: 'card', count: b.count, props: { ...ZERO, ...b.props }, zone: pileName(b.slot) })),
  ...Object.entries(ACTIONS).map(([slot, a]) => ({
    slot,
    type: 'card',
    count: 10,
    props: { ...ZERO, cost: a.cost, action: 1, attack: a.attack ?? 0, reaction: a.reaction ?? 0 },
    zone: pileName(slot),
    effect: EFFECTS[slot],
  })),
];

export default definePack({
  id: 'ldx.seventeen-piles',
  version: '0.1.0',
  players: { min: 2, max: 4 },
  rules: [
    { id: 'R1', ref: 'Setup: starting decks' },
    { id: 'R2', ref: 'Setup: the supply (by player count)' },
    { id: 'R3', ref: 'Turn overview (1 action, 1 buy)' },
    { id: 'R4', ref: 'Action phase' },
    { id: 'R5', ref: 'Buy phase: playing treasures' },
    { id: 'R6', ref: 'Buy phase: buying cards' },
    { id: 'R7', ref: 'Clean-up phase' },
    { id: 'R8', ref: 'End of the game and winning (ties)' },
    { id: 'C1', ref: 'Card reference: a-sift' },
    { id: 'C2', ref: 'Card reference: a-c1a1b1m1' },
    { id: 'C3', ref: 'Card reference: a-c1a1-t2bonus' },
    { id: 'C4', ref: 'Card reference: a-m2-hand3 (attack)' },
    { id: 'C5', ref: 'Card reference: a-treasure-up3' },
    { id: 'C6', ref: 'Card reference: a-c2-guard (reaction)' },
    { id: 'C7', ref: 'Card reference: a-trash-up2' },
    { id: 'C8', ref: 'Card reference: a-c3' },
    { id: 'C9', ref: 'Card reference: a-c1a2' },
    { id: 'C10', ref: 'Card reference: a-gain4' },
  ],
  zones: [...deckZones(), ...supplyZones(ALL_SLOTS), { name: 'trash', shape: 'set', visibility: 'public' }],
  components,
  counters: [
    { name: 'actions', kind: 'bookkeeping', perSeat: true, min: 0 },
    { name: 'buys', kind: 'bookkeeping', perSeat: true, min: 0 },
    { name: 'coins', perSeat: true, min: 0 },
    { name: 'bonusT2', kind: 'bookkeeping', perSeat: true, min: 0 },
    { name: 't2Played', kind: 'bookkeeping', perSeat: true, min: 0, max: 1 },
    { name: 'sifted', kind: 'bookkeeping', perSeat: true, min: 0 },
    { name: 'turns', kind: 'bookkeeping', perSeat: true, min: 0 },
    { name: 'vp', perSeat: true },
  ],
  vars: [{ name: 'unaffected', perSeat: true, initial: 0 }],
  flow,
  scoreCounter: 'vp',
  // Greedy-bot estimate: points owned, plus buying power (coins in the deck) and action cards owned.
  evaluate: add(mul(ownedTotal($<Seat>('seat'), 'vp'), 4), ownedTotal($<Seat>('seat'), 'coins'), mul(ownedTotal($<Seat>('seat'), 'action'), 2)),
});

