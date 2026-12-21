// Rule pack ldx.spade-trumps: four players in partnerships (s1+s3, s2+s4), one
// hand; bids 0-13 (0 = nil); suit 0 is always trumps and may not be led until
// broken; contracts score 10 a trick plus 1 per extra, failed contracts lose 10 a
// trick, nil bids win or lose 100. A traditional game: the rules text is
// docs/games/spades.md and the rule refs point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, add, chooseNumber, clockwise, counter, definePack, eachSeat, endGame, eq, forEach, gt, let_, lit, list, loop, move, playingcards,
  prompt, repeat, scriptValue, seq, setCounter, setVar, shuffle, top, tricks, when, zone, lt,
  type Seat, type Stmt, scoreChange } from '@ludidux/kit';

const { standardDeck } = playingcards;
const SPADES = 0;
const S = (s: string) => lit(s) as never as ReturnType<typeof $<Seat>>;

/** A partnership's score from its two bids and tricks. */
export function sideScore(bids: [number, number], took: [number, number]): number {
  const contract = bids[0] + bids[1];
  const total = took[0] + took[1];
  let score = total >= contract ? 10 * contract + (total - contract) : -10 * contract;
  for (const i of [0, 1]) if (bids[i] === 0) score += took[i] === 0 ? 100 : -100;
  return score;
}

const hooks = {
  legal: (api: HookApi, seat: Json) => tricks.legal(api, seat, { unbrokenSuit: SPADES }),
  trickWinner: (api: HookApi) => tricks.trickWinner(api, SPADES),
  append: tricks.appendHook,
  isSpade: (api: HookApi, id: Json) => (tricks.card(api, id as string).suit === SPADES ? 1 : 0),
  side: (api: HookApi, a: Json, b: Json) => {
    const c = (name: string, s: Json) => api.eval({ k: 'counter', name, seat: { k: 'lit', v: s } }) as number;
    return sideScore([c('bid', a), c('bid', b)], [c('tricks', a), c('tricks', b)]);
  },
};

const me = $<Seat>('player');
const total = add(counter('tricks', S('s1')), counter('tricks', S('s2')), counter('tricks', S('s3')), counter('tricks', S('s4')));

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', repeat(13, forEach(list(S('s1'), S('s2'), S('s3'), S('s4')), (s) => move(top(zone('stock')), zone('hand', s))))),
  R('R2', eachSeat(clockwise(), (s) => seq(let_('player', s), prompt(me, chooseNumber(0, 13), 'b', { label: 'bid' }), setCounter('bid', me, $<number>('b'))))),
  R('R3', setVar('leader', null, S('s1'))),
  R('R3', loop(tricks.playTrick({ onCard: (c) => when(eq(scriptValue<number>('isSpade', c), lit(1)), setVar('broken', null, lit(1))) }), { label: 'tricks', until: eq(total, lit(13)) })),
  R('R4', let_('ab', scriptValue<number>('side', S('s1'), S('s3')))),
  R('R4', let_('cd', scriptValue<number>('side', S('s2'), S('s4')))),
  R('R4', seq(...['s1', 's3'].map((s) => scoreChange($<number>('ab'), 'score', S(s))), ...['s2', 's4'].map((s) => scoreChange($<number>('cd'), 'score', S(s))))),
  R('R4', when(gt($<number>('ab'), $<number>('cd')), endGame(list(S('s1'), S('s3'))), when(lt($<number>('ab'), $<number>('cd')), endGame(list(S('s2'), S('s4'))), endGame(list(S('s1'), S('s2'), S('s3'), S('s4')))))),
);

export default definePack({
  id: 'ldx.spade-trumps',
  version: '0.1.0',
  players: { min: 4, max: 4 },
  rules: [
    { id: 'R1', ref: 'Players and deal' },
    { id: 'R2', ref: 'Bidding' },
    { id: 'R3', ref: 'Tricks' },
    { id: 'R4', ref: 'Scoring' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'trick', shape: 'row', visibility: 'public' },
    { name: 'won', shape: 'stack', visibility: 'public', perSeat: true },
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [
    { name: 'bid', kind: 'bookkeeping', perSeat: true, min: 0, max: 13 },
    { name: 'tricks', kind: 'bookkeeping', perSeat: true, min: 0, max: 13 },
    { name: 'score', perSeat: true, min: -400, max: 400 },
  ],
  vars: [
    { name: 'leader', initial: null },
    { name: 'played', initial: [] },
    { name: 'broken', initial: 0 },
  ],
  flow,
  scoreCounter: 'score',
  evaluate: counter('tricks', $<Seat>('seat')),
  hooks,
  scriptNotes: {
    legal: { rule: 'glue', kind: 'game logic', does: 'one-line call to tricks.legal for playTrick', closest: 'tricks', whyNot: 'glue' },
    trickWinner: { rule: 'glue', kind: 'game logic', does: 'one-line call to tricks.trickWinner for playTrick', closest: 'tricks', whyNot: 'glue' },
    isSpade: { rule: 'glue', kind: 'game logic', does: 'is this card a spade (1 or 0)', closest: 'none', whyNot: 'glue' },
    side: { rule: 'R4', kind: 'game logic', does: 'a partnership\'s score from its two bids and tricks', closest: 'none', whyNot: 'scoring formula of this game' },
  },
});
