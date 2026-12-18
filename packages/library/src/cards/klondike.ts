// Learn Klondike: our own words, matching docs/games/klondike.md.

import type { Learn } from '../types.js';

export const klondike: Learn = {
  quick:
    'A one-player patience game. Move all 52 cards onto four foundation piles, one per suit, from ace up to king. Seven columns let you build down in alternating colours, and the stock feeds you one card at a time, three times through.',
  rules: [
    { heading: 'Layout', lines: ['Seven columns of one to seven cards, only the top card of each face up.', 'The other 24 cards are the stock. Four empty foundations, one per suit.'] },
    {
      heading: 'Moves',
      lines: [
        'Draw the top stock card onto the waste pile. When the stock runs out, turn the waste over and go again; three times through in all.',
        'Move an ace to its foundation, then build it up in suit: two, three and so on to the king. Cards on foundations stay there.',
        'Move the waste\'s top card, or a face-up card from a column with everything on top of it, onto another column: one rank lower and the other colour.',
        'Only a king (with whatever is on it) may go into an empty column.',
        'When a column\'s face-up cards are all gone, turn its next face-down card up.',
      ],
    },
    { heading: 'End', lines: ['You win with all 52 cards home. The game ends when no move is possible, or after 600 moves.'] },
  ],
  lessons: [
    {
      title: 'Building down',
      idea: 'One lower, other colour.',
      cards: [{ label: 'Column', slots: ['8s'] }, { label: 'Fits on it', slots: ['7d', '7h'] }, { label: 'Does not', slots: ['7c', '6d'] }],
      lit: ['7d', '7h'],
      text: 'A black eight takes a red seven, either red seven. A black seven is the wrong colour and a six is too low.',
    },
    {
      title: 'Free the face-down cards',
      idea: 'Hidden cards are the real problem; uncover them first.',
      cards: [{ label: 'Columns', slots: ['Qh', 'Jc', '5d'] }],
      lit: ['Jc'],
      text: 'If the jack of clubs sits on top of four face-down cards and the queen of hearts on top of none, moving the jack onto the queen turns up a new card. Prefer moves that reveal cards in the tallest hidden columns.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known ideas for this game, for beginners.',
    longTerm: ['Every win depends on turning up all the face-down cards. Treat each move as a way to reveal one.'],
    mediumTerm: [
      'Work on the columns with the most face-down cards first.',
      'Do not empty a column unless you have a king ready to fill it.',
      'Keep the foundations roughly level: a card sent home early may be needed later to hold a lower card of the other colour.',
    ],
    eachTurn: [
      'Look at the columns before drawing: play every move that turns up a card first.',
      'Aces and twos can always go home at once.',
      'When choosing between two red sevens for a black eight, pick the one that frees more.',
    ],
    mistakes: ['Drawing from the stock before using the columns.', 'Emptying a column with no king to put there.', 'Sending cards home that are still needed in the columns.'],
  },
};
