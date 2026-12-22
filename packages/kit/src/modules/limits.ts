// Limits that move, with exceptions: how many things a player may have in a
// place, when the number is not fixed or not everything counts the same.
//
// Rulebooks say: "you may have at most as many clients as your influence",
// "your city has 15 spaces", "this card takes up no space", "these two share a
// space", "counts as two", "you may only have one of each", "raises your limit
// by one", "if you ever have more than your limit, discard down to it".
//
//   const L = limits.define({
//     items: (s) => cards(zone('crew', s)),           what is counted
//     most: (s) => add(2, counter('rank', s)),        the limit now: a number, or worked out per seat
//     takes: (c) => cond(eq(prop(c, 'free'), 1), 0, 1),   space one takes (default 1)
//     share: [{ a: (c) => ..., b: (c) => ... }],      one a and one b together take the space of one
//     sameAtMost: { same: (c) => prop(c, 'kind'), most: 1 },   at most so many alike
//   });
//   L.fits(s, c)  L.room(s)  L.used(s)  L.over(s)
//   L.fitting(s, list)          those of a list that would fit: offer only these
//   L.take(s, c, to)            move it there if it fits, otherwise do nothing
//   L.trim(s, { to })           discard down after the limit has dropped
//
// The limit is worked out afresh every time it is asked, so anything that
// raises or lowers it (a track, points on finished projects, an ongoing ability's
// total) belongs in `most` and needs no upkeep. Counted things may be any
// components. For an amount held as a counter use the resources helper's cap.
//
// Design calls (made here, Alex may change them): a component that takes no
// space may always be added, even when the seat is over its limit; when the
// limit drops, nothing is lost until the pack says so with trim.

import type { Stmt } from '@ludidux/core';
import {
  $, add, and, brk, chooseComponent, cond, count, eq, filter, flat, gt, isEmpty, le, list, lit, loop, lt, move, mul, prompt, seq, sub, sum, when,
  type Comp, type E, type List, type Num, type Seat, type Val, type Zone,
} from '../builders.js';

const num = (x: Val<Num>): E<Num> => (typeof x === 'number' ? (lit(x) as E<Num>) : x);
const smaller = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(lt(a, b), a, b);
const larger = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(gt(a, b), a, b);

export interface LimitConfig {
  /** What counts towards the limit: a per-seat zone's components, or several zones joined with flat(list(...)). */
  items: (seat: E<Seat>) => E<List<Comp>>;
  /** The limit: a number, or worked out per seat each time it is asked. */
  most: Val<Num> | ((seat: E<Seat>) => E<Num>);
  /** How much of the limit one component takes. Default 1; 0 for one that takes no space. */
  takes?: (c: E<Comp>, seat: E<Seat>) => E<Num>;
  /**
   * Pairs that share: each a matched with one b saves `saves` (default 1). A component must not be in two
   * pairings, nor be both a and b of one.
   */
  share?: { a: (c: E<Comp>) => E<boolean>; b: (c: E<Comp>) => E<boolean>; saves?: number }[];
  /** Also: at most `most` components with the same value ("only one of each"). most may read the card (some may repeat). */
  sameAtMost?: { same: (c: E<Comp>) => E<Num>; most: Val<Num> | ((c: E<Comp>) => E<Num>) };
}

export function define(cfg: LimitConfig) {
  const most = (s: E<Seat>): E<Num> => (typeof cfg.most === 'function' ? cfg.most(s) : num(cfg.most));
  const usedBy = (l: E<List<Comp>>, s: E<Seat>): E<Num> => {
    const all = cfg.takes ? sum(l, (c) => cfg.takes!(c, s)) : count(l);
    const saved = (cfg.share ?? []).map((p) => mul(smaller(count(filter(l, p.a)), count(filter(l, p.b))), p.saves ?? 1));
    return saved.length ? sub(all, add(0, ...saved)) : all;
  };
  /** How much of the limit is taken up now. */
  const used = (s: E<Seat>): E<Num> => usedBy(cfg.items(s), s);
  /** Would this component (not yet counted) fit? */
  const fits = (s: E<Seat>, c: E<Comp>): E<boolean> => {
    // Compared with what is used now too, so a component that adds nothing always fits.
    const space = le(usedBy(flat(list<List<Comp>>(cfg.items(s), list(c))), s), larger(most(s), used(s)));
    if (!cfg.sameAtMost) return space;
    const { same, most: alike } = cfg.sameAtMost;
    return and(space, lt(count(filter(cfg.items(s), (x) => eq(same(x), same(c)))), typeof alike === 'function' ? alike(c) : alike));
  };
  /** How far over the limit the seat is (0 when within it). */
  const over = (s: E<Seat>): E<Num> => larger(sub(used(s), most(s)), lit(0) as E<Num>);

  return {
    most,
    used,
    /** Space left, never below 0. */
    room: (s: E<Seat>): E<Num> => larger(sub(most(s), used(s)), lit(0) as E<Num>),
    fits,
    over,
    /** The components of a list that would each fit now (one at a time: ask again after adding one). */
    fitting: (s: E<Seat>, from: E<List<Comp>>): E<List<Comp>> => filter(from, (c) => fits(s, c)),
    /** Move a component there if it fits; otherwise leave it where it is. */
    take: (s: E<Seat>, c: E<Comp>, to: E<Zone>): Stmt => when(fits(s, c), move(c, to)),
    /** While the seat is over its limit it chooses one that takes space and it goes to `to`. */
    trim(s: E<Seat>, opts: { to: E<Zone>; label?: string }): Stmt {
      const label = opts.label ?? 'over the limit: give up one';
      // Ones that take no space are never asked for. One of a sharing pair may be given up although the other then fills the space.
      const useful = cfg.takes ? filter(cfg.items(s), (c) => gt(cfg.takes!(c, s), 0)) : cfg.items(s);
      return loop(seq(
        when(isEmpty(useful), brk('limit.trim')),
        prompt(s, chooseComponent(useful), 'limitTrim', { label }),
        move($<Comp>('limitTrim'), opts.to),
      ), { label: 'limit.trim', while: gt(over(s), 0), max: 200 });
    },
  };
}
