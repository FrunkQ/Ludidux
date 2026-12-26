// Rule pack ldx.four-trades: a small original card game for 2 to 4 seats, written
// to prove leading and following with your own cards (leadFollow), projects
// finished with matching cards (projects) and a limit that moves and has
// exceptions (limits). Rules: docs/games/four-trades.md.
//
// Props: an ordinary card has `kind` (1 to 4) and `worth` (1 to 3); what it is
// depends on where it lies. A wild card has only `wild`.

import {
  $, R, abilities, add, any, cards, chooseComponent, chooseOption, cond, count, counter, deckOrder, deckSetup, definePack, ending, eq, filter, flat, forEach, ge, gt, isEmpty,
  isNull, leadFollow, limits, list, lt, move, mul, not, or, orElse, projects, prompt, prop, range, scoring, seq, shuffle, standsFor, sub, sum, when, zone,
  type Comp, type ComponentDef, type E, type List, type Num, type Seat, type ZoneDef,
} from '@ludidux/kit';

const HAND = 5, WORKS_TO_END = 5;
const deck = zone('deck'), pool = zone('pool');
const hand = (s: E<Seat>) => cards(zone('hand', s));
const store = (s: E<Seat>) => cards(zone('store', s));
const crew = (s: E<Seat>) => cards(zone('crew', s));
const isKind = (c: E<Comp>, k: number) => eq(prop(c, 'kind'), k);
const drawTo = (s: E<Seat>, n: E<Num>) => forEach(range(1, n), () => deckOrder.draw(deck, zone('hand', s), 1, 'stop'));

const COPIES = [6, 5, 4];
const components: ComponentDef[] = [
  ...[1, 2, 3, 4].flatMap((kind) => COPIES.map((n, i) => ({ slot: `k${kind}-w${i + 1}`, type: 'card', count: n, zone: 'deck', props: { kind, worth: i + 1 } }))),
  { slot: 'wild', type: 'card', count: 4, zone: 'deck', props: { wild: 1 } },
];

// ---------------------------------------------------------------- projects, crew, trades

/** What a card counts as when this player uses it: wilds are every kind, and a finished kind 3 work makes kind 3 cards kind 1 as well. */
const W = standsFor.define({
  kinds: 4,
  own: (c) => prop(c, 'kind'),
  any: (c) => eq(prop(c, 'wild'), 1),
  also: [{ which: (c) => isKind(c, 3), as: 1, when: (s) => any(P.done(s), (w) => isKind(w, 3)) }],
});

const P = projects.define({
  types: ['card'],
  zones: { active: 'works', done: 'built', parts: 'under' },
  need: (p) => prop(p, 'worth'),
  fits: (part, p, _base, s) => W.is(part, prop(p, 'kind'), s),
  onFinish: (s) => B.fire('built', { seat: s }),
});

const L = limits.define({
  items: crew,
  most: (s) => add(2, count(P.done(s))),
  takes: (c) => cond<Num>(isKind(c, 4), 0, 1),
  share: [{ a: (c) => isKind(c, 1), b: (c) => isKind(c, 2) }],
  sameAtMost: { same: (c) => prop(c, 'kind'), most: 2 },
});

const zones: ZoneDef[] = [
  { name: 'deck', shape: 'stack', visibility: 'hidden' },
  { name: 'pool', shape: 'set', visibility: 'public' },
  { name: 'gone', shape: 'set', visibility: 'public' },
  { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
  { name: 'store', shape: 'set', visibility: 'public', perSeat: true },
  { name: 'crew', shape: 'row', visibility: 'public', perSeat: true },
  ...P.zones(),
];

const B = abilities.define({
  zones,
  inPlay: [P.names.done],
  maxSeats: 4,
  order: 'listed',
  abilities: [{ id: 'yard', on: 'built', rule: 'W1', cards: (c) => isKind(c, 1), when: (it) => eq(it.event<Seat>('seat'), it.owner), do: (it) => deckOrder.draw(deck, zone('hand', it.owner), 1, 'stop') }],
});

const startable = (s: E<Seat>) => filter(hand(s), (c) => not(isNull(prop(c, 'kind'))));

const build = (s: E<Seat>) => R('T2', seq(
  prompt(s, chooseOption(flat(list<List<string>>(
    cond<List<string>>(isEmpty(startable(s)), list<string>(), list('start')),
    cond<List<string>>(isEmpty(P.usable(s, hand(s))), list<string>(), list('add')),
    list('nothing'),
  ))), 'build', { label: 'build' }),
  when(eq($('build'), 'start'), seq(prompt(s, chooseComponent(orElse(startable(s), hand(s))), 'work', { label: 'start a work' }), P.start(s, $<Comp>('work')))),
  when(eq($('build'), 'add'), P.addOne(s, hand(s))),
));

const F = leadFollow.define({
  from: hand,
  actions: 4,
  standsFor: W.options,
  setAsWild: { size: (s) => cond<Num>(isEmpty(filter(P.done(s), (c) => isKind(c, 2))), 3, 2), same: (c) => prop(c, 'kind') },
  run: {
    1: (s) => R('T1', seq(prompt(s, chooseComponent(cards(pool)), 'took', { label: 'take into your store', ifNone: 'skip' }), when(not(isNull($('took'))), move($<Comp>('took'), zone('store', s))))),
    2: build,
    3: (s) => R('T3', P.addOne(s, store(s))),
    4: (s) => R('T4', seq(prompt(s, chooseComponent(L.fitting(s, cards(pool))), 'hired', { label: 'take into your crew', ifNone: 'skip' }), when(not(isNull($('hired'))), L.take(s, $<Comp>('hired'), zone('crew', s))))),
  },
  extra: (s, a) => count(filter(crew(s), (c) => eq(prop(c, 'kind'), a))),
  pass: (s) => R('R4', drawTo(s, cond<Num>(lt(count(hand(s)), HAND), sub(HAND, count(hand(s))), 1))),
  after: (_s, c) => cond(isNull(prop(c, 'kind')), zone('gone') as never, pool as never),
});

const points = (s: E<Seat>): E<Num> => add(mul(sum(P.done(s), (c) => prop(c, 'worth')), 2), count(crew(s)));

const turn = (s: E<Seat>) => seq(
  B.turnStart(s),
  R('R2', F.lead(s)),
  when(gt(F.action(), 0), seq(
    R('R3', F.followAll()),
    R('R5', F.actAll()),
    F.clear(),
  )),
  R('R6', ending.triggerWhen(or(isEmpty(cards(deck)), ge(count(P.done(s)), WORKS_TO_END)), 'end of round', s)),
);

export default definePack({
  id: 'ldx.four-trades',
  version: '0.1.0',
  players: { min: 2, max: 4 },
  rules: [
    { id: 'R1', ref: '2 Setup' }, { id: 'R2', ref: '3 Leading' }, { id: 'R3', ref: '3 Following' }, { id: 'R4', ref: '3 Passing' }, { id: 'R5', ref: '3 Doing the trade' },
    { id: 'T1', ref: '4 Trade 1' }, { id: 'T2', ref: '4 Trade 2' }, { id: 'T3', ref: '4 Trade 3' }, { id: 'T4', ref: '4 Trade 4' },
    { id: 'W1', ref: '5 Finished works' }, { id: 'R6', ref: '6 End of the game' }, { id: 'R7', ref: '6 Scoring' },
  ],
  zones: [...zones, ...F.zones()],
  components,
  counters: [{ name: 'points', perSeat: true }],
  vars: [...ending.vars(), ...B.vars, ...F.vars()],
  triggers: B.triggers,
  hooks: { ...B.hooks },
  flow: seq(
    R('R1', seq(shuffle(deck), deckSetup.deal(deck, 'hand', HAND))),
    ending.rounds({ turn }),
    R('R7', ending.end([(s) => counter('points', s), (s) => count(hand(s))], { score: scoring.awardAll('points', points) })),
  ),
  scoreCounter: 'points',
  evaluate: add(mul(points($<Seat>('seat')), 4), count(hand($<Seat>('seat'))), count(store($<Seat>('seat'))), mul(sum(P.active($<Seat>('seat')), (p) => count(P.parts(p))), 3)),
});
