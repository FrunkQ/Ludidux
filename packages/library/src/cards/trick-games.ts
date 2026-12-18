// Learn Whist, Oh Hell and Spades: our own words, matching docs/games/whist.md,
// oh-hell.md and spades.md.

import type { Learn } from '../types.js';

const source = 'Our own general write-up of well-known ideas for this game, for beginners.';

export const whist: Learn = {
  quick:
    'Four players in two partnerships, partners opposite. Thirteen tricks; one suit is trumps, set by the dealer\'s last card. The partnership that takes more tricks wins and scores one point for each trick over six.',
  rules: [
    { heading: 'Players and deal', lines: ['First and third player against second and fourth.', 'Thirteen cards each, aces high.'] },
    { heading: 'Trumps', lines: ['The dealer\'s last card is shown to everyone: its suit is trumps.'] },
    { heading: 'Tricks', lines: ['First player leads. Follow suit if you can; if not, play anything, trump or not.', 'Highest trump wins, else the highest card of the suit led. Winner leads next.'] },
    { heading: 'Scoring', lines: ['The side with seven or more tricks wins, scoring one point per trick over six.'] },
  ],
  lessons: [
    {
      title: 'Trumping in',
      idea: 'Out of the suit led? A trump wins it.',
      cards: [{ label: 'Trick', slots: ['Ad', 'Kd'] }, { label: 'Your hand', slots: ['2h', '9c', '5s'] }],
      lit: ['2h'],
      text: 'Hearts are trumps and you have no diamonds. Even the two of hearts beats the ace of diamonds.',
    },
    {
      title: 'Second hand low',
      idea: 'When your partner plays after you, play low.',
      cards: [{ label: 'Trick', slots: ['4c'] }, { label: 'Your hand', slots: ['Kc', '3c', '8d'] }],
      lit: ['3c'],
      text: 'Playing second, keep your king: your partner plays last and may win the trick cheaply, and your king can win a later one.',
    },
  ],
  strategy: {
    source,
    longTerm: ['Count trumps: knowing how many are left decides when your long suits can win.', 'Play as a pair: your tricks and your partner\'s count the same.'],
    mediumTerm: ['Lead from your longest suit to set it up.', 'Draw the opponents\' trumps early if your side holds most of them.', 'Lead your partner\'s suit back to them.'],
    eachTurn: ['Second hand low, third hand high.', 'Do not waste a high card on a trick your partner is already winning.', 'Watch which suits each player has run out of.'],
    mistakes: ['Trumping your partner\'s winning card.', 'Forgetting how many trumps have gone.'],
  },
};

export const ohHell: Learn = {
  quick:
    'Three to seven players, seven rounds with 7 cards down to 1. Before each round you bid exactly how many tricks you will take. Hit your bid exactly and you score 10 plus the bid; miss by one either way and you score nothing.',
  rules: [
    { heading: 'Players and rounds', lines: ['Seven rounds: 7 cards each, then 6, down to 1. The deal moves left each round.'] },
    { heading: 'Deal and trumps', lines: ['After the deal the next card is turned up: its suit is trumps for the round.'] },
    { heading: 'Bidding', lines: ['From the dealer\'s left round to the dealer, each player bids 0 up to the number of cards.', 'The dealer may not bid so that all bids add up to the number of cards: someone must miss.'] },
    { heading: 'Tricks', lines: ['Dealer\'s left leads. Follow suit if you can; highest trump, else highest of the suit led, wins.'] },
    { heading: 'Scoring', lines: ['Exactly your bid: 10 plus the bid. Anything else: 0. Highest total after seven rounds wins.'] },
  ],
  lessons: [
    {
      title: 'Counting sure tricks',
      idea: 'Aces and high trumps are tricks; middling cards are maybes.',
      cards: [{ label: 'Trump card', slots: ['4s'] }, { label: 'Your hand', slots: ['As', 'Ah', '9d', '6c', '2c'] }],
      lit: ['As', 'Ah'],
      text: 'With spades trumps, the ace of spades is a sure trick and the ace of hearts very likely. The rest will probably lose. A bid of two is sensible.',
    },
  ],
  strategy: {
    source,
    longTerm: ['Exact bids score; over and under both score nothing. Accuracy beats ambition.'],
    mediumTerm: ['Small hands late in the game are where bids get missed: bid zero only with truly low cards.', 'Notice who is behind: they will try to make others miss.'],
    eachTurn: ['Already made your bid? Throw your high cards away safely, do not win more.', 'Still short? Take tricks with the cards that are least likely to win later.', 'Watch the total of bids: over-bid rounds mean everyone fights for tricks.'],
    mistakes: ['Winning an extra trick by accident with a high card you could have discarded.', 'Bidding on middling cards in a short round.'],
  },
};

export const spades: Learn = {
  quick:
    'Four players in partnerships. Spades are always trumps. Each player bids how many tricks they will take; partners add their bids as a contract. Make it for 10 points a trick, miss it and lose them. Bid nil if you think you can take no tricks at all, for 100.',
  rules: [
    { heading: 'Players and deal', lines: ['First and third against second and fourth, thirteen cards each, aces high.'] },
    { heading: 'Bidding', lines: ['Each player bids 0 to 13 tricks. Zero is nil: you promise to take none.'] },
    { heading: 'Tricks', lines: ['Spades are always trumps. Follow suit if you can.', 'No leading spades until a spade has been played, unless you hold only spades.'] },
    {
      heading: 'Scoring',
      lines: [
        'Side made its contract: 10 a trick of the contract, plus 1 for each extra trick.',
        'Side fell short: minus 10 a trick of the contract.',
        'Nil: plus 100 if the nil bidder took no tricks, minus 100 if they took any.',
      ],
    },
  ],
  lessons: [
    {
      title: 'Counting a bid',
      idea: 'High spades and side aces are tricks.',
      cards: [{ label: 'Your hand', slots: ['As', 'Ks', '7s', 'Ad', 'Qd', '9c', '4h'] }],
      lit: ['As', 'Ks', 'Ad'],
      text: 'The ace and king of spades are almost certain tricks, and so is the ace of diamonds if diamonds are led early. A bid of three is about right.',
    },
  ],
  strategy: {
    source,
    longTerm: ['Make the contract first, then avoid extra tricks only if your scoring counts them against you (this version does not).'],
    mediumTerm: ['Support a partner\'s nil: win tricks they might otherwise be forced to take.', 'Break up the opponents\' nil by leading low cards in suits they are likely to hold.'],
    eachTurn: ['Count spades played; the last few spades decide the end of the hand.', 'Lead suits your partner is short in so they can trump.'],
    mistakes: ['Overbidding on queens and jacks.', 'Leaving a nil-bidding partner to win a trick.'],
  },
};
