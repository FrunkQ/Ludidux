// Scoring patterns. Rulebooks call these "area majority", "most / second
// most", "first and second place", "ties are split / shared / rounded down",
// "set collection", "sets of different kinds / colours / symbols", "the more
// you have the more they score (1/3/6/10)", "per card / tile / token / coin
// held at the end", "1 point for every 3 coins", "end-game bonus", "final
// scoring", "pairs", "groups".
//
// Every helper here works out a number of points as an expression from what
// it is handed: the items (cards, tiles, dice, cubes, tokens, pieces) and how
// to read them (a prop, a type, a count of marks), or a number per seat (a
// counter, a count of pieces in an area). Nothing asks what a component is.
// `award` and `awardAll` add the points (a transfer from 'nowhere'); they work out every seat's points
// first and only then add them, so scoring a majority of a counter never
// changes the answer for the next seat.

import type { Json } from '@ludidux/graph';
import type { HookApi, Stmt } from '@ludidux/core';
import {
  $, add, cond, count, distinct, div, eq, filter, forEach, ge, gt, let_, lit, lt, map, max, min, mul, nth, prop, range, seats, seq,
  sub, sum, when, isNull, list, neg, scriptValue, transfer,
  type Comp, type E, type List, type Num, type Seat, type Val, type Zone,
} from '../builders.js';
import { helperHooks } from '../scripts.js';

const n = (x: Val<Num>): E<Num> => (typeof x === 'number' ? ({ k: 'lit', v: x } as E<Num>) : x);
const z0 = (x: E<Num> | E<Num | null>): E<Num> => cond(isNull(x), 0, x as E<Num>) as E<Num>;

/** How tied seats share a place's prize. */
export type Ties =
  /** Add up the prizes of the places the tied seats fill, divide by how many tied, round down ("split, rounded down"). */
  | 'split'
  /** Each tied seat gets the full prize of the place ("all tied players score first place"). */
  | 'all'
  /** Tied seats get nothing ("ties score nothing", "no majority"). */
  | 'none'
  /** Each tied seat gets the prize of the lowest place they fill ("tied players drop to the next place"). */
  | 'drop';

/**
 * Majorities (most, second most...). `prizes` are the points for first,
 * second, third place... `amountOf` is how much each seat has (pieces in an
 * area, cards of a colour, dice of a value, a counter). Seats with less than
 * `atLeast` (default 1) take no place. `fewest: true` ranks the smallest
 * amount first ("fewest cards loses 6": prizes [-6]).
 */
export function majority(
  seat: E<Seat>,
  amountOf: (s: E<Seat>) => E<Num>,
  prizes: number[],
  opts: { ties?: Ties; atLeast?: number; fewest?: boolean; among?: E<List<Seat>> } = {},
): E<Num> {
  const among = opts.among ?? seats();
  const atLeast = opts.atLeast ?? 1;
  const mine = amountOf(seat);
  const better = (a: E<Num>, b: E<Num>) => (opts.fewest ? lt(a, b) : gt(a, b));
  const placed = (s: E<Seat>) => ge(amountOf(s), atLeast);
  const above = count(filter(among, (s) => seqAnd(placed(s as E<Seat>), better(amountOf(s as E<Seat>), mine))));
  const tied = count(filter(among, (s) => seqAnd(placed(s as E<Seat>), eq(amountOf(s as E<Seat>), mine))));
  const table = lit(prizes) as E<List<Num>>;
  const prizeAt = (i: E<Num>) => z0(nth(table, i) as E<Num | null>);
  const ties = opts.ties ?? 'split';
  const points =
    ties === 'all' ? prizeAt(above)
    : ties === 'drop' ? prizeAt(sub(add(above, tied), 1))
    : ties === 'none' ? cond(gt(tied, 1), 0, prizeAt(above))
    : div(sum(range(above, sub(add(above, tied), 1)), (i) => prizeAt(i as E<Num>)), tied);
  return cond(ge(mine, atLeast), points, 0) as E<Num>;
}
const seqAnd = (a: E<boolean>, b: E<boolean>): E<boolean> => ({ k: 'op', op: 'and', args: [a, b] }) as E<boolean>;

/**
 * Points from a scoring table by how many you have: table [0, 1, 3, 6, 10, 15]
 * gives 0 for none, 1 for one, 3 for two... More than the table covers scores
 * its last entry, plus `beyond` for each extra one (default 0).
 */
export function table(howMany: Val<Num>, points: number[], opts: { beyond?: number } = {}): E<Num> {
  const last = points.length - 1;
  const k = n(howMany);
  const capped = z0(nth(lit(points) as E<List<Num>>, cond(gt(k, last), last, k) as E<Num>) as E<Num | null>);
  return opts.beyond ? (add(capped, cond(gt(k, last), mul(sub(k, last), opts.beyond), 0)) as E<Num>) : capped;
}

/** 1, 3, 6, 10, 15...: the triangle numbers (n(n+1)/2), with no table needed. */
export const triangle = (howMany: Val<Num>): E<Num> => div(mul(n(howMany), add(n(howMany), 1)), 2);

/** Points per so many of something: 1 point for every 3 coins = per(coins, 3, 1). Rounds down. */
export const per = (amount: Val<Num>, every: number, points: Val<Num> = 1): E<Num> => mul(div(n(amount), every), n(points));

/** How many of the items have each kind (by a prop: colour, suit, symbol, terrain). */
const countKind = (items: E<List<Comp>>, kindOf: (c: E<Comp>) => E<Num>, k: E<Num>) => count(filter(items, (c) => eq(kindOf(c as E<Comp>), k)));

/**
 * Sets of different kinds, one of each kind in a set ("a set of one of each
 * colour", "sets of different symbols"): the items are split into as many
 * sets as possible, biggest sets first, and each set scores `points` by its
 * size (table: [0, 1, 3, 6, 10, 15] for 1, 2, 3... different kinds).
 * Give `kinds` when only some values count, or when a set must hold every kind.
 */
export function differentSets(items: E<List<Comp>>, kindOf: (c: E<Comp>) => E<Num>, points: number[], opts: { kinds?: number[] } = {}): E<Num> {
  const kinds = opts.kinds ? (lit(opts.kinds) as E<List<Num>>) : (distinct(map(items, kindOf)) as E<List<Num>>);
  const deepest = z0(max(kinds, (k) => countKind(items, kindOf, k as E<Num>)) as E<Num | null>);
  // Set j (from 1) holds one of every kind that has at least j items.
  return sum(range(1, deepest), (j) => table(count(filter(kinds, (k) => ge(countKind(items, kindOf, k as E<Num>), j as E<Num>))), points));
}

/**
 * Complete sets of every listed kind ("a set of three different science
 * symbols scores 7"): how many full sets the items make. Multiply by the
 * points for each set.
 */
export function fullSets(items: E<List<Comp>>, kindOf: (c: E<Comp>) => E<Num>, kinds: number[]): E<Num> {
  return z0(min(lit(kinds) as E<List<Num>>, (k) => countKind(items, kindOf, k as E<Num>)) as E<Num | null>);
}

/**
 * Groups of the same kind, each scored on its own size ("each colour scores
 * 1/3/6/10 by how many you have of it"; pairs score 5: points [0, 0, 5] with
 * every: 2 = per pair). Sums over the kinds.
 */
export function sameKind(items: E<List<Comp>>, kindOf: (c: E<Comp>) => E<Num>, points: number[] | { every: number; points: number }): E<Num> {
  const kinds = distinct(map(items, kindOf)) as E<List<Num>>;
  return sum(kinds, (k) => {
    const c = countKind(items, kindOf, k as E<Num>);
    return Array.isArray(points) ? table(c, points) : per(c, points.every, points.points);
  });
}

export interface GroupsConfig {
  /**
   * A component that fits several groups: does it score in one of them only ('once': the best way of sharing them out
   * is worked out), or in every one it fits ('many')? The rules must say; if they do not, it is a question for a person.
   */
  counts: 'once' | 'many';
  /** How many groups there are, numbered from 1. */
  kinds: number;
  /** Points for each group by how many are in it: one table for all, or a table per group number. The last entry holds for more. */
  each?: number[] | Record<number, number[]>;
  /** Points for sets of different groups, by how many different ones a set has (as differentSets). */
  sets?: number[];
  /** Points for each complete set of these groups (as fullSets). */
  full?: { kinds: number[]; points: number }[];
  /** Hook name, when a pack scores two different things this way (default 'groups'). */
  name?: string;
}

/** Points for so many in each group. */
function groupPoints(cfg: GroupsConfig, n: number[]): number {
  const at = (t: number[] | undefined, k: number) => (t?.length ? t[Math.min(k, t.length - 1)] : 0);
  let total = 0;
  if (cfg.each) n.forEach((k, i) => (total += at(Array.isArray(cfg.each) ? cfg.each : (cfg.each as Record<number, number[]>)[i + 1], k)));
  if (cfg.sets) for (let j = 1; j <= Math.max(0, ...n); j++) total += at(cfg.sets, n.filter((k) => k >= j).length);
  for (const f of cfg.full ?? []) total += f.points * Math.min(...f.kinds.map((k) => n[k - 1] ?? 0));
  return total;
}

/** The points of these items, each [the groups it fits, how many it is worth]. Pure arithmetic on numbers it is handed. */
export function bestGroups(cfg: GroupsConfig, items: [number[], number][]): number {
  const start = Array.from({ length: cfg.kinds }, () => 0);
  const open: [number[], number][] = [];
  for (const [kinds, worth] of items) {
    if (cfg.counts === 'many' || kinds.length < 2) for (const k of kinds) start[k - 1] += worth;
    else open.push([kinds, worth]);
  }
  // Every reachable way of sharing out, as amounts per group; the same amounts reached twice are one.
  let ways = new Map<string, number[]>([[start.join(), start]]);
  for (const [kinds, worth] of open) {
    const next = new Map<string, number[]>();
    for (const w of ways.values())
      for (const k of kinds) {
        const after = w.slice();
        after[k - 1] += worth;
        next.set(after.join(), after);
      }
    if (next.size > 300_000) throw new Error('scoring.groups: too many ways to share these out; fewer groups or fewer components that fit several');
    ways = next;
  }
  return Math.max(...[...ways.values()].map((w) => groupPoints(cfg, w)));
}

/**
 * Final scoring of groups when a component may fit more than one: two colours on one tile, a wild at the end of the
 * game, a die that counts as two suits. `counts` says whether each scores once or in every group it fits; when once,
 * the seat gets the most points any way of sharing them out can give. Only for scoring: during play the player picks
 * (standsFor). hooks: { ...G.hooks }; G.points(items, (c) => W.options(c, s), { worth }).
 */
export function groups(cfg: GroupsConfig) {
  const hook = cfg.name ?? 'groups';
  if (cfg.counts !== 'once' && cfg.counts !== 'many') throw new Error("scoring.groups: say whether a component that fits several groups counts 'once' or 'many' times");
  if (!cfg.each && !cfg.sets && !cfg.full) throw new Error('scoring.groups: give each, sets or full');
  return {
    hooks: helperHooks('scoring', { [`${hook}.best`]: (_api: HookApi, items: Json): Json => bestGroups(cfg, items as [number[], number][]) }),
    /** fits: the group numbers a component fits. worth: how many it counts as (default 1). */
    points: (items: E<List<Comp>>, fits: (c: E<Comp>) => E<List<Num>>, opts: { worth?: (c: E<Comp>) => E<Num> } = {}): E<Num> =>
      scriptValue<Num>(`${hook}.best`, map(items, (c) => list<unknown>(fits(c) as E<unknown>, (opts.worth ? opts.worth(c) : lit(1)) as E<unknown>))),
  };
}

/**
 * End-game bonus for each item held: the points printed on each (a prop:
 * points of every card, tile or token held), or a fixed number per item
 * ("2 points per gem"), only counting items that match `where`.
 */
export function each(items: E<List<Comp>>, points: string | number | ((c: E<Comp>) => E<Num>), where?: (c: E<Comp>) => E<boolean>): E<Num> {
  const l = where ? filter(items, where) : items;
  if (typeof points === 'number') return mul(count(l), points);
  const f = typeof points === 'string' ? (c: E<Comp>) => prop(c, points) : points;
  return sum(l, (c) => f(c as E<Comp>));
}

/**
 * How points are added. Default: a transfer from 'nowhere' (scoring creates
 * points); a negative amount is a transfer back to 'nowhere', never below
 * zero. A pack with its own rule (points from a supply track, scores that may
 * go below zero) passes its own step here, and every scoring helper uses it.
 */
export type Award = (counterName: string, seat: E<Seat>, points: E<Num>) => Stmt;
const plainAward: Award = (c, s, p) =>
  when(gt(p, 0), transfer(p, c, 'nowhere', s), when(lt(p, 0), transfer(neg(p), c, s, 'nowhere', 'partial')));

/** Add points to one seat (skips zero, so the log has no empty entries). */
export const award = (counterName: string, seat: E<Seat>, points: Val<Num>, opts: { award?: Award } = {}): Stmt =>
  (opts.award ?? plainAward)(counterName, seat, n(points));

/**
 * Final scoring for every seat: works out every seat's points first, then
 * adds them. Use it for each scoring category in turn (a majority, sets, a
 * bonus per item), so a later category can read the earlier totals.
 */
export function awardAll(counterName: string, pointsOf: (seat: E<Seat>) => E<Num>, opts: { award?: Award; bind?: string } = {}): Stmt {
  const bind = opts.bind ?? 'scored';
  return seq(
    let_(bind, map(seats(), (s) => pointsOf(s as E<Seat>))),
    forEach(range(0, sub(count(seats()), 1)), (i) =>
      award(counterName, nth(seats(), i as E<Num>) as E<Seat>, z0(nth($<List<Num>>(bind), i as E<Num>) as E<Num | null>), opts)),
  );
}
