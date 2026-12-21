// Rule pack ldx.bid-exact: 3-7 players, seven rounds of 7 down to 1 card; trumps
// from the turned card; each player bids the exact number of tricks they will
// take (the dealer may not make the bids add up to the hand size); exact bids
// score 10 plus the bid. A traditional game: the rules text is docs/games/oh-hell.md
// and the rule refs point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, add, adjust, best, chooseOption, clockwise, counter, definePack, eachSeat, endGame, eq, forEach, gather, let_, lit, loop, move,
  nextSeat, playingcards, prompt, repeat, scriptValue, seats, seq, setCounter, setVar, shuffle, sum, top, tricks, v, when, zone,
  type List, type Seat, type Stmt, transfer } from '@ludidux/kit';

const { standardDeck } = playingcards;
const SIZES = [7, 6, 5, 4, 3, 2, 1];

const hooks = {
  legal: (api: HookApi, seat: Json) => tricks.legal(api, seat),
  trickWinner: (api: HookApi) => tricks.trickWinner(api, api.eval({ k: 'var', name: 'trump' }) as number),
  append: tricks.appendHook,
  suitOf: (api: HookApi, id: Json) => tricks.card(api, id as string).suit,
  /** Bids open to a seat: 0..size, except that the dealer may not make the total equal the size. */
  bids: (api: HookApi, seat: Json): number[] => {
    const size = api.eval({ k: 'var', name: 'size' }) as number;
    const all = Array.from({ length: size + 1 }, (_, i) => i);
    if (seat !== api.eval({ k: 'var', name: 'dealer' })) return all;
    const others = api.state.seats.filter((s) => s !== seat).reduce((t, s) => t + (api.eval({ k: 'counter', name: 'bid', seat: { k: 'lit', v: s } }) as number), 0);
    const ok = all.filter((b) => others + b !== size);
    return ok.length ? ok : all;
  },
};

const dealer = v<Seat>('dealer');
const size = v<number>('size');
const me = $<Seat>('player');

const round = (n: number): Stmt =>
  seq(
    setVar('size', null, lit(n)),
    R('R2', gather(['stock', 'hand', 'won', 'trick', 'turned'], zone('stock'))),
    R('R2', shuffle(zone('stock'))),
    R('R2', repeat(n, eachSeat(clockwise(nextSeat(dealer)), (s) => move(top(zone('stock')), zone('hand', s))))),
    R('R2', move(top(zone('stock')), zone('turned'))),
    R('R2', setVar('trump', null, scriptValue('suitOf', top(zone('turned'))))),
    forEach(seats(), (s) => seq(setCounter('bid', s, lit(0)), setCounter('tricks', s, lit(0)))),
    R('R3', eachSeat(clockwise(nextSeat(dealer)), (s) => seq(let_('player', s), prompt(me, chooseOption(scriptValue<List<Json>>('bids', me)), 'b', { label: 'bid' }), setCounter('bid', me, $<number>('b'))))),
    R('R4', setVar('leader', null, nextSeat(dealer))),
    R('R4', loop(tricks.playTrick(), { label: 'tricks', until: eq(sum(seats(), (s) => counter('tricks', s)), size) })),
    R('R5', forEach(seats(), (s) => when(eq(counter('tricks', s), counter('bid', s)), transfer(add(lit(10), counter('bid', s)), 'score', 'nowhere', s)))),
    setVar('dealer', null, nextSeat(dealer)),
  );

const flow: Stmt = seq(
  R('R1', setVar('dealer', null, lit('s1') as never)),
  ...SIZES.map(round),
  R('R5', endGame(best(seats(), (s) => counter('score', s)))),
);

export default definePack({
  id: 'ldx.bid-exact',
  version: '0.1.0',
  players: { min: 3, max: 7 },
  rules: [
    { id: 'R1', ref: 'Players and rounds' },
    { id: 'R2', ref: 'Deal and trumps' },
    { id: 'R3', ref: 'Bidding' },
    { id: 'R4', ref: 'Tricks' },
    { id: 'R5', ref: 'Scoring' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'turned', shape: 'stack', visibility: 'public' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'trick', shape: 'row', visibility: 'public' },
    { name: 'won', shape: 'stack', visibility: 'public', perSeat: true },
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [
    { name: 'bid', kind: 'bookkeeping', perSeat: true, min: 0, max: 7 },
    { name: 'tricks', kind: 'bookkeeping', perSeat: true, min: 0, max: 7 },
    { name: 'score', perSeat: true, min: 0, max: 200 },
  ],
  vars: [
    { name: 'dealer', initial: null },
    { name: 'size', initial: 0 },
    { name: 'trump', initial: null },
    { name: 'leader', initial: null },
    { name: 'played', initial: [] },
  ],
  flow,
  scoreCounter: 'score',
  evaluate: counter('score', $<Seat>('seat')),
  hooks,
  scriptNotes: {
    legal: { rule: 'glue', kind: 'game logic', does: 'one-line call to tricks.legal for playTrick', closest: 'tricks', whyNot: 'glue' },
    trickWinner: { rule: 'glue', kind: 'game logic', does: 'one-line call to tricks.trickWinner for playTrick', closest: 'tricks', whyNot: 'glue' },
    suitOf: { rule: 'glue', kind: 'game logic', does: 'reads a card\'s suit by id', closest: 'none', whyNot: 'glue' },
    bids: { rule: 'R3', kind: 'game logic', does: 'bids open to a seat; the dealer may not make the total equal the hand size', closest: 'none', whyNot: 'a bidding rule of this game' },
  },
});
