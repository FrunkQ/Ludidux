// Rule pack ldx.four-sides: a small original card game for 2 to 4 seats, written
// to prove split cards (uses) and cards attached round a host (attach). Rules:
// docs/games/four-sides.md.
//
// Props: a host card has `host` (its kind, 1 to 4) and `cost`. A guest card has
// two uses; each has `side` (1 top, 2 bottom, 3 left, 4 right), `guest` (its
// kind, 1 to 6), `cost`, and for guest 1 `likes` (a host kind).

import {
  $, R, abilities, add, and, any, attach, brk, cards, chooseComponent, chooseOption, cond, count, counter, deckOrder, deckSetup, definePack, distinct, ending, eq, filter, flat, forEach, ge, gt,
  isEmpty, isNull, le, let_, list, lit, lt, map, min, move, moveAll, mul, ne, not, or, orElse, prompt, prop, range, scoring, seats, seq, shuffle, sub, sum, uses, when, zone, hands,
  type Comp, type ComponentDef, type E, type List, type Num, type Seat, type ZoneDef,
} from '@ludidux/kit';

const HAND_MAX = 8, POOL_MAX = 10;
const me = $<Seat>('player');
const hand = (s: E<Seat>) => zone('hand', s);
const pool = zone('pool');
const is = (c: E<Comp>, name: string, n: number) => eq(prop(c, name), n);

// ---------------------------------------------------------------- cards

const HOST_COST = [1, 1, 2, 2];
const hostCards: ComponentDef[] = HOST_COST.map((cost, i) => ({ slot: `host-${i + 1}`, type: 'host', count: 6, zone: 'deck', props: { host: i + 1, cost } }));
const TOP1 = (likes: number) => ({ side: 1, guest: 1, cost: 1, likes });
const BOTTOM2 = { side: 2, guest: 2, cost: 0 }, BOTTOM5 = { side: 2, guest: 5, cost: 2 };
const LEFT3 = { side: 3, guest: 3, cost: 1 }, LEFT6 = { side: 3, guest: 6, cost: 2 };
const RIGHT4 = { side: 4, guest: 4, cost: 1 };
const guestCards: ComponentDef[] = [
  ...[1, 2, 3, 4].flatMap((k) => [
    uses.card({ slot: `tb-${k}a`, type: 'guest', count: 4, zone: 'deck', uses: [TOP1(k), BOTTOM2] }),
    uses.card({ slot: `tb-${k}b`, type: 'guest', count: 2, zone: 'deck', uses: [TOP1(k), BOTTOM5] }),
  ]),
  uses.card({ slot: 'lr-a', type: 'guest', count: 12, zone: 'deck', uses: [LEFT3, RIGHT4] }),
  uses.card({ slot: 'lr-b', type: 'guest', count: 12, zone: 'deck', uses: [LEFT6, RIGHT4] }),
];

// ---------------------------------------------------------------- helpers

const A = attach.define({
  hosts: ['area', 'blanks'],
  types: ['host', 'guest'],
  // Guests of kind 2 share a place with their own kind.
  share: (read, there) => and(eq(read('guest'), 2), not(any(there, (x) => ne(prop(x, 'guest'), 2)))),
});

const zones: ZoneDef[] = [
  { name: 'deck', shape: 'stack', visibility: 'hidden' },
  { name: 'pool', shape: 'set', visibility: 'public' },
  { name: 'gone', shape: 'set', visibility: 'public' },
  { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
  { name: 'area', shape: 'row', visibility: 'public', perSeat: true },
  // Cards laid face down as blank hosts: their owner may look at them, nobody else.
  { name: 'blanks', shape: 'row', visibility: 'owner', perSeat: true },
  ...A.zones(),
];

const drawOne = (s: E<Seat>) => when(lt(count(cards(hand(s))), HAND_MAX), deckOrder.draw(zone('deck'), hand(s), 1, 'stop'));

const B = abilities.define({
  zones,
  inPlay: ['area', 'blanks', ...A.sideNames],
  maxSeats: 4,
  order: 'listed',
  abilities: [
    // A guest of kind 3 draws a card each time its owner puts a guest on a top side.
    { id: 'watch', on: 'attached', rule: 'G3', cards: (c) => is(c, 'guest', 3), when: (it) => and(eq(it.event<Seat>('seat'), it.owner), eq(it.event<Num>('side'), 1)), do: (it) => drawOne(it.owner) },
  ],
});

// ---------------------------------------------------------------- scoring

const guests = (s: E<Seat>) => A.attached(s);
const kindsOfHost = (s: E<Seat>) => count(distinct(map(filter(A.hosts(s), (h) => gt(hostKind(h), 0)), (h) => hostKind(h))));
/** A host's kind; 0 for a blank one. */
const hostKind = (h: E<Comp>): E<Num> => cond<Num>(any(flat(map(seats(), (x) => cards(zone('area', x)))), (y) => eq(y, h)), prop(h, 'host'), 0);

const worth = (c: E<Comp>, s: E<Seat>): E<Num> => {
  const h = A.host(c) as E<Comp>;
  const by: Record<number, E<Num>> = {
    1: cond<Num>(eq(hostKind(h), prop(c, 'likes')), 4, 1),
    2: count(filter(A.sharing(c), (x) => is(x, 'guest', 2))),
    3: lit(1) as E<Num>,
    4: cond<Num>(A.full(h), 5, 0),
    5: kindsOfHost(s),
    6: cond<Num>(isEmpty(A.across(c, 'left', 'right')), 0, 4),
  };
  return Object.entries(by).reduce((rest, [k, n]) => cond<Num>(is(c, 'guest', Number(k)), n, rest), lit(0) as E<Num>);
};
const points = (s: E<Seat>): E<Num> => add(scoring.each(cards(zone('area', s)), 1), sum(guests(s), (c) => worth(c, s)));

// ---------------------------------------------------------------- a turn

/** Cards left to pay with once the card itself has gone. */
const canPay = (n: E<Num>) => le(n, sub(count(cards(hand(me))), 1));
const pay = (n: E<Num>) => R('R5', forEach(range(1, n), () => seq(prompt(me, chooseComponent(cards(hand(me))), 'paid', { label: 'pay' }), move($<Comp>('paid'), pool))));

const hostsPlayable = filter(cards(hand(me)), (c) => and(gt(cond<Num>(isNull(prop(c, 'host')), 0, prop(c, 'host')), 0), canPay(prop(c, 'cost'))));
const guestOpts = {
  from: filter(cards(hand(me)), (c) => not(isNull(prop(c, 'uses')))),
  allowed: (read: uses.UseRead, c: E<Comp>, no: number) => and(canPay(read('cost')), not(isEmpty(A.open(me, read('side'), c, no)))),
};
const options = flat(list<List<string>>(
  cond<List<string>>(lt(count(cards(hand(me))), HAND_MAX), list('draw'), list<string>()),
  cond<List<string>>(isEmpty(hostsPlayable), list<string>(), list('host')),
  cond<List<string>>(isEmpty(uses.playable(guestOpts)), list<string>(), list('guest')),
  cond<List<string>>(isEmpty(cards(hand(me))), list<string>(), list('blank')),
));

const turn = (s: E<Seat>) => seq(
  let_('player', s),
  B.turnStart(me),
  prompt(me, chooseOption(options), 'act', { label: 'your turn' }),
  when(eq($('act'), 'draw'), R('R2', forEach(range(1, min(list<Num>(2, sub(HAND_MAX, count(cards(hand(me)))))) as E<Num>), () => seq(
    prompt(me, chooseOption(flat(list<List<string>>(
      cond<List<string>>(isEmpty(cards(zone('deck'))), list<string>(), list('deck')),
      cond<List<string>>(isEmpty(cards(pool)), list<string>(), list('pool')),
    ))), 'from', { label: 'draw from', ifNone: 'skip' }),
    when(eq($('from'), 'deck'), drawOne(me)),
    when(eq($('from'), 'pool'), seq(prompt(me, chooseComponent(cards(pool)), 'took', { label: 'take' }), move($<Comp>('took'), hand(me)))),
  )))),
  when(eq($('act'), 'host'), R('R3', seq(
    prompt(me, chooseComponent(orElse(hostsPlayable, cards(hand(me)))), 'card', { label: 'play a host' }),
    let_('cost', prop($<Comp>('card'), 'cost')),
    move($<Comp>('card'), zone('area', me)),
    pay($<Num>('cost')),
  ))),
  when(eq($('act'), 'guest'), R('R4', uses.choose(me, guestOpts, (c, use) =>
    A.attach(me, c, { use, side: (read) => read('side'), then: (g) => seq(let_('g', g), pay(prop($<Comp>('g'), 'cost')), B.fire('attached', { seat: me, side: prop($<Comp>('g'), 'side') })) })))),
  when(eq($('act'), 'blank'), R('R6', seq(prompt(me, chooseComponent(cards(hand(me))), 'card', { label: 'lay face down' }), move($<Comp>('card'), zone('blanks', me))))),
  R('R7', when(ge(count(cards(pool)), POOL_MAX), moveAll(pool, zone('gone')))),
  R('R8', ending.triggerWhen(isEmpty(cards(zone('deck'))), 'end of round', me)),
);

export default definePack({
  id: 'ldx.four-sides',
  version: '0.1.0',
  players: { min: 2, max: 4 },
  rules: [
    { id: 'R1', ref: '2 Setup' }, { id: 'R2', ref: '3 Draw' }, { id: 'R3', ref: '3 Play a host' }, { id: 'R4', ref: '3 Attach a guest' }, { id: 'R5', ref: '3 Paying' },
    { id: 'R6', ref: '3 Lay a blank' }, { id: 'R7', ref: '4 The pool' }, { id: 'R8', ref: '5 End of the game' }, { id: 'R9', ref: '6 Scoring' }, { id: 'G3', ref: '6 Guest 3' },
  ],
  zones,
  components: [...hostCards, ...guestCards],
  counters: [{ name: 'points', perSeat: true }],
  vars: [...ending.vars(), ...B.vars],
  triggers: B.triggers,
  hooks: { ...B.hooks },
  flow: seq(
    R('R1', seq(shuffle(zone('deck')), deckSetup.deal(zone('deck'), 'hand', 5))),
    ending.rounds({ turn }),
    R('R9', ending.end([(s) => counter('points', s), (s) => count(cards(hand(s)))], { score: scoring.awardAll('points', points) })),
  ),
  scoreCounter: 'points',
  evaluate: add(mul(points($<Seat>('seat')), 4), count(cards(zone('hand', $<Seat>('seat')))), mul(count(A.hosts($<Seat>('seat'))), 2)),
});
