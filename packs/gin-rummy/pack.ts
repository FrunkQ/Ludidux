// Rule pack ldx.gin-rummy: two-player Gin Rummy, one hand, as standardised by the
// Gin Rummy Association and implemented in OpenSpiel's gin_rummy (default
// parameters: 10-card hands, knock at 10 or less, gin bonus 25, undercut bonus 25,
// no Oklahoma). A traditional game: the rules text is docs/games/gin-rummy.md,
// written for Ludidux, and the rule refs point at its sections.
//
// The game is a small state machine (the `phase` var), one decision per step,
// so every step lines up with one OpenSpiel action and the two can be compared
// move by move (tools/openspiel/). Meld arithmetic is the Kit's rummy helpers.

import type { Json } from '@ludidux/graph';
import type { HookApi } from '@ludidux/core';
import {
  $, R, adjust, cards, counter, chooseOption, count, definePack, endGame, eq, isNull, let_, list, lit, loop, move, ne, neg, nextSeat,
  prompt, scriptValue, seats, seq, setCounter, setVar, shuffle, top, v, when, zone, forEach, repeat, gt, playingcards, rummy,
  type Comp, type E, type List, type Seat, type Stmt, scoreChange } from '@ludidux/kit';

const { indexOf, standardDeck } = playingcards;
const KNOCK = 10;
const GIN_BONUS = 25;
const UNDERCUT_BONUS = 25;
const MAX_UPCARD_DRAWS = 50;
const WALL = 2;

// ---------------------------------------------------------------- script blocks

const ix = (api: HookApi, id: string) => indexOf(api.state.components[id].slot);
const hand = (api: HookApi, seat: Json) => [...api.zoneItems(`hand@${seat}`)].sort((a, b) => ix(api, a) - ix(api, b));
const handIx = (api: HookApi, seat: Json) => hand(api, seat).map((id) => ix(api, id));
/** Turn a meld of card indices back into the seat's component ids. */
const toIds = (api: HookApi, ids: readonly string[], meld: number[]) => meld.map((c) => ids.find((id) => ix(api, id) === c)!);

const hooks = {
  /** Discard a card, or knock when the eleven cards can be brought to 10 or less. */
  discardOptions: (api: HookApi, seat: Json) => {
    const h = hand(api, seat);
    return [...h, ...(rummy.minDeadwood(h.map((id) => ix(api, id))) <= KNOCK ? ['knock'] : [])];
  },
  /** At the wall: pass, or knock with the upcard if that hand can get to 10 or less. */
  wallOptions: (api: HookApi, seat: Json) => {
    const up = api.zoneItems('upcard');
    const cardsIx = [...handIx(api, seat), ...up.map((id) => ix(api, id))];
    return ['pass', ...(rummy.minDeadwood(cardsIx) <= KNOCK ? ['knock'] : [])];
  },
  /** After knocking: discards that keep the hand at 10 or less. */
  knockDiscards: (api: HookApi, seat: Json) => {
    const h = hand(api, seat);
    const ok = new Set(rummy.knockDiscards(h.map((id) => ix(api, id)), KNOCK));
    const out = h.filter((id) => ok.has(ix(api, id)));
    // Never empty in play; a phone's copy, which guesses the knocker's hidden cards, still needs a move.
    return out.length ? out : h;
  },
  /** The knocker lays melds that fit an arrangement at 10 or less, then passes once the rest is 10 or less. */
  knockMelds: (api: HookApi, seat: Json) => {
    const h = hand(api, seat);
    const hi = h.map((id) => ix(api, id));
    const out: Json[] = rummy.legalMelds(hi, KNOCK).map((m) => toIds(api, h, m));
    if (rummy.total(hi) <= KNOCK || !out.length) out.unshift('pass'); // (the second case only on a phone's guessed copy)
    return out;
  },
  /** The other player lays off cards on the knocker's melds, one at a time, or passes. */
  layoffOptions: (api: HookApi, seat: Json, knocker: Json) => {
    const h = hand(api, seat);
    const melds = (api.eval({ k: 'var', name: 'laid', seat: { k: 'lit', v: knocker } }) as string[][]).map((m) => m.map((id) => ix(api, id)));
    const prev = (api.eval({ k: 'var', name: 'laidOff' }) as string[]).map((id) => ix(api, id));
    const ok = new Set(rummy.layoffs(melds, prev));
    return ['pass', ...h.filter((id) => ok.has(ix(api, id)))];
  },
  /** Then lays any melds of their own, or passes. */
  ownMelds: (api: HookApi, seat: Json) => {
    const h = hand(api, seat);
    return ['pass', ...rummy.legalMelds(h.map((id) => ix(api, id)), 98).map((m) => toIds(api, h, m))];
  },
  /** Card points left in a hand. */
  deadwood: (api: HookApi, seat: Json) => rummy.total(handIx(api, seat)),
  /** Best possible deadwood now (for the greedy bot). */
  bestDeadwood: (api: HookApi, seat: Json) => rummy.minDeadwood(handIx(api, seat)),
  /** A card's slot (the previous upcard is remembered by slot: the card itself may now be hidden). */
  slot: (api: HookApi, id: Json) => (id ? api.state.components[id as string].slot : null),
  append: (_api: HookApi, l: Json, item: Json) => [...((l as Json[]) ?? []), item],
  /** Points to the knocker: the difference, plus the gin bonus, or minus the undercut bonus. */
  knockerPoints: (api: HookApi, knocker: Json, other: Json) => {
    const dk = rummy.total(handIx(api, knocker));
    const d = rummy.total(handIx(api, other)) - dk;
    if (dk === 0) return d + GIN_BONUS;
    return d <= 0 ? d - UNDERCUT_BONUS : d;
  },
};

// ---------------------------------------------------------------- flow

const phase = v<string>('phase');
const cur = v<Seat>('current');
const other = nextSeat(cur);
const go = (p: string) => setVar('phase', null, lit(p));
const opts = (name: string, ...args: E<unknown>[]) => chooseOption(scriptValue<List<Json>>(name, ...(args as never[])));
const upcard = top(zone('upcard'));
const drawStock = (s: E<Seat>) => move(top(zone('stock')), zone('hand', s));
const at = (p: string, body: Stmt) => when(eq(phase, lit(p)), body);

const firstUpcard = at(
  'first',
  seq(
    R('R3', prompt(cur, chooseOption(scriptValue<List<Json>>('firstOptions')), 'a', { label: 'first-upcard', ifNone: 'skip' })),
    when(
      eq($('a'), lit('take')),
      R('R3', seq(setVar('prevUpcard', null, scriptValue('slot', upcard)), move(upcard, zone('hand', cur)), go('discard'))),
      when(
        eq($('a'), lit('pass')),
        R('R3', seq(adjust('passes', null, 1), setVar('current', null, other))),
        R('R3', seq(setVar('prevUpcard', null, scriptValue('slot', upcard)), move(upcard, zone('discard')), drawStock(cur), go('discard'))),
      ),
    ),
  ),
);

const draw = at(
  'draw',
  seq(
    R('R4', prompt(cur, chooseOption(list(lit('upcard'), lit('stock'))), 'a', { label: 'draw', ifNone: 'skip' })),
    when(
      eq($('a'), lit('upcard')),
      seq(
        R('R9', adjust('upcardDraws', null, 1)),
        when(
          eq(counter('upcardDraws'), lit(MAX_UPCARD_DRAWS)),
          R('R9', go('over')),
          R('R4', seq(setVar('prevUpcard', null, scriptValue('slot', upcard)), move(upcard, zone('hand', cur)), go('discard'))),
        ),
      ),
      R('R4', seq(setVar('prevUpcard', null, scriptValue('slot', upcard)), move(upcard, zone('discard')), drawStock(cur), go('discard'))),
    ),
  ),
);

const discard = at(
  'discard',
  seq(
    R('R5', prompt(cur, opts('discardOptions', cur), 'a', { label: 'discard-or-knock', ifNone: 'skip' })),
    when(
      eq($('a'), lit('knock')),
      R('R6', seq(setVar('knocker', null, cur), go('knock'))),
      seq(
        R('R5', move($<Comp>('a'), zone('upcard'))),
        R('R9', when(
          eq(scriptValue('slot', $('a')), v('prevUpcard')),
          when(eq(v('repeated'), lit(1)), go('over'), setVar('repeated', null, lit(1))),
          setVar('repeated', null, lit(0)),
        )),
        when(
          ne(phase, lit('over')),
          seq(setVar('current', null, other), R('R8', when(eq(count(cards(zone('stock'))), lit(WALL)), go('wall'), go('draw')))),
        ),
      ),
    ),
  ),
);

const wall = at(
  'wall',
  seq(
    R('R8', prompt(cur, opts('wallOptions', cur), 'a', { label: 'wall', ifNone: 'skip' })),
    when(
      eq($('a'), lit('knock')),
      R('R8', seq(move(upcard, zone('hand', cur)), setVar('knocker', null, cur), go('knock'))),
      R('R8', go('over')),
    ),
  ),
);

const knock = at(
  'knock',
  when(
    eq(count(cards(zone('hand', cur))), lit(11)),
    R('R6', seq(prompt(cur, opts('knockDiscards', cur), 'a', { label: 'knock-discard', ifNone: 'skip' }), move($<Comp>('a'), zone('discard')))),
    seq(
      R('R6', prompt(cur, opts('knockMelds', cur), 'a', { label: 'lay-meld', ifNone: 'skip' })),
      when(
        eq($('a'), lit('pass')),
        seq(
          setVar('current', null, other),
          // Gin: nothing may be laid off.
          R('R7', when(eq(scriptValue('deadwood', v('knocker')), lit(0)), go('ownMelds'), go('layoff'))),
        ),
        R('R6', seq(move($<List<Comp>>('a'), zone('melds', cur)), setVar('laid', cur, scriptValue('append', v('laid', cur), $('a'))))),
      ),
    ),
  ),
);

const layoff = at(
  'layoff',
  seq(
    R('R7', prompt(cur, opts('layoffOptions', cur, v('knocker')), 'a', { label: 'lay-off', ifNone: 'skip' })),
    when(
      eq($('a'), lit('pass')),
      go('ownMelds'),
      R('R7', seq(move($<Comp>('a'), zone('melds', v<Seat>('knocker'))), setVar('laidOff', null, scriptValue('append', v('laidOff'), $('a'))))),
    ),
  ),
);

const ownMelds = at(
  'ownMelds',
  seq(
    R('R7', prompt(cur, opts('ownMelds', cur), 'a', { label: 'lay-meld', ifNone: 'skip' })),
    when(
      eq($('a'), lit('pass')),
      go('over'),
      R('R7', seq(move($<List<Comp>>('a'), zone('melds', cur)), setVar('laid', cur, scriptValue('append', v('laid', cur), $('a'))))),
    ),
  ),
);

const score = when(
  isNull(v('knocker')),
  // No knock (wall, repeated upcard, upcard limit): nobody scores.
  R('R9', endGame(seats())),
  seq(
    R('R10', let_('pts', scriptValue<number>('knockerPoints', v('knocker'), nextSeat(v<Seat>('knocker'))))),
    R('R10', scoreChange($<number>('pts'), 'points', v<Seat>('knocker'))),
    R('R10', scoreChange(neg($<number>('pts')), 'points', nextSeat(v<Seat>('knocker')))),
    R('R10', when(gt($<number>('pts'), 0), endGame(list(v<Seat>('knocker'))), endGame(list(nextSeat(v<Seat>('knocker')))))),
  ),
);

const flow: Stmt = seq(
  R('R1', shuffle(zone('stock'))),
  R('R2', forEach(seats(), (s) => repeat(10, move(top(zone('stock')), zone('hand', s))))),
  R('R2', move(top(zone('stock')), zone('upcard'))),
  R('R2', setVar('current', null, lit('s1'))),
  loop(seq(firstUpcard, draw, discard, wall, knock, layoff, ownMelds), { until: eq(phase, lit('over')), label: 'hand' }),
  score,
);

// First upcard: take or pass; once both have passed, the first player must draw from the stock.
const firstOptions = (api: HookApi) => ((api.eval({ k: 'counter', name: 'passes' }) as number) >= 2 ? ['stock'] : ['take', 'pass']);

export default definePack({
  id: 'ldx.gin-rummy',
  version: '0.1.0',
  players: { min: 2, max: 2 },
  rules: [
    { id: 'R1', ref: 'Cards and deal' },
    { id: 'R2', ref: 'Cards and deal ¶2 (ten each, upcard)' },
    { id: 'R3', ref: 'First upcard' },
    { id: 'R4', ref: 'A turn ¶1 (draw)' },
    { id: 'R5', ref: 'A turn ¶2 (discard)' },
    { id: 'R6', ref: 'Knocking' },
    { id: 'R7', ref: 'Laying off' },
    { id: 'R8', ref: 'The wall' },
    { id: 'R9', ref: 'Hands without a knock' },
    { id: 'R10', ref: 'Scoring' },
  ],
  zones: [
    { name: 'stock', shape: 'stack', visibility: 'hidden' },
    { name: 'upcard', shape: 'stack', visibility: 'public' },
    { name: 'discard', shape: 'stack', visibility: 'public' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'melds', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components: standardDeck({ zone: 'stock' }),
  counters: [
    { name: 'points', perSeat: true, min: -200, max: 200 },
    { name: 'passes', kind: 'bookkeeping', min: 0, max: 2 },
    { name: 'upcardDraws', kind: 'bookkeeping', min: 0, max: MAX_UPCARD_DRAWS },
  ],
  vars: [
    { name: 'phase', initial: 'first' },
    { name: 'current', initial: null },
    { name: 'knocker', initial: null },
    { name: 'prevUpcard', initial: null },
    { name: 'repeated', initial: 0 },
    { name: 'laid', perSeat: true, initial: [] },
    { name: 'laidOff', initial: [] },
  ],
  flow,
  scoreCounter: 'points',
  // Greedy-bot estimate: lower best deadwood is better.
  evaluate: neg(scriptValue<number>('bestDeadwood', $<Seat>('seat'))),
  hooks: { ...hooks, firstOptions },
  scriptNotes: {
    discardOptions: { rule: 'glue', kind: 'game logic', does: 'discards, or knock when rummy.minDeadwood allows', closest: 'rummy', whyNot: 'glue' },
    wallOptions: { rule: 'glue', kind: 'game logic', does: 'pass, or knock with the upcard when rummy.minDeadwood allows', closest: 'rummy', whyNot: 'glue' },
    knockDiscards: { rule: 'glue', kind: 'game logic', does: 'discards that keep the hand at the knock limit (rummy.knockDiscards)', closest: 'rummy', whyNot: 'glue' },
    knockMelds: { rule: 'glue', kind: 'game logic', does: 'melds the knocker may lay (rummy.legalMelds)', closest: 'rummy', whyNot: 'glue' },
    layoffOptions: { rule: 'glue', kind: 'game logic', does: 'cards the other player may lay off (rummy.layoffs)', closest: 'rummy', whyNot: 'glue' },
    ownMelds: { rule: 'glue', kind: 'game logic', does: 'melds the other player may lay (rummy.legalMelds)', closest: 'rummy', whyNot: 'glue' },
    deadwood: { rule: 'glue', kind: 'game logic', does: 'card points left in a hand (rummy.total)', closest: 'rummy', whyNot: 'glue' },
    bestDeadwood: { rule: 'glue', kind: 'game logic', does: 'best deadwood now, for the greedy bot (rummy.minDeadwood)', closest: 'rummy', whyNot: 'glue' },
    slot: { rule: 'glue', kind: 'game logic', does: 'a card\'s slot, so the previous upcard can be kept in a var without leaking (pitfall 9)', closest: 'none', whyNot: 'glue' },
    append: { rule: 'glue', kind: 'game logic', does: 'appends an item to a list var', closest: 'flow', whyNot: 'no block appends to a list var (tricks.appendHook does the same)' },
    knockerPoints: { rule: 'R10', kind: 'game logic', does: 'points to the knocker: difference, gin bonus, undercut', closest: 'rummy', whyNot: 'scoring formula of this game' },
    firstOptions: { rule: 'R3', kind: 'game logic', does: 'first upcard: take or pass, or the stock once both passed', closest: 'none', whyNot: 'an option list that depends on a counter is a rule of this game' },
  },
});

export { KNOCK, GIN_BONUS, UNDERCUT_BONUS };
