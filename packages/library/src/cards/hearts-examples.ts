// Six animated examples for Hearts. Each is a scripted piece of a real hand:
// apps/web/src/examples.ts plays it through the engine, so every move shown is
// legal and every "you may play" is checked.

import type { Example } from '../types.js';

const names = { s1: 'You', s2: 'Ben', s3: 'Cy', s4: 'Dee' };
const SEATS = ['s1', 's2', 's3', 's4'];
type Hands = Record<string, string>;
const cards = (h: string) => h.split(' ');

/**
 * The hands as they should be once passing is over, turned into a deal and the
 * passes that lead there: the last three cards of each hand came from the right.
 * `then`: moves after that, also made before the example opens.
 */
function afterPassing(hands: Hands, then: [string, string][] = []): Pick<Example, 'setup' | 'before' | 'spill' | 'viewer' | 'names'> {
  const setup: Record<string, string[]> = {};
  const before: [string, string][] = [];
  SEATS.forEach((s, i) => {
    const given = cards(hands[SEATS[(i + 1) % 4]]).slice(-3);
    setup[`hand@${s}`] = [...cards(hands[s]).slice(0, -3), ...given];
    for (const c of given) before.push([s, c]);
  });
  return { setup, before: [...before, ...then], spill: 'stock', viewer: 's1', names };
}

export const heartsExamples: Example[] = [
  {
    id: 'passing',
    title: 'Passing three cards',
    covers: ['R2.pass', 'R2.blind', 'R3.lead'],
    viewer: 's1',
    names,
    spill: 'stock',
    setup: {
      'hand@s1': cards('4c 6c 9c Tc Qc 3d 7d Kd 8s Qs 5h Kh Ah'),
      'hand@s2': cards('3c 8c Ac 5d 8d Qd 4s Js Ks 2h 3h 9h Qh'),
      'hand@s3': cards('2c 7c Jc 6d Td Jd 3s 5s 9s Ts 6h 7h 8h'),
      'hand@s4': cards('5c Kc 2d 4d 9d Ad 2s 6s 7s As 4h Th Jh'),
    },
    hide: ['won'],
    steps: [
      { say: 'You have 13 cards. Three of them must go to Ben, on your left.', lit: ['Qs', 'Kh', 'Ah'] },
      { say: 'You choose the queen of spades and your two highest hearts, and put them aside face down.', play: [['s1', 'Qs'], ['s1', 'Kh'], ['s1', 'Ah']] },
      { say: 'The others choose too. Nobody sees what is coming until everyone has chosen.', play: [['s2', 'Ks'], ['s2', 'Qh'], ['s2', 'Ac'], ['s3', 'Jc'], ['s3', 'Jd'], ['s3', 'Ts'], ['s4', 'Jh'], ['s4', '2s']] },
      { say: 'Dee makes the last choice, and all the cards move one place to the left. Yours go to Ben. You get three from Dee.', play: [['s4', '5c']] },
      { say: 'Cy holds the two of clubs, so Cy plays it to start the first trick.', from: 'trick', lit: ['2c'] },
    ],
  },
  {
    id: 'following',
    title: 'Following suit',
    covers: ['R4.follow', 'R4.any'],
    ...afterPassing({
      s1: '5c 9c 2s 3s 4s 7s Qs 2h 4h 6h 8h 9h Kh',
      s2: '3c 4c 6c Tc 2d 9d Kd 5s 9s Ks 3h 7h Ah',
      s3: '7c 8c Ac 3d 5d Td Ad 6s 8s As 5h Th Qh',
      s4: '2c Jc Qc Kc 4d 6d 7d 8d Jd Qd Ts Js Jh',
    }),
    hide: ['stock', 'passing', 'won'],
    steps: [
      { say: 'Dee started with a club. You have two clubs, so you must play one of them.', can: ['5c', '9c'] },
      { say: 'You play the nine. Ben and Cy have clubs too, so they must follow as well.', play: [['s1', '9c'], ['s2', 'Tc'], ['s3', 'Ac']] },
      { say: 'Cy won, and starts the next trick with a diamond. Dee follows.', play: [['s3', '5d'], ['s4', 'Jd']] },
      { say: 'You have no diamonds at all. Now you may play any card in your hand.', can: 'all' },
      { say: 'A perfect moment to get rid of the queen of spades. It cannot win, because it is not a diamond.', play: [['s1', 'Qs']], lit: ['Qs'] },
      { say: 'Ben follows with a low diamond, and Dee’s jack wins the trick. Dee takes the queen of spades and its 13 points.', play: [['s2', '9d']] },
    ],
  },
  {
    id: 'winning',
    title: 'Who wins the trick',
    covers: ['R6.win', 'R6.take'],
    ...afterPassing({
      s1: '4c 3d Qd 2s 5s 7s Js 3h 4h 6h 9h Th Kh',
      s2: '3c 5c 8c Tc Kc 3s 6s Ts As 5h 7h Jh Qh',
      s3: '6c 9c Ac 2d 5d 8d Kd Ad 8s 9s Qs 8h Ah',
      s4: '2c 7c Jc Qc 4d 6d 7d 9d Td Jd 4s Ks 2h',
    }, [['s1', '4c'], ['s2', 'Kc'], ['s3', 'Ac']]),
    hide: ['stock', 'passing'],
    steps: [
      { say: 'Cy starts this trick with the eight of diamonds. So only diamonds can win it.', play: [['s3', '8d']] },
      { say: 'Dee follows with the ten. You must follow too, and you choose the queen.', play: [['s4', 'Td'], ['s1', 'Qd']] },
      { say: 'Ben has no diamonds and throws the ace of spades. It is an ace, but it is the wrong suit, so it cannot win.', play: [['s2', 'As']], lit: ['As'] },
      { say: 'Your queen is the highest diamond. You take all four cards into your pile.', from: 'won', lit: ['Qd'] },
      { say: 'Because you won, you start the next trick.', can: ['3d', '2s', '5s', '7s', 'Js'] },
    ],
  },
  {
    id: 'first-trick',
    title: 'No points on the first trick',
    covers: ['R4.first'],
    ...afterPassing({
      s1: '3d 8d Ad 4s 6s Qs 2h 5h 6h 7h 9h Jh Ah',
      s2: '3c 5c 9c Qc 5d 6d Td Qd 5s Ts As 4h Qh',
      s3: '4c 6c 8c Tc Ac 7d 9d Kd 3s 7s 8s Js Th',
      s4: '2c 7c Jc Kc 2d 4d Jd 2s 9s Ks 3h 8h Kh',
    }),
    hide: ['stock', 'passing', 'won'],
    steps: [
      { say: 'Dee starts the very first trick with the two of clubs. You have no clubs.', lit: ['2c'] },
      { say: 'Normally you could play anything. On the first trick, hearts and the queen of spades are not allowed.', can: ['3d', '8d', 'Ad', '4s', '6s'] },
      { say: 'You get rid of the ace of diamonds instead. It carries no points, but it could win you a trick you do not want.', play: [['s1', 'Ad']], lit: ['Ad'] },
      { say: 'Ben and Cy follow with clubs. The first trick has no points in it.', play: [['s2', 'Qc'], ['s3', '4c']] },
    ],
  },
  {
    id: 'breaking',
    title: 'Breaking hearts',
    covers: ['R5.broken'],
    ...afterPassing({
      s1: 'Ac 4d 9d Ad 3s 8s Ks 2h 3h 5h 7h Th Qh',
      s2: '3c 7c Tc Qc 2d 3d 6d Qd Kd 2s 6s Ts 9h',
      s3: '4c 5c 8c Kc 4s 9s Qs As 4h 6h 8h Kh Ah',
      s4: '2c 6c 9c Jc 5d 7d 8d Td Jd 5s 7s Js Jh',
    }),
    hide: ['stock', 'passing', 'won'],
    steps: [
      { say: 'You win the first trick with the ace of clubs, so you start the next one.', play: [['s1', 'Ac'], ['s2', 'Tc'], ['s3', 'Kc']] },
      { say: 'Nobody has played a heart yet, so hearts are not broken. You may start with anything except a heart.', can: ['4d', '9d', 'Ad', '3s', '8s', 'Ks'] },
      { say: 'You start with the ace of diamonds, and Ben follows.', play: [['s1', 'Ad'], ['s2', '6d']] },
      { say: 'Cy has no diamonds and throws a heart. Hearts are now broken.', play: [['s3', '8h']], lit: ['8h'] },
      { say: 'Dee follows, and your ace wins the trick, heart and all. That heart will cost you 1 point.', play: [['s4', 'Td']] },
      { say: 'You start again. This time you may choose any card, hearts included.', can: 'all' },
    ],
  },
  {
    id: 'moon',
    title: 'Shooting the moon',
    covers: ['R7.moon', 'R7.when', 'R7.low'],
    ...afterPassing({
      s1: 'As Ks Qs Ah Kh Qh Jh Th 9h 8h 7h 6h Ac',
      s2: '3c 6c 9c Qc 3d 7d Jd Ad 3s 6s 9s Js 3h',
      s3: '4c 7c Tc Kc 4d 5d 8d 9d Qd 4s 7s Ts 4h',
      s4: '2c 5c 8c Jc 2d 6d Td Kd 2s 5s 8s 2h 5h',
    }),
    beforeAuto: 47,
    hide: ['stock', 'passing'],
    steps: [
      { say: 'You have won all twelve tricks so far. The queen of spades and twelve of the thirteen hearts are in your pile. Everyone has one card left.', can: 'all' },
      { say: 'You play the last heart. Nobody can beat it.', play: [['s1', '6h']], auto: 3 },
      { say: 'You take the trick. That is every heart and the queen of spades: 26 points.', from: 'won' },
      { say: 'Usually 26 points is a disaster. But because you took them all, you score 0 and everyone else scores 26. You win.', from: 'counter' },
    ],
  },
];
