// Trick-taking helpers for packs on the standard deck (props rank 1-13, suit 0-3):
// the cards a player may play (follow suit, with optional lead restrictions) and
// who wins a trick (highest of the suit led, or highest trump). Packs call them
// from script blocks; the games' own bidding and scoring stay in the packs.
//
// A pack keeps the trick in a public row zone and the seats in play order in a
// var, then asks `winner` once the trick is full.

import { helperHooks } from '../scripts.js';
import type { Json } from '@ludidux/graph';
import type { HookApi, Stmt } from '@ludidux/core';
import { $, adjust, chooseOption, clockwise, eachSeat, let_, lit, move, moveAll, prompt, scriptValue, seq, setVar, v, zone, type Comp, type E, type List, type Seat } from '../builders.js';

export namespace tricks {
  export interface Card { rank: number; suit: number }
  /** Rank for comparing: aces high unless told otherwise. */
  export const power = (rank: number, aceHigh = true) => (aceHigh && rank === 1 ? 14 : rank);

  /** Index of the winning card: highest trump if any trump was played, else highest of the suit led. */
  export function winner(trick: readonly Card[], trump: number | null, aceHigh = true): number {
    const led = trick[0].suit;
    let best = 0;
    trick.forEach((c, i) => {
      const b = trick[best];
      const cTrump = trump !== null && c.suit === trump, bTrump = trump !== null && b.suit === trump;
      if (cTrump && !bTrump) best = i;
      else if (cTrump === bTrump && c.suit === b.suit && (c.suit === led || cTrump) && power(c.rank, aceHigh) > power(b.rank, aceHigh)) best = i;
    });
    return best;
  }

  /** Cards that follow suit if the hand can, else the whole hand. `led` null: leading. */
  export function follow(hand: readonly Card[], led: number | null): number[] {
    const all = hand.map((_, i) => i);
    if (led === null) return all;
    const same = all.filter((i) => hand[i].suit === led);
    return same.length ? same : all;
  }

  /** Leading when a suit may not be led until broken (hearts, spades): other suits, unless the hand holds only that suit. */
  export function leadUnbroken(hand: readonly Card[], suit: number): number[] {
    const other = hand.map((_, i) => i).filter((i) => hand[i].suit !== suit);
    return other.length ? other : hand.map((_, i) => i);
  }

  // ------------------------------------------------------------ for script blocks

  export const card = (api: HookApi, id: string): Card => api.state.components[id].props as unknown as Card;
  export const handIds = (api: HookApi, seat: Json, zone = 'hand') => [...api.zoneItems(`${zone}@${seat}`)];

  /**
   * Legal plays for a seat as component ids: follow suit; when leading, a suit
   * named in `unbrokenSuit` may not be led while var `broken` is 0. Never empty.
   */
  export function legal(api: HookApi, seat: Json, opts: { trickZone?: string; unbrokenSuit?: number | null } = {}): string[] {
    const ids = handIds(api, seat);
    const hand = ids.map((id) => card(api, id));
    const trick = api.zoneItems(opts.trickZone ?? 'trick');
    let pick: number[];
    if (trick.length) pick = follow(hand, card(api, trick[0]).suit);
    else if (opts.unbrokenSuit !== undefined && opts.unbrokenSuit !== null && api.eval({ k: 'var', name: 'broken' }) !== 1) pick = leadUnbroken(hand, opts.unbrokenSuit);
    else pick = follow(hand, null);
    const out = pick.map((i) => ids[i]);
    return out.length ? out : ids;
  }

  /** The seat that won the trick in `trickZone`, given the seats in play order in var `played`. */
  export function trickWinner(api: HookApi, trump: number | null, trickZone = 'trick'): Json {
    const trick = api.zoneItems(trickZone).map((id) => card(api, id));
    const who = api.eval({ k: 'var', name: 'played' }) as Json[];
    return who[winner(trick, trump)];
  }
}

// ------------------------------------------------------------ flow macro


export namespace tricks {
  /**
   * One trick: from var `leader` clockwise, each seat plays a card chosen from
   * script block `legal(seat)` into zone `trick`; then script block
   * `trickWinner()` names the winner, who takes the cards into `won@seat`, adds
   * one to counter `tricks` and becomes the leader. `onCard` runs after each card
   * (e.g. to note a broken suit). Needs var `played` and script block `append`
   * (see `tricks.appendHook`).
   */
  export function playTrick(opts: { onCard?: (c: E<Comp>, who: E<Seat>) => Stmt } = {}): Stmt {
    const me = $<Seat>('player');
    const c = $<Comp>('c');
    return seq(
      setVar('played', null, lit([])),
      eachSeat(clockwise(v<Seat>('leader')), (s) =>
        seq(
          let_('player', s),
          prompt(me, chooseOption(scriptValue<List<Json>>('legal', me)), 'c', { label: 'play' }),
          move(c, zone('trick')),
          setVar('played', null, scriptValue('append', v('played'), me)),
          ...(opts.onCard ? [opts.onCard(c, me)] : []),
        ),
      ),
      let_('winner', scriptValue<Seat>('trickWinner')),
      moveAll(zone('trick'), zone('won', $<Seat>('winner'))),
      adjust('tricks', $<Seat>('winner'), 1),
      setVar('leader', null, $<Seat>('winner')),
    );
  }
  /** Script block for `playTrick`: append an item to a list. */
  export const appendHook = helperHooks('tricks', { appendHook: (_api: HookApi, l: Json, item: Json): Json => [...((l as Json[]) ?? []), item] }).appendHook;
}
