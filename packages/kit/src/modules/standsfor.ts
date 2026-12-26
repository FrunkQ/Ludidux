// What a component stands for: a set of kinds, one of which is chosen as it is used.
//
// Rulebooks say: wild, joker, "any colour", "wood or brick", "counts as",
// "is also a", "may be used as if it were", "treat your blue ones as green",
// "can stand in for", "worth two". It is all one thing, for any component:
// card, tile, token, die, piece, a space on a board. An ordinary one stands for
// its own kind, a two-colour one for two, a wild for every kind, and "while this
// is in play, blue counts as green" adds green to what a blue one stands for.
// Whoever uses it chooses one of those kinds, and is only asked when there is a
// real choice.
//
//   const W = standsFor.define({
//     kinds: 4,                                         numbered 1 to 4
//     own: (c) => prop(c, 'kind'),                      its printed kind (none for a pure wild)
//     any: (c) => eq(prop(c, 'wild'), 1),               stands for every kind
//     also: [{ which: (c) => ..., as: [2, 3], when: (s) => ... }],   more kinds, printed or while something is so
//     fixed: (c) => ...,                                once a marker shows what it was named as, only that
//     worth: (c) => prop(c, 'units'),                   how many units one is worth (default 1)
//   });
//   hooks: { ...W.hooks }, vars: [...W.vars()]          only for canPay, short and pay
//   W.options(c, s)            the kinds it stands for, for that player
//   W.is(c, 3, s)              may it be used as kind 3?
//   W.of(s, list, 3)           those of a list that may be
//   W.choose(s, c, (k) => ...) the player says which (asked only when there are several)
//   W.canPay(s, list, { 1: 2, 3: 1 })  and  W.pay(s, list, { 1: 2, 3: 1 }, to)
//
// The list can be anything the player may use: a hand, dice showing a face, a
// neighbour's pieces as well as their own (join lists with flat(list(a, b))).
// Other helpers take W as it is: leadFollow standsFor: W.options; projects
// fits: (part, p, _base, s) => W.is(part, prop(p, 'kind'), s). Resources held as
// numbers have the same idea in resources.define({ standsFor }). In final
// scoring, whether one component counts once or in every group it fits is
// asked by scoring.groups.
//
// Design calls (made here, Alex may change them): the pick is made each time it
// is used and is not remembered (a pick that lasts is shown by a marker the
// rules place, read by `fixed`); one component pays towards one kind only, and
// what it is worth beyond the need is lost.

import type { Json } from '@ludidux/graph';
import type { HookApi, Stmt, VarDef } from '@ludidux/core';
import {
  $, and, chooseComponent, chooseOption, cond, count, distinct, eq, filter, first, flat, forEach, gt, has, isNull, le, let_, list, lit, loop, map, move, ne, not, nth, or, orElse, prompt, range, scriptValue, seq,
  setVar, sub, sum, v, when,
  type Comp, type E, type List, type Num, type Seat, type Val, type Zone,
} from '../builders.js';
import { helperHooks } from '../scripts.js';

const num = (x: Val<Num>): E<Num> => (typeof x === 'number' ? (lit(x) as E<Num>) : x);

export interface StandsForConfig {
  /** Prefix for the hook and var, when a pack has two sets of kinds (default 'standsFor'). */
  name?: string;
  /** How many kinds there are, numbered from 1. */
  kinds: number;
  /** The printed kind (null or 0 for a component that has none of its own). */
  own: (c: E<Comp>) => E<Num>;
  /** Components that stand for every kind (wild, joker). For a wild that cannot be some kinds, list the ones it can be in `also`. */
  any?: (c: E<Comp>) => E<boolean>;
  /** More kinds some components stand for: printed on them, or only in a phase, a place, or while the player using them has something. */
  also?: { which: (c: E<Comp>) => E<boolean>; as: number | number[] | 'any' | ((c: E<Comp>) => E<Num>); when?: (seat: E<Seat>) => E<boolean> }[];
  /** What it has been fixed as, when a marker with it shows that (null or 0 while it is free): then it is only that. */
  fixed?: (c: E<Comp>) => E<Num>;
  /** How many units it is worth when used (default 1). */
  worth?: (c: E<Comp>, seat: E<Seat>) => E<Num>;
}

/** Units needed per kind number. */
export type Needs = Record<number, Val<Num>>;

/** The fewest units left unmet when each item goes to one of the kinds it stands for. Pure arithmetic on numbers it is handed. */
export function fewestMissing(items: [number[], number][], needs: number[]): number {
  const total = (v: number[]) => v.reduce((a, b) => a + b, 0);
  let states = new Map<string, number[]>([[needs.join(), needs]]);
  for (const [kinds, worth] of items) {
    if (worth <= 0) continue;
    const next = new Map(states);
    for (const st of states.values())
      for (const k of kinds) {
        const need = st[k - 1];
        if (!need) continue;
        const after = st.slice();
        after[k - 1] = Math.max(0, need - worth);
        next.set(after.join(), after);
      }
    states = next;
    if (states.has(needs.map(() => 0).join())) return 0;
  }
  return Math.min(...[...states.values()].map(total));
}

export function define(cfg: StandsForConfig) {
  const name = cfg.name ?? 'standsFor';
  const HOOK = `${name}.short`, NEED = `${name}Need`, KIND = `${name}Kind`, PAY = `${name}Pay`, SKIP = `${name}Skip`;
  const everything = range(1, cfg.kinds);
  const active = (a: NonNullable<StandsForConfig['also']>[number], c: E<Comp>, s: E<Seat>) => (a.when ? and(a.which(c), a.when(s)) : a.which(c));
  const real = (k: E<Num>): E<boolean> => cond<boolean>(isNull(k), false, gt(k, 0));

  /** The kinds a component stands for when this seat uses it, its own first. */
  const options = (c: E<Comp>, s: E<Seat>): E<List<Num>> => {
    const also = cfg.also ?? [];
    const some = distinct(filter(flat(list<List<Num>>(
      list(cfg.own(c)),
      ...also.filter((a) => a.as !== 'any').map((a) => cond<List<Num>>(active(a, c, s), typeof a.as === 'function' ? list(a.as(c)) : list(...[a.as as number | number[]].flat()), list<Num>())),
    )), real));
    const all = [...(cfg.any ? [cfg.any(c)] : []), ...also.filter((a) => a.as === 'any').map((a) => active(a, c, s))];
    const free = all.length ? cond<List<Num>>(all.length === 1 ? all[0] : or(...all), everything, some) : some;
    return cfg.fixed ? cond<List<Num>>(real(cfg.fixed(c)), list(cfg.fixed(c)), free) : free;
  };
  const is = (c: E<Comp>, kind: Val<Num>, s: E<Seat>): E<boolean> => has(options(c, s), kind);
  const of = (s: E<Seat>, items: E<List<Comp>>, kind: Val<Num>): E<List<Comp>> => filter(items, (c) => is(c, kind, s));
  const worth = (c: E<Comp>, s: E<Seat>): E<Num> => (cfg.worth ? cond<Num>(isNull(cfg.worth(c, s)), 1, cfg.worth(c, s)) : (lit(1) as E<Num>));

  const listed = (needs: Needs): E<List<Num>> => {
    for (const k of Object.keys(needs)) if (!(Number(k) >= 1 && Number(k) <= cfg.kinds)) throw new Error(`standsFor ${name}: no kind ${k} (kinds are 1 to ${cfg.kinds})`);
    return list(...Array.from({ length: cfg.kinds }, (_, i) => num(needs[i + 1] ?? 0)));
  };
  const shortOf = (s: E<Seat>, items: E<List<Comp>>, needs: E<List<Num>>): E<Num> =>
    scriptValue<Num>(HOOK, map(items, (c) => list<unknown>(options(c, s) as E<unknown>, worth(c, s) as E<unknown>)), needs);
  const left = v<List<Num>>(NEED) as E<List<Num>>;
  const needOf = (k: E<Num>, l: E<List<Num>>) => nth(l, sub(k, 1)) as E<Num>;
  /** The needs with some units of one kind met. */
  const met = (l: E<List<Num>>, kind: E<Num>, by: E<Num>): E<List<Num>> =>
    map(everything, (k) => cond<Num>(eq(k, kind), cond<Num>(gt(needOf(k, l), by), sub(needOf(k, l), by), 0), needOf(k, l)));

  return {
    options, is, of, worth,
    /** Give these to the pack when it uses canPay, short or pay. */
    hooks: helperHooks('standsFor', { [HOOK]: (_api: HookApi, items: Json, needs: Json): Json => fewestMissing(items as [number[], number][], needs as number[]) }),
    vars: (): VarDef[] => [{ name: NEED, perSeat: false, initial: [] }],
    /** The seat says which kind a component is used as; asked only when it stands for several (or several of `among`). */
    choose(s: E<Seat>, c: E<Comp>, then: (kind: E<Num>) => Stmt, opts: { among?: E<List<Num>>; label?: string } = {}): Stmt {
      const l = opts.among ? filter(options(c, s), (k) => has(opts.among!, k)) : options(c, s);
      return seq(
        when(gt(count(l), 1), prompt(s, chooseOption(orElse(l, everything)), KIND, { label: opts.label ?? 'use it as which kind' }), let_(KIND, first(l))),
        when(not(isNull($(KIND))), then($<Num>(KIND))),
      );
    },
    /** The fewest units these components leave unmet, each used for one kind. */
    short: (s: E<Seat>, items: E<List<Comp>>, needs: Needs): E<Num> => shortOf(s, items, listed(needs)),
    /** Can these components pay the needs? ignore: so many units of the need may be left out ("ignore one requirement"). */
    canPay: (s: E<Seat>, items: E<List<Comp>>, needs: Needs, opts: { ignore?: Val<Num> } = {}): E<boolean> => le(shortOf(s, items, listed(needs)), opts.ignore ?? 0),
    /**
     * Pay the needs from these components, kind by kind: the seat picks each one, offered only those that leave the
     * rest payable. ignore: first it names the kinds it leaves out, one unit each (0 = none). Guard it with canPay.
     */
    pay(s: E<Seat>, items: E<List<Comp>>, needs: Needs, to: E<Zone>, opts: { ignore?: Val<Num>; label?: string } = {}): Stmt {
      const c = $<Comp>(PAY), k = $<Num>(KIND);
      const wanted = first(filter(everything, (x) => gt(needOf(x, left), 0)));
      const ok = filter(of(s, items, k), (x) => eq(shortOf(s, filter(items, (o) => ne(o, x)), met(left, k, worth(x, s))), 0));
      const N = `${name}Ignore`;
      return seq(
        setVar(NEED, null, listed(needs)),
        ...(opts.ignore === undefined ? [] : [let_(N, num(opts.ignore)), forEach(range(1, $<Num>(N)), (i) => {
          const can = filter(everything, (x) => and(gt(needOf(x, left), 0), le(shortOf(s, items, met(left, x, lit(1) as E<Num>)), sub($<Num>(N), i))));
          const none = cond<List<Num>>(eq(shortOf(s, items, left), 0), list(0), list<Num>());
          return when(gt(sum(left), 0), seq(
            prompt(s, chooseOption(orElse(flat(list<List<Num>>(none, can)), flat(list<List<Num>>(list(0), everything)))), SKIP, { label: 'leave out one of which kind (0 = none)' }),
            when(gt($<Num>(SKIP), 0), setVar(NEED, null, met(left, $<Num>(SKIP), lit(1) as E<Num>))),
          ));
        })]),
        loop(seq(
          let_(KIND, wanted),
          prompt(s, chooseComponent(orElse(ok, items)), PAY, { label: opts.label ?? 'choose what to pay with' }),
          setVar(NEED, null, met(left, k, worth(c, s))),
          move(c, to),
        ), { label: `${name}.pay`, while: gt(sum(left), 0), max: 200 }),
        setVar(NEED, null, list<Num>()),
      );
    },
  };
}
