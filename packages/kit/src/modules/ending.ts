// End of the game and tie-breaks. Rulebooks call this "game end", "end of the
// game", "end game trigger", "final round", "last round", "the game is over
// when", "after the Nth round / age / era / year / season / generation",
// "tie-breaker", "in case of a tie", "ties are broken by", "shared victory".
//
// One shared capability underneath: a game end that is *set off* (triggered)
// at one moment and *happens* later, at the end of this turn, after the other
// players have had one more turn, at the end of this round, or after more
// rounds. Whatever sets it off (a score reaching a number, a deck, bag, stack,
// supply or pile running out, a board filling up, a fixed round count, one
// player left) is just a condition, so it works the same for cards, tiles,
// dice, cubes, tokens or pieces.
//
// The pack declares `vars: [...ending.vars()]` and puts the checks where its
// turns and rounds end, or lets `ending.rounds` build the round loop. Then it
// scores and names the winners with `ending.end(...)` (cascading tie-breaks).

import type { Order, Stmt, VarDef } from '@ludidux/core';
import {
  $, nil, add, and, any, best, brk, cards, cond, count, counter, eachSeat, emit, endGame, eq, filter, first, ge, isEmpty, le, let_, list, loop, mod,
  nth, range, seatCount, seats, seq, setVar, sub, v, when, gt, not, clockwise,
  type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../builders.js';

const n = (x: Val<Num>): E<Num> => (typeof x === 'number' ? ({ k: 'lit', v: x } as E<Num>) : x);

/** The vars the ending helper keeps (all public: everyone knows when the end is coming). */
export const VARS = { set: 'endSet', by: 'endBy', turns: 'endTurnsLeft', rounds: 'endRoundsLeft', round: 'endRound' } as const;

/** Declare these in the pack: vars: [...ending.vars(), ...yours]. */
export function vars(): VarDef[] {
  return [
    { name: VARS.set, initial: 0 },
    { name: VARS.by, initial: null },
    { name: VARS.turns, initial: -1 },
    { name: VARS.rounds, initial: -1 },
    { name: VARS.round, initial: 0 },
  ];
}

/**
 * When the game actually ends once something sets it off:
 * - 'end of turn': the player who set it off finishes their turn, then the game ends.
 * - 'end of round' (finish the round): play on until the round is over, so everyone has had as many turns.
 * - 'others one more turn': every other player has one last turn (a final turn each, not the one who set it off).
 * - 'everyone one more turn': every player, the one who set it off too, has one more turn.
 * - { rounds: k }: finish this round, then play k more full rounds (k = 1: "one more round").
 * - { turns: k }: k more turns after this one, whoever plays them.
 */
export type Then = 'end of turn' | 'end of round' | 'others one more turn' | 'everyone one more turn' | { rounds: number } | { turns: number };

/** The game end has been set off (the final round or final turns are under way). */
export const triggered = (): E<boolean> => eq(v<number>(VARS.set), 1);
/** The seat that set the game end off, or null. */
export const triggeredBy = (): E<Maybe<Seat>> => v<Maybe<Seat>>(VARS.by);
/** The round under way, counting from 1 (only kept by ending.rounds, or by newRound()). */
export const round = (): E<Num> => v<number>(VARS.round);

/**
 * Set off the end of the game (first time only; later triggers change nothing).
 * Announces it to everyone (event 'endTriggered', with who set it off), so the
 * table can say "final round" / "last turn".
 */
export function trigger(then: Then = 'end of round', by?: E<Seat>): Stmt {
  const turnsLeft: E<Num> | null =
    then === 'end of turn' ? n(1)
    : then === 'others one more turn' ? seatCount('notOut')
    : then === 'everyone one more turn' ? add(seatCount('notOut'), 1)
    : typeof then === 'object' && 'turns' in then ? n(then.turns + 1)
    : null;
  const roundsLeft = then === 'end of round' ? 0 : typeof then === 'object' && 'rounds' in then ? then.rounds : -1;
  return when(not(triggered()), seq(
    setVar(VARS.set, null, 1),
    setVar(VARS.by, null, (by ?? nil) as E<unknown>),
    setVar(VARS.turns, null, turnsLeft ?? -1),
    setVar(VARS.rounds, null, roundsLeft),
    emit('endTriggered', { by: (by ?? { k: 'lit', v: null }) as never, then: { k: 'lit', v: typeof then === 'string' ? then : JSON.stringify(then) } }),
  ));
}

/** Set off the end of the game when a condition holds (check it where the rulebook says: after a turn, at the end of a round). */
export const triggerWhen = (c: E<boolean>, then: Then = 'end of round', by?: E<Seat>): Stmt => when(c, trigger(then, by));

/**
 * Put at the end of every turn (inside the turn loop). Counts down the final
 * turns and leaves the game loop when they are used up. `label` is the game
 * loop's label.
 */
export function afterTurn(label = 'game'): Stmt {
  return when(and(triggered(), ge(v<number>(VARS.turns), 0)), seq(
    setVar(VARS.turns, null, sub(v<number>(VARS.turns), 1)),
    when(le(v<number>(VARS.turns), 0), brk(label)),
  ));
}

/**
 * Put at the end of every round. Leaves the game loop when the game end was
 * set off and the rounds still to play are used up, or after a fixed number
 * of rounds (`rounds`, e.g. "the game lasts 5 rounds / ages / years").
 */
export function afterRound(label = 'game', opts: { rounds?: Val<Num> } = {}): Stmt {
  const fixed = opts.rounds !== undefined ? [when(ge(round(), n(opts.rounds)), brk(label))] : [];
  return seq(
    ...fixed,
    when(and(triggered(), ge(v<number>(VARS.rounds), 0)), seq(
      when(le(v<number>(VARS.rounds), 0), brk(label)),
      setVar(VARS.rounds, null, sub(v<number>(VARS.rounds), 1)),
      when(le(v<number>(VARS.rounds), 0), emit('lastRound', { round: add(round(), 1) })),
    )),
  );
}

/** Start a round: counts it, and announces the last of a fixed number of rounds (event 'lastRound'). */
export function newRound(opts: { rounds?: Val<Num> } = {}): Stmt {
  return seq(
    setVar(VARS.round, null, add(round(), 1)),
    ...(opts.rounds !== undefined ? [when(eq(round(), n(opts.rounds)), emit('lastRound', { round: round() }))] : []),
  );
}

/**
 * The whole round loop with the game end built in: every round each seat
 * takes a turn in `order` (default clockwise), then the end checks run.
 * After it, score and name the winners (ending.end). `rounds` fixes the
 * number of rounds; `maxRounds` is only a safety stop.
 */
export function rounds(opts: {
  turn: (seat: E<Seat>) => Stmt;
  order?: Order;
  rounds?: Val<Num>;
  beforeRound?: Stmt;
  afterRound?: Stmt;
  label?: string;
  skip?: ('out' | 'passed')[];
}): Stmt {
  const label = opts.label ?? 'game';
  return loop(seq(
    newRound({ rounds: opts.rounds }),
    ...(opts.beforeRound ? [opts.beforeRound] : []),
    eachSeat(opts.order ?? clockwise(), (s) => seq(opts.turn(s), afterTurn(label)), opts.skip ? { skip: opts.skip as never } : {}),
    ...(opts.afterRound ? [opts.afterRound] : []),
    afterRound(label, { rounds: opts.rounds }),
  ), { label });
}

// ---------------------------------------------------------------- what sets it off

/** Some seat's counter has reached a number ("the first player to reach 20 points", "when anyone has 66 penalty points"). */
export const reached = (counterName: string, target: Val<Num>): E<boolean> => any(seats(), (s) => ge(counter(counterName, s), n(target)));
/** The seats whose counter has reached a number. */
export const reachedBy = (counterName: string, target: Val<Num>): E<List<Seat>> => filter(seats(), (s) => ge(counter(counterName, s), n(target)));
/** A deck, stack, bag, pile, supply or row is empty (cards, tiles, cubes, dice, anything). */
export const emptied = (z: E<Zone>): E<boolean> => isEmpty(cards(z));
/** A zone holds no more than `k` (a supply running low; the bag down to its last tiles). */
export const atMost = (z: E<Zone>, k: Val<Num>): E<boolean> => le(count(cards(z)), n(k));
/** At least `k` of these zones are empty ("when three supply piles are empty"). */
export const emptyCount = (zones: E<Zone>[], k: Val<Num>): E<boolean> => ge(count(filter(list(...zones), (z) => isEmpty(cards(z as E<Zone>)))), n(k));
/** Only `k` (default 1) seats are still in ("last player standing"). */
export const standing = (k: Val<Num> = 1): E<boolean> => le(seatCount('notOut'), n(k));

// ---------------------------------------------------------------- winners and tie-breaks

/**
 * One way of comparing seats: a number per seat, highest best unless
 * `lowest` ("fewest", "least", "lowest score wins").
 */
export type Key = ((seat: E<Seat>) => E<Num>) | { key: (seat: E<Seat>) => E<Num>; lowest?: boolean };

const keyOf = (k: Key) => (typeof k === 'function' ? { key: k, lowest: false } : { key: k.key, lowest: !!k.lowest });

/**
 * A seat's place in turn order counting from `from` (default the first seat):
 * 0 for `from`, 1 for the next clockwise... As a tie-break: { key: turnOrder, lowest: true }
 * = earlier in turn order wins; highest = later in turn order wins ("the player
 * furthest from the start player").
 */
export function turnOrder(seat: E<Seat>, from?: E<Seat>): E<Num> {
  const idx = (s: E<Seat>) => first(filter(range(0, sub(seatCount(), 1)), (i) => eq(nth(seats(), i as E<Num>), s))) as E<Num>;
  return from ? (mod(add(sub(idx(seat), idx(from)), seatCount()), seatCount()) as E<Num>) : idx(seat);
}

/**
 * The winners, as an expression: seats with the best first key; among those,
 * the best second key; and so on ("most points; ties broken by most money,
 * then fewest turns"). Seats still tied after the last key share the win,
 * unless `stillTied: 'nobody'`. Use `ending.end` in flows (it is shorter for
 * many tie-breaks); this is for a winners list inside another expression.
 */
export function winners(keys: Key[], opts: { from?: E<List<Seat>>; stillTied?: 'share' | 'nobody' } = {}): E<List<Seat>> {
  let l: E<List<Seat>> = opts.from ?? seats('notOut');
  for (const k of keys) {
    const { key, lowest } = keyOf(k);
    l = best(l, key, { lowest });
  }
  return opts.stillTied === 'nobody' ? (cond(gt(count(l), 1), list(), l) as E<List<Seat>>) : l;
}

/**
 * End the game now: optional final scoring first, then the winners by
 * cascading tie-breaks (each key narrows the tied seats; ties after the last
 * key share the win unless stillTied: 'nobody'). Keys are worked out once
 * each, after the scoring, never during it.
 */
export function end(keys: Key[], opts: { score?: Stmt; from?: E<List<Seat>>; stillTied?: 'share' | 'nobody'; bind?: string } = {}): Stmt {
  const bind = opts.bind ?? 'tied';
  const steps: Stmt[] = [let_(bind, opts.from ?? seats('notOut'))];
  for (const k of keys) {
    const { key, lowest } = keyOf(k);
    steps.push(let_(bind, best($<List<Seat>>(bind), key, { lowest })));
  }
  const final = opts.stillTied === 'nobody' ? cond(gt(count($<List<Seat>>(bind)), 1), list(), $<List<Seat>>(bind)) : $<List<Seat>>(bind);
  return seq(...(opts.score ? [opts.score] : []), ...steps, endGame(final as E<List<Seat>>));
}
