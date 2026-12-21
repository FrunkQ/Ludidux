// Rule pack ldx.partner-tricks: four players in two partnerships (s1+s3 against
// s2+s4), one hand of thirteen tricks with a trump suit set by the last card
// dealt; follow suit; the side with more tricks scores one per trick over six.
// A traditional game: the rules text is docs/games/whist.md and the rule refs
// point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  R, add, counter, definePack, endGame, eq, forEach, gt, lit, list, loop, move, playingcards, repeat, reveal, scriptValue, seq,
  setCounter, setVar, shuffle, top, tricks, v, when, zone, sub, $,
  type Seat, type Stmt, scoreChange } from '@ludidux/kit';

const { standardDeck } = playingcards;
const S = (s: string) => lit(s) as never as ReturnType<typeof $<Seat>>;

const hooks = {
  legal: (api: HookApi, seat: Json) => tricks.legal(api, seat),
  trickWinner: (api: HookApi) => tricks.trickWinner(api, api.eval({ k: 'var', name: 'trump' }) as number),
  append: tricks.appendHook,
  /** The dealer's last card (dealt last, so last in the hand). */
  suitOf: (api: HookApi, id: Json) => tricks.card(api, id as string).suit,
};

const team = (a: string, b: string) => add(counter('tricks', S(a)), counter('tricks', S(b)));
const ab = team('s1', 's3'), cd = team('s2', 's4');

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', repeat(13, forEach(list(S('s1'), S('s2'), S('s3'), S('s4')), (s) => move(top(zone('stock')), zone('hand', s))))),
  R('R2', seq(reveal(top(zone('hand', S('s4')))), setVar('trump', null, scriptValue('suitOf', top(zone('hand', S('s4'))))))),
  R('R3', setVar('leader', null, S('s1'))),
  R('R3', loop(tricks.playTrick(), { label: 'tricks', until: eq(add(ab, cd), lit(13)) })),
  R('R4', when(
    gt(ab, cd),
    seq(scoreChange(sub(ab, lit(6)), 'points', S('s1')), scoreChange(sub(ab, lit(6)), 'points', S('s3')), endGame(list(S('s1'), S('s3')))),
    seq(scoreChange(sub(cd, lit(6)), 'points', S('s2')), scoreChange(sub(cd, lit(6)), 'points', S('s4')), endGame(list(S('s2'), S('s4')))),
  )),
);

export default definePack({
  id: 'ldx.partner-tricks',
  version: '0.1.0',
  players: { min: 4, max: 4 },
  rules: [
    { id: 'R1', ref: 'Players and deal' },
    { id: 'R2', ref: 'Trumps' },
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
    { name: 'tricks', kind: 'bookkeeping', perSeat: true, min: 0, max: 13 },
    { name: 'points', perSeat: true, min: 0, max: 7 },
  ],
  vars: [
    { name: 'trump', initial: null },
    { name: 'leader', initial: null },
    { name: 'played', initial: [] },
  ],
  flow,
  scoreCounter: 'points',
  evaluate: counter('tricks', $<Seat>('seat')),
  hooks,
  scriptNotes: {
    legal: { rule: 'glue', kind: 'game logic', does: 'one-line call to tricks.legal for playTrick', closest: 'tricks', whyNot: 'glue' },
    trickWinner: { rule: 'glue', kind: 'game logic', does: 'one-line call to tricks.trickWinner for playTrick', closest: 'tricks', whyNot: 'glue' },
      suitOf: { rule: 'glue', kind: 'game logic', does: 'reads a card\'s suit by id', closest: 'none', whyNot: 'glue' },
  },
});
