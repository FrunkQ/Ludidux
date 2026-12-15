// Rule pack ldx.eight-ranks: a 16-card hidden-hand elimination game for 2 to 4
// seats, ranks 1 to 8. Encodes the rules of Love Letter (classic 16-card
// edition, compatibility note only). Raw rules only: no names, card text or art.
// Rule refs point to rulebook sections, never quoted text.

import {
  $, R, add, adjust, and, any, best, brk, cards, chooseComponent, chooseNumber, chooseSeat, clockwise, cond, counter,
  definePack, eachSeat, emit, endGame, eq, filter, first, forEach, gather, ge, gt, has, isEmpty, isNull, let_, lit,
  loop, lt, map, move, moveAll, mul, ne, not, or, peek, prompt, prop, repeat, runEffect, seatCount, seats, seq,
  setStatus, setVar, shuffle, status, sum, top, v, when, zone,
  type Comp, type E, type List, type Seat, type Stmt,
} from '@ludidux/kit';

// ---------------------------------------------------------------- helpers (Kit macros: expand to blocks)

const me = $<Seat>('player'); // the seat whose turn it is (bound by the turn loop below)
const hand = (s: E<Seat>) => zone('hand', s);
const handValue = (s: E<Seat>) => prop(top(hand(s)), 'rank');
const discardSum = (s: E<Seat>) => sum(cards(zone('discard', s)), (c) => prop(c, 'rank'));
/** Other seats still in the round that are not protected. */
const targets = (opts: { includeSelf?: boolean } = {}) =>
  filter(seats('active'), (s) =>
    opts.includeSelf ? or(eq(s, me), eq(v<number>('protected', s), 0)) : and(ne(s, me), eq(v<number>('protected', s), 0)),
  );

const eliminate = (s: E<Seat>): Stmt =>
  R('R9', seq(moveAll(hand(s), zone('discard', s)), setStatus(s, 'out'), emit('eliminated', { seat: s })));

/** Choose a target seat; if none is legal, the card is played with no effect. */
const chooseTarget = (bind: string, opts: { includeSelf?: boolean } = {}): Stmt =>
  R('R8', prompt(me, chooseSeat(targets(opts)), bind, { ifNone: 'skip', label: 'target' }));

const target = $<Seat>('target');
const ifTarget = (body: Stmt): Stmt => when(not(isNull(target)), body);

// ---------------------------------------------------------------- card effects (tier 2, one per rank)

const effects: Record<number, Stmt> = {
  // Rank 1: name a rank other than 1; if the target holds it, they are out.
  1: seq(
    chooseTarget('target'),
    ifTarget(
      seq(
        prompt(me, chooseNumber(2, 8), 'guess', { label: 'guess' }),
        when(eq(handValue(target), $<number>('guess')), eliminate(target)),
      ),
    ),
  ),
  // Rank 2: look at the target's hand.
  2: seq(chooseTarget('target'), ifTarget(peek(cards(hand(target)), me))),
  // Rank 3: compare hands privately; the lower rank is out.
  3: seq(
    chooseTarget('target'),
    ifTarget(
      seq(
        peek(cards(hand(target)), me),
        peek(cards(hand(me)), target),
        when(lt(handValue(me), handValue(target)), eliminate(me)),
        when(gt(handValue(me), handValue(target)), eliminate(target)),
      ),
    ),
  ),
  // Rank 4: protected until your next turn.
  4: setVar('protected', me, 1),
  // Rank 5: a seat (you included) discards its hand and draws a new card;
  // discarding rank 8 puts them out; if the deck is empty they take the set-aside card.
  5: seq(
    chooseTarget('target', { includeSelf: true }),
    ifTarget(
      seq(
        let_('discarded', top(hand(target))),
        move($<Comp>('discarded'), zone('discard', target)),
        when(
          eq(prop($<Comp>('discarded'), 'rank'), 8),
          eliminate(target),
          when(isEmpty(cards(zone('deck'))), move(top(zone('aside')), hand(target)), move(top(zone('deck')), hand(target))),
        ),
      ),
    ),
  ),
  // Rank 6: trade hands with another seat.
  6: seq(
    chooseTarget('target'),
    ifTarget(
      seq(
        let_('mine', top(hand(me))),
        let_('theirs', top(hand(target))),
        move($<Comp>('mine'), hand(target)),
        move($<Comp>('theirs'), hand(me)),
      ),
    ),
  ),
  // Rank 7: no effect when played (its constraint is in the play rule).
  7: seq(),
  // Rank 8: if you discard it, you are out.
  8: eliminate(me),
};

const COUNTS: Record<number, number> = { 1: 5, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1, 7: 1, 8: 1 };

/** Legal cards to play: rank 7 is forced if held with rank 5 or 6. */
const playable = (): E<List<Comp>> => {
  const h = cards(hand(me));
  const ranks = map(h, (c) => prop(c, 'rank'));
  const forced = and(has(ranks, 7), or(has(ranks, 5), has(ranks, 6)));
  return cond(forced, filter(h, (c) => eq(prop(c, 'rank'), 7)), h);
};

// ---------------------------------------------------------------- flow

const roundOver = or(lt(seatCount('active'), 2), isEmpty(cards(zone('deck'))));
const alive = seats('active');
const winnersByHand = best(alive, (s) => handValue(s));
const roundWinners = best(winnersByHand, (s) => discardSum(s));
const target2p = cond(eq(seatCount(), 2), 7, cond(eq(seatCount(), 3), 5, 4));

const flow: Stmt = seq(
  setVar('start', null, lit('s1')),
  loop(
    seq(
      // Setup for a round
      R('R1', gather(['deck', 'aside', 'open', 'hand', 'discard'], zone('deck'))),
      R('R1', shuffle(zone('deck'))),
      forEach(seats(), (s) => seq(setStatus(s, 'active'), setVar('protected', s, 0))),
      R('R2', move(top(zone('deck')), zone('aside'))),
      R('R2', when(eq(seatCount(), 2), repeat(3, move(top(zone('deck')), zone('open'))))),
      R('R3', forEach(seats(), (s) => move(top(zone('deck')), hand(s)))),
      // Turns until the round ends
      loop(
        eachSeat(clockwise(v('start')), (s) =>
          seq(
            let_('player', s),
            R('R4', setVar('protected', me, 0)),
            R('R4', move(top(zone('deck')), hand(me))),
            R('R5', prompt(me, chooseComponent(playable()), 'card', { label: 'play' })),
            R('R5', move($<Comp>('card'), zone('discard', me))),
            emit('played', { seat: me, card: $<Comp>('card') }),
            R('R6', runEffect($<Comp>('card'))),
            R('R7', when(roundOver, brk('round'))),
          ),
        ),
        { label: 'round' },
      ),
      // Round end: highest hand wins; tie broken by highest total in discard; still tied, all tied win
      let_('winners', roundWinners),
      R('R10', forEach($<List<Seat>>('winners'), (s) => adjust('tokens', s, 1))),
      R('R10', setVar('start', null, first($<List<Seat>>('winners')))),
      R('R11', when(any(seats(), (s) => ge(counter('tokens', s), target2p)), endGame(filter(seats(), (s) => ge(counter('tokens', s), target2p))))),
    ),
    { label: 'game' },
  ),
);

export default definePack({
  id: 'ldx.eight-ranks',
  version: '0.1.0',
  players: { min: 2, max: 4 },
  rules: [
    { id: 'R1', ref: 'Setup ¶1' },
    { id: 'R2', ref: 'Setup ¶2 (two-player change)' },
    { id: 'R3', ref: 'Setup ¶3' },
    { id: 'R4', ref: 'Turn ¶1' },
    { id: 'R5', ref: 'Turn ¶2' },
    { id: 'R6', ref: 'Card reference (ranks 1 to 8)' },
    { id: 'R7', ref: 'End of a round ¶1' },
    { id: 'R8', ref: 'Card reference: targeting and protection' },
    { id: 'R9', ref: 'Out of the round' },
    { id: 'R10', ref: 'End of a round ¶2 (ties)' },
    { id: 'R11', ref: 'Winning the game (tokens by player count)' },
  ],
  zones: [
    { name: 'deck', shape: 'stack', visibility: 'hidden' },
    { name: 'aside', shape: 'set', visibility: 'hidden' },
    { name: 'open', shape: 'row', visibility: 'public' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
    { name: 'discard', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components: Object.entries(COUNTS).map(([rank, count]) => ({
    slot: `rank-${rank}`,
    type: 'card',
    count,
    props: { rank: Number(rank) },
    zone: 'deck',
    effect: effects[Number(rank)],
  })),
  counters: [{ name: 'tokens', perSeat: true, min: 0, max: 7 }],
  vars: [{ name: 'protected', perSeat: true, initial: 0 }, { name: 'start', initial: 's1' }],
  flow,
  scoreCounter: 'tokens',
  // Greedy-bot estimate for a seat: tokens dominate, then staying in the round, then protection.
  evaluate: add(
    mul(counter('tokens', $<Seat>('seat')), 100),
    cond(eq(status($<Seat>('seat')), 'active'), 10, 0),
    v<number>('protected', $<Seat>('seat')),
  ),
});
