// Market rows and displays: a face-up row (river, display, offer, market,
// conveyor) that refills when something is taken from it. One shared
// capability underneath: a display zone whose items sit in numbered slots,
// position [line, slot], filled from a source (a deck, bag, tile stack or
// dice pool). Entry points on top, in the words rulebooks use:
//
//   market.row     one row: refill the gap where an item was taken (fill:
//                  'inPlace'), or slide everything toward the cheap end and
//                  add new items at the far end (fill: 'slide').
//   market.tiers   a tiered display: several lines, each with its own deck
//                  (level 1, 2 and 3 cards; near and far quests).
//
// Both give the same object: refill, take, buy (price = printed cost plus a
// cost by slot, or coins left on each item passed over), reserve an item for
// later, wipe and redeal (also "when three wilds show, discard the row"), drop
// the item at one end each round. Slot 1 is the cheap end. Any component works:
// cards, tiles, dice (onFill rolls them), tokens, worker spaces, quests.
//
// Payments go through the Kit transfer step; for prices in several resources
// pass pay: (price, item) => your own payment (the resources helper).

import type { Stmt, Visibility, ZoneDef } from '@ludidux/core';
import {
  $, add, and, at, brk, cards, chooseComponent, cond, count, eq, filter, forEach, gt, isEmpty, isNull, le, let_, list, lit, loop, lt, mark, marksOf,
  move, moveAll, mul, not, nth, peek, place, posOf, prompt, prop, range, seats, seq, sortBy, sub, top, transfer, when, zone, zoneOf,
  counter as counterOf,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../builders.js';
import { refillIfEmpty, type WhenEmpty } from './cards/order.js';

/** One line of a display: where it refills from and how many slots it has. */
export interface DisplayLine {
  /** The deck, bag, tile stack or dice pool new items come from (the top item). */
  from: E<Zone>;
  /** Slots in this line (may be worked out in play, e.g. seatCount() + 1). */
  size: Val<Num>;
  /** Extra price by slot for this line, slot 1 first. Overrides the display's costs. */
  costs?: number[];
  /** What happens when the source runs out while filling. Overrides the display's whenEmpty. */
  whenEmpty?: WhenEmpty;
}

export interface DisplayOpts {
  /** Zone name (default 'row'). Declare display.zones() among the pack's zones. */
  name?: string;
  /**
   * 'inPlace' (default): a new item goes into the gap, the others stay put.
   * 'slide': items move toward slot 1 to close gaps, new items go in at the far end.
   */
  fill?: 'inPlace' | 'slide';
  /** When the source runs out: 'stop' (default; the slot stays empty), { refill: discard } (reshuffle), { run: ending.trigger(...) }. */
  whenEmpty?: WhenEmpty;
  /** Prop holding a printed price (default 'cost'; missing = 0). null: items have no printed price. */
  costProp?: string | null;
  /** Extra price by slot, slot 1 first ([0, 1, 2, 3]: the further from the cheap end, the dearer). Slots past the list use its last entry. */
  costs?: number[];
  /**
   * Coins on the items passed over: to take the item in slot k, pay `per`
   * onto each item in a lower slot of its line (as marks named `mark`); the
   * taker also collects any coins already on the item taken.
   */
  fee?: { counter: string; mark?: string; per?: number };
  /** Blocks run on each item as it lands in a slot (roll a die, turn a card face up). */
  onFill?: (item: E<Comp>) => Stmt;
  /** Who sees the display (default public). */
  visibility?: Visibility;
}

export interface Display {
  name: string;
  /** The display zone. */
  zone: E<Zone>;
  /** Zones to declare in the pack. */
  zones(): ZoneDef[];
  /** Number of lines (1 for a row). */
  lines: number;
  /** Items on show, every line or one line (lines count from 1). */
  items(line?: number): E<List<Comp>>;
  /** The item in a slot (slot 1 = cheap end), or null. */
  slot(k: Val<Num>, line?: number): E<Maybe<Comp>>;
  /** Slot number of an item on show. */
  slotOf(item: E<Comp> | E<Maybe<Comp>>): E<Num>;
  /** Line number of an item on show. */
  lineOf(item: E<Comp> | E<Maybe<Comp>>): E<Num>;
  /** Whether an item is on show in this display. */
  has(item: E<Comp> | E<Maybe<Comp>>): E<boolean>;
  /** Close gaps (fill: 'slide') and fill every empty slot from its source. Also the first deal. */
  refill(): Stmt;
  /** Close gaps by sliding items toward slot 1, without filling. */
  slide(): Stmt;
  /** Take an item to a zone, then refill (refill: false when the rules refill later, e.g. at the end of the turn). */
  take(item: E<Comp> | E<Maybe<Comp>>, to: E<Zone>, opts?: { at?: 'top' | 'bottom'; refill?: boolean }): Stmt;
  /** Price of an item: printed cost plus its slot's extra cost (or the coins due on the items before it with fee). Items elsewhere (a reserve) pay the printed cost only. */
  price(item: E<Comp> | E<Maybe<Comp>>): E<Num>;
  /** Items on show the seat can pay for from one counter (and that pass an optional test). */
  affordable(seat: E<Seat>, counter: string, where?: (item: E<Comp>) => E<boolean>): E<List<Comp>>;
  /** Ask a seat to choose an item on show (skipped when there is none). */
  choose(seat: E<Seat>, bind: string, opts?: { where?: (item: E<Comp>) => E<boolean>; label?: string; line?: number }): Stmt;
  /**
   * Pay for an item and take it. counter: pay its price from that counter to
   * the supply (one money). pay: your own payment, given the price and the
   * item (several resources: with costProp: null the price is the slot cost
   * only, so pay: (extra, c) => R.pay(seat, { ...R.costOf(c), any: extra })). With fee, coins go onto the items passed over instead.
   */
  buy(seat: E<Seat>, item: E<Comp> | E<Maybe<Comp>>, to: E<Zone>, opts?: { counter?: string; pay?: (price: E<Num>, item: E<Comp>) => Stmt; at?: 'top' | 'bottom'; refill?: boolean }): Stmt;
  /** Hold an item for later in the seat's reserve, then refill. Skipped when the reserve is full (limit). then: a reward for reserving. */
  reserve(seat: E<Seat>, item: E<Comp> | E<Maybe<Comp>>, opts?: { zone?: string; limit?: number; then?: Stmt; refill?: boolean }): Stmt;
  /** Clear the display (or one line) to a zone and deal it again. */
  wipe(to: E<Zone>, opts?: { at?: 'top' | 'bottom'; line?: number }): Stmt;
  /** While a condition holds after dealing, wipe and deal again (at most max times, default 3). */
  wipeWhile(cond: E<boolean>, to: E<Zone>, opts?: { max?: number; at?: 'top' | 'bottom' }): Stmt;
  /** Remove the item in a slot (default slot 1, the cheap end) to a zone, then refill: the oldest card leaves each round. */
  drop(to: E<Zone>, opts?: { slot?: Val<Num>; line?: number; at?: 'top' | 'bottom' }): Stmt;
  /** Number of empty slots across the display. */
  empty(): E<Num>;
}

const num = (v: Val<Num>): E<Num> => (typeof v === 'number' ? lit(v) : v) as E<Num>;
const asComp = (c: E<Comp> | E<Maybe<Comp>>) => c as E<Comp>;

/**
 * A display of one or more lines. Most packs want market.row or
 * market.tiers; this is the shared step under both.
 */
export function display(lines: DisplayLine[], opts: DisplayOpts = {}): Display {
  if (!lines.length) throw new Error('market display: give at least one line');
  const name = opts.name ?? 'row';
  const z = zone(name);
  const slide = opts.fill === 'slide';
  const costProp = opts.costProp === undefined ? 'cost' : opts.costProp;
  const feeMark = opts.fee?.mark ?? 'coin', feePer = opts.fee?.per ?? 1;
  const pin = `${name}-item`;

  const posPart = (c: E<Comp> | E<Maybe<Comp>>, i: number) => nth(posOf(c) as unknown as E<List<Num>>, i) as unknown as E<Num>;
  const lineOf = (c: E<Comp> | E<Maybe<Comp>>) => posPart(c, 0);
  const slotOf = (c: E<Comp> | E<Maybe<Comp>>) => posPart(c, 1);
  const has = (c: E<Comp> | E<Maybe<Comp>>) => and(not(isNull(c)), eq(zoneOf(asComp(c)), z));
  const items = (line?: number) => (line === undefined ? cards(z) : filter(cards(z), (c) => eq(lineOf(c), line)));
  const slot = (k: Val<Num>, line = 1) => at(z, list<Num>(line, k));

  const slideLine = (line: number): Stmt => {
    // Sorted by slot, item i goes to slot i. Each move keeps the order, so the sorted list stays right as it changes.
    const sorted = sortBy(items(line), (c) => slotOf(c));
    return forEach(range(1, count(sorted)), (i) => {
      const it = nth(sorted, sub(i, 1)) as E<Comp>;
      return when(not(eq(slotOf(it), i)), place(it, z, list<Num>(line, i)));
    });
  };
  const fillLine = (line: number): Stmt => {
    const def = lines[line - 1];
    const whenEmpty = def.whenEmpty ?? opts.whenEmpty ?? 'stop';
    return forEach(range(1, def.size), (k) => when(isNull(slot(k, line)), seq(
      refillIfEmpty(def.from, whenEmpty),
      when(not(isEmpty(cards(def.from))), seq(
        place(top(def.from), z, list<Num>(line, k)),
        ...(opts.onFill ? [opts.onFill(slot(k, line) as E<Comp>)] : []),
      )),
    )));
  };
  const lineNos = lines.map((_, i) => i + 1);
  const slideAll = (): Stmt => seq(...lineNos.map(slideLine));
  const refill = (): Stmt => seq(...(slide ? [slideAll()] : []), ...lineNos.map(fillLine));

  const costList = (line: number) => lines[line - 1].costs ?? opts.costs;
  const slotExtra = (c: E<Comp> | E<Maybe<Comp>>, costs: number[]): E<Num> =>
    cond(gt(slotOf(c), costs.length), lit(costs[costs.length - 1]), nth(lit(costs) as E<List<Num>>, sub(slotOf(c), 1))) as E<Num>;
  const extra = (c: E<Comp> | E<Maybe<Comp>>): E<Num> => {
    if (opts.fee) return mul(count(passedOver(c)), feePer);
    const per = lineNos.map((l) => costList(l));
    if (per.every((x) => !x)) return lit(0) as E<Num>;
    // One cost list for every line, or a choice by the item's line.
    let out: E<Num> = lit(0) as E<Num>;
    for (let l = lines.length; l >= 1; l--) {
      const costs = per[l - 1];
      const here = costs ? slotExtra(c, costs) : (lit(0) as E<Num>);
      out = lines.length === 1 ? here : (cond(eq(lineOf(c), l), here, out) as E<Num>);
    }
    return out;
  };
  const printed = (c: E<Comp> | E<Maybe<Comp>>): E<Num> =>
    costProp === null ? (lit(0) as E<Num>) : (cond(isNull(prop(c, costProp)), 0, prop(c, costProp)) as E<Num>);
  const price = (c: E<Comp> | E<Maybe<Comp>>): E<Num> => add(printed(c), cond(has(c), extra(c), 0) as E<Num>);
  /** Items in the same line, in lower slots (those a fee is paid onto). */
  function passedOver(c: E<Comp> | E<Maybe<Comp>>): E<List<Comp>> {
    return filter(cards(z), (o) => and(eq(lineOf(o), lineOf(c)), lt(slotOf(o), slotOf(c))));
  }

  const take = (item: E<Comp> | E<Maybe<Comp>>, to: E<Zone>, o: { at?: 'top' | 'bottom'; refill?: boolean } = {}): Stmt => seq(
    let_(pin, item),
    when(not(isNull($<Maybe<Comp>>(pin))), seq(
      move($<Comp>(pin), to, o.at ?? 'top'),
      ...(o.refill === false ? [] : [refill()]),
    )),
  );

  const buy: Display['buy'] = (seat, item, to, o = {}) => {
    const it = $<Comp>(pin);
    let pay: Stmt;
    if (opts.fee) {
      const counter = opts.fee.counter;
      pay = seq(
        // Coins go onto each item passed over; the taker collects what sits on the item taken.
        forEach(passedOver(it), (p) => seq(transfer(feePer, counter, seat, 'nowhere', 'error'), mark(p, feeMark, feePer))),
        when(gt(marksOf(it, feeMark), 0), transfer(marksOf(it, feeMark), counter, 'nowhere', seat)),
      );
    } else if (o.pay) pay = o.pay(price(it), it);
    else if (o.counter) pay = transfer(price(it), o.counter, seat, 'supply', 'error');
    else throw new Error('market buy: give counter (one money) or pay (your own payment), or set fee on the display');
    return seq(
      let_(pin, item),
      when(not(isNull(it)), seq(
        pay,
        // Price and fees are read before the item moves; take pins it again and moves it.
        take(it, to, { at: o.at, refill: o.refill }),
      )),
    );
  };

  const affordable: Display['affordable'] = (seat, counter, where) =>
    filter(cards(z), (c) => (where ? and(le(price(c), counterOf(counter, seat)), where(c)) : le(price(c), counterOf(counter, seat))));

  const choose: Display['choose'] = (seat, bind, o = {}) => {
    const from = items(o.line);
    return prompt(seat, chooseComponent(o.where ? filter(from, o.where) : from), bind, { label: o.label ?? `${name}-choose`, ifNone: 'skip' });
  };

  const reserve: Display['reserve'] = (seat, item, o = {}) => {
    const rz = zone(o.zone ?? 'reserved', seat);
    const room = o.limit === undefined ? (lit(true) as E<boolean>) : lt(count(cards(rz)), o.limit);
    return seq(
      let_(pin, item),
      when(and(not(isNull($<Maybe<Comp>>(pin))), room), seq(
        move($<Comp>(pin), rz),
        // Taken face up from the display: everyone still knows which item it is.
        peek($<Comp>(pin), seats()),
        ...(o.then ? [o.then] : []),
        ...(o.refill === false ? [] : [refill()]),
      )),
    );
  };

  const wipe: Display['wipe'] = (to, o = {}) => seq(
    o.line === undefined ? moveAll(z, to, o.at ?? 'top') : move(items(o.line), to, o.at ?? 'top'),
    refill(),
  );

  const wipeWhile: Display['wipeWhile'] = (c, to, o = {}) => {
    const label = `${name}-wipe`;
    return loop(seq(when(not(c), brk(label)), wipe(to, { at: o.at })), { label, max: o.max ?? 3 });
  };

  const drop: Display['drop'] = (to, o = {}) => take(slot(o.slot ?? 1, o.line ?? 1), to, { at: o.at });

  const empty = (): E<Num> => {
    let total: E<Num> = lit(0) as E<Num>;
    for (const l of lineNos) total = add(total, sub(num(lines[l - 1].size), count(items(l)))) as E<Num>;
    return total;
  };

  return {
    name, zone: z, lines: lines.length,
    zones: () => [{ name, shape: 'row', visibility: opts.visibility ?? 'public' }],
    items, slot, slotOf, lineOf, has, refill, slide: slideAll, take, price, affordable, choose, buy, reserve, wipe, wipeWhile, drop, empty,
  };
}

/**
 * A face-up row that refills from one source: "lay out five cards face up;
 * when a card is taken, replace it from the deck" (fill: 'inPlace', the
 * default), or "slide the remaining cards toward the deck and add a new one
 * at the end" (fill: 'slide'). costs: [0, 1, 2, 3] when the price grows with
 * the slot; fee when coins are left on the items passed over.
 */
export function row(opts: DisplayOpts & { from: E<Zone>; size: Val<Num> }): Display {
  const { from, size, ...rest } = opts;
  return display([{ from, size }], rest);
}

/**
 * A tiered display: several lines, each refilled from its own deck ("four
 * cards of each level face up"; near and far quests). Lines count from 1 in
 * the order given.
 */
export function tiers(levels: DisplayLine[], opts: DisplayOpts = {}): Display {
  return display(levels, { name: opts.name ?? 'tiers', ...opts });
}

/**
 * A per-seat reserve: items held for later (a reserved card, a claimed quest
 * waiting to be completed). Only its holder sees it; items reserved face up
 * from a display stay known to everyone. open: true shows it to everyone.
 */
export function reserveZone(name = 'reserved', opts: { open?: boolean } = {}): ZoneDef {
  return { name, shape: 'set', visibility: opts.open ? 'public' : 'owner', perSeat: true };
}

/** Reserve blind from the top of a deck into the seat's reserve (skipped when it is full or the deck is empty). */
export function reserveTop(seat: E<Seat>, deck: E<Zone>, opts: { zone?: string; limit?: number; then?: Stmt } = {}): Stmt {
  const rz = zone(opts.zone ?? 'reserved', seat);
  const ok = opts.limit === undefined ? not(isEmpty(cards(deck))) : and(not(isEmpty(cards(deck))), lt(count(cards(rz)), opts.limit));
  return when(ok, seq(move(top(deck), rz), ...(opts.then ? [opts.then] : [])));
}

/** Whether a seat's reserve has room (for offering the reserve action). */
export const canReserve = (seat: E<Seat>, limit: number, zoneName = 'reserved'): E<boolean> => lt(count(cards(zone(zoneName, seat))), limit);
