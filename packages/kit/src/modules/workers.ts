// Worker placement. Rulebooks call it placing a worker, sending an agent,
// assigning a meeple, a family member, a follower, a worker die or an
// ambassador to an action space, a building, a location or a station; "a space
// with a worker on it is occupied (blocked) until the end of the round"; "any
// number of workers may go here"; "each player may only place one worker
// here"; bumping ("send the worker already there back to its owner"); and "at
// the end of the round everyone takes their workers back".
//
// Underneath it is one thing: a seat's pieces (the pool) go one at a time onto
// components that act as action spaces, each space holds a few of them, and
// they come home later. Any component works as either part:
//
//   workers   meeples, discs, cubes, dice (the face shown may matter), cards
//             played onto a location, tokens. They sit in a per-seat pool zone.
//   spaces    board spaces declared as components, cards laid in a row (a
//             market row works), buildings bought during play, tiles. Each
//             space carries its own zone of occupants (a zone declared `on`
//             its types), so the workers on it travel with it.
//
// Space rules are props printed on the space (the helper's defaults apply when
// a space has none):
//
//   capacity   how many workers fit (default 1; 0 = any number)
//   perPlayer  at most this many of one seat's workers here (0 or missing = no limit)
//   onePlayer  1 = once a seat has a worker here, nobody else may join
//
// Everything the space does when a worker lands is the pack's own effect
// (runEffect on the space by default, or onPlace); paying to use a space goes
// through `pay`, which should use transfer or the resources helper, so every
// point and resource still has a named source and destination.
//
// Design calls (made here, Alex may change them): a placed worker records who
// placed it as a mark 'by' (the seat's number, 1 = first seat), so a die or
// disc taken from a shared pool still goes back to the right seat; occupants
// are listed oldest first and bumping sends the oldest one home; workers
// without an owner (a neutral blocker) stay put at recall unless told where to
// go; a worker with prop temporary > 0 (a borrowed or hired-for-a-round worker)
// goes to `temporaryTo` at recall instead of home; with `several`, the first
// fitting workers in the pool go and onPlace runs once with the number placed.

import type { Order, Stmt, ZoneDef } from '@ludidux/core';
import {
  $, and, any, brk, cards, chooseComponent, chooseNumber, chooseOption, clockwise, cond, count, eachSeat, eq, filter, first, forEach, gt, isNull,
  let_, lit, list, loop, lt, mark, marksOf, move, ne, nil, not, nth, or, prompt, prop, range, runEffect, seatCount, seats, seq, setVar, sortBy, sub,
  v, when, zone,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Zone,
} from '../builders.js';

const T = lit(true) as E<boolean>;
const z0 = (e: E<Num> | E<Maybe<Num>>, d: number): E<Num> => cond<Num>(isNull(e), d, e as E<Num>);
const minOf = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(lt(a, b), a, b);

/** Seat number of a seat (1 = the first seat). */
export const seatNo = (seat: E<Seat>): E<Num> =>
  first(filter(range(1, seatCount()), (k) => eq(nth(seats(), sub(k, 1)), seat))) as unknown as E<Num>;

export interface WorkerOpts {
  /** The zone the action spaces are in (default zone('spaces')). Spaces bought or opened in play go into it too. */
  spaces?: E<Zone>;
  /** Component types that act as action spaces (their occupant zone is declared on these types). */
  spaceTypes: string[];
  /** Per-seat pool zone name (default 'workers'): workers waiting to be placed. */
  pool?: string;
  /** Occupant zone name on each space (default 'occupants'). */
  on?: string;
  /** Default capacity when a space has no capacity prop (default 1; 0 = any number). */
  capacity?: number;
  /** Default per-seat limit on one space when it has no perPlayer prop (default 0 = no limit). */
  perPlayer?: number;
  /** Every space is one-player (once a seat is on it, others may not join), as if each had onePlayer: 1. */
  onePlayer?: boolean;
  /** Extra test for whether a seat may use a space (requirements, spaces closed this round, a cost it can pay). */
  allowed?: (seat: E<Seat>, space: E<Comp>) => E<boolean>;
  /** Which workers may go on a space (a die showing at least the number printed there, a special worker only). Default any. */
  fits?: (worker: E<Comp>, space: E<Comp>) => E<boolean>;
  /** Let the seat pick which of its workers to place (different dice, a special worker). Default: the top one that fits. */
  chooseWorker?: boolean;
  /** Place several workers on one space at once (a number chosen by the seat). Default one. */
  several?: boolean;
  /** Payment to use a space, run before the worker lands (use transfer or the resources helper). */
  pay?: (seat: E<Seat>, space: E<Comp>) => Stmt;
  /**
   * What the space does when workers land (n = how many were placed). Default:
   * runEffect(space), with the placing seat in $('wpSeat') and the worker in $('wpWorker').
   */
  onPlace?: (seat: E<Seat>, space: E<Comp>, worker: E<Comp>, n: E<Num>) => Stmt;
  /**
   * Bumping: a seat may place on a full space, and the oldest worker there is
   * sent away ('home' = back to its owner's pool, or a zone). when: extra
   * test (a special worker, a space marked for it). Own workers are never bumped.
   */
  bump?: { to: 'home' | E<Zone>; when?: (seat: E<Seat>, space: E<Comp>) => E<boolean> };
  /** Where workers with prop temporary > 0 go at recall (default: home like the rest). */
  temporaryTo?: E<Zone>;
  /** Prompt label prefix (default 'workers'). */
  name?: string;
}

export interface Workers {
  /** Zones to declare in the pack: the per-seat pool and the occupant zone on each space. */
  zones(): ZoneDef[];
  /** A public spaces zone, if the pack has none of its own (a row named 'spaces'). */
  spaceZone(name?: string): ZoneDef;
  /** Vars to declare in the pack when a placement round lets seats pass. */
  vars(): { name: string; perSeat: boolean; initial: number }[];
  /** The spaces zone. */
  spaces: E<Zone>;
  /** A seat's pool of unplaced workers. */
  pool(seat: E<Seat>): E<Zone>;
  /** Workers on a space, oldest first. */
  occupants(space: E<Comp> | E<Maybe<Comp>>): E<List<Comp>>;
  /** Who placed a worker (null for a neutral one). */
  ownerOf(worker: E<Comp>): E<Maybe<Seat>>;
  /** A seat's workers on a space. */
  mine(seat: E<Seat>, space: E<Comp>): E<List<Comp>>;
  /** Whether a space has room for one more worker (ignoring bumping). */
  room(space: E<Comp>): E<boolean>;
  /** Workers in a seat's pool that may go on a space. */
  fitting(seat: E<Seat>, space: E<Comp>): E<List<Comp>>;
  /** Whether a seat may place a worker on a space now (room or bump, limits, allowed, a fitting worker). */
  open(seat: E<Seat>, space: E<Comp>): E<boolean>;
  /** Spaces a seat may place on now. */
  openSpaces(seat: E<Seat>): E<List<Comp>>;
  /** Whether a seat has a worker and somewhere to put it. */
  canPlace(seat: E<Seat>): E<boolean>;
  /** Put a worker (default: the first that fits) on a space, without asking: pay, bump if full, land, run its effect. */
  place(seat: E<Seat>, space: E<Comp> | E<Maybe<Comp>>, worker?: E<Comp> | E<Maybe<Comp>>): Stmt;
  /** One placement turn: the seat chooses a space (and a worker, and how many, if set), then place. canPass lets the seat stop placing for the round. */
  turn(seat: E<Seat>, opts?: { canPass?: boolean; label?: string }): Stmt;
  /** Take turns placing one at a time, in order, until nobody can (or everyone has passed). */
  rounds(opts?: { order?: Order; canPass?: boolean; max?: number }): Stmt;
  /** Everyone takes their workers back (to: a zone instead of home, e.g. dice back to a shared pool; neutralTo: where neutral blockers go). */
  recall(opts?: { to?: E<Zone>; neutralTo?: E<Zone> }): Stmt;
  /** Workers on one space go back (a space that pays out and clears, or a worker freed by an effect). */
  recallFrom(space: E<Comp> | E<Maybe<Comp>>, opts?: { to?: E<Zone> }): Stmt;
  /**
   * Later resolution: go through the spaces (in zone order, or by a key such
   * as an order prop) and, for each worker in placement order, run body for
   * its owner; then the worker goes home unless keep.
   */
  resolve(body: (seat: E<Seat>, space: E<Comp>, worker: E<Comp>) => Stmt, opts?: { order?: (space: E<Comp>) => E<Num>; keep?: boolean }): Stmt;
  /** Gain workers from a supply into a seat's pool ("hire", "grow your family"); where picks which. */
  hire(seat: E<Seat>, from: E<Zone>, opts?: { n?: number; where?: (w: E<Comp>) => E<boolean> }): Stmt;
  /** Lose workers from a seat's pool to a zone. */
  retire(seat: E<Seat>, to: E<Zone>, n?: number): Stmt;
  /** Put a neutral piece on a space (a blocker, "this space is closed this round"). It has no owner. */
  block(space: E<Comp> | E<Maybe<Comp>>, piece: E<Comp> | E<Maybe<Comp>>): Stmt;
}

/** Worker placement over any components: workers in a pool, action spaces holding them, recall at round end. */
export function define(opts: WorkerOpts): Workers {
  if (!opts.spaceTypes?.length) throw new Error('workers.define: give spaceTypes, the component types that act as action spaces');
  const name = opts.name ?? 'workers';
  const poolName = opts.pool ?? 'workers', onName = opts.on ?? 'occupants';
  const spaces = opts.spaces ?? zone('spaces');
  const BY = 'by';
  const PASSED = `${name}Passed`;
  const SP = `${name}Space`, WK = `${name}Worker`, N = `${name}N`, ACT = `${name}Act`, OLD = `${name}Bumped`;

  const pool = (seat: E<Seat>) => zone(poolName, seat);
  const occZone = (space: E<Comp> | E<Maybe<Comp>>) => zone(onName, { of: space });
  const occupants = (space: E<Comp> | E<Maybe<Comp>>) => cards(occZone(space));
  const owned = (w: E<Comp>) => gt(marksOf(w, BY), 0);
  const ownerOf = (w: E<Comp>): E<Maybe<Seat>> => cond<Maybe<Seat>>(owned(w), nth(seats(), sub(marksOf(w, BY), 1)) as E<Maybe<Seat>>, nil as E<Maybe<Seat>>);
  const mine = (seat: E<Seat>, space: E<Comp>) => filter(occupants(space), (w) => and(owned(w), eq(ownerOf(w), seat)));

  const cap = (space: E<Comp>) => z0(prop(space, 'capacity'), opts.capacity ?? 1);
  const room = (space: E<Comp>) => or(eq(cap(space), 0), lt(count(occupants(space)), cap(space)));
  const perPlayer = (space: E<Comp>) => z0(prop(space, 'perPlayer'), opts.perPlayer ?? 0);
  const onePlayer = (space: E<Comp>): E<boolean> => (opts.onePlayer ? T : gt(z0(prop(space, 'onePlayer'), 0), 0));
  const fitting = (seat: E<Seat>, space: E<Comp>) => (opts.fits ? filter(cards(pool(seat)), (w) => opts.fits!(w, space)) : cards(pool(seat)));
  const others = (seat: E<Seat>, space: E<Comp>) => filter(occupants(space), (w) => not(and(owned(w), eq(ownerOf(w), seat))));
  const canBump = (seat: E<Seat>, space: E<Comp>): E<boolean> => {
    if (!opts.bump) return lit(false) as E<boolean>;
    const base = gt(count(others(seat, space)), 0);
    return opts.bump.when ? and(base, opts.bump.when(seat, space)) : base;
  };

  const open = (seat: E<Seat>, space: E<Comp>): E<boolean> => and(
    or(room(space), canBump(seat, space)),
    or(eq(perPlayer(space), 0), lt(count(mine(seat, space)), perPlayer(space))),
    or(not(onePlayer(space)), eq(count(others(seat, space)), 0)),
    gt(count(fitting(seat, space)), 0),
    ...(opts.allowed ? [opts.allowed(seat, space)] : []),
  );
  const openSpaces = (seat: E<Seat>) => filter(cards(spaces), (sp) => open(seat, sp));
  const canPlace = (seat: E<Seat>) => any(cards(spaces), (sp) => open(seat, sp));

  /** Send a worker away: temporary ones to temporaryTo, owned ones home (or to), neutral ones to neutralTo. */
  const sendBack = (w: E<Comp>, o: { to?: E<Zone>; neutralTo?: E<Zone> } = {}): Stmt => {
    const home = o.to ? move(w, o.to) : move(w, zone(poolName, ownerOf(w) as E<Seat>));
    const ownedGoes = opts.temporaryTo ? when(gt(z0(prop(w, 'temporary'), 0), 0), move(w, opts.temporaryTo), home) : home;
    return when(owned(w), ownedGoes, o.neutralTo ? move(w, o.neutralTo) : undefined);
  };

  const bumpOldest = (seat: E<Seat>, space: E<Comp>): Stmt => {
    if (!opts.bump) return seq();
    const to = opts.bump.to;
    return seq(
      let_(OLD, first(others(seat, space))),
      when(not(isNull($<Maybe<Comp>>(OLD))), to === 'home' ? sendBack($<Comp>(OLD)) : move($<Comp>(OLD), to)),
    );
  };

  const effect = (seat: E<Seat>, space: E<Comp>, worker: E<Comp>, n: E<Num>): Stmt =>
    opts.onPlace ? opts.onPlace(seat, space, worker, n) : seq(let_('wpSeat', seat), let_('wpWorker', worker), runEffect(space));

  /** Land n workers (the chosen one first, then the next that fit), with the space and worker already pinned. */
  const land = (seat: E<Seat>, n: E<Num>): Stmt => {
    const sp = $<Comp>(SP), wk = $<Comp>(WK);
    const one = (w: E<Comp>) => seq(move(w, occZone(sp)), mark(w, BY, seatNo(seat)));
    return seq(
      ...(opts.pay ? [opts.pay(seat, sp)] : []),
      when(not(room(sp)), bumpOldest(seat, sp)),
      one(wk),
      // More than one: the next fitting workers, while there is room (or no limit).
      forEach(range(2, n), () => when(and(room(sp), gt(count(fitting(seat, sp)), 0)), seq(
        let_(WK, first(fitting(seat, sp))),
        one($<Comp>(WK)),
      ))),
      effect(seat, sp, $<Comp>(WK), n),
    );
  };

  const place: Workers['place'] = (seat, space, worker) => seq(
    let_(SP, space),
    when(not(isNull($<Maybe<Comp>>(SP))), seq(
      let_(WK, worker ?? first(fitting(seat, $<Comp>(SP)))),
      when(not(isNull($<Maybe<Comp>>(WK))), land(seat, lit(1) as E<Num>)),
    )),
  );

  const most = (seat: E<Seat>, sp: E<Comp>): E<Num> => {
    // How many may go at once: fitting workers, the room left, the per-seat limit left.
    let hi: E<Num> = count(fitting(seat, sp));
    hi = cond<Num>(eq(cap(sp), 0), hi, minOf(hi, sub(cap(sp), count(occupants(sp)))));
    hi = cond<Num>(eq(perPlayer(sp), 0), hi, minOf(hi, sub(perPlayer(sp), count(mine(seat, sp)))));
    return cond<Num>(lt(hi, 1), 1, hi);
  };

  const turn: Workers['turn'] = (seat, o = {}) => {
    const label = o.label ?? `${name}-place`;
    const sp = $<Comp>(SP);
    const body = seq(
      let_(SP, nil),
      prompt(seat, chooseComponent(openSpaces(seat)), SP, { ifNone: 'skip', label }),
      when(not(isNull($<Maybe<Comp>>(SP))), seq(
        opts.chooseWorker
          ? prompt(seat, chooseComponent(fitting(seat, sp)), WK, { label: `${name}-worker` })
          : let_(WK, first(fitting(seat, sp))),
        opts.several
          ? prompt(seat, chooseNumber(1, most(seat, sp)), N, { label: `${name}-how-many` })
          : let_(N, 1),
        land(seat, $<Num>(N)),
      )),
    );
    if (!o.canPass) return body;
    return seq(
      prompt(seat, chooseOption(list<string>('place', 'pass')), ACT, { label: `${name}-or-pass` }),
      when(eq($<string>(ACT), 'pass'), setVar(PASSED, seat, 1), body),
    );
  };

  const rounds: Workers['rounds'] = (o = {}) => {
    const label = `${name}-rounds`;
    const active = (s: E<Seat>) => (o.canPass ? and(canPlace(s), eq(v<Num>(PASSED, s), 0)) : canPlace(s));
    return seq(
      ...(o.canPass ? [forEach(seats(), (s) => setVar(PASSED, s, 0))] : []),
      loop(seq(
        when(not(any(seats(), (s) => active(s))), brk(label)),
        eachSeat(o.order ?? clockwise(), (s) => when(active(s), turn(s, { canPass: o.canPass }))),
      ), { label, max: o.max ?? 60 }),
    );
  };

  const recall: Workers['recall'] = (o = {}) => forEach(cards(spaces), (sp) => forEach(occupants(sp), (w) => sendBack(w, o)));
  const recallFrom: Workers['recallFrom'] = (space, o = {}) => forEach(occupants(space), (w) => sendBack(w, o));

  const resolve: Workers['resolve'] = (body, o = {}) => {
    const list_ = o.order ? sortBy(cards(spaces), o.order) : cards(spaces);
    return forEach(list_, (sp) => forEach(occupants(sp), (w) => seq(
      when(owned(w), body(ownerOf(w) as E<Seat>, sp, w)),
      ...(o.keep ? [] : [sendBack(w)]),
    )));
  };

  const hire: Workers['hire'] = (seat, from, o = {}) => {
    const n = o.n ?? 1;
    const pick = o.where ? first(filter(cards(from), o.where)) : first(cards(from));
    return forEach(range(1, n), () => when(not(isNull(pick)), move(pick, pool(seat))));
  };
  const retire: Workers['retire'] = (seat, to, n = 1) => forEach(range(1, n), () => when(not(isNull(first(cards(pool(seat))))), move(first(cards(pool(seat))), to)));
  const block: Workers['block'] = (space, piece) => when(and(not(isNull(space)), not(isNull(piece))), move(piece, occZone(space)));

  return {
    zones: () => [
      { name: poolName, shape: 'set', visibility: 'public', perSeat: true },
      { name: onName, shape: 'stack', visibility: 'public', on: opts.spaceTypes },
    ],
    spaceZone: (n = 'spaces') => ({ name: n, shape: 'row', visibility: 'public' }),
    vars: () => [{ name: PASSED, perSeat: true, initial: 0 }],
    spaces, pool, occupants, ownerOf, mine, room, fitting, open, openSpaces, canPlace,
    place, turn, rounds, recall, recallFrom, resolve, hire, retire, block,
  };
}
