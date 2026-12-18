// Learn Old Maid: our own words, matching docs/games/old-maid.md.

import type { Learn } from '../types.js';

export const oldMaid: Learn = {
  quick:
    'Two to eight players. One queen is taken out, so one queen will never find a partner. Pair up your cards and lay them down; on your turn take a card, unseen, from the next player. Whoever is left holding the odd queen at the end loses.',
  rules: [
    { heading: 'Cards and deal', lines: ['Take the queen of clubs out unseen. Deal all the other 51 cards.'] },
    { heading: 'Pairs', lines: ['Any two cards of the same rank in your hand are laid face up in front of you, straight away.'] },
    { heading: 'A turn', lines: ['Take one card without looking from the next player who still has cards.', 'If it pairs, lay the pair down. An empty hand means you are safe.'] },
    { heading: 'End', lines: ['The last player holding a card is holding the odd queen, and loses. Everyone else wins.'] },
  ],
  lessons: [
    {
      title: 'Making pairs',
      idea: 'Two of a rank go down at once.',
      cards: [{ label: 'You drew', slots: ['7h'] }, { label: 'Your hand', slots: ['7c', 'Kd', '3s'] }],
      lit: ['7h', '7c'],
      text: 'The seven of hearts pairs with your seven of clubs, so both go face up in front of you. Fewer cards, closer to safe.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known ideas for this game, for beginners.',
    longTerm: ['It is mostly luck. The one skill is keeping a straight face when you hold the odd queen.'],
    mediumTerm: ['If you hold the odd queen, hope the next player takes it: some players hold it out a little to tempt them.'],
    eachTurn: ['Take from a different position each time; there is nothing to learn from where cards sit unless the player gives it away.'],
    mistakes: ['Showing your relief or dismay when the queen moves.'],
  },
};
