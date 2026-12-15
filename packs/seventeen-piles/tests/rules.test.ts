import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import pack from '../pack.js';

const pile = (slot: string) => `pile-${slot}`;
const count = (g: Scenario, zone: string, slot: string) => g.slots(zone).filter((x) => x === slot).length;

/**
 * Two seats; s1 passes its first buy, so the game moves to s2's turn with the
 * hand and deck given here (deck listed bottom first, so the last card is drawn first).
 */
function s2Turn(hand: string[], deck: string[] = [], extra: Record<string, string[]> = {}) {
  const g = Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s2': hand, 'deck@s2': deck, 'discard@s2': [] }, 'box');
  g.play('s1', []);
  // Zones for the other seat (or the supply) are set once s1's turn is over.
  // (s2's zones are listed again, so arranging cannot take cards from them.)
  if (Object.keys(extra).length) g.arrange({ ...extra, 'hand@s2': hand, 'deck@s2': deck, 'discard@s2': [] }, 'box');
  return g;
}

describe('setup (R1, R2)', () => {
  it('gives each seat 7 one-coin and 3 one-point cards, five in hand', () => {
    const g = Scenario.given(pack, { seats: 3 });
    for (const s of ['s1', 's2', 's3']) {
      const owned = [...g.slots(`hand@${s}`), ...g.slots(`deck@${s}`), ...g.slots(`play@${s}`)];
      // s1 has already moved on to buying, so its treasures are in play.
      expect(g.slots(`hand@${s}`).length + g.slots(`play@${s}`).length).toBe(5);
      expect(owned.filter((x) => x === 't1')).toHaveLength(7);
      expect(owned.filter((x) => x === 'p1')).toHaveLength(3);
    }
  });
  it('sizes the supply by player count', () => {
    const two = Scenario.given(pack, { seats: 2 });
    expect([pile('t1'), pile('p1'), pile('p3'), pile('p6'), pile('m1')].map((z) => two.slots(z).length)).toEqual([46, 8, 8, 8, 10]);
    const four = Scenario.given(pack, { seats: 4 });
    expect([pile('t1'), pile('p1'), pile('p3'), pile('p6'), pile('m1')].map((z) => four.slots(z).length)).toEqual([32, 12, 12, 12, 30]);
    expect(four.slots(pile('a-c3'))).toHaveLength(10);
  });
});

describe('buying (R5, R6)', () => {
  it('plays every treasure and offers only piles the seat can afford', () => {
    const g = s2Turn(['t1', 't1', 't2', 'p1', 'p1'], ['p1', 'p1', 'p1', 'p1', 'p1']);
    expect(g.counter('coins', 's2')).toBe(4);
    const offered = g.options('s2').map((o) => (o as string[])[0] ?? 'pass');
    expect(offered).toContain('a-c3');
    expect(offered).toContain('t2');
    expect(offered).not.toContain('t3');
    expect(offered).not.toContain('a-c1a1b1m1');
    g.play('s2', ['a-c3']);
    // One buy: the turn ends and the bought card is in the discard pile (then clean-up adds the rest).
    expect(count(g, 'discard@s2', 'a-c3')).toBe(1);
    expect(g.slots(pile('a-c3'))).toHaveLength(9);
  });
  it('draws a new hand of five, reshuffling the discard pile when the deck runs out (R7)', () => {
    const g = s2Turn(['t1', 't1', 't1', 't1', 't1'], ['p1', 'p1']);
    g.play('s2', []);
    expect(g.slots('hand@s2')).toHaveLength(5);
    expect(g.slots('deck@s2')).toHaveLength(2);
    expect(g.slots('discard@s2')).toHaveLength(0);
  });
});

describe('action cards', () => {
  it('a-c3 draws three; with no actions left the turn moves to buying', () => {
    const g = s2Turn(['a-c3', 't1', 't1', 'p1', 'p1'], ['p1', 't2', 't2', 't2']);
    g.play('s2', ['a-c3']);
    expect(count(g, 'play@s2', 't2')).toBe(3);
    expect(g.counter('coins', 's2')).toBe(8);
  });
  it('a-c1a2 gives two more actions, so two more action cards can be played', () => {
    const g = s2Turn(['a-c1a2', 'a-c3', 'a-c1a1b1m1', 'p1', 'p1'], ['t1', 't1', 't1', 't1', 't1']);
    g.play('s2', ['a-c1a2']).play('s2', ['a-c1a1b1m1']).play('s2', ['a-c3']);
    // 1 + 3 drawn = all 5 coins in play; +1 coin and +1 buy from a-c1a1b1m1.
    expect(g.counter('coins', 's2')).toBe(6);
    expect(g.counter('buys', 's2')).toBe(2);
  });
  it('a-c1a1-t2bonus adds one coin on the first t2 only (C3)', () => {
    const g = s2Turn(['a-c1a1-t2bonus', 't2', 't2', 'p1', 'p1'], ['p1']);
    g.play('s2', ['a-c1a1-t2bonus']);
    expect(g.counter('coins', 's2')).toBe(5);
  });
  it('a-m2-hand3 gives two coins and makes the other seat discard down to three (C4)', () => {
    const g = s2Turn(['a-m2-hand3', 't1', 't1', 'p1', 'p1'], [], { 'hand@s1': ['t1', 't1', 't1', 'p1', 'p1'] });
    g.play('s2', ['a-m2-hand3']);
    expect(g.prompt('s1')?.label).toBe('discard-to-3');
    g.play('s1', 'p1').play('s1', 'p1');
    expect(g.slots('hand@s1')).toEqual(['t1', 't1', 't1']);
    expect(g.counter('coins', 's2')).toBe(4);
  });
  it('a seat holding a-c2-guard may reveal it and keep its hand (C6)', () => {
    const g = s2Turn(['a-m2-hand3', 't1', 't1', 'p1', 'p1'], [], { 'hand@s1': ['a-c2-guard', 't1', 't1', 'p1', 'p1'] });
    g.play('s2', ['a-m2-hand3']);
    expect(g.options('s1')).toEqual(['reveal', 'no']);
    g.play('s1', 'reveal');
    expect(g.slots('hand@s1')).toHaveLength(5);
    expect(g.prompt('s2')?.label).toBe('buy');
  });
  it('a-trash-up2 trashes a card and gains one costing up to two more (C7)', () => {
    const g = s2Turn(['a-trash-up2', 'p1', 't1', 't1', 't1']);
    g.play('s2', ['a-trash-up2']).play('s2', 'p1');
    const offered = g.options('s2');
    expect(offered).toContain('a-c3');
    expect(offered).not.toContain('a-c1a1b1m1');
    g.play('s2', 'a-c3');
    expect(g.slots('trash')).toEqual(['p1']);
    expect(count(g, 'discard@s2', 'a-c3')).toBe(1);
  });
  it('a-treasure-up3 turns a t1 into a t2 in hand (C5)', () => {
    const g = s2Turn(['a-treasure-up3', 't1', 'p1', 'p1', 'p1']);
    g.play('s2', ['a-treasure-up3']).play('s2', ['t1']);
    expect(g.options('s2')).toEqual(['t1', 't2']);
    g.play('s2', 't2');
    expect(g.counter('coins', 's2')).toBe(2);
    expect(g.slots('trash')).toEqual(['t1']);
  });
  it('a-sift discards any number of cards and draws as many (C1)', () => {
    const g = s2Turn(['a-sift', 'p1', 'p1', 't1', 't1'], ['t3', 't3']);
    g.play('s2', ['a-sift']).play('s2', ['p1']).play('s2', ['p1']).play('s2', []);
    expect(g.counter('coins', 's2')).toBe(8);
  });
  it('a-gain4 gains a card costing up to four (C10)', () => {
    const g = s2Turn(['a-gain4', 'p1', 'p1', 'p1', 'p1']);
    g.play('s2', ['a-gain4']);
    expect(g.options('s2')).not.toContain('a-c1a1b1m1');
    g.play('s2', 'a-c3');
    expect(count(g, 'discard@s2', 'a-c3')).toBe(1);
  });
});

describe('end of the game (R8)', () => {
  it('ends when the six-point pile is empty; most points wins', () => {
    const g = s2Turn(['t3', 't3', 't1', 't1', 'p1'], [], { [pile('p6')]: ['p6'] });
    g.play('s2', ['p6']);
    expect(g.state.result).not.toBeNull();
    expect(g.state.result!.winners).toEqual(['s2']);
    // s2 owns only the arranged cards: p1 + p6.
    expect(g.counter('vp', 's2')).toBe(7);
  });
  it('ends when any three piles are empty', () => {
    const g = s2Turn(['t1', 't1', 'p1', 'p1', 'p1'], [], { [pile('a-c3')]: [], [pile('a-c1a2')]: [], [pile('m1')]: ['m1'] });
    expect(g.state.result).toBeNull();
    g.play('s2', ['m1']);
    expect(g.state.result).not.toBeNull();
  });
  it('every rule fires over a batch of games', () => {
    const r = simulate(pack, { seats: 3, games: 30, seed: 'cover' });
    expect(r.failures).toBe(0);
    expect(r.stats.rulesNeverFired).toEqual([]);
  });
});
