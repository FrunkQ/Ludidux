// Rule pack ldx.open-melds: basic melding game for 2-6 players on the standard
// deck. Draw from stock or discard, lay sets (3-4 of a rank) and runs (3+ in suit,
// ace low) on the table, lay off onto any meld, discard. First out wins the value
// of everyone else's hand. A traditional game: the rules text is docs/games/rummy.md
// and the rule refs point at its sections.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, adjust, best, cards, chooseOption, clockwise, count, counter, definePack, eachSeat, endGame, eq, forEach, gt, isEmpty, let_, lit,
  list, loop, move, playingcards, prompt, repeat, script, scriptValue, seats, seq, setCounter, setVar, top, when, zone, shuffle,
  brk, sum, neg,
  type Comp, type List, type Seat, type Stmt,
} from '@ludidux/kit';

const { standardDeck } = playingcards;
const MELDS = 18;
const MAX_TURNS = 300;

type Card = { rank: number; suit: number };
const pc = (api: HookApi, id: string) => api.state.components[id].props as unknown as Card;
const value = (r: number) => Math.min(10, r);

/** Every meld in a hand, as lists of ids: sets of 3-4, runs of 3 or more in one suit (ace low). */
export function melds(cs: { id: string; c: Card }[]): string[][] {
  const out: string[][] = [];
  for (let r = 1; r <= 13; r++) {
    const same = cs.filter((x) => x.c.rank === r).map((x) => x.id);
    if (same.length === 4) out.push(same, ...same.map((_, i) => same.filter((__, j) => j !== i)));
    else if (same.length === 3) out.push(same);
  }
  for (let s = 0; s < 4; s++) {
    const by = new Map(cs.filter((x) => x.c.suit === s).map((x) => [x.c.rank, x.id]));
    for (let a = 1; a <= 11; a++)
      for (let b = a + 2; b <= 13; b++) {
        const run: string[] = [];
        for (let r = a; r <= b; r++) if (by.has(r)) run.push(by.get(r)!);
        if (run.length === b - a + 1) out.push(run);
        else break;
      }
  }
  return out;
}

const meldZones = Array.from({ length: MELDS }, (_, i) => `meld${i + 1}`);

const hooks = {
  /** After drawing: lay a meld, lay off a card ("off:<card>:<zone>[:low]"), or go on to discard. Never empty. */
  meldOptions: (api: HookApi, seat: Json): Json[] => {
    const hand = api.zoneItems(`hand@${seat}`).map((id) => ({ id, c: pc(api, id) }));
    const out: Json[] = ['discard'];
    const free = meldZones.find((z) => !api.zoneItems(z).length);
    if (free) for (const m of melds(hand)) out.push(m);
    for (const z of meldZones) {
      const on = api.zoneItems(z).map((id) => pc(api, id));
      if (!on.length) continue;
      const isSet = on.every((c) => c.rank === on[0].rank);
      for (const h of hand) {
        if (isSet && on.length < 4 && h.c.rank === on[0].rank) out.push(`off:${h.id}:${z}`);
        if (!isSet && h.c.suit === on[0].suit) {
          if (h.c.rank === on[0].rank - 1) out.push(`off:${h.id}:${z}:low`);
          if (h.c.rank === on.at(-1)!.rank + 1) out.push(`off:${h.id}:${z}`);
        }
      }
    }
    return out;
  },
  /** Lay a chosen meld into the first empty meld zone, in rank order. */
  layMeld: (api: HookApi, ids: Json) => {
    const z = meldZones.find((m) => !api.zoneItems(m).length)!;
    const sorted = [...(ids as string[])].sort((a, b) => pc(api, a).rank - pc(api, b).rank);
    return sorted.map((id) => move(lit(id) as never, zone(z)));
  },
  layOff: (_api: HookApi, code: Json) => {
    const [, id, z, low] = String(code).split(':');
    return move(lit(id) as never, zone(z), low ? 'bottom' : 'top');
  },
  /** Where a card can be drawn from (the stock can be empty just after a restock of one card). */
  drawFrom: (api: HookApi) => {
    const out = [...(api.zoneItems('stock').length ? ['stock'] : []), ...(api.zoneItems('discard').length ? ['discard'] : [])];
    return out.length ? out : ['stock'];
  },
  isMeld: (_api: HookApi, a: Json) => (Array.isArray(a) ? 1 : 0),
  isOff: (_api: HookApi, a: Json) => (typeof a === 'string' && a.startsWith('off:') ? 1 : 0),
  /** Discards: any card but the one just taken from the discard pile (unless it is the only card). */
  discards: (api: HookApi, seat: Json) => {
    const hand = [...api.zoneItems(`hand@${seat}`)];
    const taken = api.eval({ k: 'var', name: 'taken' }) as string | null;
    const ok = hand.filter((id) => api.state.components[id].slot !== taken);
    return ok.length ? ok : hand;
  },
  slot: (api: HookApi, id: Json) => api.state.components[id as string].slot,
  handValue: (api: HookApi, seat: Json) => api.zoneItems(`hand@${seat}`).reduce((t, id) => t + value(pc(api, id).rank), 0),
  /** Turn the discard pile, all but its top card, over into the stock (same order reversed, not shuffled). */
  restock: (api: HookApi) => {
    const pile = [...api.zoneItems('discard')];
    return pile.slice(0, -1).reverse().map((id) => move(lit(id) as never, zone('stock')));
  },
};

const me = $<Seat>('player');
const a = $<Json>('a');

const goOut: Stmt = R('R6', seq(
  forEach(seats(), (s) => setCounter('left', s, scriptValue<number>('handValue', s))),
  setCounter('points', me, sum(seats(), (s) => counter('left', s))),
  endGame(list(me)),
));

const blocked: Stmt = R('R5', seq(
  forEach(seats(), (s) => setCounter('left', s, scriptValue<number>('handValue', s))),
  endGame(best(seats(), (s) => counter('left', s), { lowest: true })),
));

const turn = (s: ReturnType<typeof $<Seat>>): Stmt =>
  seq(
    let_('player', s),
    R('R5', when(isEmpty(cards(zone('stock'))), seq(adjust('restocks', null, 1), when(gt(counter('restocks'), lit(1)), blocked, script('restock'))))),
    R('R3', prompt(me, chooseOption(scriptValue<List<Json>>('drawFrom')), 'd', { label: 'draw' })),
    R('R3', when(
      eq($<string>('d'), lit('discard')),
      seq(setVar('taken', null, scriptValue('slot', top(zone('discard')))), move(top(zone('discard')), zone('hand', me))),
      seq(setVar('taken', null, lit(null)), move(top(zone('stock')), zone('hand', me))),
    )),
    R('R3', loop(
      seq(
        prompt(me, chooseOption(scriptValue<List<Json>>('meldOptions', me)), 'a', { label: 'meld-or-discard' }),
        when(eq(a as never, lit('discard')), brk('melding')),
        R('R2', when(eq(scriptValue<number>('isMeld', a), lit(1)), script('layMeld', a), script('layOff', a))),
        when(isEmpty(cards(zone('hand', me))), goOut),
      ),
      { label: 'melding' },
    )),
    R('R3', prompt(me, chooseOption(scriptValue<List<Json>>('discards', me)), 'c', { label: 'discard' })),
    R('R3', move($<Comp>('c'), zone('discard'))),
    when(isEmpty(cards(zone('hand', me))), goOut),
    adjust('turns', null, 1),
    R('R5', when(eq(counter('turns'), lit(MAX_TURNS)), blocked)),
  );

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R1', forEach(seats(), (s) => when(eq(count(seats()), lit(2)), repeat(10, move(top(zone('stock')), zone('hand', s))), when(gt(count(seats()), lit(4)), repeat(6, move(top(zone('stock')), zone('hand', s))), repeat(7, move(top(zone('stock')), zone('hand', s))))))),
  R('R1', move(top(zone('stock')), zone('discard'))),
  loop(eachSeat(clockwise(), (s) => turn(s as never)), { label: 'hand' }),
);

export default definePack({
  id: 'ldx.open-melds',
  version: '0.1.0',
  players: { min: 2, max: 6 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'Melds' },
    { id: 'R3', ref: 'A turn' },
    { id: 'R5', ref: 'Running out of stock' },
    { id: 'R6', ref: 'Going out and scoring' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'discard', shape: 'stack', visibility: 'public' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    ...meldZones.map((name) => ({ name, shape: 'row' as const, visibility: 'public' as const, fixedOrder: true })),
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [
    { name: 'points', perSeat: true, min: 0, max: 500 },
    { name: 'left', perSeat: true, min: 0, max: 500 },
    { name: 'turns', min: 0, max: MAX_TURNS },
    { name: 'restocks', min: 0, max: 2 },
  ],
  vars: [{ name: 'taken', initial: null }],
  flow,
  scoreCounter: 'points',
  evaluate: neg(scriptValue<number>('handValue', $<Seat>('seat'))),
  hooks,
  scriptNotes: {
    meldOptions: { rule: 'R2', kind: 'component handling', does: 'melds a seat can lay, and cards it can lay off at either end of a meld on the table', closest: 'rummy', whyNot: 'rummy finds melds in a hand; laying off onto melds in zones at the low or high end is missing' },
    layMeld: { rule: 'R2', kind: 'component handling', does: 'moves a chosen meld into the first empty meld zone, in rank order', closest: 'rummy', whyNot: 'no helper lays a meld out on the table' },
    layOff: { rule: 'glue', kind: 'component handling', does: 'decodes a lay-off answer and moves the card to the top or bottom of the meld', closest: 'cards.move', whyNot: 'glue' },
    drawFrom: { rule: 'R3', kind: 'component handling', does: 'piles that can be drawn from (stock or discard, if not empty)', closest: 'none', whyNot: 'choosing among non-empty piles is not a helper' },
    isMeld: { rule: 'glue', kind: 'game logic', does: 'is the answer a meld', closest: 'flow', whyNot: 'a prompt offers one option list, so answers of several kinds are told apart by shape' },
    isOff: { rule: 'glue', kind: 'game logic', does: 'is the answer a lay-off', closest: 'flow', whyNot: 'a prompt offers one option list, so answers of several kinds are told apart by shape' },
    discards: { rule: 'R3', kind: 'component handling', does: 'any card but the one just taken from the discard pile', closest: 'hand', whyNot: '"not the card just taken" is a rule of this game' },
    slot: { rule: 'glue', kind: 'game logic', does: 'a card\'s slot, so it can be kept in a var without leaking (pitfall 9)', closest: 'none', whyNot: 'glue' },
    handValue: { rule: 'R6', kind: 'component handling', does: 'card points left in a hand', closest: 'counters', whyNot: 'card values by rank need a table' },
    restock: { rule: 'R5', kind: 'component handling', does: 'turns the discard pile, all but its top card, over into the stock, not shuffled', closest: 'deck-order', whyNot: 'what happens when the deck runs out (turn the discards over, keep the top) is missing' },
  },
});
