// Game descriptions for strategy learning: the rules in plain words (no game
// titles), how to draw a position for a model, and a key for the solver's table.
// One entry per pack the learner can play. Only small perfect-information
// two-seat games can be judged by the exact solver.

import type { GamePack, GameState, SeatId } from '@ludidux/core';
import type { GameRecord, OpponentKind } from './learn.js';
import { hundredFourGame } from './hundred-four.js';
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

export const learnGames: Record<string, LearnGame> = {
  'nine-cells': grid('nine-cells', standard, false),
  'nine-cells-misere': grid('nine-cells-misere', misere, true),
  'hundred-four': hundredFourGame(4),
};
