// Hearts, written for three kinds of reader from docs/games/hearts.md (our own
// exact text). heartsPoints is that text as a checklist: apps/web/src/levels.test.ts
// fails if a level leaves a point out or loses one of its key facts.
//   beginner: assumes nothing, goal first, one idea at a time
//   regular:  the normal rulebook, every rule in order
//   advanced: short, for people who know trick-taking games

import type { Level, LevelSection, RulePoint } from '../types.js';

export const heartsPoints: RulePoint[] = [
  { id: 'R1.players', says: 'Four players.', wrong: 'Six players.', must: [['four players']] },
  { id: 'R1.deck', says: 'One standard 52-card deck, no jokers.', wrong: 'A 54-card deck with two jokers.', must: [['52', 'standard deck']] },
  { id: 'R1.high', says: 'Aces are high.', wrong: 'Aces are low, below the two.', must: [['ace', 'aces'], ['high', 'highest']] },
  { id: 'R1.deal', says: 'Shuffle; each player is dealt thirteen cards.', wrong: 'Each player is dealt ten cards.', must: [['13', 'thirteen', 'whole deck']] },
  { id: 'R2.pass', says: 'Each player chooses three cards and passes them face down to the player on their left.', wrong: 'Each player passes three cards to the player on their right.', must: [['three'], ['left'], ['face down']] },
  { id: 'R2.blind', says: 'All players choose before any passed cards are picked up.', wrong: 'Players may look at the cards passed to them before choosing their own.', must: [['before', 'until']] },
  { id: 'R3.lead', says: 'The holder of the two of clubs leads it to the first trick.', wrong: 'The holder of the two of spades leads it to the first trick.', must: [['two of clubs'], ['first trick', 'opens', 'very first']] },
  { id: 'R3.turns', says: 'Play goes clockwise; each player plays one card.', wrong: 'Play goes anticlockwise.', must: [['clockwise'], ['one card']] },
  { id: 'R4.follow', says: 'Follow the suit led if you can.', wrong: 'You may play any suit, even when you hold the suit led.', must: [['suit']] },
  { id: 'R4.any', says: 'If you cannot follow, play any card.', wrong: 'If you cannot follow suit, you must play a spade.', must: [['any card']] },
  { id: 'R4.first', says: 'On the first trick a player who cannot follow may not play a heart or the queen of spades, unless they hold nothing else.', wrong: 'On the first trick a player who cannot follow may throw a heart or the queen of spades freely.', must: [['first trick'], ['heart', 'hearts', 'penalty cards'], ['nothing else']] },
  { id: 'R5.broken', says: 'Hearts may not be led until a heart has been played to an earlier trick.', wrong: 'Hearts may be led at any time.', must: [['lead', 'led', 'start a trick'], ['broken', 'earlier trick']] },
  { id: 'R5.only', says: 'A leader who holds only hearts may lead one anyway.', wrong: 'A leader who holds only hearts must miss the lead.', must: [['only hearts', 'nothing but hearts']] },
  { id: 'R6.win', says: 'The highest card of the suit led wins the trick.', wrong: 'The highest card of any suit wins the trick.', must: [['highest'], ['suit']] },
  { id: 'R6.take', says: 'The winner takes the cards and leads the next trick.', wrong: 'The player to the left of the winner leads the next trick.', must: [['takes', 'take'], ['next trick']] },
  { id: 'R7.when', says: 'Score after all thirteen tricks (one hand).', wrong: 'Play several hands until someone reaches 100 points.', must: [['thirteen tricks', 'one hand']] },
  { id: 'R7.heart', says: 'One penalty point for each heart taken.', wrong: 'Each heart taken costs 2 points.', must: [['heart', 'hearts'], ['1']] },
  { id: 'R7.queen', says: 'Thirteen penalty points for the queen of spades.', wrong: 'The queen of spades costs 26 points.', must: [['queen of spades'], ['13']] },
  { id: 'R7.moon', says: 'Taking all thirteen hearts and the queen of spades scores 0, and every other player scores 26.', wrong: 'A player who takes all the hearts and the queen of spades scores 26, and the others score 0.', must: [['every heart', 'all thirteen hearts', 'all 26'], ['0'], ['26']] },
  { id: 'R7.low', says: 'The fewest penalty points win.', wrong: 'The most points win.', must: [['fewest', 'lowest', 'low score']] },
  { id: 'R7.tie', says: 'Players tied for the fewest all win.', wrong: 'A tie for the fewest points is settled by playing another hand.', must: [['tie', 'tied', 'ties']] },
];

export const heartsLevels: Record<Level, LevelSection[]> = {
  beginner: [
    {
      heading: 'What you are trying to do',
      paras: [
        {
          text: 'Hearts is a card game where points are bad. Some cards carry points, and you want to finish with as few of those cards as you can. Each heart you collect costs you 1 point. One card, the queen of spades, costs 13 points all by itself.',
          covers: ['R7.heart', 'R7.queen'],
        },
        { text: 'A game is one deal of the cards. When they have all been played, everyone adds up their points. The player with the fewest wins. If players tie for the fewest, they all win.', covers: ['R7.low', 'R7.tie'] },
      ],
    },
    {
      heading: 'Getting ready',
      paras: [
        {
          text: 'You need four players and an ordinary pack of 52 cards, with the jokers taken out. Shuffle the cards and deal them all out, so everyone has 13. Hold your cards so only you can see them.',
          covers: ['R1.players', 'R1.deck', 'R1.deal'],
        },
        { text: 'The pack has four suits: clubs, diamonds, spades and hearts. In each suit the 2 is the lowest card. After the 10 come the jack, queen and king, and the ace is the highest of all.', covers: ['R1.high'] },
      ],
    },
    {
      heading: 'Swapping some cards',
      paras: [
        {
          text: 'Before play starts, everyone gives away three cards. Pick three you would rather not keep, such as high hearts, and put them face down for the player on your left. The player on your right does the same for you. Nobody may pick up their new cards until everyone has chosen.',
          covers: ['R2.pass', 'R2.blind'],
          example: 'passing',
        },
      ],
    },
    {
      heading: 'Playing a trick',
      paras: [
        {
          text: 'The game is played in small rounds called tricks. In a trick, each player puts one card face up in the middle, going clockwise around the table. Whoever has the two of clubs starts the very first trick by playing it.',
          covers: ['R3.lead', 'R3.turns'],
        },
        {
          text: 'The first card of a trick sets the suit. If that card is a diamond and you have a diamond, you must play a diamond. This is called following suit. If you have none of that suit, you may play any card you like. That is a good time to get rid of a card with points on it.',
          covers: ['R4.follow', 'R4.any'],
          example: 'following',
        },
        {
          text: 'When all four cards are down, look only at the suit that started the trick. The highest card of that suit wins, whatever else was played. The winner takes all four cards, keeps them in a pile, and starts the next trick.',
          covers: ['R6.win', 'R6.take'],
          example: 'winning',
        },
      ],
    },
    {
      heading: 'Two extra rules about points',
      paras: [
        {
          text: 'Nobody should be handed points straight away. So on the first trick, if you have no clubs, you may not throw a heart or the queen of spades. The only exception is if you have nothing else in your hand.',
          covers: ['R4.first'],
          example: 'first-trick',
        },
        {
          text: 'You also may not start a trick with a heart at first. Hearts have to be "broken" before that: someone must have played a heart to an earlier trick because they could not follow suit. After that, anyone may start with a heart. If you have only hearts left, you may start with one even if they are not broken.',
          covers: ['R5.broken', 'R5.only'],
          example: 'breaking',
        },
      ],
    },
    {
      heading: 'Adding up',
      paras: [
        { text: 'After thirteen tricks all the cards are gone. Look through the pile you won: 1 point for each heart, and 13 more if you have the queen of spades.', covers: ['R7.when', 'R7.heart', 'R7.queen'] },
        {
          text: 'There is one daring twist. If you manage to take every heart and the queen of spades, you score 0 and each of the others scores 26. This is called shooting the moon. It is hard to do, so do not plan on it in your first few games.',
          covers: ['R7.moon'],
          example: 'moon',
        },
      ],
    },
  ],
  regular: [
    { heading: 'Aim', paras: [{ text: 'Take as few penalty points as possible. The player with the fewest points after one hand wins; tied players share the win.', covers: ['R7.low', 'R7.tie', 'R7.when'] }] },
    { heading: 'Cards and deal', paras: [{ text: 'Four players use a standard deck of 52 cards without jokers. Aces are high. Shuffle and deal thirteen cards to each player.', covers: ['R1.players', 'R1.deck', 'R1.high', 'R1.deal'] }] },
    {
      heading: 'Passing',
      paras: [{ text: 'Choose three cards from your hand and pass them face down to the player on your left. Everyone must choose before anyone picks up the cards passed to them.', covers: ['R2.pass', 'R2.blind'], example: 'passing' }],
    },
    {
      heading: 'Tricks',
      paras: [
        { text: 'The player holding the two of clubs leads it to the first trick. Play goes clockwise, and each player plays one card.', covers: ['R3.lead', 'R3.turns'] },
        { text: 'You must follow the suit led if you can. If you cannot, you may play any card.', covers: ['R4.follow', 'R4.any'], example: 'following' },
        { text: 'On the first trick, a player who cannot follow suit may not play a heart or the queen of spades, unless they hold nothing else.', covers: ['R4.first'], example: 'first-trick' },
        { text: 'You may not lead a heart until hearts are broken, which means a heart has been played to an earlier trick. A leader who holds only hearts may lead one anyway.', covers: ['R5.broken', 'R5.only'], example: 'breaking' },
        { text: 'The highest card of the suit led wins the trick. The winner takes the four cards and leads the next trick.', covers: ['R6.win', 'R6.take'], example: 'winning' },
      ],
    },
    {
      heading: 'Scoring',
      paras: [
        { text: 'After all thirteen tricks, score 1 penalty point for each heart you took and 13 for the queen of spades.', covers: ['R7.when', 'R7.heart', 'R7.queen'] },
        { text: 'Shooting the moon: if you took all thirteen hearts and the queen of spades, you score 0 and every other player scores 26.', covers: ['R7.moon'], example: 'moon' },
      ],
    },
  ],
  advanced: [
    {
      heading: 'In short',
      paras: [
        {
          text: 'Trick avoidance for four players: standard deck, aces high, no trumps, must follow suit, thirteen cards each. One hand, low score wins, ties shared.',
          covers: ['R1.players', 'R1.deck', 'R1.high', 'R1.deal', 'R7.when', 'R7.low', 'R7.tie'],
          terms: { 'Trick avoidance': ['R3.turns', 'R6.take'], 'no trumps': ['R6.win'], 'must follow suit': ['R4.follow', 'R4.any'] },
        },
      ],
    },
    {
      heading: 'What is different',
      paras: [
        { text: 'Pass three left, face down, before looking at what you are given.', covers: ['R2.pass', 'R2.blind'] },
        { text: 'The two of clubs opens. No penalty cards on the first trick unless you hold nothing else.', covers: ['R3.lead', 'R4.first'] },
        { text: 'Hearts cannot be led until broken, unless you hold only hearts. The queen of spades does not break them.', covers: ['R5.broken', 'R5.only'] },
        { text: 'Hearts are 1 each, the queen of spades 13. Take all 26 and you score 0 while everyone else scores 26.', covers: ['R7.heart', 'R7.queen', 'R7.moon'] },
      ],
    },
  ],
};
