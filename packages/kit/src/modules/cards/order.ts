// Deck order: putting an item anywhere in a deck or stack, not only on top or
// at the bottom, and reading or taking items by position. Positions are counted the
// way a rulebook counts them: from the top, 1 = the top card.
//
// Nothing here asks what a component is: a stack of tiles, a pile of player
// boards or a tower of dice works the same as a deck of cards.

import type { Stmt } from '@ludidux/core';
import {
  add, cards, cond, count, filter, forEach, isEmpty, isNull, lt, map, move, moveAll, moveAt, moveBetween, not, nth, peek, prompt, range,
  brk, loop, reveal, seq, shuffle, sub, top, when, bottom, chooseComponent, $, gt,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../../builders.js';

type Comps = E<Comp> | E<Maybe<Comp>> | E<List<Comp>>;
const n = (v: Val<Num>): E<Num> => (typeof v === 'number' ? ({ k: 'lit', v } as E<Num>) : v);
/** Drop the nulls from a list of maybe-components (positions past the end). */
const present = (l: E<List<Maybe<Comp>>>): E<List<Comp>> => filter(l, (c) => not(isNull(c))) as unknown as E<List<Comp>>;

/** The top n components of a zone, top first (fewer when the zone is shorter). */
export function topN(z: E<Zone>, k: Val<Num>): E<List<Comp>> {
  // nth counts from the bottom (0 = bottom), so the i-th from the top is count - i.
  return present(map(range(1, k), (i) => nth(cards(z), sub(count(cards(z)), i as E<Num>))));
}

/** The bottom n components of a zone, bottom first. */
export function bottomN(z: E<Zone>, k: Val<Num>): E<List<Comp>> {
  return present(map(range(0, sub(n(k), 1)), (i) => nth(cards(z), i as E<Num>)));
}

/** The component at a position counted from the top (1 = the top card), or null. */
export function nthFromTop(z: E<Zone>, pos: Val<Num>): E<Maybe<Comp>> {
  return cond(lt(n(pos), 1), null as never, nth(cards(z), sub(count(cards(z)), n(pos)))) as E<Maybe<Comp>>;
}

/** The component at a position counted from the bottom (1 = the bottom card), or null. */
export function nthFromBottom(z: E<Zone>, pos: Val<Num>): E<Maybe<Comp>> {
  return cond(lt(n(pos), 1), null as never, nth(cards(z), sub(n(pos), 1))) as E<Maybe<Comp>>;
}

/** Put components into a deck so the first ends up at this position from the top (1 = on top, 2 = under the top card). */
export function putAt(comps: Comps, deck: E<Zone>, pos: Val<Num>): Stmt {
  return moveAt(comps, deck, sub(n(pos), 1));
}

/** Put components into a deck at a random position: anywhere (default), or between two positions from the top, both included (1 = on top). */
export function putRandom(comps: Comps, deck: E<Zone>, between?: { from: Val<Num>; to: Val<Num> }): Stmt {
  if (!between) return moveBetween(comps, deck, 0, count(cards(deck)));
  return moveBetween(comps, deck, sub(n(between.from), 1), sub(n(between.to), 1));
}

/** Shuffle a component into the top n of a deck: it ends at a random position from 1 to n + 1. */
export function intoTop(comps: Comps, deck: E<Zone>, k: Val<Num>): Stmt {
  return moveBetween(comps, deck, 0, n(k));
}

/** Put a component at a random position in the bottom half of a deck. */
export function intoBottomHalf(comps: Comps, deck: E<Zone>): Stmt {
  return moveBetween(comps, deck, add({ k: 'op', op: 'div', args: [count(cards(deck)), { k: 'lit', v: 2 }] } as E<Num>, 0), count(cards(deck)));
}

/** Take the component at a position (1 = top, or the bottom with fromBottom) into another zone. */
export function takeAt(from: E<Zone>, to: E<Zone>, pos: Val<Num>, opts: { fromBottom?: boolean; at?: 'top' | 'bottom' } = {}): Stmt {
  return move(opts.fromBottom ? nthFromBottom(from, pos) : nthFromTop(from, pos), to, opts.at ?? 'top');
}

/** Draw from the bottom of a deck. */
export function drawBottom(from: E<Zone>, to: E<Zone>, k: Val<Num> = 1): Stmt {
  return forEach(range(1, k), () => move(bottom(from), to));
}

/** Move the top n components to another zone keeping their order (a run of cards moved as one). */
export function moveTop(from: E<Zone>, to: E<Zone>, k: Val<Num>, opts: { at?: 'top' | 'bottom' } = {}): Stmt {
  // Bottom of the run first, so it ends up in the same order on top of the other zone.
  const lo = cond(lt(count(cards(from)), n(k)), 0, sub(count(cards(from)), n(k)));
  const run = present(map(range(lo, sub(count(cards(from)), 1)), (i) => nth(cards(from), i as E<Num>)));
  return opts.at === 'bottom' ? move(topN(from, k), to, 'bottom') : move(run, to);
}

/**
 * Turn a pile over onto another (the discard pile becomes the new deck, not
 * shuffled): its top card ends at the bottom. keepTop leaves that many cards
 * where they were (the discard pile's top card stays).
 */
export function turnOver(from: E<Zone>, to: E<Zone>, opts: { keepTop?: Val<Num> } = {}): Stmt {
  const keep = n(opts.keepTop ?? 0);
  const rest = present(map(range(keep, sub(count(cards(from)), 1)), (i) => nth(cards(from), sub(sub(count(cards(from)), 1), i as E<Num>))));
  return move(rest, to);
}

/** Shuffle a pile and put it on top of a deck (the discards come back on top, the deck below stays as it was). */
export function shuffleOnTop(pile: E<Zone>, deck: E<Zone>): Stmt {
  return seq(shuffle(pile), moveAll(pile, deck));
}

/** What to do when a deck runs out while drawing. */
export type WhenEmpty =
  /** Refill it from another pile: shuffled (default), or turned over unshuffled; keepTop leaves that pile's top cards. */
  | { refill: E<Zone>; shuffle?: boolean; keepTop?: Val<Num> }
  /** Stop drawing (the rest of the draw is lost). */
  | 'stop'
  /** Run these blocks (endGame, a scoring step). Drawing goes on if they refilled the deck. */
  | { run: Stmt };

/** What to do when a deck is empty, as blocks (used by draw; also on its own before a draw step). */
export function refillIfEmpty(deck: E<Zone>, whenEmpty: WhenEmpty): Stmt {
  if (whenEmpty === 'stop') return seq();
  if ('run' in whenEmpty) return when(isEmpty(cards(deck)), whenEmpty.run);
  const { refill } = whenEmpty;
  const refillStep = whenEmpty.shuffle === false
    ? turnOver(refill, deck, { keepTop: whenEmpty.keepTop ?? 0 })
    : seq(turnOver(refill, deck, { keepTop: whenEmpty.keepTop ?? 0 }), shuffle(deck));
  return when(isEmpty(cards(deck)), refillStep);
}

/** Draw n from a deck, one at a time, saying what happens when it runs out (reshuffle the discards, turn them over, stop, end the game). */
export function draw(from: E<Zone>, to: E<Zone>, k: Val<Num>, whenEmpty: WhenEmpty = 'stop'): Stmt {
  return forEach(range(1, k), () => seq(refillIfEmpty(from, whenEmpty), when(not(isEmpty(cards(from))), move(top(from), to))));
}

/**
 * Look at the top n of a deck and put them back in any order (the player
 * chooses which goes deepest first), some at the bottom if the rules allow.
 * Only the seat looking sees the cards.
 */
export function lookAndArrange(seat: E<Seat>, deck: E<Zone>, k: Val<Num>, opts: { mayBottom?: boolean; label?: string; bind?: string } = {}): Stmt {
  const label = opts.label ?? 'arrange';
  const bind = opts.bind ?? 'arranged';
  const steps: Stmt[] = [];
  const k0 = cond(lt(count(cards(deck)), n(k)), count(cards(deck)), n(k)) as E<Num>;
  steps.push({ k: 'let', name: `${bind}N`, value: k0 } as Stmt);
  const left = $<Num>(`${bind}N`);
  steps.push(peek(topN(deck, left), seat));
  if (opts.mayBottom) {
    // Pick which of them go to the bottom (any number), then arrange the rest.
    steps.push(prompt(seat, chooseComponent(topN(deck, left), { min: 0, max: 99 }), `${bind}B`, { label: `${label}-bottom` }));
    steps.push(forEach($<List<Comp>>(`${bind}B`), (c) => move(c, deck, 'bottom')));
    steps.push({ k: 'let', name: `${bind}N`, value: sub(left, count($<List<Comp>>(`${bind}B`))) } as Stmt);
  }
  // Choose the card that goes deepest of those still unplaced; it moves just below the others.
  steps.push(forEach(range(0, sub(left, 2)), (j) => {
    const unplaced = sub(left, j as E<Num>);
    return seq(
      peek(topN(deck, unplaced), seat),
      prompt(seat, chooseComponent(topN(deck, unplaced)), bind, { label }),
      moveAt($<Comp>(bind), deck, sub(unplaced, 1)),
    );
  }));
  steps.push(peek(topN(deck, n(k)), seat));
  return seq(...steps);
}

/**
 * Search a deck for a component that matches, take it, then shuffle the deck
 * (the searching seat sees the whole deck while it looks). Skipped when nothing
 * matches.
 */
export function search(seat: E<Seat>, deck: E<Zone>, where: (c: E<Comp>) => E<boolean>, to: E<Zone>, opts: { shuffle?: boolean; label?: string; bind?: string } = {}): Stmt {
  const bind = opts.bind ?? 'found';
  return seq(
    peek(cards(deck), seat),
    prompt(seat, chooseComponent(filter(cards(deck), where)), bind, { ifNone: 'skip', label: opts.label ?? 'search' }),
    when(not(isNull($<Maybe<Comp>>(bind))), move($<Comp>(bind), to)),
    ...(opts.shuffle === false ? [] : [shuffle(deck)]),
  );
}

/** Reveal cards from the top until one matches: it goes to `to`, the others to `others` (a discard pile). Stops if the deck runs out. */
export function revealUntil(deck: E<Zone>, where: (c: E<Comp>) => E<boolean>, to: E<Zone>, others: E<Zone>, opts: { label?: string } = {}): Stmt {
  const label = opts.label ?? 'reveal-until';
  return loop(seq(
    when(isEmpty(cards(deck)), brk(label)),
    reveal(top(deck)),
    when(where(top(deck) as E<Comp>), seq(move(top(deck), to), brk(label))),
    move(top(deck), others),
  ), { label });
}

/** How many components are in a zone (for checks such as "more than 3 left"). */
export const size = (z: E<Zone>): E<Num> => count(cards(z));
/** True when a zone holds more than n. */
export const moreThan = (z: E<Zone>, k: Val<Num>) => gt(count(cards(z)), n(k));
