// Objectives, goals and quests. Rulebooks call these quests, contracts,
// missions, orders, commissions, assignments, jobs, tasks, bounties, tickets,
// routes to connect, secret objectives, hidden agendas, personal goals,
// public objectives, milestones, achievements, goals everyone can go for, and
// "the first player to ... claims it". Underneath they are the same thing: a
// component (card, tile, token, board space) with a requirement and a reward.
//
// Two entry points, one shared step underneath ("is it met? pay what it asks,
// record who did it, give the reward"):
//
//   held     goals a player holds: quests or contracts taken from a row or a
//            deck, secret objectives dealt at the start ("draw 3, keep at least
//            2"), tickets. Each seat has an active zone (open or secret), a done
//            zone, and an offer zone for "draw N, keep some".
//   shared   goals on the table everyone can go for: public objectives,
//            milestones, achievements. Claimed by the first seat only, by every
//            seat once, or in order with falling prizes (5 for the first, 3 for
//            the second); a cap on claims across all of them ("only three
//            milestones may be claimed"); or scored at the end of the game.
//
// Requirements (`need`) and rewards (`reward`) are small parts a builder
// combines; the shapes rulebooks print are all here:
//
//   need.resources(R, { pay: true })  return goods printed on it (need_<kind> props), or only hold them
//   need.items({ zone, where, prop })  have N cards, tiles, dice or pieces that match (N printed on the goal)
//   need.amount(seat => counter('vp', seat), 'need')   a number at least what the goal says
//   need.progress()                    progress tokens on the goal reach its steps ("put a cube on it each time")
//   need.byKind('goal', { 1: ..., 2: ... })   one test per kind of goal (the goal's printed kind number)
//   need.test((seat, goal) => ...)     the game's own test (connect two cities): game logic
//   reward.points('vp')                points printed on it (prop vp), through transfer from 'nowhere'
//   reward.resources(R)                goods printed on it (reward_<kind> props), from the supply
//   reward.run((seat, goal) => ...)    anything else (draw a card, an extra action)
//
// Every point and every good moves through transfer (scoring.award and the
// resources helper), so where each one comes from and goes is settled in code.
// The goal can be any component: these helpers read props and marks, never a type.
//
// Design calls (made here, Alex may change them): completing a held goal pays
// first, then moves it to the done zone (which shows it to everyone), then gives
// the reward; a held goal's progress tokens stay on it in the active zone; a
// shared goal records each claim as a mark on it per seat (claim1, claim2...:
// the order it was claimed in, 1 = first), so it never leaves the table; a seat
// claims a shared goal at most once; unfinished held goals cost nothing at the
// end unless `unfinished` says so.

import type { Stmt, ZoneDef, Visibility } from '@ludidux/core';
import {
  $, add, and, brk, cards, chooseComponent, cond, count, emit, eq, filter, first, forEach, ge, gt, isEmpty, isNull, let_, lit, loop, lt, mark,
  marksOf, move, not, nth, prompt, prop, seats, seq, sub, sum, when, zone, draw as drawTop, neg,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../builders.js';
import { award, majority, type Ties } from './scoring.js';

const num = (x: Val<Num>): E<Num> => (typeof x === 'number' ? (lit(x) as E<Num>) : x);
const z0 = (e: E<Num> | E<Maybe<Num>>): E<Num> => cond<Num>(isNull(e), 0, e as E<Num>);
const T = lit(true) as E<boolean>;

// ------------------------------------------------------------ requirements

/** What a goal asks for: a test (is it met now?) and, if completing it spends something, the payment. */
export interface Need {
  met: (seat: E<Seat>, goal: E<Comp>) => E<boolean>;
  /** Spent when the goal is completed (goods returned, cards discarded). Leave out when it is only checked. */
  pay?: (seat: E<Seat>, goal: E<Comp>) => Stmt;
}

/** The part of a resources helper (resources.define) that goals use. */
interface ResourcesLike {
  kinds: string[];
  wild: string | null;
  has: (seat: E<Seat>, c: Record<string, Val<Num>>) => E<boolean>;
  pay: (seat: E<Seat>, c: Record<string, Val<Num>>, opts?: { label?: string }) => Stmt;
  gain: (seat: E<Seat>, b: Record<string, Val<Num>>, opts?: { label?: string }) => Stmt;
}

/** A bundle printed on a component as props `<prefix><kind>` (missing props are 0). */
const printed = (R: ResourcesLike, goal: E<Comp>, prefix: string, withAny: boolean): Record<string, Val<Num>> => {
  const out: Record<string, Val<Num>> = {};
  for (const k of [...R.kinds, ...(R.wild ? [R.wild] : [])]) out[k] = z0(prop(goal, prefix + k));
  if (withAny) out.any = z0(prop(goal, prefix + 'any'));
  return out;
};

export const need = {
  /**
   * Goods printed on the goal (props need_wood, need_ore, need_any...): with pay: true they are returned to the
   * supply when it is completed ("return 2 wood and 1 ore to complete"); without, the seat only has to hold them.
   */
  resources(R: ResourcesLike, opts: { prefix?: string; pay?: boolean } = {}): Need {
    const p = opts.prefix ?? 'need_';
    return {
      met: (s, g) => R.has(s, printed(R, g, p, true)),
      ...(opts.pay ? { pay: (s: E<Seat>, g: E<Comp>) => R.pay(s, printed(R, g, p, true), { label: 'goal.pay' }) } : {}),
    };
  },
  /**
   * Have at least N matching items (cards in a tableau, tiles on a board, dice showing a face, pieces in an area),
   * N printed on the goal as `prop` (default 'need'). `where` sees the item and the goal ("cards of the goal's
   * colour": (c, g) => eq(prop(c, 'colour'), prop(g, 'colour'))). `zone` is a per-seat zone name or a function.
   */
  items(opts: { zone: string | ((seat: E<Seat>) => E<Zone>); where?: (item: E<Comp>, goal: E<Comp>) => E<boolean>; prop?: string; atLeast?: Val<Num> }): Need {
    const zoneOf = (s: E<Seat>) => (typeof opts.zone === 'string' ? zone(opts.zone, s) : opts.zone(s));
    const goalN = (g: E<Comp>) => (opts.atLeast !== undefined ? num(opts.atLeast) : z0(prop(g, opts.prop ?? 'need')));
    return { met: (s, g) => ge(count(opts.where ? filter(cards(zoneOf(s)), (c) => opts.where!(c as E<Comp>, g)) : cards(zoneOf(s))), goalN(g)) };
  },
  /** A number the seat has (a counter, a track, a count worked out) is at least the goal's `prop` (default 'need'). */
  amount(amountOf: (seat: E<Seat>, goal: E<Comp>) => E<Num>, propName = 'need'): Need {
    return { met: (s, g) => ge(amountOf(s, g), z0(prop(g, propName))) };
  },
  /** Progress tokens on the goal (mark, default 'progress') reach its printed steps (prop, default 'steps'). Add them with advance(). */
  progress(opts: { mark?: string; prop?: string } = {}): Need {
    return { met: (_s, g) => and(gt(z0(prop(g, opts.prop ?? 'steps')), 0), ge(marksOf(g, opts.mark ?? 'progress'), z0(prop(g, opts.prop ?? 'steps')))) };
  },
  /** One requirement per kind of goal, by a number printed on it (kind 1 = has three of a colour...). Unknown kinds are never met. */
  byKind(kindProp: string, table: Record<number, Need>): Need {
    const entries = Object.entries(table).map(([k, n]) => [Number(k), n] as const);
    const pick = <V>(g: E<Comp>, f: (n: Need) => V, otherwise: V, combine: (c: E<boolean>, a: V, b: V) => V): V =>
      entries.reduceRight((acc, [k, n]) => combine(eq(prop(g, kindProp), k), f(n), acc), otherwise);
    const anyPay = entries.some(([, n]) => n.pay);
    return {
      met: (s, g) => pick<E<boolean>>(g, (n) => n.met(s, g), lit(false) as E<boolean>, (c, a, b) => cond<boolean>(c, a, b)),
      ...(anyPay ? { pay: (s: E<Seat>, g: E<Comp>) => seq(...entries.filter(([, n]) => n.pay).map(([k, n]) => when(eq(prop(g, kindProp), k), n.pay!(s, g)))) } : {}),
    };
  },
  /** Every requirement at once (hold 3 green cards AND pay 2 gold). */
  all(...needs: Need[]): Need {
    const pays = needs.filter((n) => n.pay);
    return {
      met: (s, g) => (needs.length === 1 ? needs[0].met(s, g) : and(...needs.map((n) => n.met(s, g)))),
      ...(pays.length ? { pay: (s: E<Seat>, g: E<Comp>) => seq(...pays.map((n) => n.pay!(s, g))) } : {}),
    };
  },
  /** The game's own test, written as an expression (a route connects two cities, a pattern on the board). */
  test(met: (seat: E<Seat>, goal: E<Comp>) => E<boolean>, pay?: (seat: E<Seat>, goal: E<Comp>) => Stmt): Need {
    return { met, ...(pay ? { pay } : {}) };
  },
  /** No requirement: the goal is done when the rules say (an event, a choice). */
  none(): Need {
    return { met: () => T };
  },
};

// ------------------------------------------------------------ rewards

/** What completing a goal gives. */
export type Reward = (seat: E<Seat>, goal: E<Comp>) => Stmt;

export const reward = {
  /** Points: printed on the goal (a prop name, default 'vp') or a fixed number, into a counter through transfer from 'nowhere'. */
  points(counterName: string, points: string | Val<Num> = 'vp'): Reward {
    return (s, g) => award(counterName, s, typeof points === 'string' ? z0(prop(g, points)) : num(points));
  },
  /** Goods printed on the goal (props reward_wood, reward_ore...) gained from the supply (which may run short). */
  resources(R: ResourcesLike, opts: { prefix?: string } = {}): Reward {
    return (s, g) => R.gain(s, printed(R, g, opts.prefix ?? 'reward_', false), { label: 'goal.reward' });
  },
  /** Anything else: draw a card, take an extra action, move up a track. */
  run(fn: Reward): Reward {
    return fn;
  },
  /** Several rewards in order. */
  all(...rs: Reward[]): Reward {
    return (s, g) => seq(...rs.map((r) => r(s, g)));
  },
};

// ------------------------------------------------------------ held goals (quests, contracts, secret objectives)

export interface HeldSpec {
  /** Zone names: active (per seat), done (per seat), offer (per seat, for "draw N, keep some"). Defaults goals, goalsDone, goalOffer. */
  zones?: { active?: string; done?: string; offer?: string };
  /** Who sees a seat's active goals: 'public' (quests, contracts in front of you; default) or 'owner' (secret objectives, tickets). */
  secret?: boolean;
  /** Who sees completed goals: 'public' (default: completing shows it) or 'owner' (kept secret until the end). */
  doneSecret?: boolean;
  needs: Need;
  /** Given when a goal is completed. Leave out when goals only score at the end (endPoints). */
  reward?: Reward;
  /** Most active goals a seat may hold at once ("you may have at most 3 contracts"). */
  limit?: number;
  /** The progress mark name (default 'progress') for advance(). */
  mark?: string;
}

export function held(spec: HeldSpec) {
  const names = { active: spec.zones?.active ?? 'goals', done: spec.zones?.done ?? 'goalsDone', offer: spec.zones?.offer ?? 'goalOffer' };
  const progressMark = spec.mark ?? 'progress';
  const activeZ = (s: E<Seat>) => zone(names.active, s);
  const doneZ = (s: E<Seat>) => zone(names.done, s);
  const offerZ = (s: E<Seat>) => zone(names.offer, s);

  /** Zone definitions: active (keeps progress tokens and turns), done, offer. */
  const zones = (): ZoneDef[] => [
    { name: names.active, shape: 'set', visibility: (spec.secret ? 'owner' : 'public') as Visibility, perSeat: true, keep: ['marks', 'turn'] },
    { name: names.done, shape: 'set', visibility: (spec.doneSecret ? 'owner' : 'public') as Visibility, perSeat: true, keep: ['marks'] },
    { name: names.offer, shape: 'set', visibility: 'owner', perSeat: true },
  ];

  const active = (s: E<Seat>): E<List<Comp>> => cards(activeZ(s));
  const done = (s: E<Seat>): E<List<Comp>> => cards(doneZ(s));
  const met = (s: E<Seat>, g: E<Comp>): E<boolean> => spec.needs.met(s, g);
  /** The seat's active goals it could complete now. */
  const ready = (s: E<Seat>): E<List<Comp>> => filter(active(s), (g) => met(s, g as E<Comp>));
  /** Room for another active goal under the limit (always true without one). */
  const canTake = (s: E<Seat>): E<boolean> => (spec.limit === undefined ? T : lt(count(active(s)), spec.limit));

  /** Take a goal (from a row, a deck, another seat) into the seat's active goals, if the limit allows. */
  const take = (s: E<Seat>, goal: E<Comp> | E<Maybe<Comp>>): Stmt => when(canTake(s), move(goal, activeZ(s)));

  /**
   * Complete a goal: pay what it asks (if anything), move it to the done zone, give the reward, and emit
   * 'goalDone' (for "whenever you complete a quest" effects). Guard it with met(), or use completeOne/completeAll.
   */
  const complete = (s: E<Seat>, goalIn: E<Comp> | E<Maybe<Comp>>): Stmt => {
    // Bound once, so an expression such as top(zone) still names the same goal after it moves.
    const goal = $<Comp>('goal.this');
    return seq(
    let_('goal.this', goalIn),
    ...(spec.needs.pay ? [spec.needs.pay(s, goal)] : []),
    move(goal, doneZ(s)),
    ...(spec.reward ? [spec.reward(s, goal)] : []),
    emit('goalDone', { seat: s, goal }),
  );
  };

  /**
   * The seat picks one goal it can complete and completes it ("complete a quest" as an action). optional: true
   * lets it complete none (the prompt offers no goal as well). Nothing is asked when none is ready.
   */
  const completeOne = (s: E<Seat>, opts: { optional?: boolean; bind?: string; label?: string } = {}): Stmt => {
    const b = opts.bind ?? 'goal', label = opts.label ?? 'complete a goal';
    if (!opts.optional) return seq(
      prompt(s, chooseComponent(ready(s)), b, { ifNone: 'skip', label }),
      when(not(isNull($<Maybe<Comp>>(b))), complete(s, $<Comp>(b))),
    );
    return when(not(isEmpty(ready(s))), seq(
      prompt(s, chooseComponent(ready(s), { min: 0, max: 1 }), b, { label }),
      forEach($<List<Comp>>(b), (g) => complete(s, g as E<Comp>)),
    ));
  };

  /** Complete every goal the seat can, one after another (checked at the end of a turn, or the moment it is met). */
  const completeAll = (s: E<Seat>, opts: { label?: string } = {}): Stmt => {
    const stop = opts.label ?? 'goals.auto';
    // Bind the goal first: once it moves, first(ready) would name the next one.
    return loop(seq(when(isEmpty(ready(s)), brk(stop)), let_(`${stop}.goal`, first(ready(s))), complete(s, $<Comp>(`${stop}.goal`))), { label: stop, max: 50 });
  };

  /**
   * "Draw 3 goals, keep at least 2": n from a deck into the seat's offer zone (only it sees them), the seat keeps
   * at least `keep` (default 1) and at most `keepAtMost` (default all), one at a time; the rest go to the bottom of
   * the deck (or `rest.to`). Kept goals go to the active zone; the limit is not checked here.
   */
  const deal = (s: E<Seat>, from: E<Zone>, n: number, opts: { keep?: number; keepAtMost?: number; rest?: { to: E<Zone>; at?: 'top' | 'bottom' }; label?: string } = {}): Stmt => {
    const keep = opts.keep ?? 1, most = Math.min(opts.keepAtMost ?? n, n), label = opts.label ?? 'keep a goal';
    const steps: Stmt[] = [drawTop(from, offerZ(s), n)];
    for (let i = 0; i < keep; i++) steps.push(
      prompt(s, chooseComponent(cards(offerZ(s))), 'goal.keep', { ifNone: 'skip', label }),
      when(not(isNull($<Maybe<Comp>>('goal.keep'))), move($<Comp>('goal.keep'), activeZ(s))),
    );
    if (most > keep) steps.push(loop(seq(
      when(isEmpty(cards(offerZ(s))), brk('goal.more')),
      prompt(s, chooseComponent(cards(offerZ(s)), { min: 0, max: 1 }), 'goal.more', { label: `${label} (or stop)` }),
      when(isEmpty($<List<Comp>>('goal.more')), brk('goal.more')),
      forEach($<List<Comp>>('goal.more'), (g) => move(g, activeZ(s))),
    ), { label: 'goal.more', max: most - keep }));
    steps.push(move(cards(offerZ(s)), opts.rest?.to ?? from, opts.rest?.at ?? (opts.rest ? 'top' : 'bottom')));
    return seq(...steps);
  };

  /** Add progress to a goal ("put a cube on the contract"); `need.progress()` reads it. */
  const advance = (goal: E<Comp> | E<Maybe<Comp>>, by: Val<Num> = 1): Stmt => mark(goal, progressMark, by);
  /** Give up an active goal (discard it, put it back): it leaves without paying or scoring. */
  const abandon = (goal: E<Comp> | E<Maybe<Comp>>, to: E<Zone>, at: 'top' | 'bottom' = 'top'): Stmt => move(goal, to, at);

  /**
   * A seat's goal points at the end of the game, as an expression (for scoring.awardAll, or a tie-break):
   * - points: per completed goal, a prop (default 'vp') or a function ("4 per completed quest of your lord's kind")
   * - metAtEnd: active goals met now also score (secret objectives checked at the end, tickets)
   * - unfinished: active goals not met lose their points ('lose'), a penalty prop, or a function; default nothing
   */
  const endPoints = (s: E<Seat>, opts: { points?: string | ((g: E<Comp>, seat: E<Seat>) => E<Num>); metAtEnd?: boolean; unfinished?: 'nothing' | 'lose' | string | ((g: E<Comp>, seat: E<Seat>) => E<Num>) } = {}): E<Num> => {
    const pts = (g: E<Comp>) => (typeof opts.points === 'function' ? opts.points(g, s) : z0(prop(g, opts.points ?? 'vp')));
    const parts: E<Num>[] = [sum(done(s), (g) => pts(g as E<Comp>))];
    if (opts.metAtEnd) parts.push(sum(ready(s), (g) => pts(g as E<Comp>)));
    const u = opts.unfinished ?? 'nothing';
    if (u !== 'nothing') {
      const missed = filter(active(s), (g) => not(met(s, g as E<Comp>)));
      const loss = (g: E<Comp>) => (u === 'lose' ? pts(g) : typeof u === 'function' ? u(g, s) : z0(prop(g, u)));
      parts.push(neg(sum(missed, (g) => loss(g as E<Comp>))));
    }
    return parts.length === 1 ? parts[0] : add(...parts);
  };

  return { zones, names, active, done, met, ready, canTake, take, complete, completeOne, completeAll, deal, advance, abandon, endPoints };
}

// ------------------------------------------------------------ shared goals (public objectives, milestones)

export interface SharedSpec {
  /** The zone the shared goals lie in (one zone, not per seat; public). */
  zone: string;
  needs: Need;
  /**
   * Who may claim each goal:
   * - 'first': the first seat to meet it, and nobody after (milestones, achievements)
   * - 'each': every seat once (public objectives scored when met)
   * - 'ranked': every seat once, in order; prizes[0] for the first, prizes[1] for the second... (empty prizes: nothing more)
   */
  claim: 'first' | 'each' | 'ranked';
  /** Points per claim for 'ranked' (5 for the first, 3 for the second...). Others score a prop (see points). */
  prizes?: number[];
  /** Points for a claim when not ranked: a prop on the goal (default 'vp') or a fixed number. */
  points?: string | number;
  /** Counter the points go to when claimed. Leave out when claims score at the end (endPoints). */
  counter?: string;
  /** Most claims over all the shared goals together ("only 3 milestones may be claimed in a game"). */
  totalLimit?: number;
  /** Most shared goals one seat may claim. */
  perSeatLimit?: number;
  /** Paid when claiming (milestones that cost 8 gold): any requirement's pay is also made. */
  extraPay?: (seat: E<Seat>, goal: E<Comp>) => Stmt;
  /** Most seats the pack allows (claims are recorded per seat position). Default 8. */
  maxSeats?: number;
}

export function shared(spec: SharedSpec) {
  const maxSeats = spec.maxSeats ?? 8;
  const where = zone(spec.zone);
  const goals = (): E<List<Comp>> => cards(where);
  const mk = (i: number) => `claim${i + 1}`;

  /** The order a seat claimed a goal in (1 = first), 0 if it has not. */
  const rankOf = (goal: E<Comp>, s: E<Seat>): E<Num> =>
    add(0, ...Array.from({ length: maxSeats }, (_, i) => cond<Num>(eq(nth(seats(), i), s), marksOf(goal, mk(i)), 0)));
  const claimedBy = (goal: E<Comp>, s: E<Seat>): E<boolean> => gt(rankOf(goal, s), 0);
  /** How many seats have claimed a goal. */
  const claims = (goal: E<Comp>): E<Num> => marksOf(goal, 'claims');
  const allClaims = (): E<Num> => sum(goals(), (g) => claims(g as E<Comp>));
  const seatClaims = (s: E<Seat>): E<Num> => count(filter(goals(), (g) => claimedBy(g as E<Comp>, s)));

  /** Can this seat claim this goal now: met, not yet claimed by it, not taken (first), under the limits. */
  const canClaim = (s: E<Seat>, g: E<Comp>): E<boolean> => {
    const tests: E<boolean>[] = [spec.needs.met(s, g), not(claimedBy(g, s))];
    if (spec.claim === 'first') tests.push(eq(claims(g), 0));
    if (spec.totalLimit !== undefined) tests.push(lt(allClaims(), spec.totalLimit));
    if (spec.perSeatLimit !== undefined) tests.push(lt(seatClaims(s), spec.perSeatLimit));
    return and(...tests);
  };
  /** The shared goals this seat can claim now. */
  const open = (s: E<Seat>): E<List<Comp>> => filter(goals(), (g) => canClaim(s, g as E<Comp>));

  /** Points one claim is worth: the prize for its place (ranked) or the goal's points. */
  const pointsFor = (g: E<Comp>, rank: E<Num>): E<Num> => {
    if (spec.claim === 'ranked') return z0(nth(lit(spec.prizes ?? []) as E<List<Num>>, sub(rank, 1)) as E<Maybe<Num>>);
    return typeof spec.points === 'number' ? num(spec.points) : z0(prop(g, spec.points ?? 'vp'));
  };

  /**
   * Claim a goal: pay what it asks (if anything), record the claim on it (mark claimN = the order), score now if
   * a counter is given, emit 'goalClaimed'. Guard with canClaim, or use claimOne/claimAll.
   */
  const claim = (s: E<Seat>, goalIn: E<Comp> | E<Maybe<Comp>>): Stmt => {
    const goal = $<Comp>('goal.claimed');
    return seq(
    let_('goal.claimed', goalIn),
    ...(spec.needs.pay ? [spec.needs.pay(s, goal)] : []),
    ...(spec.extraPay ? [spec.extraPay(s, goal)] : []),
    mark(goal, 'claims', 1),
    ...Array.from({ length: maxSeats }, (_, i) => when(eq(nth(seats(), i), s), mark(goal, mk(i), claims(goal)))),
    ...(spec.counter ? [award(spec.counter, s, pointsFor(goal, claims(goal)))] : []),
    emit('goalClaimed', { seat: s, goal }),
  );
  };

  /** The seat picks one goal it can claim (optional: may claim none). Nothing is asked when none is open. */
  const claimOne = (s: E<Seat>, opts: { optional?: boolean; bind?: string; label?: string } = {}): Stmt => {
    const b = opts.bind ?? 'claim', label = opts.label ?? 'claim a goal';
    if (!opts.optional) return seq(
      prompt(s, chooseComponent(open(s)), b, { ifNone: 'skip', label }),
      when(not(isNull($<Maybe<Comp>>(b))), claim(s, $<Comp>(b))),
    );
    return when(not(isEmpty(open(s))), seq(
      prompt(s, chooseComponent(open(s), { min: 0, max: 1 }), b, { label }),
      forEach($<List<Comp>>(b), (g) => claim(s, g as E<Comp>)),
    ));
  };

  /** Claim every goal the seat can, at once (achievements that happen the moment they are met). */
  const claimAll = (s: E<Seat>, opts: { label?: string } = {}): Stmt => {
    const stop = opts.label ?? 'claims.auto';
    return loop(seq(when(isEmpty(open(s)), brk(stop)), let_(`${stop}.goal`, first(open(s))), claim(s, $<Comp>(`${stop}.goal`))), { label: stop, max: 50 });
  };
  /** Check every seat in seat order (after each turn, at the end of a round). */
  const claimAllSeats = (): Stmt => forEach(seats(), (s) => claimAll(s as E<Seat>));

  /** A seat's points from its claims, as an expression (claims scored at the end of the game rather than when made). */
  const endPoints = (s: E<Seat>): E<Num> => sum(filter(goals(), (g) => claimedBy(g as E<Comp>, s)), (g) => pointsFor(g as E<Comp>, rankOf(g as E<Comp>, s)));

  /**
   * Goals scored only at the end, without claims: each seat that meets a goal scores its points ('each'), or the
   * seats with the most of what the goal measures score the prizes, with the scoring helper's tie rules ('most':
   * awards funded during the game, "most cards of the goal's colour: 5 for first, 2 for second").
   */
  const atEnd = (s: E<Seat>, how: { each: true } | { most: (seat: E<Seat>, goal: E<Comp>) => E<Num>; prizes: number[]; ties?: Ties; atLeast?: number; only?: (goal: E<Comp>) => E<boolean> }): E<Num> => {
    if ('each' in how) return sum(filter(goals(), (g) => spec.needs.met(s, g as E<Comp>)), (g) => pointsFor(g as E<Comp>, lit(1) as E<Num>));
    const list = how.only ? filter(goals(), (g) => how.only!(g as E<Comp>)) : goals();
    return sum(list, (g) => majority(s, (t) => how.most(t, g as E<Comp>), how.prizes, { ties: how.ties, atLeast: how.atLeast }));
  };

  return { zone: where, goals, rankOf, claimedBy, claims, allClaims, seatClaims, canClaim, open, claim, claimOne, claimAll, claimAllSeats, endPoints, atEnd };
}

/** Everything in a goal list's printed points that a seat completed or claimed (for tie-breaks: "most quests completed"). */
export const countDone = (doneList: E<List<Comp>>, where?: (g: E<Comp>) => E<boolean>): E<Num> => count(where ? filter(doneList, where) : doneList);
