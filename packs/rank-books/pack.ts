// Rule pack ldx.rank-books: a collecting game for 2-6 players on the standard
// deck. Ask another player for a rank you hold; they hand over all of that rank,
// or you draw from the pool. Four of a rank make a book; most books win. A
// traditional game: the rules text is docs/games/go-fish.md and the rule refs
// point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, adjust, best, cards, chooseOption, clockwise, count, counter, definePack, eachSeat, endGame, eq, filter, forEach, gt, isEmpty,
  let_, lit, loop, move, not, playingcards, prompt, prop, repeat, reveal, scriptValue, seats, seq, setVar, shuffle, top, v, when, zone,
  type Comp, type List, type Num, type Seat, type Stmt,
} from '@ludidux/kit';

const { standardDeck } = playingcards;

const rankOf = (api: HookApi, id: string) => (api.state.components[id].props as { rank: number }).rank;

const hooks = {
  /** Every ask a seat may make, as "seat:rank": each other seat holding cards, each rank in hand. Never empty when the hand is not. */
  asks: (api: HookApi, seat: Json): string[] => {
    const ranks = [...new Set(api.zoneItems(`hand@${seat}`).map((id) => rankOf(api, id)))].sort((a, b) => a - b);
    const others = api.state.seats.filter((s) => s !== seat && api.zoneItems(`hand@${s}`).length > 0);
    const out = others.flatMap((s) => ranks.map((r) => `${s}:${r}`));
    // Nobody else holds cards: ask the next seat anyway (it will be a "go fish").
    return out.length ? out : ranks.map((r) => `${api.state.seats.find((s) => s !== seat)}:${r}`);
  },
  targetOf: (_api: HookApi, a: Json) => String(a).split(':')[0],
  askedRank: (_api: HookApi, a: Json) => Number(String(a).split(':')[1]),
  /** Ranks of which a seat holds all four. */
  fullRanks: (api: HookApi, seat: Json): number[] => {
    const n = new Map<number, number>();
    for (const id of api.zoneItems(`hand@${seat}`)) n.set(rankOf(api, id), (n.get(rankOf(api, id)) ?? 0) + 1);
    return [...n].filter(([, k]) => k === 4).map(([r]) => r);
  },
};

const me = $<Seat>('player');
const ask = $<string>('a');
const target = $<Seat>('target');
const rank = $<Num>('rank');
const ofRank = (z: ReturnType<typeof zone>, r: typeof rank) => filter(cards(z), (c) => eq(prop(c, 'rank'), r));

/** Lay down every complete rank the player holds. */
const books: Stmt = R('R3', forEach(scriptValue<List<Num>>('fullRanks', me), (r) => seq(move(ofRank(zone('hand', me), r as never), zone('books', me)), adjust('books', me, 1), adjust('booksMade', null, 1))));

const oneAsk: Stmt = seq(
  setVar('again', null, lit(0)),
  R('R2', when(
    isEmpty(cards(zone('hand', me))),
    when(not(isEmpty(cards(zone('pool')))), move(top(zone('pool')), zone('hand', me))),
  )),
  when(
    not(isEmpty(cards(zone('hand', me)))),
    seq(
      R('R2', prompt(me, chooseOption(scriptValue<List<Json>>('asks', me)), 'a', { label: 'ask' })),
      let_('target', scriptValue<Seat>('targetOf', ask)),
      let_('rank', scriptValue<Num>('askedRank', ask)),
      when(
        gt(count(ofRank(zone('hand', target), rank)), lit(0)),
        // They hand over every card of that rank, face up; ask again.
        R('R2', seq(reveal(ofRank(zone('hand', target), rank)), move(ofRank(zone('hand', target), rank), zone('hand', me)), setVar('again', null, lit(1)))),
        // Go fish: draw; a card of the asked rank is shown and earns another ask.
        R('R2', when(
          not(isEmpty(cards(zone('pool')))),
          seq(
            let_('drawn', top(zone('pool'))),
            move($<Comp>('drawn'), zone('hand', me)),
            when(eq(prop($<Comp>('drawn'), 'rank'), rank), seq(reveal($<Comp>('drawn')), setVar('again', null, lit(1)))),
          ),
        )),
      ),
      books,
      R('R4', when(eq(counter('booksMade'), lit(13)), endGame(best(seats(), (s) => counter('books', s))))),
    ),
  ),
);

const flow: Stmt = seq(
  R('R1', shuffle(zone('pool'))),
  R('R1', forEach(seats(), (s) => when(gt(count(seats()), lit(3)), repeat(5, move(top(zone('pool')), zone('hand', s))), repeat(7, move(top(zone('pool')), zone('hand', s)))))),
  // A dealt hand may already hold a book.
  R('R3', forEach(seats(), (s) => seq(let_('player', s), books))),
  loop(
    eachSeat(clockwise(), (s) => seq(let_('player', s), loop(oneAsk, { label: 'turn', until: eq(v('again'), lit(0)) }))),
    { label: 'game' },
  ),
);

export default definePack({
  id: 'ldx.rank-books',
  version: '0.1.0',
  players: { min: 2, max: 6 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'A turn' },
    { id: 'R3', ref: 'Books' },
    { id: 'R4', ref: 'End' },
  ],
  zones: [
    { name: 'pool', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'books', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components: standardDeck({ zone: 'pool' }),
  counters: [
    { name: 'books', perSeat: true, min: 0, max: 13 },
    { name: 'booksMade', min: 0, max: 13 },
  ],
  vars: [{ name: 'again', initial: 0 }],
  flow,
  scoreCounter: 'books',
  evaluate: counter('books', $<Seat>('seat')),
  hooks,
  scriptNotes: {
    asks: { rule: 'R2', kind: 'component handling', does: 'every ask open to a seat: another seat with cards, and a rank held', closest: 'none', whyNot: 'a two-part choice (a seat and a rank in hand) is not a helper' },
    targetOf: { rule: 'glue', kind: 'game logic', does: 'splits the asked seat from an ask code', closest: 'flow', whyNot: 'a prompt offers one option list, so a two-part choice is packed into a code' },
    askedRank: { rule: 'glue', kind: 'game logic', does: 'splits the asked rank from an ask code', closest: 'flow', whyNot: 'a prompt offers one option list, so a two-part choice is packed into a code' },
    fullRanks: { rule: 'R3', kind: 'component handling', does: 'ranks of which a seat holds all four', closest: 'rummy', whyNot: 'rummy is shaped for deadwood; collecting sets (books) from a hand is missing' },
  },
});
