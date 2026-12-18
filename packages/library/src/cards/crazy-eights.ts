// Learn Crazy Eights: our own words, matching docs/games/crazy-eights.md.

import type { Learn } from '../types.js';

export const crazyEights: Learn = {
  quick:
    'Two to seven players try to be first to get rid of all their cards. On your turn you play a card that matches the top of the pile by number or by suit, or you draw. Eights are wild: play one on anything and name the suit the next player must follow.',
  rules: [
    { heading: 'Cards and deal', lines: ['One standard deck, no jokers.', 'Seven cards each with two players, five each with three or more.', 'Turn the next card face up to start the pile; the rest is the face-down stock.'] },
    {
      heading: 'Matching',
      lines: [
        'A card matches if it has the same rank as the top card, or is of the current suit.',
        'The current suit is the top card\'s suit, unless an eight was just played: then it is the suit its player named.',
        'Eights are wild and can be played on anything.',
      ],
    },
    {
      heading: 'A turn',
      lines: [
        'Play one matching card, or draw one card from the stock. You may draw even if you could play.',
        'After drawing you may play a matching card (the new one or any other), or pass.',
        'If the stock is empty and you do not play, you pass.',
      ],
    },
    {
      heading: 'End of the hand',
      lines: [
        'The first player to play their last card wins.',
        'The others score penalty points for cards left: 50 for an eight, 10 for a king, queen or jack, 1 for an ace, face value for the rest.',
        'If the stock is empty and everyone passes in turn, the hand is blocked: lowest penalty points win.',
      ],
    },
  ],
  lessons: [
    {
      title: 'What can I play?',
      idea: 'Same number, same suit, or an eight.',
      cards: [{ label: 'Pile', slots: ['5d'] }, { label: 'Your hand', slots: ['5h', '9d', '8s', 'Kc', '2s'] }],
      lit: ['5h', '9d', '8s'],
      text: 'The top card is the five of diamonds. The five of hearts matches by number, the nine of diamonds by suit, and the eight is wild. The king of clubs and the two of spades cannot be played yet.',
    },
    {
      title: 'Naming a suit',
      idea: 'Name the suit you hold most of.',
      cards: [{ label: 'Pile', slots: ['Jc'] }, { label: 'Your hand', slots: ['8s', '3h', '7h', 'Qh', '2d'] }],
      lit: ['8s'],
      text: 'Nothing else matches the jack of clubs, so play the eight and name hearts: you hold three hearts, so you will very likely be able to play on your next turn too.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known ideas for this game, for beginners.',
    longTerm: [
      'You win by running out first, and an eight left in your hand costs 50 points, so eights are both your safety net and your biggest risk.',
      'Keep your hand flexible: a spread of suits and repeated numbers gives you more ways to match whatever comes.',
    ],
    mediumTerm: [
      'Hold an eight back for when you have no other play, rather than spending it early.',
      'Steer the suit toward what you hold lots of, and away from what the next player seems to hold.',
      'Watch who is low on cards. When someone is down to one or two, play your high-value cards before they go out.',
    ],
    eachTurn: [
      'Which cards match? Of those, which leaves you with the most options next turn?',
      'Play the card whose suit you hold least of, so the suits you are strong in stay open.',
      'Note what the player after you could not match last time (they drew): that suit is good for you to change to.',
    ],
    mistakes: ['Playing eights at the first chance.', 'Naming a suit you only hold one card of.', 'Holding court cards and eights until someone goes out.'],
  },
};
