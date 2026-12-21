// Auctions and bidding. Rulebooks say auction, bid, bidding war, raise, outbid,
// "pass or raise", "once you pass you are out", "each player may bid once",
// "highest bidder takes it", "bid in secret, reveal at the same time", "hidden
// bid in your fist", "the price drops until someone takes it", "everyone pays
// what they bid", "the money goes to the player who auctioned it", "bid for turn
// order", "the first player to pass goes first next round".
//
// Underneath it is one thing: seats name numbers (bids) in some order, one seat
// wins, and a set amount moves from named payers to a named place. What is
// auctioned (the lot) can be any component or list of components (a card, a
// tile, a share, a building, a die) or nothing at all (bidding for turn order or
// for the first player). Bids are paid in a counter (coins, money, points) by
// `transfer`, through your own payment (`pay`, e.g. the resources helper), or
// with components (cards played from hand face down, their values added up).
//
// Kinds:
//   open        "going round": in turn, each seat raises the high bid or
//               passes, until everyone else has passed (default: once out, out)
//   onceRound   each seat bids once in turn, beating the high bid, or passes
//   sealed      everyone bids at once in secret; bids are revealed together
//   descending  the price starts high and drops a step at a time; the first
//               seat to take it pays that price (Dutch auction)
//
// Who pays what to whom:
//   price   'highest' (the winner pays their bid) or 'second' (sealed: the
//           second highest bid, or the minimum when nobody else bid)
//   allPay  every seat that bid pays its own bid, winner or not
//   to      'supply' (the bank, default), 'nowhere', 'seller' (the seat that put
//           the lot up; a seller buying its own lot pays the bank), 'others'
//           (split evenly between the other seats, the remainder to the bank),
//           or a function giving a seat
//
// Design calls (made here, Alex may change them): ties in a sealed auction go
// to the seat earliest in turn order from the starter unless `ties` says
// otherwise; a seat can never bid more than it can pay (`most`, by default its
// money); in a sealed auction 0 is "no bid" and a bid under the minimum counts
// as no bid; bidding with components is sealed only; when nobody bids, nobody
// pays and `unsold` runs (the lot stays where it is).
//
// Results stay readable after the auction: winner(), price(), bidOf(seat),
// passOrder(seat) (1 = the first to pass) and byBid() (an order, highest bid
// first) for turn order set by bids or by passing.

import type { Order, Stmt, ZoneDef } from '@ludidux/core';
import {
  $, add, allSeats, and, best, brk, cards, chooseComponent, chooseNumber, chooseOption, clockwise, cond, count, counter, div, eachSeat, emit, eq,
  filter, first, forEach, ge, gt, isNull, le, let_, list, lit, loop, lt, max, mod, move, ne, nil, not, nth, or, prompt, reveal, seatCount, seats, seq,
  setVar, sub, sum, transfer, v, when, zone, byKey,
  type Comp, type E, type List, type Maybe, type Num, type Seat, type TransferPlace, type Zone,
} from '../builders.js';
import { seatNo } from './workers.js';

const T = lit(true) as E<boolean>;
/** The seat with this seat number (1 = the first seat). */
const seatAt = (k: E<Num>): E<Seat> => nth(seats(), sub(k, 1)) as unknown as E<Seat>;
const num = (n: number | E<Num>): E<Num> => (typeof n === 'number' ? (lit(n) as unknown as E<Num>) : n);
const minOf = (a: E<Num>, b: E<Num>): E<Num> => cond<Num>(lt(a, b), a, b);

export type AuctionKind = 'open' | 'onceRound' | 'sealed' | 'descending';

export interface AuctionOpts {
  /** Prefix for the auction's vars and prompt labels (default 'auction'). Two auctions in one pack need two names. */
  name?: string;
  /** How bidding goes (default 'open'). */
  kind?: AuctionKind;
  /** The counter bids are paid in (default 'coins'). */
  money?: string;
  /** Your own payment instead of a transfer of `money` (the resources helper: (seat, n, to) => R.pay(seat, { coins: n }, { to })). */
  pay?: (seat: E<Seat>, amount: E<Num>, to: TransferPlace) => Stmt;
  /** The most a seat may bid (default: its `money` counter; with `bidWith`, all its components). */
  most?: (seat: E<Seat>) => E<Num>;
  /** Lowest opening bid (default 1). In a descending auction, the floor: below it the lot goes unsold. */
  min?: number | E<Num>;
  /** A raise is at least this much over the high bid (default 1); in a descending auction, how much the price drops each step. */
  step?: number;
  /** open/onceRound: 'any' (the seat names its bid) or 'step' (a bid is always the high bid plus step). Default 'any'. */
  raise?: 'any' | 'step';
  /** open: a seat that passed may bid again when its turn comes round (default false: once you pass you are out). */
  mayReenter?: boolean;
  /** sealed: a seat must bid at least the minimum (no passing). */
  mustBid?: boolean;
  /** descending: the starting price. */
  start?: number | E<Num>;
  /** What the winner pays: 'highest' (own bid, default) or 'second' (sealed only: the second highest bid). */
  price?: 'highest' | 'second';
  /** Every seat that bid pays its own bid, winner or not. */
  allPay?: boolean;
  /** Where payments go (default 'supply'). */
  to?: 'supply' | 'nowhere' | 'seller' | 'others' | ((payer: E<Seat>) => E<Seat>);
  /** sealed: who wins a tied top bid: 'order' (earliest in turn order from the starter, default), 'none' (nobody wins), or a key (highest wins, then order). */
  ties?: 'order' | 'none' | ((seat: E<Seat>) => E<Num>);
  /** Which seats take part (seats that already won a lot this round, seats with too little money). Default all. */
  eligible?: (seat: E<Seat>) => E<boolean>;
  /** Run for the winner after paying (default: the lot moves to lotTo, if given). */
  onWin?: (seat: E<Seat>, price: E<Num>) => Stmt;
  /** Run when a seat passes for the first time; n = 1 for the first seat to pass ("the first to pass takes the cheapest lot"). */
  onPass?: (seat: E<Seat>, n: E<Num>) => Stmt;
  /** Run when nobody bids. */
  unsold?: Stmt;
  /**
   * sealed: bid with components instead of money. The seat picks some from its zone face down (`most` of them at
   * most, default 4); the bid is the sum of `value`. The winner's go to `to` (paid); the others' go back unless allPay.
   */
  bidWith?: { from: (seat: E<Seat>) => E<Zone>; value: (c: E<Comp>) => E<Num>; to: E<Zone>; most?: number };
  /** Safety bound on bidding rounds (default 500). */
  maxRounds?: number;
}

export interface RunOpts {
  /** The seat that bids first (open, onceRound, descending) and from which ties are counted (default the first seat). */
  starter?: E<Seat>;
  /** Bidding order (default clockwise from the starter). Auctioneer last: clockwise(nextSeat(auctioneer)). */
  order?: Order;
  /** The seat that put the lot up, paid when `to` is 'seller' (default the starter). */
  seller?: E<Seat>;
  /** What is auctioned (pinned once at the start). */
  lot?: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>;
  /** Where the lot goes for the winner (default: nowhere; use onWin for more). */
  lotTo?: (seat: E<Seat>) => E<Zone>;
}

export interface Auction {
  /** Vars to declare in the pack. */
  vars(): { name: string; perSeat: boolean; initial: number; visibility?: 'public' | 'owner' }[];
  /** Zones to declare (only with bidWith: each seat's face-down bid). */
  zones(): ZoneDef[];
  /** One whole auction: bidding, then payment, then the lot to the winner. */
  run(opts?: RunOpts): Stmt;
  /** The winner of the last auction (null when unsold). */
  winner(): E<Maybe<Seat>>;
  /** Whether a seat won the last auction. */
  won(seat: E<Seat>): E<boolean>;
  /** What the winner paid in the last auction (0 when unsold). */
  price(): E<Num>;
  /** A seat's bid in the last auction (its last bid in an open auction; 0 = none). */
  bidOf(seat: E<Seat>): E<Num>;
  /** When a seat passed in the last auction: 1 = first to pass, 0 = never passed. */
  passOrder(seat: E<Seat>): E<Num>;
  /** Turn order by bids: highest first (or lowest with { lowest: true }); equal bids keep seat order. */
  byBid(opts?: { lowest?: boolean }): Order;
  /** Turn order by passing: the first seat to pass goes first (or last with { reverse: true }); seats that never passed go after. */
  byPassing(opts?: { reverse?: boolean }): Order;
  /** The lot of the auction being run (inside onWin and unsold). */
  lot: E<Comp>;
}

/** An auction: open, once round, sealed or descending; who pays what to whom; results kept for turn order. */
export function define(opts: AuctionOpts = {}): Auction {
  const name = opts.name ?? 'auction';
  const kind = opts.kind ?? 'open';
  const money = opts.money ?? 'coins';
  const step = opts.step ?? 1;
  const minBid = num(opts.min ?? 1);
  if (opts.bidWith && kind !== 'sealed') throw new Error(`auction ${name}: bidWith (bidding with components) works with kind 'sealed' only`);
  if (opts.price === 'second' && kind !== 'sealed') throw new Error(`auction ${name}: price 'second' works with kind 'sealed' only`);
  if (opts.bidWith && opts.price === 'second') throw new Error(`auction ${name}: price 'second' cannot be paid with components`);
  if (kind === 'descending' && opts.start === undefined) throw new Error(`auction ${name}: a descending auction needs start (the opening price)`);

  const V = {
    high: `${name}High`, lead: `${name}Lead`, winner: `${name}Winner`, price: `${name}Price`, out: `${name}Out`, passNo: `${name}PassNo`,
    passes: `${name}Passes`, quiet: `${name}Quiet`, bid: `${name}Bid`, sealed: `${name}Sealed`, seller: `${name}Seller`, starter: `${name}Starter`, n: `${name}Seats`,
  };
  const L = { act: `${name}Act`, amt: `${name}Amt`, lot: `${name}Lot`, offer: `${name}Offer`, loop: `${name}-bidding` };
  const g = (k: string) => v<Num>(k) as E<Num>;
  const ps = (k: string, s: E<Seat>) => v<Num>(k, s) as E<Num>;
  const eligible = (s: E<Seat>): E<boolean> => (opts.eligible ? opts.eligible(s) : T);
  const offerZone = (s: E<Seat>) => zone(L.offer, s);
  const most = (s: E<Seat>): E<Num> => (opts.most ? opts.most(s) : opts.bidWith ? lit(1e9) as unknown as E<Num> : counter(money, s));
  /** Turn-order distance from the starter (0 = the starter). */
  const dist = (s: E<Seat>): E<Num> => mod(add(sub(seatNo(s), g(V.starter)), seatCount()), seatCount());

  // ---------------------------------------------------------------- payment
  const payOne = (payer: E<Seat>, amount: E<Num>, to: TransferPlace): Stmt =>
    opts.pay ? opts.pay(payer, amount, to) : transfer(amount, money, payer, to);
  const settle = (payer: E<Seat>, amount: E<Num>): Stmt => {
    const to = opts.to ?? 'supply';
    let body: Stmt;
    if (to === 'supply' || to === 'nowhere') body = payOne(payer, amount, to);
    else if (to === 'seller') {
      body = when(eq(seatNo(payer), g(V.seller)), payOne(payer, amount, 'supply'), payOne(payer, amount, seatAt(g(V.seller))));
    } else if (to === 'others') {
      const share = div(amount, sub(seatCount(), 1));
      body = seq(
        forEach(filter(seats(), (s) => ne(s, payer)), (s) => when(gt(share, 0), payOne(payer, share, s))),
        when(gt(mod(amount, sub(seatCount(), 1)), 0), payOne(payer, mod(amount, sub(seatCount(), 1)), 'supply')),
      );
    } else body = payOne(payer, amount, to(payer));
    return when(gt(amount, 0), body);
  };

  // ---------------------------------------------------------------- bidding steps
  const minNext = (): E<Num> => cond<Num>(eq(g(V.lead), 0), minBid, add(g(V.high), step));
  const canRaise = (s: E<Seat>) => le(minNext(), most(s));
  const pass = (s: E<Seat>): Stmt => seq(
    ...(opts.mayReenter ? [] : [setVar(V.out, s, 1)]),
    setVar(V.quiet, null, add(g(V.quiet), 1)),
    when(eq(ps(V.passNo, s), 0), seq(
      setVar(V.passes, null, add(g(V.passes), 1)),
      setVar(V.passNo, s, g(V.passes)),
      ...(opts.onPass ? [opts.onPass(s, ps(V.passNo, s))] : []),
    )),
  );
  const bid = (s: E<Seat>, amount: E<Num>): Stmt => seq(
    setVar(V.high, null, amount), setVar(V.lead, null, seatNo(s)), setVar(V.bid, s, amount), setVar(V.quiet, null, 0),
  );
  const turn = (s: E<Seat>): Stmt => seq(
    prompt(s, chooseOption(cond<List<string>>(canRaise(s), list<string>('bid', 'pass'), list<string>('pass'))), L.act, { label: `${name}-bid-or-pass` }),
    when(eq($<string>(L.act), 'pass'), pass(s), seq(
      opts.raise === 'step' ? let_(L.amt, minNext()) : prompt(s, chooseNumber(minNext(), most(s)), L.amt, { label: `${name}-bid` }),
      bid(s, $<Num>(L.amt)),
    )),
  );
  const inIt = (s: E<Seat>) => eq(ps(V.out, s), 0);

  const begin = (o: RunOpts, starter: E<Seat>): Stmt[] => [
    setVar(V.high, null, 0), setVar(V.lead, null, 0), setVar(V.winner, null, 0), setVar(V.price, null, 0),
    setVar(V.passes, null, 0), setVar(V.quiet, null, 0),
    setVar(V.starter, null, seatNo(starter)), setVar(V.seller, null, seatNo(o.seller ?? starter)),
    setVar(V.n, null, count(filter(seats(), eligible))),
    forEach(seats(), (s) => seq(setVar(V.out, s, cond<Num>(eligible(s), 0, 1)), setVar(V.passNo, s, 0), setVar(V.bid, s, 0))),
    ...(o.lot ? [let_(L.lot, o.lot as E<Comp>)] : []),
  ];

  // ---------------------------------------------------------------- the four kinds
  const openBidding = (order: Order): Stmt => loop(
    eachSeat(order, (s) => seq(
      // Back to the high bidder (everyone else passed), or a full round of passes with no bid: done.
      when(or(eq(g(V.lead), seatNo(s)), and(eq(g(V.lead), 0), ge(g(V.quiet), g(V.n)))), brk(L.loop)),
      when(inIt(s), turn(s)),
    )),
    { label: L.loop, max: opts.maxRounds ?? 500 },
  );
  const onceRound = (order: Order): Stmt => eachSeat(order, (s) => when(inIt(s), turn(s)));

  const sealedBidding = (): Stmt => {
    const lo = (s: E<Seat>) => (opts.mustBid ? minOf(minBid, most(s)) : (lit(0) as unknown as E<Num>));
    const choose = opts.bidWith
      ? (s: E<Seat>) => seq(
        prompt(s, chooseComponent(cards(opts.bidWith!.from(s)), { min: opts.mustBid ? 1 : 0, max: opts.bidWith!.most ?? 4 }), L.amt, { label: `${name}-sealed-bid` }),
        move($<List<Comp>>(L.amt), offerZone(s)),
      )
      : (s: E<Seat>) => seq(
        prompt(s, chooseNumber(lo(s), most(s)), L.amt, { label: `${name}-sealed-bid` }),
        setVar(V.sealed, s, $<Num>(L.amt)),
      );
    const valueOf = (s: E<Seat>): E<Num> => (opts.bidWith ? sum(cards(offerZone(s)), opts.bidWith.value) : ps(V.sealed, s));
    const valid = filter(seats(), (s) => and(inIt(s), ge(ps(V.bid, s), minBid), gt(ps(V.bid, s), 0)));
    const tops = best(valid, (s) => ps(V.bid, s));
    let pick: E<Maybe<Seat>>;
    if (opts.ties === 'none') pick = cond<Maybe<Seat>>(eq(count(tops), 1), first(tops), nil as E<Maybe<Seat>>);
    else if (typeof opts.ties === 'function') pick = first(best(best(tops, opts.ties), dist, { lowest: true }));
    else pick = first(best(tops, dist, { lowest: true }));
    const W = `${name}W`;
    const second = max(filter(valid, (s) => ne(seatNo(s), g(V.lead))), (s) => ps(V.bid, s));
    return seq(
      allSeats((s) => when(inIt(s), choose(s))),
      // Reveal together.
      ...(opts.bidWith ? [forEach(seats(), (s) => reveal(cards(offerZone(s))))] : []),
      forEach(seats(), (s) => seq(setVar(V.bid, s, cond<Num>(inIt(s), valueOf(s), 0)), ...(opts.bidWith ? [] : [setVar(V.sealed, s, 0)]))),
      emit('bidsRevealed'),
      let_(W, pick),
      when(not(isNull($<Maybe<Seat>>(W))), seq(
        setVar(V.lead, null, seatNo($<Seat>(W))),
        setVar(V.high, null, opts.price === 'second' ? cond<Num>(isNull(second), minBid, second as E<Num>) : ps(V.bid, $<Seat>(W))),
      )),
    );
  };

  const descending = (order: Order): Stmt => seq(
    setVar(V.price, null, num(opts.start!)),
    loop(seq(
      when(lt(g(V.price), minBid), brk(L.loop)),
      eachSeat(order, (s) => when(and(inIt(s), le(g(V.price), most(s))), seq(
        prompt(s, chooseOption(list<string>('take', 'pass')), L.act, { label: `${name}-take-at-price` }),
        when(eq($<string>(L.act), 'take'), seq(setVar(V.lead, null, seatNo(s)), setVar(V.high, null, g(V.price)), setVar(V.bid, s, g(V.price)), brk(L.loop))),
      ))),
      setVar(V.price, null, sub(g(V.price), step)),
    ), { label: L.loop, max: opts.maxRounds ?? 500 }),
  );

  // ---------------------------------------------------------------- after bidding
  const lotTo = (o: RunOpts) => (s: E<Seat>): Stmt => (o.lot && o.lotTo ? move($<List<Comp>>(L.lot), o.lotTo(s)) : seq());
  const finish = (o: RunOpts): Stmt[] => {
    const winner = seatAt(g(V.winner));
    const isWinner = (s: E<Seat>) => eq(seatNo(s), g(V.winner));
    // Components bid: the winner's are paid (and everyone's under allPay, when there is a winner); the rest go back.
    const paidOffer = (s: E<Seat>): E<boolean> => (opts.allPay ? ne(g(V.winner), 0) : isWinner(s));
    const payments: Stmt = opts.bidWith
      ? forEach(seats(), (s) => when(paidOffer(s), move(cards(offerZone(s)), opts.bidWith!.to), move(cards(offerZone(s)), opts.bidWith!.from(s))))
      : opts.allPay
        ? forEach(seats(), (s) => when(isWinner(s), settle(s, g(V.price)), settle(s, ps(V.bid, s))))
        : when(ne(g(V.winner), 0), settle(winner, g(V.price)));
    return [
      setVar(V.winner, null, g(V.lead)),
      setVar(V.price, null, cond<Num>(eq(g(V.lead), 0), 0, g(V.high))),
      payments,
      when(eq(g(V.winner), 0),
        opts.unsold ?? seq(),
        seq(
          emit('auctionWon', { seat: winner as never, price: g(V.price) as never }),
          opts.onWin ? opts.onWin(winner, g(V.price)) : lotTo(o)(winner),
        )),
    ];
  };

  const run: Auction['run'] = (o = {}) => {
    const starter = o.starter ?? (first(seats()) as unknown as E<Seat>);
    const order = o.order ?? clockwise(starter);
    const bidding = kind === 'open' ? openBidding(order) : kind === 'onceRound' ? onceRound(order) : kind === 'sealed' ? sealedBidding() : descending(order);
    return seq(...begin(o, starter), bidding, ...finish(o));
  };

  return {
    vars: () => [
      ...[V.high, V.lead, V.winner, V.price, V.passes, V.quiet, V.seller, V.starter, V.n].map((n) => ({ name: n, perSeat: false, initial: 0 })),
      ...[V.out, V.passNo, V.bid].map((n) => ({ name: n, perSeat: true, initial: 0 })),
      { name: V.sealed, perSeat: true, initial: 0, visibility: 'owner' as const },
    ],
    zones: () => (opts.bidWith ? [{ name: L.offer, shape: 'set', visibility: 'owner', perSeat: true }] : []),
    run,
    winner: () => cond<Maybe<Seat>>(eq(g(V.winner), 0), nil as E<Maybe<Seat>>, seatAt(g(V.winner)) as unknown as E<Maybe<Seat>>),
    won: (s) => and(ne(g(V.winner), 0), eq(seatNo(s), g(V.winner))),
    price: () => g(V.price),
    bidOf: (s) => ps(V.bid, s),
    passOrder: (s) => ps(V.passNo, s),
    byBid: (o = {}) => byKey((s) => ps(V.bid, s), { desc: !o.lowest }),
    byPassing: (o = {}) => byKey((s) => cond<Num>(eq(ps(V.passNo, s), 0), 1000, ps(V.passNo, s)), { desc: !!o.reverse }),
    lot: $<Comp>(L.lot),
  };
}
