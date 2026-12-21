// Rule pack ldx.lasting-ranks: a small original legacy card game for 2 to 4
// seats, written to prove the legacy helper (rules: docs/games/lasting-ranks.md).
// Three rounds of picking a card at once, highest single rank scores. After
// each game the deck changes for good: winners star a card (+1 rank), a card
// with two stars retires, players who scored nothing tear up their lowest
// card, the envelope opens after the second game, and a record is kept.

import {
  $, R, adjust, allSeats, and, best, cards, chooseComponent, count, counter, definePack, endGame, eq, filter, first, forEach, ge, gt,
  legacy, let_, max, move, prompt, prop, repeat, reveal, seats, seq, shuffle, sub, top, when, zone,
  type Comp, type E, type List, type Num, type Seat, type Stmt, transfer } from '@ludidux/kit';

const RANKS = 20; // ranks 1 to 10, two of each
const ENVELOPE = [11, 11, 12, 12, 13, 13];
const TOTAL = RANKS + ENVELOPE.length;
/** Never drop to this many cards in play or fewer (four players need twelve). */
const FLOOR = 12;

/** Cards still in play: not torn up, not in the hall of fame, not sealed. */
const inPlay = sub(sub(sub(TOTAL, count(cards(zone('destroyed')))), count(cards(zone('retired')))), count(cards(zone('sealed'))));
const pickRank = (s: E<Seat>) => prop(top(zone('pick', s)), 'rank');

const round: Stmt = seq(
  R('R2', allSeats((s) => seq(prompt(s, chooseComponent(cards(zone('hand', s))), 'picked', { label: 'pick' }), move($<Comp>('picked'), zone('pick', s))))),
  R('R2', forEach(seats(), (s) => reveal(cards(zone('pick', s))))),
  R('R2', let_('high', max(seats(), (s) => pickRank(s)))),
  R('R2', let_('top', filter(seats(), (s) => eq(pickRank(s), $<Num>('high'))))),
  R('R2', when(eq(count($<List<Seat>>('top')), 1), transfer(1, 'points', 'nowhere', first($<List<Seat>>('top')) as E<Seat>))),
  R('R2', forEach(seats(), (s) => move(top(zone('pick', s)), zone('played', s)))),
);

const lasting: Stmt = seq(
  // The highest rank played, as it was played (before this game's stickers), for the record.
  R('L5', let_('best', max(seats(), (s) => max(cards(zone('played', s)), (c) => prop(c, 'rank')) as E<Num>))),
  // 5.1 and 5.2: each winner stars a card they played; two stars and it retires.
  forEach($<List<Seat>>('winners'), (s) =>
    seq(
      R('L1', prompt(s, chooseComponent(cards(zone('played', s))), 'starred', { label: 'star' })),
      R('L1', legacy.tally($<Comp>('starred'), 'rank', 1)),
      R('L1', legacy.tally($<Comp>('starred'), 'stars', 1)),
      R('L2', when(and(ge(prop($<Comp>('starred'), 'stars'), 2), gt(inPlay, FLOOR)), legacy.retire($<Comp>('starred')))),
    ),
  ),
  // 5.3: a player who scored nothing tears up their lowest card.
  forEach(seats(), (s) =>
    when(
      and(eq(counter('points', s), 0), gt(inPlay, FLOOR)),
      seq(
        R('L3', prompt(s, chooseComponent(best(cards(zone('played', s)), (c) => prop(c, 'rank'), { lowest: true })), 'torn', { label: 'tear up' })),
        R('L3', legacy.destroy($<Comp>('torn'))),
      ),
    ),
  ),
  // 5.4: one more game on the track; the envelope opens after the second.
  R('L4', legacy.addCounter('games', 1)),
  R('L4', when(eq(counter('games'), 2), legacy.unlock(cards(zone('sealed')), zone('deck')))),
  // 5.5: the record.
  R('L5', when(gt($<Num>('best'), counter('record')), legacy.setCounter('record', $<Num>('best')))),
);

const flow: Stmt = seq(
  R('R1', shuffle(zone('deck'))),
  R('R1', forEach(seats(), (s) => repeat(3, move(top(zone('deck')), zone('hand', s))))),
  repeat(3, round),
  R('R3', let_('winners', best(seats(), (s) => counter('points', s)))),
  lasting,
  R('R3', endGame($<List<Seat>>('winners'))),
);

export default definePack({
  id: 'ldx.lasting-ranks',
  version: '0.1.0',
  players: { min: 2, max: 4 },
  rules: [
    { id: 'R1', ref: '§2 Setup' },
    { id: 'R2', ref: '§3 Rounds' },
    { id: 'R3', ref: '§4 End of the game' },
    { id: 'L1', ref: '§5.1 Star sticker' },
    { id: 'L2', ref: '§5.2 Hall of fame' },
    { id: 'L3', ref: '§5.3 Tearing up' },
    { id: 'L4', ref: '§5.4 Games track and envelope' },
    { id: 'L5', ref: '§5.5 Record' },
  ],
  zones: [
    { name: 'deck', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'pick', shape: 'slot', visibility: 'owner', perSeat: true },
    { name: 'played', shape: 'row', visibility: 'public', perSeat: true },
    ...legacy.zones(),
  ],
  components: [
    ...Array.from({ length: RANKS }, (_, i) => ({ slot: `card-${i + 1}`, type: 'card', count: 1, props: { rank: Math.floor(i / 2) + 1, stars: 0 }, zone: 'deck'})),
    ...ENVELOPE.map((rank, i) => ({ slot: `env-${i + 1}`, type: 'card', count: 1, props: { rank, stars: 0, box: 1 }, zone: 'sealed'})),
  ],
  counters: [
    { name: 'points', perSeat: true, min: 0, max: 3 },
    { name: 'games', min: 0 },
    { name: 'record', min: 0 },
  ],
  flow,
  scoreCounter: 'points',
  evaluate: counter('points', $<Seat>('seat')),
});
