// Rule pack ldx.wild-eights: a shedding game for 2-7 players on the standard
// deck. Play a card matching the top card's rank or the current suit; eights are
// wild and name a suit; draw one if you will not play. First to empty their hand
// wins; the rest score penalty points for cards left. A traditional game: the
// rules text is docs/games/crazy-eights.md and the rule refs point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, adjust, cards, chooseOption, count, definePack, eachSeat, clockwise, endGame, eq, gt, isEmpty, let_, list, lit, loop, move,
  prompt, repeat, scriptValue, seats, seq, setCounter, setVar, shuffle, top, v, when, zone, forEach, neg, best, counter, playingcards,
  type Comp, type List, type Seat, type Stmt, transfer } from '@ludidux/kit';

const { standardDeck } = playingcards;
// Suit names in prop order (0-3). Used as the named-suit answers, so the buttons read plainly.
const SUIT_LETTERS = ['spades', 'clubs', 'diamonds', 'hearts'];

/** Penalty value of a card left in hand. */
const value = (rank: number) => (rank === 8 ? 50 : rank >= 11 ? 10 : rank);

const props = (api: HookApi, id: string) => api.state.components[id].props as { rank: number; suit: number };

const hooks = {
  /** Cards in a seat's hand that match the pile (by rank, by current suit, or an eight). */
  playable: (api: HookApi, seat: Json): string[] => {
    const topId = api.zoneItems('discard').at(-1)!;
    const topRank = props(api, topId).rank;
    const suit = SUIT_LETTERS.indexOf(api.eval({ k: 'var', name: 'suit' }) as string);
    return api.zoneItems(`hand@${seat}`).filter((id) => {
      const p = props(api, id);
      return p.rank === 8 || p.rank === topRank || p.suit === suit;
    });
  },
  /** First choice of a turn: a matching card, or draw (stock not empty), or pass (stock empty). Never empty. */
  turnOptions: (api: HookApi, seat: Json) => [...hooks.playable(api, seat), api.zoneItems('stock').length ? 'draw' : 'pass'],
  /** After drawing: a matching card, or pass. */
  afterDraw: (api: HookApi, seat: Json) => [...hooks.playable(api, seat), 'pass'],
  /** The suit letter of a card. */
  suitOf: (api: HookApi, id: Json) => SUIT_LETTERS[props(api, id as string).suit],
  isEight: (api: HookApi, id: Json) => (props(api, id as string).rank === 8 ? 1 : 0),
  /** Penalty points in a seat's hand. */
  penalty: (api: HookApi, seat: Json) => api.zoneItems(`hand@${seat}`).reduce((t, id) => t + value(props(api, id).rank), 0),
};

const me = $<Seat>('player');
const a = $<Comp>('a');
const ans = $<string>('a');

/** Play card `a`: onto the pile, set the current suit (naming one for an eight), and check for going out. */
const playCard: Stmt = seq(
  R('R3', move(a, zone('discard'))),
  when(
    eq(scriptValue<number>('isEight', a), lit(1)),
    R('R2', seq(prompt(me, chooseOption(list(...SUIT_LETTERS.map((s) => lit(s)))), 'named', { label: 'name-suit' }), setVar('suit', null, $('named')))),
    R('R2', setVar('suit', null, scriptValue('suitOf', a))),
  ),
  setCounter('passes', null, lit(0)),
  R('R4', when(isEmpty(cards(zone('hand', me))), seq(scorePenalties(), endGame(list(me))))),
);

function scorePenalties(): Stmt {
  return forEach(seats(), (s) => transfer(scriptValue<number>('penalty', s), 'penalty', 'nowhere', s));
}

const turn = (s: ReturnType<typeof $<Seat>>) =>
  seq(
    let_('player', s),
    R('R3', prompt(me, chooseOption(scriptValue<List<Json>>('turnOptions', me)), 'a', { label: 'play-or-draw' })),
    when(
      eq(ans, lit('draw')),
      seq(
        R('R3', move(top(zone('stock')), zone('hand', me))),
        setCounter('passes', null, lit(0)),
        R('R3', prompt(me, chooseOption(scriptValue<List<Json>>('afterDraw', me)), 'a', { label: 'play-or-pass' })),
        when(eq(ans, lit('pass')), seq(), playCard),
      ),
      when(
        eq(ans, lit('pass')),
        seq(
          R('R4', adjust('passes', null, 1)),
          // Stock empty and a full round of passes: blocked.
          R('R4', when(eq(counter('passes'), count(seats())), seq(scorePenalties(), endGame(best(seats(), (t) => counter('penalty', t), { lowest: true }))))),
        ),
        playCard,
      ),
    ),
  );

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', forEach(seats(), (s) => when(gt(count(seats()), lit(2)), repeat(5, move(top(zone('stock')), zone('hand', s))), repeat(7, move(top(zone('stock')), zone('hand', s)))))),
  R('R1', move(top(zone('stock')), zone('discard'))),
  R('R2', setVar('suit', null, scriptValue('suitOf', top(zone('discard'))))),
  loop(eachSeat(clockwise(), (s) => turn(s as never)), { label: 'hand' }),
);

export default definePack({
  id: 'ldx.wild-eights',
  version: '0.1.0',
  players: { min: 2, max: 7 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'Matching' },
    { id: 'R3', ref: 'A turn' },
    { id: 'R4', ref: 'End of the hand' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'discard', shape: 'stack', visibility: 'public' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [
    { name: 'penalty', perSeat: true, min: 0, max: 500 },
    { name: 'passes', kind: 'bookkeeping', min: 0, max: 7 },
  ],
  vars: [{ name: 'suit', initial: null }],
  flow,
  scoreCounter: 'penalty',
  lowScoreWins: true,
  // Greedy-bot estimate: fewer penalty points in hand is better.
  evaluate: neg(scriptValue<number>('penalty', $<Seat>('seat'))),
  hooks,
  scriptNotes: {
    playable: { rule: 'R2', kind: 'component handling', does: 'cards in a hand that match the top of the pile by rank, the current suit, or an eight', closest: 'none', whyNot: 'no helper filters a hand by a match rule against the top of a pile' },
    turnOptions: { rule: 'glue', kind: 'component handling', does: 'a matching card, or draw, or pass when the stock is empty', closest: 'none', whyNot: 'glue' },
    afterDraw: { rule: 'glue', kind: 'component handling', does: 'a matching card, or pass', closest: 'none', whyNot: 'glue' },
    suitOf: { rule: 'glue', kind: 'game logic', does: 'a card\'s suit letter', closest: 'none', whyNot: 'glue' },
    isEight: { rule: 'glue', kind: 'game logic', does: 'is this card an eight (1 or 0)', closest: 'none', whyNot: 'glue' },
    penalty: { rule: 'R4', kind: 'component handling', does: 'penalty points in a hand', closest: 'counters', whyNot: 'card values by rank need a table; sum(map(cards(hand), ...)) cannot look one up' },
  },
});
