// Lead and follow with your own components: the leader plays one of their own
// to name an action, the others may play a match to do it too, or do something
// else instead; helpers in play add extra goes.
//
// Rulebooks say: "the leader plays a card from their hand and announces its
// role", "in turn, each other player may follow by playing a card of the same
// role", "or thinks instead", "each client of that role performs the action
// once more, even if you did not follow", "a joker may be any role", "two cards
// of the same kind may be used as any role", "played cards go to the pool".
//
//   const F = leadFollow.define({
//     from: (s) => cards(zone('hand', s)),       what is played from
//     actions: 4,                                actions are numbered 1 to 4
//     standsFor: (c, s) => list(prop(c, 'kind')),   the actions a component may name: one, several, or all for a wild
//     setAsWild: { size: 2, same: (c) => prop(c, 'kind') },   so many alike together name any
//     run: { 1: (s) => ..., 2: (s) => ... },     what one go does
//     extra: (s, a) => count(...),               extra goes, whether the seat followed or not
//     pass: (s) => ...,                          what a seat does that does not lead or follow
//     after: () => zone('pool'),                 where played components go
//   });
//   zones: [...F.zones()], vars: [...F.vars()]
//   F.turn(leader)          the whole thing: lead, follow, act, clear away
//   F.lead(s), then when(gt(F.action(), 0), seq(F.followAll(), F.actAll(), F.clear()))
//                           the same in parts, for a game that puts something in between
//
// This is not trick taking (nobody wins the lead by a higher card: tricks), and
// not role selection from a shared set (selection): each player uses their own.
//
// Design calls (made here, Alex may change them): following is never forced;
// everyone chooses first, then the goes are taken seat by seat from the leader,
// each seat finishing its own; how many goes a seat gets is counted when it
// starts them, so a helper gained during them counts from the next time; a
// leader who passes ends it, with no followers and no extra goes.

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  $, add, and, cards, chooseComponent, chooseOption, clockwise, cond, count, eachSeat, emit, eq, filter, first, flat, forEach, ge, gt, has, isEmpty, isNull, let_, list, lit,
  move, ne, not, or, orElse, prompt, range, reveal, seats, seq, setVar, sub, v, when, zone,
  type Comp, type E, type List, type Num, type Seat, type Zone,
} from '../builders.js';

export interface LeadFollowConfig {
  /** Prefix for vars and labels (default 'lead'). */
  name?: string;
  /** What a seat may play from (its hand, a rack of tiles, its rolled dice). */
  from: (seat: E<Seat>) => E<List<Comp>>;
  /** How many actions there are, numbered from 1. */
  actions: number;
  /**
   * The actions a component may be used for: list(prop(c, 'kind')) for an ordinary one. With wilds, two-kind cards or
   * "counts as", make a standsFor helper and give its options here. The leader is asked which when there are several.
   */
  standsFor: (c: E<Comp>, seat: E<Seat>) => E<List<Num>>;
  /** So many components alike (by `same`), played together, name any action. size may be fixed or read per seat. */
  setAsWild?: { size: number | ((seat: E<Seat>) => E<Num>); same: (c: E<Comp>) => E<Num> };
  /** What one go of an action does: one statement per action number, or a function of it. */
  run: Record<number, (seat: E<Seat>) => Stmt> | ((seat: E<Seat>, action: E<Num>) => Stmt);
  /** Extra goes at an action, taken whether or not the seat led or followed. */
  extra?: (seat: E<Seat>, action: E<Num>) => E<Num>;
  /** What a seat does instead of following (and the leader instead of leading, unless leaderPass says otherwise). */
  pass?: (seat: E<Seat>) => Stmt;
  /** What a leader does instead of leading. false: a leader who can lead must (one who cannot passes). */
  leaderPass?: ((seat: E<Seat>) => Stmt) | false;
  /** May the leader name this action now? Default any. */
  allowed?: (seat: E<Seat>, action: E<Num>) => E<boolean>;
  /** Per-seat zone the played components sit in until cleared away (default 'played'). */
  played?: string;
  /** Where they go afterwards. */
  after: (seat: E<Seat>, c: E<Comp>) => E<Zone>;
}

export function define(cfg: LeadFollowConfig) {
  const name = cfg.name ?? 'lead';
  const playedName = cfg.played ?? 'played';
  const ACTION = `${name}Action`, LEADER = `${name}er`, HOW = `${name}How`, C = `${name}C`, NAMED = `${name}Named`, MATE = `${name}Mate`, GO = `${name}Go`;
  const action = v<Num>(ACTION) as E<Num>;
  const leader = (): E<Seat> => v<Seat>(LEADER) as E<Seat>;
  const playedZ = (s: E<Seat>) => zone(playedName, s);
  const T = lit(true) as E<boolean>;
  if (typeof cfg.run !== 'function') for (let i = 1; i <= cfg.actions; i++) if (!cfg.run[i]) throw new Error(`leadFollow ${name}: no run for action ${i}`);

  const alike = (c: E<Comp>): E<Num> => (cfg.setAsWild ? cond<Num>(isNull(cfg.setAsWild.same(c)), 0, cfg.setAsWild.same(c)) : (lit(0) as E<Num>));
  const allowed = (s: E<Seat>, a: E<Num>): E<boolean> => (cfg.allowed ? cfg.allowed(s, a) : T);
  const nameable = (s: E<Seat>): E<List<Num>> => filter(range(1, cfg.actions), (a) => allowed(s, a));

  /** The actions a component could lead for this seat now. */
  const leadsTo = (s: E<Seat>, c: E<Comp>): E<List<Num>> => filter(nameable(s), (a) => has(cfg.standsFor(c, s), a));
  /** Components the seat could lead with on their own. */
  const leads = (s: E<Seat>): E<List<Comp>> => filter(cfg.from(s), (c) => not(isEmpty(leadsTo(s, c))));
  /** Components the seat could follow with on their own: those that may stand for the action led. */
  const matches = (s: E<Seat>): E<List<Comp>> => filter(cfg.from(s), (c) => has(cfg.standsFor(c, s), action));
  const setSize = (s: E<Seat>): E<Num> => (!cfg.setAsWild ? (lit(0) as E<Num>) : typeof cfg.setAsWild.size === 'function' ? cfg.setAsWild.size(s) : (lit(cfg.setAsWild.size) as E<Num>));
  /** Components that belong to a set big enough to name any action. */
  const inSets = (s: E<Seat>): E<List<Comp>> => (cfg.setAsWild
    ? filter(cfg.from(s), (c) => and(gt(alike(c), 0), ge(count(filter(cfg.from(s), (x) => eq(alike(x), alike(c)))), setSize(s))))
    : list<Comp>());

  const ways = (one: E<List<Comp>>, set: E<boolean>, pass: E<boolean>): E<List<string>> => flat(list<List<string>>(
    cond<List<string>>(isEmpty(one), list<string>(), list('play')),
    cond<List<string>>(set, list('set'), list<string>()),
    cond<List<string>>(pass, list('pass'), list<string>()),
  ));
  const nameOne = (s: E<Seat>, among: E<List<Num>>): Stmt => seq(
    when(gt(count(among), 1), prompt(s, chooseOption(among), NAMED, { label: 'name an action' }), let_(NAMED, first(among))),
    setVar(ACTION, null, $<Num>(NAMED)),
  );
  /** Pick a set one at a time, all naming the same action, and play it. */
  const playSet = (s: E<Seat>): Stmt => seq(
    prompt(s, chooseComponent(orElse(inSets(s), cfg.from(s))), C, { label: 'choose a set to play as any action' }),
    let_(GO, sub(setSize(s), 1)),
    let_(NAMED, alike($<Comp>(C))),
    move($<Comp>(C), playedZ(s)),
    reveal($<Comp>(C)),
    forEach(range(1, $<Num>(GO)), () => seq(
      prompt(s, chooseComponent(orElse(filter(cfg.from(s), (x) => eq(alike(x), $<Num>(NAMED))), cfg.from(s))), MATE, { label: 'and another of the same kind' }),
      move($<Comp>(MATE), playedZ(s)),
      reveal($<Comp>(MATE)),
    )),
  );
  const playOne = (s: E<Seat>, from: E<List<Comp>>, label: string, then?: (c: E<Comp>) => Stmt): Stmt => seq(
    prompt(s, chooseComponent(orElse(from, cfg.from(s))), C, { label }),
    move($<Comp>(C), playedZ(s)),
    reveal($<Comp>(C)),
    ...(then ? [then($<Comp>(C))] : []),
  );

  /** The leader plays one, or a set, and names the action; or passes. Afterwards F.action() is the action, 0 after a pass. */
  const lead = (s: E<Seat>): Stmt => {
    const setOk = and(not(isEmpty(inSets(s))), not(isEmpty(nameable(s))));
    const can = or(not(isEmpty(leads(s))), setOk);
    const pass = cfg.leaderPass === false ? cfg.pass : cfg.leaderPass ?? cfg.pass;
    return seq(
      setVar(ACTION, null, 0),
      setVar(LEADER, null, s),
      prompt(s, chooseOption(ways(leads(s), setOk, cfg.leaderPass === false ? not(can) : T)), HOW, { label: 'lead an action, or pass' }),
      when(eq($(HOW), 'play'), playOne(s, leads(s), 'choose what to lead with', (c) => nameOne(s, leadsTo(s, c)))),
      when(eq($(HOW), 'set'), seq(playSet(s), nameOne(s, nameable(s)))),
      ...(pass ? [when(eq($(HOW), 'pass'), pass(s))] : []),
      when(gt(action, 0), emit('actionLed', { seat: s, action })),
    );
  };

  /** Another seat plays a match (or a wild, or a set), or passes. */
  const follow = (s: E<Seat>): Stmt => seq(
    prompt(s, chooseOption(ways(matches(s), not(isEmpty(inSets(s))), T)), HOW, { label: 'follow, or pass' }),
    when(eq($(HOW), 'play'), playOne(s, matches(s), 'choose what to follow with')),
    when(eq($(HOW), 'set'), playSet(s)),
    when(ne($(HOW), 'pass'), emit('actionFollowed', { seat: s, action }), cfg.pass ? cfg.pass(s) : seq()),
  );

  const joined = (s: E<Seat>): E<boolean> => not(isEmpty(cards(playedZ(s))));
  /** How many goes a seat gets at the action led. */
  const goes = (s: E<Seat>): E<Num> => add(cond<Num>(joined(s), 1, 0), cfg.extra ? cfg.extra(s, action) : 0);
  const once = (s: E<Seat>): Stmt => (typeof cfg.run === 'function' ? cfg.run(s, action)
    : seq(...Array.from({ length: cfg.actions }, (_, i) => when(eq(action, i + 1), (cfg.run as Record<number, (x: E<Seat>) => Stmt>)[i + 1](s)))));
  /** A seat takes its goes. */
  const act = (s: E<Seat>): Stmt => forEach(range(1, goes(s)), () => once(s));
  /** Everything played goes where `after` says, and the action is over. */
  const clear = (): Stmt => seq(
    forEach(seats(), (s) => forEach(cards(playedZ(s)), (c) => move(c, cfg.after(s, c)))),
    setVar(ACTION, null, 0),
  );

  /** Every other seat follows or passes, in turn from the leader. */
  const followAll = (): Stmt => eachSeat(clockwise(leader()), (o) => when(ne(o, leader()), follow(o)));
  /** Every seat takes its goes, the leader first. */
  const actAll = (): Stmt => eachSeat(clockwise(leader()), (o) => act(o));

  return {
    zones: (): ZoneDef[] => [{ name: playedName, shape: 'row', visibility: 'public', perSeat: true }],
    vars: () => [{ name: ACTION, perSeat: false, initial: 0 }, { name: LEADER, perSeat: false, initial: null }],
    /** The action led (0 when none). */
    action: (): E<Num> => action,
    /** Who led. */
    leader,
    joined, goes, leads, matches, inSets, lead, follow, followAll, act, actAll, clear,
    /** Lead, everyone else follows or passes in turn, each takes its goes from the leader round, played components are cleared away. */
    turn: (who: E<Seat>): Stmt => seq(
      lead(who),
      when(gt(action, 0), seq(followAll(), actAll(), clear())),
    ),
  };
}
