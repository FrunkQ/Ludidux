// Projects finished with parts: something laid out unfinished, which matching
// components are put under until there are enough, and which then starts to work.
//
// Rulebooks say: "lay the foundation", "under construction", "add a material of
// the same kind beneath it", "needs as many materials as its value", "when it
// has all its materials the building is complete", "its function is now active",
// "a completed structure adds its value to your influence", wonders built in
// stages, a ship assembled from parts, a spell charged with matching cards.
//
//   const P = projects.define({
//     types: ['card'],                        what a project can be (anything: card, tile, board)
//     need: (p) => prop(p, 'worth'),          how many parts finish it (default prop 'need')
//     fits: (part, p) => eq(prop(part, 'kind'), prop(p, 'kind')),   default: the same 'kind'
//     onFinish: (s, p) => ...,                once, as it is finished
//   });
//   zones: [...P.zones()]                     unfinished and finished ones per seat, and the parts under each
//   P.start(s, c)                             lay a project out
//   P.addOne(s, cards(zone('hand', s)))       the seat picks a part, then the project (asked only when there is a choice)
//   P.usable(s, from)                         parts that fit something: offer the action only when not empty
//   P.active(s), P.done(s), P.parts(p), P.lacking(p)
//
// Finished projects lie in their own zone, so "its power now works" is
// abilities.define({ inPlay: [P.names.done] }) and "adds its value" is a sum
// over P.done(s). Parts stay under it unless `spent` says where they go.
//
// A foundation: `base` takes one matching component along when a project is
// started (a site, a plot, a slipway), from a supply that can run out, and hands
// it over when the project is finished.
//
// Design calls (made here, Alex may change them): a project is finished the
// moment its last part arrives; one that needs no parts is finished as it is
// started; it belongs to whoever has it, whoever adds the last part.

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  $, any, cards, chooseComponent, cond, count, emit, eq, filter, first, gt, isEmpty, isNull, le, let_, lit, move, not, orElse, ownersOf, prompt, prop, seq, sub, top, when, zone, zoneOf,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Zone,
} from '../builders.js';

const z0 = (e: E<Num>): E<Num> => cond<Num>(isNull(e), 0, e);

export interface ProjectConfig {
  /** Component types that can be a project. */
  types: string[];
  /** Zone names: unfinished (per seat), finished (per seat), parts and base (on each project). Defaults projects, finished, parts, base. */
  zones?: { active?: string; done?: string; parts?: string; base?: string };
  /** How many parts finish it. base is its foundation (null without one). Default its prop 'need'. */
  need?: (p: E<Comp>, base: E<Maybe<Comp>>) => E<Num>;
  /** Does this part go with this project? Default: both have the same prop 'kind'. seat is who adds it (for standsFor). */
  fits?: (part: E<Comp>, p: E<Comp>, base: E<Maybe<Comp>>, seat: E<Seat>) => E<boolean>;
  /** Where the parts go when it is finished. Default: they stay under it. */
  spent?: (seat: E<Seat>, p: E<Comp>) => E<Zone>;
  /** A foundation taken when a project is started, and where it goes when the project is finished (default: it stays). */
  base?: { from: E<Zone>; fits: (base: E<Comp>, p: E<Comp>) => E<boolean>; to?: (seat: E<Seat>, p: E<Comp>) => E<Zone> };
  /** Runs once when it is finished, after it has moved to the finished zone and before the parts are spent. */
  onFinish?: (seat: E<Seat>, p: E<Comp>) => Stmt;
}

export function define(cfg: ProjectConfig) {
  const names = { active: cfg.zones?.active ?? 'projects', done: cfg.zones?.done ?? 'finished', parts: cfg.zones?.parts ?? 'parts', base: cfg.zones?.base ?? 'base' };
  const activeZ = (s: E<Seat>) => zone(names.active, s);
  const doneZ = (s: E<Seat>) => zone(names.done, s);
  const partsZ = (p: E<Comp>) => zone(names.parts, { of: p });
  const baseZ = (p: E<Comp>) => zone(names.base, { of: p });

  const active = (s: E<Seat>): E<List<Comp>> => cards(activeZ(s));
  const done = (s: E<Seat>): E<List<Comp>> => cards(doneZ(s));
  const parts = (p: E<Comp>): E<List<Comp>> => cards(partsZ(p));
  const base = (p: E<Comp>): E<Maybe<Comp>> => (cfg.base ? top(baseZ(p)) : (lit(null) as unknown as E<Maybe<Comp>>));
  const need = (p: E<Comp>): E<Num> => (cfg.need ? cfg.need(p, base(p)) : z0(prop(p, 'need')));
  /** Parts still to come (0 when it has them all). */
  const lacking = (p: E<Comp>): E<Num> => cond<Num>(gt(need(p), count(parts(p))), sub(need(p), count(parts(p))), 0);
  const fits = (s: E<Seat>, part: E<Comp>, p: E<Comp>): E<boolean> => (cfg.fits ? cfg.fits(part, p, base(p), s) : eq(prop(part, 'kind'), prop(p, 'kind')));
  /** The unfinished projects this part could go under. */
  const takers = (s: E<Seat>, part: E<Comp>, among: E<List<Comp>> = active(s)): E<List<Comp>> => filter(among, (p) => fits(s, part, p));
  /** Those of a list that fit at least one unfinished project (the seat's own, or `among`). */
  const usable = (s: E<Seat>, from: E<List<Comp>>, among: E<List<Comp>> = active(s)): E<List<Comp>> =>
    filter(from, (c) => any(among, (p) => fits(s, c, p)));

  const bases = (p: E<Comp>): E<List<Comp>> => filter(cards(cfg.base!.from), (b) => cfg.base!.fits(b, p));
  /** May this component be started: is a foundation left for it? Always true without `base`. */
  const canStart = (p: E<Comp>): E<boolean> => (cfg.base ? not(isEmpty(bases(p))) : (lit(true) as E<boolean>));

  /** Finish a project now (parts missing or not): it moves to the finished zone of whoever has it. */
  const finish = (pIn: E<Comp>): Stmt => {
    const p = $<Comp>('projDone'), s = $<Seat>('projOwner');
    return seq(
      let_('projDone', pIn),
      let_('projOwner', first(ownersOf(zoneOf(p)))),
      move(p, doneZ(s)),
      ...(cfg.onFinish ? [cfg.onFinish(s, p)] : []),
      ...(cfg.spent ? [move(parts(p), cfg.spent(s, p))] : []),
      ...(cfg.base?.to ? [move(cards(baseZ(p)), cfg.base.to(s, p))] : []),
      emit('projectDone', { seat: s, project: p }),
    );
  };
  const finishIfFull = (p: E<Comp>): Stmt => when(le(lacking(p), 0), finish(p));

  /** Lay a project out for a seat, with its foundation if it needs one (nothing happens when none is left). */
  const start = (s: E<Seat>, c: E<Comp>): Stmt => {
    const p = $<Comp>('projNew');
    return seq(let_('projNew', c), when(canStart(p), seq(
      // The foundation is found before the project moves.
      ...(cfg.base ? [let_('projBase', first(bases(p)))] : []),
      move(p, activeZ(s)),
      ...(cfg.base ? [move($<Comp>('projBase'), baseZ(p))] : []),
      finishIfFull(p),
    )));
  };
  /** Put a part under a project; the last one finishes it. */
  const add = (part: E<Comp>, pIn: E<Comp>): Stmt => {
    const p = $<Comp>('projTo');
    return seq(let_('projTo', pIn), move(part, partsZ(p)), finishIfFull(p));
  };

  return {
    names,
    zones: (): ZoneDef[] => [
      { name: names.active, shape: 'row', visibility: 'public', perSeat: true },
      { name: names.done, shape: 'row', visibility: 'public', perSeat: true },
      { name: names.parts, shape: 'set', visibility: 'public', on: cfg.types },
      ...(cfg.base ? [{ name: names.base, shape: 'set', visibility: 'public', on: cfg.types } as ZoneDef] : []),
    ],
    active, done, parts, base, need, lacking, fits, takers, usable, canStart, start, add, finish,
    /**
     * The seat picks a part from a list and puts it under a project it fits (asked which only when several do).
     * among: whose projects may be added to (default its own; another seat's when a rule allows).
     * Nothing happens when no part fits.
     */
    addOne(s: E<Seat>, from: E<List<Comp>>, opts: { among?: E<List<Comp>>; label?: string } = {}): Stmt {
      const among = opts.among ?? active(s);
      const part = $<Comp>('projPart'), to = takers(s, part, among);
      // Checked first, then asked with a fallback: a part in a hidden hand is a stand-in on the other phones.
      return when(not(isEmpty(usable(s, from, among))), seq(
        prompt(s, chooseComponent(orElse(usable(s, from, among), from)), 'projPart', { label: opts.label ?? 'choose a part to add' }),
        when(gt(count(to), 1), prompt(s, chooseComponent(orElse(to, among)), 'projPick', { label: 'add it to which project' }), let_('projPick', first(to))),
        add(part, $<Comp>('projPick')),
      ));
    },
  };
}
