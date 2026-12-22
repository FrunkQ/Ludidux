// Cards with several uses, one of which is chosen as the card is played.
//
// Rulebooks say: a split card, "each half", "choose one of the two halves",
// "slide the other half under so only the chosen side shows", "use it as either
// ... or ...", top and bottom actions, one card four ways depending on which
// edge you tuck it under. Until it is played every use is open and has its own
// numbers; once played only the chosen one counts, for costs, powers, icons and
// scoring alike. Back in a hand or a deck, every use is open again.
//
// Each use is a face of the component. The front (face 0) carries the numbers
// of every use under its number (use1_cost, use2_cost), so a player and a rule
// can read them all in hand; a chosen face carries only its own (cost, and
// use = its number). Nothing here asks what the component is: a tile, token or
// board piece with a choice of uses works the same.
//
// When a card is worth different things only because of WHERE it lies (goods in
// your stockpile, a worker in your clientele, points in your vault), it needs
// no faces at all: the zone says what it is. Give the card all its props and
// read the ones that matter in each zone.

import type { ComponentDef, Stmt } from '@ludidux/core';
import {
  $, and, chooseComponent, chooseOption, eq, filter, first, gt, count, isNull, isEmpty, le, let_, lit, not, or, orElse, prompt, prop, range, seq, setFace, when,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Val,
} from '../builders.js';

export interface UseCardDef extends Omit<ComponentDef, 'faces' | 'back' | 'resetsFace'> {
  /** Each use's own numbers, in order: { side: 1, cost: 2, bird: 1 }. */
  uses: Record<string, number | string>[];
}

/** A component with several uses, as a component row. props on the row itself hold for every use. */
export function card(def: UseCardDef): ComponentDef {
  const { uses, ...rest } = def;
  if (uses.length < 2) throw new Error(`uses: ${def.slot} needs at least two uses`);
  const front: Record<string, number | string> = { uses: uses.length };
  uses.forEach((u, i) => {
    for (const [k, val] of Object.entries(u)) {
      if (k in (def.props ?? {})) throw new Error(`uses: ${def.slot} has "${k}" both on the card and on use ${i + 1}`);
      front[`use${i + 1}_${k}`] = val;
    }
  });
  return { ...rest, resetsFace: true, faces: [{ props: front }, ...uses.map((u, i) => ({ props: { use: i + 1, ...u } }))] };
}

/** Reads one use's numbers while the card is still unplayed: read(c, 2)('cost'). */
export const read = (c: E<Comp>, use: number) => (name: string): E<Num> => prop(c, `use${use}_${name}`);

/** The use a played card shows (1 for the first), null while it is unplayed or for a card with one use. */
export const useOf = (c: E<Comp> | E<Maybe<Comp>>): E<Maybe<Num>> => prop(c, 'use') as E<Maybe<Num>>;

/** Show the chosen use: from now on only its numbers count. Do it after the card has moved to where it is played. */
export const show = (c: E<Comp>, use: Val<Num>): Stmt => setFace(c, use);

/** What a rule may ask about one use of an unplayed card. */
export type UseRead = (name: string) => E<Num>;

export interface ChooseOpts {
  /** The cards to choose from (a hand). Cards with one use are left out. */
  from: E<List<Comp>>;
  /** Which uses are allowed now: affordable, somewhere to go. Default: all. */
  allowed?: (use: UseRead, c: E<Comp>, no: number) => E<boolean>;
  /** Most uses any card has. Default 2. */
  most?: number;
}

/** The numbers of a card's uses allowed now. */
export function allowedUses(c: E<Comp>, opts: Pick<ChooseOpts, 'allowed' | 'most'> = {}): E<List<Num>> {
  const most = opts.most ?? 2;
  const ok = (no: E<Num>, k: number): E<boolean> => and(eq(no, k), le(lit(k) as E<Num>, prop(c, 'uses')), opts.allowed ? opts.allowed(read(c, k), c, k) : (lit(true) as E<boolean>));
  return filter(range(1, most), (no) => or(...Array.from({ length: most }, (_, i) => ok(no, i + 1))));
}

/** Cards with at least one use allowed now. */
export const playable = (opts: ChooseOpts): E<List<Comp>> =>
  filter(filter(opts.from, (c) => not(isNull(prop(c, 'uses')))), (c) => not(isEmpty(allowedUses(c, opts))));

/**
 * The seat picks a card, then which use (asked only when more than one is
 * allowed), then `then` runs with both. Nothing happens when nothing is playable.
 * The card has not moved yet: move it, pay, then show(card, use).
 */
export function choose(seat: E<Seat>, opts: ChooseOpts, then: (c: E<Comp>, use: E<Num>) => Stmt): Stmt {
  const c = $<Comp>('useCard'), no = $<Num>('useNo');
  const most = opts.most ?? 2;
  // Checked before asking, and each list falls back to everything: on the other seats' phones the hand is stand-ins that may allow nothing.
  return when(not(isEmpty(playable(opts))), seq(
    prompt(seat, chooseComponent(orElse(playable(opts), opts.from)), 'useCard', { label: 'choose a card' }),
    when(gt(count(allowedUses(c, opts)), 1),
      prompt(seat, chooseOption(orElse(allowedUses(c, opts), range(1, most))), 'useNo', { label: 'choose which use' }),
      let_('useNo', first(allowedUses(c, opts)))),
    then(c, no),
  ));
}
