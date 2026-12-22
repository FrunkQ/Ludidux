// Cards attached round a host card: a tree with animals on its four sides, a
// building with materials under it, a character with gear, a ship with crew.
//
// Rulebooks say: attach to, tuck under, slide beneath, place on the left side
// of, "each side holds one card", "any number of these may share a place",
// "the card opposite", "a tree with a card on all four sides", "on the same
// host", "place it under a card you already have".
//
// A host is any component in one of the zones named (`hosts`); each side is a
// zone of its own on every host, so an attached card stays with its host
// wherever that goes and belongs to whoever has the host. How many fit on a
// side is one by default; `room` makes it more, and `share` lets a card join an
// occupied side (the cards that say they may share). A card lying face down can
// be a host too: put its zone in `hosts`.
//
//   zones: [...A.zones(), ...]            one zone per side per host
//   A.open(seat, side, card)              the places on that side free for this card
//   A.attach(seat, card, { side, use })   the seat picks a place; the card goes there
//   A.all(seat) / A.attached(seat)        everything in the seat's area, hosts and attached, for scoring
//   A.on(host), A.at(host, side), A.host(c), A.full(host), A.sharing(c), A.across(c, 'left', 'right')
//
// Attached cards can carry abilities: list the hosts' zones and A.sideNames in
// the abilities helper's inPlay.
//
// Design calls (made here, Alex may change them): a card with a choice of uses
// is attached first and shows its chosen use straight after, so `share` reads
// the chosen use's numbers from the unplayed card; attached cards keep their
// turn, tokens and chosen use if they move to another side.

import type { Stmt, ZoneDef } from '@ludidux/core';
import {
  $, and, any, cards, chooseZone, cond, count, eq, filter, flat, has, hostOf, isEmpty, isNull, let_, list, lit, lt, map, move, not, or, orElse, prompt, prop, seq, typeOf, when, zone, zoneOf,
  ne, type Comp, type E, type List, type Maybe, type Num, type Seat, type Val, type Zone,
} from '../builders.js';
import { read, show, type UseRead } from './uses.js';

export interface AttachConfig {
  /** Per-seat zones whose components can be hosts (a tableau; a face-down zone for blank hosts). */
  hosts: string[];
  /** Types that can be hosts at some time. A card that can become a host (laid face down) must be named too. */
  types: string[];
  /** Zone names for the sides or places on a host, in order. Sides are numbered from 1. Default top, bottom, left, right. */
  sides?: string[];
  /** Most cards on one side of a host. Default 1. */
  room?: (host: E<Comp>, side: number) => E<Num>;
  /** May this card join a side that is already full? read gives the numbers of the use being played. */
  share?: (read: UseRead, there: E<List<Comp>>, host: E<Comp>) => E<boolean>;
  /** May this card go on this host at all (a host of the right kind)? */
  fits?: (read: UseRead, host: E<Comp>, side: number) => E<boolean>;
  /** Who can see attached cards. Default public. */
  visibility?: ZoneDef['visibility'];
}

export function define(cfg: AttachConfig) {
  const sides = cfg.sides ?? ['top', 'bottom', 'left', 'right'];
  const bySide = <V>(f: (name: string, no: number) => E<V>): E<V>[] => sides.map((n, i) => f(n, i + 1));
  const sideZone = (host: E<Comp>, name: string) => zone(name, { of: host });

  /** A seat's hosts. */
  const hosts = (seat: E<Seat>): E<List<Comp>> => {
    const all = cfg.hosts.length === 1 ? cards(zone(cfg.hosts[0], seat)) : flat(list(...cfg.hosts.map((z) => cards(zone(z, seat)))));
    return filter(all, (c) => has(list(...cfg.types.map((t) => lit(t))), typeOf(c)));
  };
  const on = (host: E<Comp>): E<List<Comp>> => flat(list(...bySide((n) => cards(sideZone(host, n)))));
  const attached = (seat: E<Seat>): E<List<Comp>> => flat(map(hosts(seat), on));

  const placeOk = (rd: UseRead, host: E<Comp>, name: string, no: number): E<boolean> => {
    const there = cards(sideZone(host, name));
    const room = lt(count(there), cfg.room ? cfg.room(host, no) : 1);
    return and(...(cfg.fits ? [cfg.fits(rd, host, no)] : []), cfg.share ? or(room, cfg.share(rd, there, host)) : room);
  };
  /** The places on a side (its number, or a value read from the card) free for a card. use: the use being played, for a card with several. */
  const open = (seat: E<Seat>, side: Val<Num>, c: E<Comp>, use?: number): E<List<Zone>> => {
    const rd: UseRead = use === undefined ? (n) => prop(c, n) : read(c, use);
    return flat(list(...bySide((name, no) =>
      cond<List<Zone>>(eq(side, no), map(filter(hosts(seat), (h) => placeOk(rd, h, name, no)), (h) => sideZone(h, name)), list<Zone>()))));
  };
  const everyPlace = (seat: E<Seat>): E<List<Zone>> => flat(list(...bySide((name) => map(hosts(seat), (h) => sideZone(h, name)))));
  const host = (c: E<Comp>): E<Maybe<Comp>> => hostOf(zoneOf(c));

  return {
    sideNames: sides,
    /** Zones to declare: one per side on every host. */
    zones: (): ZoneDef[] => sides.map((name) => ({ name, shape: 'set', visibility: cfg.visibility ?? 'public', on: cfg.types, keep: ['turn', 'marks', 'side'] })),
    hosts,
    on,
    attached,
    /** Everything in a seat's area: its hosts and all that is attached to them. */
    all: (seat: E<Seat>): E<List<Comp>> => flat(list(hosts(seat), attached(seat))),
    /** What is on one side of a host. */
    at: (h: E<Comp>, side: string): E<List<Comp>> => cards(sideZone(h, side)),
    /** The host a card is attached to (null when it is not attached). */
    host,
    /** The other cards on the same side of the same host. */
    sharing: (c: E<Comp>): E<List<Comp>> => filter(cards(zoneOf(c)), (x) => ne(x, c)),
    /** What is on the other of two facing sides ('left', 'right') of the same host. */
    across: (c: E<Comp>, a: string, b: string): E<List<Comp>> => {
      const h = host(c) as E<Comp>;
      return cond<List<Comp>>(isNull(h), list<Comp>(), cond<List<Comp>>(eq(zoneOf(c), sideZone(h, a)), cards(sideZone(h, b)), cards(sideZone(h, a))));
    },
    /** Has a host something on every side? */
    full: (h: E<Comp>): E<boolean> => and(...bySide((n) => not(isEmpty(cards(sideZone(h, n)))))),
    /** Is a card on this side of its host? */
    isOn: (c: E<Comp>, side: string): E<boolean> => {
      const h = host(c) as E<Comp>;
      return cond<boolean>(isNull(h), false, any(cards(sideZone(h, side)), (x) => eq(x, c)));
    },
    open,
    /**
     * The seat picks a free place on a side and the card goes there. use: a card
     * with several uses shows that one from now on (the number
     * uses.choose hands over; most = the most uses any card has). Does nothing when no place
     * is free: offer only cards with open places.
     */
    attach(seat: E<Seat>, c: E<Comp>, opts: { side: string | ((read: UseRead) => E<Num>); use?: Val<Num>; most?: number; then?: (c: E<Comp>, host: E<Comp>) => Stmt }): Stmt {
      const side = (rd: UseRead): Val<Num> => (typeof opts.side === 'string' ? sides.indexOf(opts.side) + 1 : opts.side(rd));
      if (typeof opts.side === 'string' && !sides.includes(opts.side)) throw new Error(`attach: no side "${opts.side}" (${sides.join(', ')})`);
      const card = $<Comp>('attachCard'), use = $<Num>('attachUse'), place = $<Zone>('attachPlace');
      const places = opts.use === undefined
        ? open(seat, side((n) => prop(card, n)), card)
        : flat(list(...Array.from({ length: opts.most ?? 2 }, (_, i) => cond<List<Zone>>(eq(use, i + 1), open(seat, side(read(card, i + 1)), card, i + 1), list<Zone>()))));
      return seq(
        let_('attachCard', c),
        ...(opts.use === undefined ? [] : [let_('attachUse', opts.use)]),
        // Checked before asking, and the list falls back to every place: the card may still be hidden, and on the other seats' phones a stand-in for it may fit nowhere.
        when(not(isEmpty(places)), seq(
          prompt(seat, chooseZone(orElse(places, everyPlace(seat))), 'attachPlace', { label: 'choose where' }),
          move(card, place), ...(opts.use === undefined ? [] : [show(card, use)]), ...(opts.then ? [opts.then(card, hostOf(place) as E<Comp>)] : []),
        )),
      );
    },
  };
}
