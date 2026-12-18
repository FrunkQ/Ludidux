// Rule pack ldx.seven-columns: one-player patience on the standard deck. Seven
// columns (face-down cards under face-up runs), a stock drawn one at a time with
// three passes, four suit foundations built ace to king. Columns build down in
// alternating colours; only a king goes to an empty column. A traditional game:
// the rules text is docs/games/klondike.md and the rule refs point at its sections.
//
// Each column is two zones: `down<n>` (hidden stack) and `up<n>` (public row,
// bottom first), so face-down cards stay secret from the player too.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, adjust, and, cards, chooseOption, counter, definePack, endGame, eq, isEmpty, lit, list, loop, move, not, playingcards, prompt,
  repeat, script, scriptValue, seq, setCounter, shuffle, top, when, zone,
  type List, type Seat, type Stmt,
} from '@ludidux/kit';

const { standardDeck } = playingcards;
const COLS = [1, 2, 3, 4, 5, 6, 7];
const SUITS = ['s', 'c', 'd', 'h'];
const MAX_MOVES = 600;
/** Three passes through the stock: two redeals. */
const REDEALS = 2;

const p = (api: HookApi, id: string) => api.state.components[id].props as { rank: number; suit: number };
const red = (suit: number) => suit === 2 || suit === 3;
const items = (api: HookApi, z: string) => [...api.zoneItems(z)];
const topOf = (api: HookApi, z: string) => api.zoneItems(z).at(-1);

/** May card `id` go onto column `n`? */
function fitsColumn(api: HookApi, id: string, n: number): boolean {
  const t = topOf(api, `up${n}`);
  if (!t) return p(api, id).rank === 13;
  return p(api, t).rank === p(api, id).rank + 1 && red(p(api, t).suit) !== red(p(api, id).suit);
}
const fitsFoundation = (api: HookApi, id: string) => api.zoneItems(`found-${SUITS[p(api, id).suit]}`).length === p(api, id).rank - 1;

const hooks = {
  /** Every legal move, as a short code. Never empty: with no move left, the only answer is "stuck", which ends the game. */
  moves: (api: HookApi): string[] => {
    const out: string[] = [];
    if (api.zoneItems('stock').length) out.push('draw');
    else if (api.zoneItems('waste').length && (api.eval({ k: 'counter', name: 'redeals' }) as number) < REDEALS) out.push('redeal');
    const w = topOf(api, 'waste');
    if (w) {
      if (fitsFoundation(api, w)) out.push('w>f');
      for (const n of COLS) if (fitsColumn(api, w, n)) out.push(`w>${n}`);
    }
    for (const n of COLS) {
      const up = items(api, `up${n}`);
      if (up.length && fitsFoundation(api, up.at(-1)!)) out.push(`${n}>f`);
      up.forEach((id, k) => {
        // A king run that already fills a column with nothing under it has nowhere useful to go.
        if (k === 0 && p(api, id).rank === 13 && !api.zoneItems(`down${n}`).length) return;
        for (const m of COLS) if (m !== n && fitsColumn(api, id, m)) out.push(`${n}.${k}>${m}`);
      });
    }
    return out.length ? out : ['stuck'];
  },
  /** Carry out one move code. */
  apply: (api: HookApi, code: Json): Stmt | Stmt[] | null => {
    const c = String(code);
    const comp = (id: string) => lit(id) as never;
    const toFound = (id: string) => move(comp(id), zone(`found-${SUITS[p(api, id).suit]}`));
    if (c === 'draw') return move(top(zone('stock')), zone('waste'));
    if (c === 'redeal') {
      // Turn the waste over: its first card becomes the top of the new stock (moved last, onto the top).
      return [...items(api, 'waste')].reverse().map((id) => move(comp(id), zone('stock')));
    }
    if (c === 'w>f') return toFound(topOf(api, 'waste')!);
    let m = /^w>(\d)$/.exec(c);
    if (m) return move(comp(topOf(api, 'waste')!), zone(`up${m[1]}`));
    m = /^(\d)>f$/.exec(c);
    if (m) return toFound(topOf(api, `up${m[1]}`)!);
    m = /^(\d)\.(\d+)>(\d)$/.exec(c);
    if (m) return items(api, `up${m[1]}`).slice(Number(m[2])).map((id) => move(comp(id), zone(`up${m![3]}`)));
    return null;
  },
  won: (api: HookApi) => (SUITS.every((s) => api.zoneItems(`found-${s}`).length === 13) ? 1 : 0),
  /** Cards on foundations (the score). */
  home: (api: HookApi) => SUITS.reduce((t, s) => t + api.zoneItems(`found-${s}`).length, 0),
};

const me = lit('s1') as unknown as ReturnType<typeof $<Seat>>;
const a = $<string>('a');

const flipAll: Stmt = R('R5', seq(...COLS.map((n) => when(and(isEmpty(cards(zone(`up${n}`))), not(isEmpty(cards(zone(`down${n}`))))), move(top(zone(`down${n}`)), zone(`up${n}`))))));

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  // (repeat(0, ...) is not "no times" in the Kit, so the first column gets no repeat at all.)
  R('R1', seq(...COLS.map((n) => seq(...(n > 1 ? [repeat(n - 1, move(top(zone('stock')), zone(`down${n}`)))] : []), move(top(zone('stock')), zone(`up${n}`)))))),
  loop(
    seq(
      R('R2', prompt(me, chooseOption(scriptValue<List<Json>>('moves')), 'a', { label: 'move' })),
      when(eq(a, lit('stuck')), R('R6', endGame(list()))),
      when(eq(a, lit('redeal')), R('R2', adjust('redeals', null, 1))),
      R('R3', script('apply', a)),
      flipAll,
      adjust('moves', null, 1),
      setCounter('home', null, scriptValue<number>('home')),
      R('R6', when(eq(scriptValue<number>('won'), lit(1)), endGame(list(me)))),
      R('R6', when(eq(counter('moves'), lit(MAX_MOVES)), endGame(list()))),
    ),
    { label: 'game' },
  ),
);

export default definePack({
  id: 'ldx.seven-columns',
  version: '0.1.0',
  players: { min: 1, max: 1 },
  rules: [
    { id: 'R1', ref: 'Layout' },
    { id: 'R2', ref: 'Moves 1-2 (draw, redeal)' },
    { id: 'R3', ref: 'Moves 3-4 (foundations, columns)' },
    { id: 'R5', ref: 'Moves 5 (turn a face-down card)' },
    { id: 'R6', ref: 'End' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'waste', shape: 'stack', visibility: 'public' },
    ...SUITS.map((s) => ({ name: `found-${s}`, shape: 'stack' as const, visibility: 'public' as const })),
    ...COLS.map((n) => ({ name: `down${n}`, shape: 'stack' as const, visibility: 'hidden' as const })),
    ...COLS.map((n) => ({ name: `up${n}`, shape: 'row' as const, visibility: 'public' as const, fixedOrder: true })),
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [
    { name: 'redeals', min: 0, max: REDEALS },
    { name: 'home', min: 0, max: 52 },
    { name: 'moves', min: 0, max: MAX_MOVES },
  ],
  flow,
  scoreCounter: 'home',
  evaluate: scriptValue<number>('home'),
  hooks,
  scriptNotes: {
    moves: { rule: 'R3', kind: 'component handling', does: 'every legal patience move: stock, waste, foundations up by suit, columns down in alternating colours', closest: 'none', whyNot: 'no helper for building columns or foundations by a sequence rule' },
    apply: { rule: 'R3', kind: 'component handling', does: 'carries out a move code, moving a run of cards from a position in a column', closest: 'deck-order', whyNot: 'moving a run of cards from the middle of a pile is missing' },
    won: { rule: 'R6', kind: 'component handling', does: 'all four foundations hold 13 cards', closest: 'cards.move', whyNot: 'could be count(cards(z)) blocks; kept short as script' },
    home: { rule: 'R6', kind: 'component handling', does: 'cards on the foundations (the score)', closest: 'cards.move', whyNot: 'could be count(cards(z)) blocks summed; kept short as script' },
  },
});
