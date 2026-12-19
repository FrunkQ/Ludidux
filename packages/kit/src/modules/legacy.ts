// Legacy: the permanent log kept between games. Not a mode: a legacy game is
// an ordinary pack whose rules record entries with these blocks. Each one
// takes effect at once in this game and is kept in the campaign file, which
// lays it over every later game before its flow runs. Every other helper
// (decks, boards, tiles, markets) then simply sees components where they now
// start, with their changed props; none of them knows legacy exists.
//
// Nothing is deleted. A destroyed card goes to the `destroyed` zone, a
// retired character to `retired`, and unopened boxes and envelopes wait in
// the hidden `sealed` zone until unlock moves them into play.
//
//   zones: [...yourZones, ...legacy.zones()],
//   legacy.destroy(card)                          // torn up for good
//   legacy.unlock(filter(cards(zone('sealed')), c => eq(prop(c, 'box'), 3)), zone('deck'))
//   legacy.edit(card, 'power', 4)                 // a sticker
//   legacy.tally(hero, 'xp', 2)                   // tick two boxes
//   legacy.keepIn(item, zone('items', { of: hero }))  // the hero keeps the item
//   legacy.retire(hero)
//   legacy.addCounter('prosperity', 1)            // campaign track
//
// Keep campaign counters and vars for legacy entries only: a game's own
// adjustments to them are not kept, only entries are.

import type { Expr, Stmt, Visibility, ZoneDef } from '@ludidux/core';
import { lit, zone, type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone } from '../builders.js';

type Comps = E<Comp> | E<Maybe<Comp>> | E<List<Comp>>;

/** A literal, or the expression given. */
const val = (v: unknown): Expr => (typeof v === 'object' && v !== null ? (v as Expr) : lit(v as number));

/**
 * The three zones legacy uses: `destroyed` (public: everyone saw it torn up),
 * `retired` (public) and `sealed` (hidden: unopened boxes, envelopes and decks).
 * Spread into the pack's zones. Change a visibility if the rules say so.
 */
export function zones(opts: { destroyed?: Visibility; retired?: Visibility; sealed?: Visibility } = {}): ZoneDef[] {
  return [
    { name: 'destroyed', shape: 'set', visibility: opts.destroyed ?? 'public' },
    { name: 'retired', shape: 'set', visibility: opts.retired ?? 'public' },
    { name: 'sealed', shape: 'set', visibility: opts.sealed ?? 'hidden' },
  ];
}

/** Destroy components for good (torn up, crossed out): they go to `destroyed` now and start there in every later game. */
export const destroy = (comps: Comps, to: E<Zone> = zone('destroyed')): Stmt => ({ k: 'legacy', op: 'destroy', comps, to });

/** Retire components (a character, a finished quest line): they go to `retired` now and in every later game. */
export const retire = (comps: Comps, to: E<Zone> = zone('retired')): Stmt => ({ k: 'legacy', op: 'retire', comps, to });

/** Open a sealed box or envelope: its components join the game in `to` now, and start there in every later game. */
export const unlock = (comps: Comps, to: E<Zone>): Stmt => ({ k: 'legacy', op: 'unlock', comps, to });

/** From now on these components start in `to` (a character keeps an item; a card joins a deck for good). */
export const keepIn = (comps: Comps, to: E<Zone>): Stmt => ({ k: 'legacy', op: 'move', comps, to });

/**
 * A sticker or writing on components: a prop changed for good, laid over the
 * printed props of whatever face shows. Every helper that reads the prop sees
 * the new value. Give null to peel a change off.
 */
export const edit = (comps: Comps, name: string, value: Val<Num> | E<string> | string | null): Stmt =>
  ({ k: 'legacy', op: 'edit', comps, name, value: val(value) });

/** Tick boxes on components: a number prop goes up (or down, with a negative number) for good. Starts from 0 when the card has no such prop. */
export const tally = (comps: Comps, name: string, by: Val<Num> = 1): Stmt => ({ k: 'legacy', op: 'edit', comps, name, by: val(by) });

/** A campaign counter starts at this value in every later game (and is set now). */
export const setCounter = (name: string, value: Val<Num>, seat?: E<Seat>): Stmt =>
  ({ k: 'legacy', op: 'set', counter: name, value: val(value), ...(seat ? { seat } : {}) });

/** A campaign counter (prosperity, reputation) goes up for good: now and in every later game. */
export const addCounter = (name: string, by: Val<Num>, seat?: E<Seat>): Stmt =>
  ({ k: 'legacy', op: 'add', counter: name, by: val(by), ...(seat ? { seat } : {}) });

/** A campaign var (an achievement, a choice made) starts at this value in every later game. An owner-only var's entry is seen by its seat only. */
export const setVar = (name: string, value: E<unknown> | number | string | boolean | null, seat?: E<Seat>): Stmt =>
  ({ k: 'legacy', op: 'set', var: name, value: val(value), ...(seat ? { seat } : {}) });
