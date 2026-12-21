// Rule pack ldx.odd-queen: 2-8 players, the standard deck less one queen; lay
// down pairs; take one unseen card from the next player still holding cards;
// empty hands are safe; whoever is left holding the odd queen loses. A
// traditional game: the rules text is docs/games/old-maid.md and the rule refs
// point at its sections.

import {
  $, R, adjust, cards, chooseNumber, clockwise, count, counter, definePack, eachSeat, endGame, eq, filter, forEach, isEmpty, let_,
  lit, loop, move, ne, nextSeat, not, playingcards, prompt, prop, seats, seq, setStatus, shuffle, top, when, zone, hands, deckOrder,
  type Seat, type Stmt,
} from '@ludidux/kit';

const MAX_TURNS = 600;
const components = playingcards.standardDeck({ zone: 'stock' }).map((c) => (c.slot === 'Qc' ? { ...c, zone: 'box' } : c));

const me = $<Seat>('player');
const from = $<Seat>('from');
const holding = filter(seats(), (s) => not(isEmpty(cards(zone('hand', s)))));
const outIfEmpty = (s: ReturnType<typeof $<Seat>>) => when(isEmpty(cards(zone('hand', s))), setStatus(s, 'out'));
/** Lay down every pair in a seat's hand (three of a kind keeps one). */
const pairs = (s: ReturnType<typeof $<Seat>>) => hands.collectSets(zone('hand', s), zone('pairs', s), 'rank', 2);
const finish: Stmt = R('R4', seq(let_('loser', hands.holder((c) => eq(prop(c, 'rank'), 12))), endGame(filter(seats(), (s) => ne(s, $<Seat>('loser'))))));

const turn = (s: ReturnType<typeof $<Seat>>): Stmt =>
  when(
    not(isEmpty(cards(zone('hand', s)))),
    seq(
      let_('player', s),
      let_('from', nextSeat(me, { skipOut: true })),
      R('R3', prompt(me, chooseNumber(1, count(cards(zone('hand', from)))), 'n', { label: 'take-card' })),
      R('R3', deckOrder.takeAt(zone('hand', from), zone('hand', me), $<number>('n'), { fromBottom: true })),
      R('R2', pairs(me)),
      R('R3', outIfEmpty(me)),
      R('R3', outIfEmpty(from)),
      adjust('turns', null, 1),
      R('R4', when(eq(count(holding), lit(1)), finish)),
      R('R4', when(eq(counter('turns'), lit(MAX_TURNS)), finish)),
    ),
  );

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', loop(eachSeat(clockwise(), (s) => when(not(isEmpty(cards(zone('stock')))), move(top(zone('stock')), zone('hand', s)))), { label: 'deal', until: isEmpty(cards(zone('stock'))) })),
  R('R2', forEach(seats(), (s) => seq(pairs(s as never), outIfEmpty(s as never)))),
  R('R4', when(eq(count(holding), lit(1)), finish)),
  loop(eachSeat(clockwise(), (s) => turn(s as never), { skip: ['out'] }), { label: 'game' }),
);

export default definePack({
  id: 'ldx.odd-queen',
  version: '0.1.0',
  players: { min: 2, max: 8 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'Pairs' },
    { id: 'R3', ref: 'A turn' },
    { id: 'R4', ref: 'End' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'box', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'pairs', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components,
  counters: [{ name: 'turns', kind: 'bookkeeping', min: 0, max: MAX_TURNS }],
  flow,
});
