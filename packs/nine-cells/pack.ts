// Rule pack ldx.nine-cells: two seats take turns putting a mark in an empty cell
// of a 3x3 grid. In the standard form three of your marks in a line wins; in the
// "line-loses" form (ldx.nine-cells-misere) making three in a line loses. A full
// grid with no line is a tie. Raw rules only: cells, marks, lines.
// Used as the smallest test of strategy learning (tools/strategy-learn).

import {
  $, R, and, cards, chooseZone, clockwise, cond, count, definePack, eachSeat, endGame, eq, filter, first, isEmpty, let_,
  list, lit, loop, move, nextSeat, or, prompt, prop, seats, seq, when, zone,
  type Comp, type E, type GamePack, type Seat, type Stmt, type Zone,
} from '@ludidux/kit';

export const CELLS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'];
/** The eight lines: rows, columns, diagonals (cells numbered 1-9 left to right, top to bottom). */
export const LINES = [
  [1, 2, 3], [4, 5, 6], [7, 8, 9],
  [1, 4, 7], [2, 5, 8], [3, 6, 9],
  [1, 5, 9], [3, 5, 7],
].map((l) => l.map((n) => `c${n}`));

const me = $<Seat>('player');
/** The first seat places side-1 marks, the second seat side-2 marks. */
const sideOf = (s: E<Seat>) => cond(eq(s, lit('s1') as unknown as E<Seat>), 1, 2);
const hasMark = (cell: string, s: E<Seat>) => eq(count(filter(cards(zone(cell)), (c) => eq(prop(c, 'side'), sideOf(s)))), 1);
const madeLine = (s: E<Seat>) => or(...LINES.map((l) => and(...l.map((c) => hasMark(c, s)))));
const emptyCells = filter(list<Zone>(...CELLS.map((c) => zone(c))), (z) => isEmpty(cards(z)));

function build(lineLoses: boolean): GamePack {
  const flow: Stmt = loop(
    eachSeat(clockwise(), (s) =>
      seq(
        let_('player', s),
        R('R2', prompt(me, chooseZone(emptyCells), 'cell', { label: 'place' })),
        R('R2', move(first(filter(cards(zone('supply')), (c: E<Comp>) => eq(prop(c, 'side'), sideOf(me)))), $<Zone>('cell'))),
        R('R3', when(madeLine(me), endGame(lineLoses ? list<Seat>(nextSeat(me)) : list<Seat>(me)))),
        R('R4', when(isEmpty(emptyCells), endGame(seats()))),
      ),
    ),
    { label: 'game' },
  );
  return definePack({
    id: lineLoses ? 'ldx.nine-cells-misere' : 'ldx.nine-cells',
    version: '0.1.0',
    players: { min: 2, max: 2 },
    rules: [
      { id: 'R1', ref: 'Setup (empty 3x3 grid, first seat starts)' },
      { id: 'R2', ref: 'Turn (one mark in an empty cell)' },
      { id: 'R3', ref: lineLoses ? 'End: three in a line loses' : 'End: three in a line wins' },
      { id: 'R4', ref: 'End: full grid is a tie' },
    ],
    zones: [
      { name: 'supply', shape: 'set', visibility: 'public' },
      ...CELLS.map((name) => ({ name, shape: 'slot' as const, visibility: 'public' as const })),
    ],
    components: [
      { slot: 'mark-1', type: 'mark', count: 5, props: { side: 1 }, zone: 'supply' },
      { slot: 'mark-2', type: 'mark', count: 5, props: { side: 2 }, zone: 'supply' },
    ],
    flow: R('R1', flow),
  });
}

export const standard = build(false);
export const misere = build(true);
export default standard;
