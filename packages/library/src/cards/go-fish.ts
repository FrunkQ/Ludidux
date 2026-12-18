// Learn Go Fish: our own words, matching docs/games/go-fish.md.

import type { Learn } from '../types.js';

export const goFish: Learn = {
  quick:
    'Two to six players collect sets of four cards of the same rank, called books. On your turn ask another player for a rank you already hold. If they have any, they hand them all over and you ask again; if not, you "go fish" from the pool. Most books at the end wins.',
  rules: [
    { heading: 'Cards and deal', lines: ['One standard deck, no jokers.', 'Seven cards each with two or three players, five each with four or more.', 'The rest are the face-down pool.'] },
    {
      heading: 'A turn',
      lines: [
        'If your hand is empty, draw a card first. If the pool is empty too, you miss your turn.',
        'Ask one other player who has cards for a rank you hold at least one of.',
        'If they have any, they give you all of that rank and you ask again.',
        'If not, draw the top card of the pool. If it is the rank you asked for, show it and ask again; otherwise your turn ends.',
      ],
    },
    { heading: 'Books', lines: ['As soon as you hold all four of a rank, lay them face up in front of you.'] },
    { heading: 'End', lines: ['When all thirteen books are made, the player with the most books wins. Ties share the win.'] },
  ],
  lessons: [
    {
      title: 'What can I ask for?',
      idea: 'Only ranks you already hold.',
      cards: [{ label: 'Your hand', slots: ['7s', '7h', 'Kd', '2c'] }],
      lit: ['7s', 'Kd', '2c'],
      text: 'You may ask for sevens, kings or twos, and nothing else. With two sevens already, asking for sevens is the quickest way to a book.',
    },
    {
      title: 'Remember what you hear',
      idea: 'Every ask tells you what someone holds.',
      cards: [{ label: 'Ben asked for', slots: ['Qh'] }, { label: 'Your hand', slots: ['Qs', '4d', '9c'] }],
      lit: ['Qs'],
      text: 'Ben just asked someone for queens and missed. So Ben holds at least one queen. On your turn, ask Ben for queens.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known ideas for this game, for beginners.',
    longTerm: ['Books win, so every ask should move you toward completing ranks, and away from feeding other players.'],
    mediumTerm: [
      'Keep track of who has asked for which ranks: they must still hold them unless they made the book.',
      'Prefer ranks where you hold two or three: one more hit finishes a book.',
    ],
    eachTurn: [
      'Ask first for a rank you know someone holds (they asked for it earlier).',
      'If you know nothing, ask for the rank you hold most of, from the player with the most cards.',
      'Avoid asking for a rank you hold only one of when others are likely short on it: it tells everyone you have it.',
    ],
    mistakes: ['Forgetting what others asked for.', 'Asking the player who just failed to get that rank.'],
  },
};
