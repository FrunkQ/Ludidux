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
  type Comp, type List, type Seat, type Stmt,
} from '@ludidux/kit';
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
  /** Who holds the two of clubs (it is led at once, so nothing hidden stays waiting on it). */
  opener: (api: HookApi): Json => {
    for (const s of api.state.seats) if (api.zoneItems(`hand@${s}`).some((id) => p(api, id).suit === CLUBS && p(api, id).rank === 2)) return s;
    return api.state.seats[0];
  },
  twoOfClubs: (api: HookApi): Json => Object.keys(api.state.components).find((id) => p(api, id).suit === CLUBS && p(api, id).rank === 2)!,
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

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', forEach(seats(), (s) => repeat(13, move(top(zone('stock')), zone('hand', s))))),
  // Passing: everyone picks three at once, then they all move left.
  R('R2', allSeats((s) => repeat(3, seq(prompt(s, chooseOption(scriptValue<List<Json>>('handOf', s)), 'c', { label: 'pass' }), move(card, zone('passing', s)))))),
  R('R2', forEach(seats(), (s) => moveAll(zone('passing', s), zone('hand', nextSeat(s))))),
  // The two of clubs is led straight away by whoever holds it.
  R('R3', setVar('leader', null, scriptValue<Seat>('opener'))),
  R('R3', toTrick(scriptValue<Comp>('twoOfClubs') as never, leader as never)),
  loop(trick, { label: 'tricks', until: eq(cardsLeft(), lit(0)) }),
  R('R7', forEach(seats(), (s) => setCounter('points', s, scriptValue<number>('points', s)))),
  R('R7', endGame(best(seats(), (s) => counter('points', s), { lowest: true }))),
);

function cardsLeft() {
  return scriptValue<number>('cardsLeft');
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
    handOf: (api: HookApi, seat: Json) => [...api.zoneItems(`hand@${seat}`)],
    cardsLeft: (api: HookApi) => api.state.seats.reduce((t, s) => t + api.zoneItems(`hand@${s}`).length, 0),
  },  scriptNotes: {
    legal: { rule: 'R4', kind: 'component handling', does: 'cards a seat may play: follow suit, hearts not led until broken, no points on the first trick', closest: 'tricks', whyNot: 'tricks.legal knows follow suit and an unbroken suit, but not the first-trick rule' },
    opener: { rule: 'R3', kind: 'component handling', does: 'who holds the two of clubs', closest: 'none', whyNot: 'no helper finds who holds a card with given props' },
    twoOfClubs: { rule: 'R3', kind: 'component handling', does: 'the two of clubs among all cards', closest: 'none', whyNot: 'no helper finds a component by its props' },
    isHeart: { rule: 'glue', kind: 'game logic', does: 'is this card a heart (1 or 0)', closest: 'none', whyNot: 'glue' },
    append: { rule: 'glue', kind: 'game logic', does: 'appends an item to a list var', closest: 'flow', whyNot: 'no block appends to a list var (tricks.appendHook does the same)' },
    trickWinner: { rule: 'R6', kind: 'component handling', does: 'the highest card of the suit led wins', closest: 'tricks', whyNot: 'tricks.trickWinner with no trump does this; written before the helper existed' },
    points: { rule: 'R7', kind: 'component handling', does: 'penalty points taken, with shooting the moon', closest: 'none', whyNot: 'scoring formula of this game' },
    handOf: { rule: 'glue', kind: 'component handling', does: 'a seat\'s hand as a list for a choice', closest: 'cards.move', whyNot: 'cards(zone) gives the same as a block; kept from an earlier version' },
    cardsLeft: { rule: 'R6', kind: 'component handling', does: 'cards left in all hands', closest: 'cards.move', whyNot: 'could be count(cards(z)) summed over seats' },
  },

});
