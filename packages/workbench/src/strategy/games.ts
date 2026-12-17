// Game descriptions for strategy learning: the rules in plain words (no game
// titles), how to draw a position for a model, and a key for the solver's table.
// One entry per pack the learner can play. Only small perfect-information
// two-seat games can be judged by the exact solver.

import type { GamePack, GameState, SeatId } from '@ludidux/core';
import { misere, standard, CELLS } from '../../../../packs/nine-cells/pack.js';

export interface LearnGame {
  name: string;
  pack: GamePack;
  /** The rules, in plain words, as the model is told them. */
  rules: string;
  /** The position as the given seat sees it, in text. */
  render(s: GameState, seat: SeatId): string;
  /** Human label for a choice (what the model writes back). */
  label(choice: string): string;
  /** Choice from the model's label, or null. */
  parse(text: string, legal: string[]): string | null;
  /** Compact key of a position for the solver (must include whose turn it is). */
  key(s: GameState): string;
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
};
