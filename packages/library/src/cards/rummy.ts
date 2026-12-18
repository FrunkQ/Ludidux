// Learn Rummy: our own words, matching docs/games/rummy.md.

import type { Learn } from '../types.js';

export const rummy: Learn = {
  quick:
    'Two to six players race to get rid of their cards by laying them on the table in melds: three or four of a kind, or three or more in a row of one suit. Each turn draw a card, meld or add to melds if you can, then discard. Go out first to score everything left in the other hands.',
  rules: [
    { heading: 'Cards and deal', lines: ['Ten cards each with two players, seven with three or four, six with five or six.', 'One card starts the discard pile; the rest is the stock. Aces are low.'] },
    { heading: 'Melds', lines: ['A set: three or four cards of the same rank.', 'A run: three or more cards of one suit in order, such as 4-5-6 of hearts. A-2-3 counts, Q-K-A does not.'] },
    {
      heading: 'A turn',
      lines: [
        'Draw the top card of the stock or of the discard pile.',
        'Lay down any melds you like, and lay off single cards onto any meld on the table.',
        'Discard one card. Not the one you just picked up from the discard pile.',
      ],
    },
    { heading: 'Running out of stock', lines: ['Turn the discard pile (except its top card) over as a new stock, once. If it runs out again, or after 300 turns, the hand ends.'] },
    { heading: 'Going out and scoring', lines: ['Play your last card to go out and win. You score the cards left in everyone else\'s hand: aces 1, number cards face value, court cards 10.', 'If nobody goes out, lowest hand value wins.'] },
  ],
  lessons: [
    {
      title: 'Spotting melds',
      idea: 'Look for same ranks and for neighbours in one suit.',
      cards: [{ label: 'Your hand', slots: ['7d', '7h', '7c', '4s', '5s', '6s', 'Kh'] }],
      lit: ['7d', '7h', '7c', '4s', '5s', '6s'],
      text: 'Three sevens are a set and 4-5-6 of spades is a run. Lay both down and only the king of hearts is left: one discard and you are out.',
    },
    {
      title: 'Laying off',
      idea: 'Add your card to anyone\'s meld.',
      cards: [{ label: 'On the table', slots: ['9h', 'Th', 'Jh'] }, { label: 'Your hand', slots: ['8h', 'Qh', '3c'] }],
      lit: ['8h', 'Qh'],
      text: 'The run 9-10-J of hearts can take the eight at its low end or the queen at its high end, even though another player laid it.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known ideas for this game, for beginners.',
    longTerm: ['Going out first is everything: the winner scores, everyone else scores nothing.', 'Keep high cards only while they are close to a meld; they cost the most if someone else goes out.'],
    mediumTerm: ['Hold cards that could finish two different melds.', 'Watch what the next player picks up from the discard pile and avoid feeding them.'],
    eachTurn: ['Take the discard only if it completes or nearly completes a meld.', 'Discard high, lonely cards first.', 'Lay off onto other players\' melds when it brings you closer to going out.'],
    mistakes: ['Holding on to melds instead of laying them down when someone is close to going out.', 'Discarding the card the next player clearly wants.'],
  },
};
