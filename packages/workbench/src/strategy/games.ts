// Game descriptions for strategy learning: the rules in plain words (no game
// titles), how to draw a position for a model, and a key for the solver's table.
// One entry per pack the learner can play. Only small perfect-information
// two-seat games can be judged by the exact solver.

import type { GamePack, GameState, SeatId } from '@ludidux/core';
import type { GameRecord, OpponentKind } from './learn.js';
import { hundredFourGame } from './hundred-four.js';
import type { FeatureCtx, FeatureMenu } from './policy.js';
import { misere, standard, CELLS } from '../../../../packs/nine-cells/pack.js';

export interface LearnGame {
  name: string;
  pack: GamePack;
  /** The rules, in plain words, as the model is told them. */
  rules: string;
  /** The position as the given seat sees it, in text. */
  render(s: GameState, seat: SeatId): string;
  /** Human label for a choice (what the model writes back). */
  label(choice: string, s?: GameState): string;
  /** Choice from the model's reply, or null. */
  parse(text: string, legal: string[], s: GameState): string | null;
  /** Compact key of a position for the solver (must include whose turn it is). */
  key(s: GameState): string;
  /** Small perfect-information two-seat games: grade moves and offer a perfect opponent. */
  solvable?: boolean;
  /** Seats at the table (default 2). */
  seats?: number;
  /** Seats the model plays, one batch of games each (default s1 and s2). */
  sides?: SeatId[];
  /** Opponents (default perfect and random). */
  opponents?: OpponentKind[];
  sideName(seat: SeatId): string;
  /** End of the measured game for the seat: points 0 to 1, or null to play on. Default: the game's own end. */
  outcome?(s: GameState, seat: SeatId): number | null;
  /** A running tally for the seat (e.g. penalty so far), recorded with each model move. */
  tally?(s: GameState, seat: SeatId): number;
  /** Plain words for a model move, worked out before it is applied. */
  note?(s: GameState, seat: SeatId, label: string | undefined, choice: string): string;
  /** The end position in text, for game records. */
  finalBoard(s: GameState, seat: SeatId): string;
  /** A simple rule-of-thumb bot for the game (opponent kind 'careful'). */
  careful?(s: GameState, seat: SeatId, legal: string[]): string;
  /** Evidence table over all games so far (default: results by opening). */
  evidence?(games: GameRecord[]): string;
  /** Facts a tested policy may use (claim testing). */
  features?: FeatureMenu;
  /** Extra line for the notes request and the explanation request. */
  notesHint?: string;
  explainHint?: string;
}

const mark = (s: GameState, cell: string) => {
  const items = s.zones[cell]?.items ?? [];
  if (!items.length) return '.';
  return s.components[items[0]].props.side === 1 ? 'X' : 'O';
};

const gridRules = (lineLoses: boolean) =>
  [
    'Two players take turns. The board is a 3 by 3 grid. Cells are numbered 1 to 9:',
    '  1 2 3',
    '  4 5 6',
    '  7 8 9',
    'The first player places X marks, the second player places O marks.',
    'On your turn you put one of your marks in any empty cell. You must place a mark; you cannot pass.',
    lineLoses
      ? 'If you complete three of YOUR OWN marks in a line (a row, a column or a diagonal), you LOSE: the other player wins at once.'
      : 'If you complete three of your own marks in a line (a row, a column or a diagonal), you win at once.',
    'If all nine cells are filled and nobody ' + (lineLoses ? 'has been forced to complete a line' : 'has a line') + ', the game is a tie.',
  ].join('\n');

function grid(name: string, pack: GamePack, lineLoses: boolean): LearnGame {
  return {
    name,
    pack,
    rules: gridRules(lineLoses),
    render(s, seat) {
      const rows = [0, 1, 2].map((r) => CELLS.slice(r * 3, r * 3 + 3).map((c, i) => (mark(s, c) === '.' ? String(r * 3 + i + 1) : mark(s, c))).join(' '));
      return `You are ${seat === 's1' ? 'X (you moved first)' : 'O (you moved second)'}. Board (numbers are empty cells):\n  ${rows.join('\n  ')}`;
    },
    solvable: true,
    features: gridFeatures,
    sideName: (seat) => (seat === 's1' ? 'X, first' : 'O, second'),
    finalBoard(s, seat) {
      return this.render(s, seat).split('\n').slice(1).join('\n');
    },
    label: (choice) => choice.replace(/^c/, ''),
    parse(text, legal) {
      const m = text.match(/MOVE\s*:\s*(\d)/i);
      if (!m) return null;
      const c = `c${m[1]}`;
      return legal.includes(c) ? c : null;
    },
    key: (s) => CELLS.map((c) => mark(s, c)).join('') + ':' + (s.prompts[0]?.seat ?? '-'),
  };
}

// ---------------------------------------------------------------- facts for tested policies on the 3x3 grid

const LINE_IDX = [
  [1, 2, 3], [4, 5, 6], [7, 8, 9], [1, 4, 7], [2, 5, 8], [3, 6, 9], [1, 5, 9], [3, 5, 7],
];
type Cells = string[]; // index 1..9: 'X' | 'O' | '.'
const cellsOf = (s: GameState): Cells => ['', ...CELLS.map((c) => mark(s, c))];
const myMark = (seat: SeatId) => (seat === 's1' ? 'X' : 'O');
const theirMark = (seat: SeatId) => (seat === 's1' ? 'O' : 'X');
const num = (choice: string) => Number(choice.slice(1));
const completes = (b: Cells, n: number, m: string) => LINE_IDX.some((l) => l.includes(n) && l.every((i) => i === n || b[i] === m));
const after = (b: Cells, n: number, m: string) => b.map((v, i) => (i === n ? m : v));
const safeCells = (b: Cells, m: string) => b.reduce((a, v, i) => a + (i > 0 && v === '.' && !completes(b, i, m) ? 1 : 0), 0);

const gridFeatures: FeatureMenu = {
  context: {
    move_number: { about: 'how many marks are already on the board, plus one (1 to 9)', of: (c) => cellsOf(c.s).filter((v) => v === 'X' || v === 'O').length + 1 },
    i_am_first: { about: '1 if you are the first player (X), else 0', of: (c) => (c.seat === 's1' ? 1 : 0) },
  },
  move: {
    completes_my_line: { about: '1 if this cell completes three of your own marks in a line', of: (c, x) => (completes(cellsOf(c.s), num(x), myMark(c.seat)) ? 1 : 0) },
    completes_their_line: { about: "1 if this cell is the one the other player needs to complete three of their marks (taking it blocks them)", of: (c, x) => (completes(cellsOf(c.s), num(x), theirMark(c.seat)) ? 1 : 0) },
    makes_my_two: {
      about: 'number of lines through this cell that would then hold two of your marks and one empty cell',
      of: (c, x) => {
        const b = after(cellsOf(c.s), num(x), myMark(c.seat));
        return LINE_IDX.filter((l) => l.includes(num(x)) && l.filter((i) => b[i] === myMark(c.seat)).length === 2 && l.some((i) => b[i] === '.')).length;
      },
    },
    centre: { about: '1 for cell 5', of: (_c, x) => (num(x) === 5 ? 1 : 0) },
    corner: { about: '1 for cells 1, 3, 7, 9', of: (_c, x) => ([1, 3, 7, 9].includes(num(x)) ? 1 : 0) },
    edge: { about: '1 for cells 2, 4, 6, 8', of: (_c, x) => ([2, 4, 6, 8].includes(num(x)) ? 1 : 0) },
    opposite_their_last: {
      about: "1 if this cell is straight across the centre from the other player's last mark (1-9, 2-8, 3-7, 4-6)",
      of: (c, x) => {
        const last = [...c.history].reverse().find((h) => h.seat !== c.seat);
        return last && num(last.choice) !== 5 && num(last.choice) + num(x) === 10 ? 1 : 0;
      },
    },
    lines_with_their_mark: { about: 'number of lines through this cell that already hold one of the other player\'s marks', of: (c, x) => LINE_IDX.filter((l) => l.includes(num(x)) && l.some((i) => cellsOf(c.s)[i] === theirMark(c.seat))).length },
    my_safe_cells_after: { about: 'after this move, how many empty cells you could still take without completing your own line', of: (c, x) => safeCells(after(cellsOf(c.s), num(x), myMark(c.seat)), myMark(c.seat)) },
    their_safe_cells_after: { about: 'after this move, how many empty cells the other player could take without completing their own line', of: (c, x) => safeCells(after(cellsOf(c.s), num(x), myMark(c.seat)), theirMark(c.seat)) },
  },
};

export const learnGames: Record<string, LearnGame> = {
  'nine-cells': grid('nine-cells', standard, false),
  'nine-cells-misere': grid('nine-cells-misere', misere, true),
  'hundred-four': hundredFourGame(4),
};
