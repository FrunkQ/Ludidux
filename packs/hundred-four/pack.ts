// Rule pack ldx.hundred-four: a 104-card simultaneous-play row game for 2 to 10
// seats; lowest penalty wins. Encodes the rules of 6 nimmt! (compatibility
// note only). Raw rules only: numbers and penalty values, no names, text or art.

import {
  $, R, add, adjust, allSeats, any, best, byKey, cards, chooseComponent, chooseZone, count, counter, definePack, eachSeat,
  endGame, eq, filter, first, forEach, gather, ge, isEmpty, last, let_, list, loop, lt, move, moveAll, neg, prompt, prop,
  repeat, reveal, seats, seq, shuffle, sortBy, sum, top, when, zone,
  type Comp, type E, type List, type Seat, type Stmt, type Zone,
} from '@ludidux/kit';

const ROWS = ['row1', 'row2', 'row3', 'row4'];
const rows = list<Zone>(...ROWS.map((r) => zone(r)));
const lastValue = (r: E<Zone>) => prop(last(cards(r)), 'value');
const penaltyIn = (s: E<Seat>) => sum(cards(zone('pile', s)), (c) => prop(c, 'heads'));

function heads(n: number): number {
  if (n === 55) return 7;
  if (n % 11 === 0) return 5;
  if (n % 10 === 0) return 3;
  if (n % 5 === 0) return 2;
  return 1;
}

const placeCard = (s: E<Seat>): Stmt =>
  seq(
    let_('card', top(zone('pending', s))),
    let_('fits', filter(rows, (r) => lt(lastValue(r), prop($<Comp>('card'), 'value')))),
    when(
      isEmpty($<List<Zone>>('fits')),
      // Lower than every row: the seat takes a row of its choice and the card starts that row.
      seq(
        R('R6', prompt(s, chooseZone(rows), 'taken', { label: 'take-row' })),
        R('R6', moveAll($<Zone>('taken'), zone('pile', s))),
        R('R6', move($<Comp>('card'), $<Zone>('taken'))),
      ),
      // Otherwise it goes on the row whose last card is closest below it; a sixth card takes the five.
      seq(
        R('R4', let_('row', first(sortBy($<List<Zone>>('fits'), (r) => lastValue(r), { desc: true })))),
        R('R5', when(eq(count(cards($<Zone>('row'))), 5), moveAll($<Zone>('row'), zone('pile', s)))),
        R('R4', move($<Comp>('card'), $<Zone>('row'))),
      ),
    ),
  );

const flow: Stmt = loop(
  seq(
    // Round setup
    R('R1', gather(['deck', 'pending', 'pile', 'hand', ...ROWS], zone('deck'))),
    R('R1', shuffle(zone('deck'))),
    R('R1', forEach(seats(), (s) => repeat(10, move(top(zone('deck')), zone('hand', s))))),
    R('R1', forEach(rows, (r) => move(top(zone('deck')), r))),
    // Ten turns: everyone chooses at once, then cards are placed lowest first
    repeat(
      10,
      seq(
        R('R2', allSeats((s) => seq(prompt(s, chooseComponent(cards(zone('hand', s))), 'chosen', { label: 'choose' }), move($<Comp>('chosen'), zone('pending', s))))),
        R('R3', forEach(seats(), (s) => reveal(cards(zone('pending', s))))),
        R('R3', eachSeat(byKey((s) => prop(top(zone('pending', s)), 'value')), (s) => placeCard(s))),
      ),
    ),
    // Round end: penalty heads taken are scored
    R('R7', forEach(seats(), (s) => adjust('penalty', s, penaltyIn(s)))),
    R('R8', when(any(seats(), (s) => ge(counter('penalty', s), 66)), endGame(best(seats(), (s) => counter('penalty', s), { lowest: true })))),
  ),
  { label: 'game' },
);

export default definePack({
  id: 'ldx.hundred-four',
  version: '0.1.0',
  players: { min: 2, max: 10 },
  rules: [
    { id: 'R1', ref: 'Setup' },
    { id: 'R2', ref: 'Playing a turn ¶1 (all choose at once)' },
    { id: 'R3', ref: 'Playing a turn ¶2 (reveal, lowest first)' },
    { id: 'R4', ref: 'Placing cards: rule 1 (ascending, smallest difference)' },
    { id: 'R5', ref: 'Placing cards: rule 2 (sixth card)' },
    { id: 'R6', ref: 'Placing cards: rule 3 (card too low)' },
    { id: 'R7', ref: 'End of a round (counting penalty points)' },
    { id: 'R8', ref: 'End of the game (66 points)' },
  ],
  zones: [
    { name: 'deck', shape: 'stack', visibility: 'hidden' },
    ...ROWS.map((name) => ({ name, shape: 'row' as const, visibility: 'public' as const })),
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'pending', shape: 'slot', visibility: 'owner', perSeat: true },
    { name: 'pile', shape: 'set', visibility: 'countOnly', perSeat: true },
  ],
  components: Array.from({ length: 104 }, (_, i) => ({
    slot: `card-${i + 1}`,
    type: 'card',
    count: 1,
    props: { value: i + 1, heads: heads(i + 1) },
    zone: 'deck',
  })),
  counters: [{ name: 'penalty', perSeat: true, min: 0 }],
  flow,
  scoreCounter: 'penalty',
  lowScoreWins: true,
  // Greedy-bot estimate: fewer penalty points (scored and still in the pile) is better.
  evaluate: neg(add(counter('penalty', $<Seat>('seat')), penaltyIn($<Seat>('seat')))),
});
