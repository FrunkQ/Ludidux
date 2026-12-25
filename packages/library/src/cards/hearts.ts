// Learn Hearts: our own words, matching docs/games/hearts.md.

import type { Learn } from '../types.js';
import { heartsExamples } from './hearts-examples.js';
import { heartsLevels, heartsPoints } from './hearts-levels.js';

export const hearts: Learn = {
  points: heartsPoints,
  levels: heartsLevels,
  examples: heartsExamples,
  quick:
    'Four players each try to take as few penalty cards as possible. Every heart you win in a trick costs a point and the queen of spades costs thirteen. Lowest score wins, unless someone takes every penalty card: then they score nothing and everyone else takes 26.',
  rules: [
    { heading: 'Cards and deal', lines: ['Four players, one standard deck, aces high.', 'Thirteen cards each.'] },
    { heading: 'Passing', lines: ['Choose three cards and pass them face down to the player on your left.', 'Everyone chooses before anyone picks up what they were passed.'] },
    {
      heading: 'Tricks',
      lines: [
        'Whoever holds the two of clubs leads it to the first trick. Play goes clockwise, one card each.',
        'Follow the suit led if you can; if you cannot, play any card.',
        'On the first trick, no hearts and no queen of spades, unless you hold nothing else.',
        'You may not lead a heart until a heart has been played to an earlier trick, unless you hold only hearts.',
        'The highest card of the suit led wins. The winner keeps the cards and leads next.',
      ],
    },
    {
      heading: 'Scoring',
      lines: [
        '1 point for each heart you took, 13 for the queen of spades. Lowest score wins.',
        'Shooting the moon: take all thirteen hearts and the queen of spades, and you score 0 while everyone else scores 26.',
      ],
    },
  ],
  lessons: [
    {
      title: 'Following suit',
      idea: 'If you have the suit led, you must play it.',
      cards: [{ label: 'Trick', slots: ['9d'] }, { label: 'Your hand', slots: ['3d', 'Kd', 'Qs', '5h', '8c'] }],
      lit: ['3d', 'Kd'],
      text: 'Diamonds were led, so you must play a diamond. The three goes under the nine and wins nothing; the king would win the trick, and any hearts others throw on it.',
    },
    {
      title: 'Ducking',
      idea: 'Play just under the winning card to stay safe.',
      cards: [{ label: 'Trick', slots: ['Ts', 'Ks'] }, { label: 'Your hand', slots: ['Qs', 'Js', '4s', 'Ah'] }],
      lit: ['Qs'],
      text: 'The king of spades is already winning. This is the perfect moment to drop the queen of spades: the king takes the trick and its 13 points, not you.',
    },
    {
      title: 'Void and discard',
      idea: 'Run out of a suit and you can throw away danger.',
      cards: [{ label: 'Trick', slots: ['5c'] }, { label: 'Your hand', slots: ['Qs', 'Ah', '7d', '2d'] }],
      lit: ['Qs', 'Ah'],
      text: 'You have no clubs, so you may play anything. After the first trick, this is your chance to give the queen of spades or a high heart to whoever wins the trick.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known ideas for this game, for beginners.',
    longTerm: [
      'Most hands, the plan is to avoid points: keep your total low and let others take the queen of spades.',
      'Once in a while a hand is strong enough to shoot the moon (many high hearts, long suits, the high spades). Decide early; a failed attempt usually costs a lot.',
    ],
    mediumTerm: [
      'Passing: get rid of the high spades (ace, king, queen) unless you hold plenty of low spades to protect them, and high hearts.',
      'Try to empty a short suit (become void) so you can throw away dangerous cards later.',
      'Keep a few low cards for the end: they let you get out of the lead when the remaining tricks are dangerous.',
    ],
    eachTurn: [
      'Is the queen of spades still out? Who could hold it, given what has been played?',
      'If you cannot win the trick safely, play your highest card that still loses.',
      'Watch for one player winning every penalty card: if someone might be shooting the moon, take one heart yourself to stop them.',
    ],
    mistakes: ['Leading spades high while the queen is out and you hold the ace or king.', 'Keeping all your low cards and being forced to win late tricks.', 'Not noticing a moon attempt until it is too late.'],
  },
};
