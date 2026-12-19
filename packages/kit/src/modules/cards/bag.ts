// Bags: a deck with no order. Chits, cubes, marbles, tiles or dice pulled
// blind. The same code as decks underneath (a hidden zone, a keyed shuffle
// before each pull), offered in bag words because rulebooks say "draw from
// the bag", not "shuffle and take the top".

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  brk, cards, chooseOption, eq, forEach, isEmpty, list, loop, move, not, prompt, range, seq, shuffle, top, when, $,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../../builders.js';

/** A bag: a hidden set nobody can look into. perSeat for a bag each (bag building). */
export function bagZone(name = 'bag', opts: { perSeat?: boolean } = {}): ZoneDef {
  return { name, shape: 'set', visibility: 'hidden', ...(opts.perSeat ? { perSeat: true } : {}) };
}

/** Pull n at random from a bag, one at a time (each pull is a fresh keyed draw). Stops when the bag is empty. */
export function draw(bag: E<Zone>, to: E<Zone>, k: Val<Num> = 1): Stmt {
  return forEach(range(1, k), () => when(not(isEmpty(cards(bag))), seq(shuffle(bag), move(top(bag), to))));
}

/** Put components back into a bag (order never matters in a bag). */
export const putBack = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, bag: E<Zone>): Stmt => move(comps, bag);

/**
 * Push your luck: the seat keeps pulling one at a time into `to` until it
 * stops, the bag is empty, or `bust` (worked out on what has been pulled) is
 * true, when `onBust` runs. Draw or stop is asked before every pull after the first.
 */
export function pushYourLuck(seat: E<Seat>, bag: E<Zone>, to: E<Zone>, opts: { bust: E<boolean>; onBust?: Stmt; label?: string; bind?: string }): Stmt {
  const label = opts.label ?? 'push-luck';
  const bind = opts.bind ?? 'pull';
  return loop(seq(
    when(isEmpty(cards(bag)), brk(label)),
    draw(bag, to, 1),
    when(opts.bust, seq(...(opts.onBust ? [opts.onBust] : []), brk(label))),
    when(isEmpty(cards(bag)), brk(label)),
    prompt(seat, chooseOption(list('draw', 'stop')), bind, { label }),
    when(eq($<string>(bind), 'stop'), brk(label)),
  ), { label });
}
