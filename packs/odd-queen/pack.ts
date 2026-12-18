// Rule pack ldx.odd-queen: 2-8 players, the standard deck less one queen; lay
// down pairs; take one unseen card from the next player still holding cards;
// empty hands are safe; whoever is left holding the odd queen loses. A
// traditional game: the rules text is docs/games/old-maid.md and the rule refs
// point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, adjust, cards, chooseNumber, clockwise, count, counter, definePack, eachSeat, endGame, eq, filter, forEach, isEmpty, let_,
  lit, loop, move, ne, nextSeat, not, playingcards, prompt, script, scriptValue, seats, seq, setStatus, shuffle, top, when, zone,
  type List, type Seat, type Stmt,
} from '@ludidux/kit';

const MAX_TURNS = 600;
const components = playingcards.standardDeck({ zone: 'stock' }).map((c) => (c.slot === 'Qc' ? { ...c, zone: 'box' } : c));

const rankOf = (api: HookApi, id: string) => (api.state.components[id].props as { rank: number }).rank;

const hooks = {
  /** Lay down every pair in a seat's hand. */
  pairs: (api: HookApi, seat: Json) => {
    const by = new Map<number, string[]>();
    for (const id of api.zoneItems(`hand@${seat}`)) by.set(rankOf(api, id), [...(by.get(rankOf(api, id)) ?? []), id]);
    const out = [];
    for (const ids of by.values()) for (let i = 0; i + 1 < ids.length; i += 2) out.push(move(lit(ids[i]) as never, zone('pairs', lit(seat as string) as never)), move(lit(ids[i + 1]) as never, zone('pairs', lit(seat as string) as never)));
    return out;
  },
  /** Take the n-th card (1 = first) of another hand, unseen. */
  takeNth: (api: HookApi, from: Json, to: Json, n: Json) => {
    const ids = api.zoneItems(`hand@${from}`);
    const id = ids[Math.min(ids.length, Math.max(1, n as number)) - 1];
    return id ? move(lit(id) as never, zone('hand', lit(to as string) as never)) : null;
  },
  /** Who holds the odd queen now (a queen with no partner left anywhere in hands). */
  holder: (api: HookApi): Json => {
    for (const s of api.state.seats) if (api.zoneItems(`hand@${s}`).some((id) => rankOf(api, id) === 12)) return s;
    return api.state.seats[0];
  },
};

const me = $<Seat>('player');
const from = $<Seat>('from');
const holding = filter(seats(), (s) => not(isEmpty(cards(zone('hand', s)))));
const outIfEmpty = (s: ReturnType<typeof $<Seat>>) => when(isEmpty(cards(zone('hand', s))), setStatus(s, 'out'));
const finish: Stmt = R('R4', seq(let_('loser', scriptValue<Seat>('holder')), endGame(filter(seats(), (s) => ne(s, $<Seat>('loser'))))));

const turn = (s: ReturnType<typeof $<Seat>>): Stmt =>
  when(
    not(isEmpty(cards(zone('hand', s)))),
    seq(
      let_('player', s),
      let_('from', nextSeat(me, { skipOut: true })),
      R('R3', prompt(me, chooseNumber(1, count(cards(zone('hand', from)))), 'n', { label: 'take-card' })),
      R('R3', script('takeNth', from, me, $<number>('n'))),
      R('R2', script('pairs', me)),
      R('R3', outIfEmpty(me)),
      R('R3', outIfEmpty(from)),
      adjust('turns', null, 1),
      R('R4', when(eq(count(holding), lit(1)), finish)),
      R('R4', when(eq(counter('turns'), lit(MAX_TURNS)), finish)),
    ),
  );

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', loop(eachSeat(clockwise(), (s) => when(not(isEmpty(cards(zone('stock')))), move(top(zone('stock')), zone('hand', s)))), { label: 'deal', until: isEmpty(cards(zone('stock'))) })),
  R('R2', forEach(seats(), (s) => seq(script('pairs', s), outIfEmpty(s as never)))),
  R('R4', when(eq(count(holding), lit(1)), finish)),
  loop(eachSeat(clockwise(), (s) => turn(s as never), { skip: ['out'] }), { label: 'game' }),
);

export default definePack({
  id: 'ldx.odd-queen',
  version: '0.1.0',
  players: { min: 2, max: 8 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'Pairs' },
    { id: 'R3', ref: 'A turn' },
    { id: 'R4', ref: 'End' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'box', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'pairs', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components,
  counters: [{ name: 'turns', min: 0, max: MAX_TURNS }],
  flow,
  hooks,
  scriptNotes: {
    pairs: { rule: 'R2', kind: 'component handling', does: 'lays down every pair of matching rank in a hand', closest: 'rummy', whyNot: 'rummy finds playing-card melds for deadwood; finding and laying down pairs from a hand is missing' },
    takeNth: { rule: 'R3', kind: 'component handling', does: 'takes the n-th card of another hand, unseen, into own hand', closest: 'deck-order', whyNot: 'move takes only the top or bottom; taking a hidden card by position is missing' },
    holder: { rule: 'R4', kind: 'component handling', does: 'finds which hand holds the odd queen', closest: 'none', whyNot: 'no helper finds who holds a card with given props' },
  },
});
