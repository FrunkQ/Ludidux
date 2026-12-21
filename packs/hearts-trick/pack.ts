// Rule pack ldx.hearts-trick: a four-player trick-taking game on the standard
// deck. Pass three cards left, follow suit, avoid taking penalty cards (each card
// of suit 3 scores 1, the queen of suit 0 scores 13; taking them all scores 0 and
// gives the others 26). A traditional game: the rules text is docs/games/hearts.md
// and the rule refs point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, allSeats, and, best, cards, chooseOption, clockwise, counter, definePack, eachSeat, endGame, eq, forEach, let_, lit, loop,
  move, moveAll, neg, nextSeat, not, prompt, repeat, scriptValue, seats, seq, setCounter, setVar, shuffle, top, v, when, zone,
  type Comp, type E, type List, type Seat, type Stmt, count, hands, map, prop, sum, transfer } from '@ludidux/kit';
import { playingcards } from '@ludidux/kit';

const { standardDeck } = playingcards;
const CLUBS = 1, HEARTS = 3, SPADES = 0, QUEEN = 12;
/** Aces high: rank 1 counts as 14. */
const high = (rank: number) => (rank === 1 ? 14 : rank);

const p = (api: HookApi, id: string) => api.state.components[id].props as { rank: number; suit: number };
const isQs = (api: HookApi, id: string) => p(api, id).suit === SPADES && p(api, id).rank === QUEEN;
const varOf = (api: HookApi, name: string) => api.eval({ k: 'var', name });

const hooks = {
  /** Cards a seat may play now. Never empty (a phone's guessed copy still needs a move). */
  legal: (api: HookApi, seat: Json): string[] => {
    const hand = [...api.zoneItems(`hand@${seat}`)];
    const trick = api.zoneItems('trick');
    const first = varOf(api, 'firstTrick') === 1;
    let out: string[];
    if (!trick.length) {
      const broken = varOf(api, 'broken') === 1;
      out = broken ? hand : hand.filter((id) => p(api, id).suit !== HEARTS);
    } else {
      const led = p(api, trick[0]).suit;
      out = hand.filter((id) => p(api, id).suit === led);
      if (!out.length) out = first ? hand.filter((id) => p(api, id).suit !== HEARTS && !isQs(api, id)) : hand;
    }
    return out.length ? out : hand;
  },
  isHeart: (api: HookApi, id: Json) => (p(api, id as string).suit === HEARTS ? 1 : 0),
  append: (_api: HookApi, l: Json, item: Json) => [...((l as Json[]) ?? []), item],
  /** The seat that played the highest card of the suit led. */
  trickWinner: (api: HookApi): Json => {
    const trick = api.zoneItems('trick');
    const who = varOf(api, 'played') as Json[];
    const led = p(api, trick[0]).suit;
    let bi = 0;
    trick.forEach((id, i) => {
      if (p(api, id).suit === led && high(p(api, id).rank) > high(p(api, trick[bi]).rank)) bi = i;
    });
    return who[bi];
  },
  /** Penalty points taken by a seat, with shooting the moon. */
  points: (api: HookApi, seat: Json) => {
    const taken = (s: Json) => api.zoneItems(`won@${s}`).reduce((t, id) => t + (p(api, id).suit === HEARTS ? 1 : 0) + (isQs(api, id) ? 13 : 0), 0);
    const moon = api.state.seats.find((s) => taken(s) === 26);
    if (moon !== undefined) return moon === seat ? 0 : 26;
    return taken(seat);
  },
};

const me = $<Seat>('player');
const card = $<Comp>('c');
const leader = v<Seat>('leader');

/** One card to the trick by `who`, remembering who played it and whether hearts broke. */
const toTrick = (c: ReturnType<typeof $<Comp>>, who: ReturnType<typeof $<Seat>>): Stmt =>
  seq(
    move(c, zone('trick')),
    setVar('played', null, scriptValue('append', v('played'), who)),
    R('R5', when(eq(scriptValue<number>('isHeart', c), lit(1)), setVar('broken', null, lit(1)))),
  );

const trick: Stmt = seq(
  eachSeat(clockwise(leader), (s) =>
    seq(
      let_('player', s),
      // On the first trick the opener's two of clubs is already down.
      when(
        not(and(eq(v('firstTrick'), lit(1)), eq(me, leader))),
        seq(R('R4', prompt(me, chooseOption(scriptValue<List<Json>>('legal', me)), 'c', { label: 'play' })), toTrick(card, me)),
      ),
    ),
  ),
  R('R6', let_('winner', scriptValue<Seat>('trickWinner'))),
  R('R6', moveAll(zone('trick'), zone('won', $<Seat>('winner')))),
  R('R6', setVar('leader', null, $<Seat>('winner'))),
  setVar('played', null, lit([])),
  setVar('firstTrick', null, lit(0)),
);

/** The card that opens the first trick. */
const twoOfClubs = (c: E<Comp>) => and(eq(prop(c, 'suit'), CLUBS), eq(prop(c, 'rank'), 2));

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', forEach(seats(), (s) => repeat(13, move(top(zone('stock')), zone('hand', s))))),
  // Passing: everyone picks three at once, then they all move left.
  R('R2', allSeats((s) => repeat(3, seq(prompt(s, chooseOption(cards(zone('hand', s))), 'c', { label: 'pass' }), move(card, zone('passing', s)))))),
  R('R2', forEach(seats(), (s) => moveAll(zone('passing', s), zone('hand', nextSeat(s))))),
  // The two of clubs is led straight away by whoever holds it.
  R('R3', setVar('leader', null, hands.holder(twoOfClubs))),
  R('R3', seq(let_('c', hands.findHeld(twoOfClubs)), toTrick(card, leader as never))),
  loop(trick, { label: 'tricks', until: eq(cardsLeft(), lit(0)) }),
  R('R7', forEach(seats(), (s) => transfer(scriptValue<number>('points', s), 'points', 'nowhere', s))),
  R('R7', endGame(best(seats(), (s) => counter('points', s), { lowest: true }))),
);

function cardsLeft() {
  return sum(map(seats(), (s) => count(cards(zone('hand', s)))));
}

export default definePack({
  id: 'ldx.hearts-trick',
  version: '0.1.0',
  players: { min: 4, max: 4 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'Passing' },
    { id: 'R3', ref: 'Tricks ¶1 (two of clubs leads)' },
    { id: 'R4', ref: 'Tricks 1-2 (follow suit; first trick)' },
    { id: 'R5', ref: 'Tricks 3 (hearts broken)' },
    { id: 'R6', ref: 'Tricks 4 (winner takes and leads)' },
    { id: 'R7', ref: 'Scoring' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'passing', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'trick', shape: 'row', visibility: 'public' },
    { name: 'won', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [{ name: 'points', perSeat: true, min: 0, max: 26 }],
  vars: [
    { name: 'leader', initial: null },
    { name: 'played', initial: [] },
    { name: 'broken', initial: 0 },
    { name: 'firstTrick', initial: 1 },
  ],
  flow,
  scoreCounter: 'points',
  lowScoreWins: true,
  // Greedy-bot estimate: fewer penalty points taken so far is better.
  evaluate: neg(scriptValue<number>('points', $<Seat>('seat'))),
  hooks: {
    ...hooks,
  },  scriptNotes: {
    legal: { rule: 'R4', kind: 'component handling', does: 'cards a seat may play: follow suit, hearts not led until broken, no points on the first trick', closest: 'tricks', whyNot: 'tricks.legal knows follow suit and an unbroken suit, but not the first-trick rule' },
      isHeart: { rule: 'glue', kind: 'game logic', does: 'is this card a heart (1 or 0)', closest: 'none', whyNot: 'glue' },
    append: { rule: 'glue', kind: 'game logic', does: 'appends an item to a list var', closest: 'flow', whyNot: 'no block appends to a list var (tricks.appendHook does the same)' },
    trickWinner: { rule: 'R6', kind: 'component handling', does: 'the highest card of the suit led wins', closest: 'tricks', whyNot: 'tricks.trickWinner with no trump does this; written before the helper existed' },
    points: { rule: 'R7', kind: 'component handling', does: 'penalty points taken, with shooting the moon', closest: 'none', whyNot: 'scoring formula of this game' },
  },

});
