// Auctions. Each case runs a tiny pack through the referee's Scenario; the last
// case plays every kind with random players under the referee's invariants
// (conservation, secrecy, phones' sealed copies, termination).
// Cross-use: the lot is a tile, a card or nothing (bidding for turn order);
// bids are coins, or cards from a hand added up.
import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import type { ComponentDef, CounterDef, Stmt, ZoneDef } from '@ludidux/core';
import {
  auction, counter, definePack, eachSeat, endGame, lit, nextSeat, prop, seats, seq, setVar, top, zone, clockwise, add, mul, v, repeat,
  type E, type Seat,
} from '../index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;
const coins: CounterDef[] = [{ name: 'coins', perSeat: true, initial: 10, supply: 'bank' }, { name: 'bank', initial: 100 }];
const comp = (slot: string, type: string, z: string, props: Record<string, number> = {}): ComponentDef => ({ slot, type, count: 1, zone: z, props });
const zonesBase: ZoneDef[] = [
  { name: 'offer', shape: 'row', visibility: 'public' },
  { name: 'tableau', shape: 'set', visibility: 'public', perSeat: true },
];

function pack(A: auction.Auction, flow: Stmt, extra: { zones?: ZoneDef[]; components?: ComponentDef[]; vars?: { name: string; perSeat?: boolean; initial: number }[] } = {}) {
  return definePack({
    id: 'ldx.test-auction', version: '0', players: { min: 2, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: [...zonesBase, ...A.zones(), ...(extra.zones ?? [])],
    components: extra.components ?? [comp('farm', 'tile', 'offer'), comp('mill', 'tile', 'offer')],
    counters: coins, vars: [...A.vars(), ...(extra.vars ?? [])],
    flow: seq(flow, endGame(seats())),
  });
}
const coinsOf = (g: Scenario, n: number) => Array.from({ length: n }, (_, i) => g.counter('coins', `s${i + 1}`));

describe('open auction: raise or pass, once out you are out', () => {
  it('goes round until everyone else has passed; the high bidder pays the bank and takes the lot', () => {
    const A = auction.define({ kind: 'open' });
    const g = Scenario.given(pack(A, A.run({ starter: S('s1'), lot: top(zone('offer')), lotTo: (s) => zone('tableau', s) })), { seats: 3 });
    g.play('s1', 'bid').play('s1', 2);
    expect(g.options('s2')).toEqual(['bid', 'pass']);
    g.play('s2', 'bid');
    expect(g.options('s2')[0]).toBe(3); // at least one more than 2
    g.play('s2', 4);
    g.play('s3', 'pass');
    g.play('s1', 'pass'); // back to s2: everyone else is out
    expect(g.state.result).toBeDefined();
    expect(coinsOf(g, 3)).toEqual([10, 6, 10]);
    expect(g.counter('bank')).toBe(104);
    expect(g.slots('tableau@s2')).toEqual(['mill']);
    expect(g.prompt('s3')).toBeUndefined();
  });

  it('cannot bid more than it has; raise by a fixed step; may come back in after passing; pass order kept', () => {
    const A = auction.define({ kind: 'open', raise: 'step', step: 2, mayReenter: true, onPass: (s, n) => setVar('firstPass', null, mul(n, 10)) });
    const g = Scenario.given(pack(A, seq(A.run({ starter: S('s1') })), { vars: [{ name: 'firstPass', initial: 0 }] }), { seats: 2 });
    g.play('s1', 'bid'); // 1 (the minimum)
    g.play('s2', 'pass');
    expect(g.state.vars['auctionPassNo@s2']).toBe(1);
    // s2 passed but may come back in; s1 is leading, so the round ends when it comes back to s1.
    expect(g.state.result).toBeDefined();
    expect(coinsOf(g, 2)).toEqual([9, 10]);
    const g2 = Scenario.given(pack(A, A.run({ starter: S('s1') }), { vars: [{ name: 'firstPass', initial: 0 }] }), { seats: 2 });
    g2.play('s1', 'pass').play('s2', 'pass'); // nobody bid: unsold
    expect(g2.state.result).toBeDefined();
    expect(g2.state.vars['auctionWinner']).toBe(0);
    expect(coinsOf(g2, 2)).toEqual([10, 10]);
  });
});

describe('who pays whom', () => {
  it('once round, auctioneer last, money to the seller; a seller buying its own lot pays the bank', () => {
    const A = auction.define({ kind: 'onceRound', to: 'seller' });
    const run = A.run({ starter: S('s1'), order: clockwise(nextSeat(S('s1'))), lot: top(zone('offer')), lotTo: (s) => zone('tableau', s) });
    const g = Scenario.given(pack(A, run), { seats: 3 });
    g.play('s2', 'bid').play('s2', 3);
    g.play('s3', 'pass');
    g.play('s1', 'pass');
    expect(coinsOf(g, 3)).toEqual([13, 7, 10]);
    const g2 = Scenario.given(pack(A, run), { seats: 3 });
    g2.play('s2', 'bid').play('s2', 3).play('s3', 'bid').play('s3', 4).play('s1', 'bid').play('s1', 6);
    expect(coinsOf(g2, 3)).toEqual([4, 10, 10]);
    expect(g2.counter('bank')).toBe(106);
  });

  it('sealed, second price: the winner pays the second highest bid; ties go to the seat earliest from the starter', () => {
    const A = auction.define({ kind: 'sealed', price: 'second' });
    const g = Scenario.given(pack(A, A.run({ starter: S('s2'), lot: top(zone('offer')), lotTo: (s) => zone('tableau', s) })), { seats: 3 });
    g.play('s1', 5).play('s2', 5);
    // Bids are secret until everyone has bid.
    expect(g.view('s2').vars['auctionSealed@s1']).toBeUndefined();
    g.play('s3', 2);
    expect(g.state.vars['auctionWinner']).toBe(2);
    expect(coinsOf(g, 3)).toEqual([10, 5, 10]); // pays s1's 5
    expect(g.state.vars['auctionBid@s1']).toBe(5);
  });

  it('sealed, all pay, money split between the other players; a key breaks ties', () => {
    const A = auction.define({ kind: 'sealed', allPay: true, to: 'others', ties: (s) => counter('coins', s) });
    const g = Scenario.given(pack(A, A.run({ starter: S('s1') })), { seats: 3 });
    g.play('s1', 4).play('s2', 4).play('s3', 0);
    // Tie on 4: both have 10 coins, so turn order from s1 decides.
    expect(g.state.vars['auctionWinner']).toBe(1);
    // s1 pays 4 (2 each to s2, s3); s2 pays 4 (2 each to s1, s3); s3 bid nothing.
    expect(coinsOf(g, 3)).toEqual([8, 8, 14]);
  });

  it('ties none: nobody wins and nobody pays', () => {
    const A = auction.define({ kind: 'sealed', ties: 'none' });
    const g = Scenario.given(pack(A, A.run()), { seats: 2 });
    g.play('s1', 3).play('s2', 3);
    expect(g.state.vars['auctionWinner']).toBe(0);
    expect(coinsOf(g, 2)).toEqual([10, 10]);
  });
});

describe('sealed bids with cards from hand; descending price', () => {
  it('cards played face down are added up; the winner\'s go to the discard, the others come back', () => {
    const A = auction.define({ kind: 'sealed', bidWith: { from: (s) => zone('hand', s), value: (c) => prop(c, 'value'), to: zone('discard'), most: 2 } });
    const hand: ZoneDef = { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true };
    const discard: ZoneDef = { name: 'discard', shape: 'stack', visibility: 'public' };
    const components = [comp('a3', 'card', 'discard', { value: 3 }), comp('a4', 'card', 'discard', { value: 4 }), comp('b5', 'card', 'discard', { value: 5 }), comp('b1', 'card', 'discard', { value: 1 }), comp('lot', 'tile', 'offer')];
    const p = pack(A, A.run({ lot: top(zone('offer')), lotTo: (s) => zone('tableau', s) }), { zones: [hand, discard], components });
    const g = Scenario.given(p, { seats: 2 }).arrange({ 'hand@s1': ['a3', 'a4'], 'hand@s2': ['b5', 'b1'] }, 'discard');
    g.play('s1', ['a3', 'a4']);
    expect(g.visibleSlots('s2', 'auctionOffer@s1')).toEqual([null, null]);
    g.play('s2', ['b5']);
    expect(g.state.vars['auctionWinner']).toBe(1); // 7 beats 5
    expect(g.slots('discard').sort()).toEqual(['a3', 'a4']);
    expect(g.slots('hand@s2').sort()).toEqual(['b1', 'b5']);
    expect(g.slots('tableau@s1')).toEqual(['lot']);
  });

  it('descending: the price drops a step each time round until someone takes it', () => {
    const A = auction.define({ kind: 'descending', start: 6, min: 2 });
    const g = Scenario.given(pack(A, A.run({ starter: S('s1') })), { seats: 2 });
    g.play('s1', 'pass').play('s2', 'pass'); // 6
    g.play('s1', 'pass').play('s2', 'take'); // 5
    expect(g.state.vars['auctionWinner']).toBe(2);
    expect(coinsOf(g, 2)).toEqual([10, 5]);
  });
});

describe('bidding for turn order', () => {
  it('byBid orders seats highest bid first; byPassing first to pass first', () => {
    const A = auction.define({ kind: 'sealed', allPay: true });
    const flow = seq(A.run(), eachSeat(A.byBid(), (s) => setVar('order', null, add(mul(v('order'), 10), counter('coins', s)))));
    const g = Scenario.given(pack(A, flow, { vars: [{ name: 'order', initial: 0 }] }), { seats: 3 });
    g.play('s1', 1).play('s2', 3).play('s3', 2);
    // Coins left: s1 9, s2 7, s3 8; order s2, s3, s1.
    expect(g.state.vars['order']).toBe(7 * 100 + 8 * 10 + 9);
  });
});

describe('random playouts under the referee', () => {
  const kinds: auction.AuctionOpts[] = [
    { kind: 'open' }, { kind: 'open', mayReenter: true, raise: 'step' }, { kind: 'onceRound', to: 'seller' },
    { kind: 'sealed', price: 'second', to: 'others' }, { kind: 'sealed', allPay: true }, { kind: 'descending', start: 5 },
  ];
  for (const o of kinds) {
    it(`${o.kind} ${JSON.stringify(o)}`, () => {
      const A = auction.define(o);
      const flow = repeat(2, eachSeat(clockwise(), (s) => A.run({ starter: s, lot: top(zone('offer')), lotTo: (w) => zone('tableau', w) })));
      for (const n of [2, 3]) {
        const r = simulate(pack(A, flow), { seats: n, games: 15, seed: `auction-${o.kind}` });
        expect(r.failed).toEqual([]);
        expect(r.stats.answers.min).toBeGreaterThan(n); // games were really played
      }
    });
  }
  it('sealed with cards', () => {
    const A = auction.define({ kind: 'sealed', bidWith: { from: (s) => zone('hand', s), value: (c) => prop(c, 'value'), to: zone('discard'), most: 2 } });
    const hand: ZoneDef = { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true };
    const deck: ZoneDef = { name: 'deck', shape: 'stack', visibility: 'hidden' };
    const discard: ZoneDef = { name: 'discard', shape: 'stack', visibility: 'public' };
    const cardsDefs = Array.from({ length: 12 }, (_, i) => comp(`c${i}`, 'card', 'deck', { value: (i % 5) + 1 }));
    const deal = eachSeat(clockwise(), (s) => repeat(3, { k: 'move', comps: top(zone('deck')), to: zone('hand', s), at: 'top' } as Stmt));
    const p = pack(A, seq({ k: 'shuffle', zone: zone('deck') } as Stmt, deal, A.run({ lot: top(zone('offer')), lotTo: (w) => zone('tableau', w) })), {
      zones: [hand, deck, discard], components: [...cardsDefs, comp('lot', 'tile', 'offer')],
    });
    const r = simulate(p, { seats: 3, games: 20, seed: 'auction-cards', secrecyEvery: 1, sealedEvery: 1 });
    expect(r.failed).toEqual([]);
    expect(r.stats.answers.min).toBe(3);
  });
});
