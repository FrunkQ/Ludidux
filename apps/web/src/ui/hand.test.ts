import { describe, expect, it } from 'vitest';
import type { CompView, ZoneView } from '@ludidux/core';
import { arrangeable, BIN_COLOURS, HandArranger, ordersFor } from './hand.js';

const card = (id: string, slot: string, rank: number, suit: number): CompView => ({ id, slot, type: 'card', props: { rank, suit } });
const hand = [card('a', '7h', 7, 3), card('b', 'As', 1, 0), card('c', '7s', 7, 0), card('d', 'Kh', 13, 3)];
const ids = (l: CompView[][]) => l.map((g) => g.map((c) => c.id));
/** The hand flattened, then each bin: [[hand...], [bin1...], ...]. */
const shown = (a: HandArranger, items: CompView[] = hand) => {
  const l = a.layout('h', items);
  return [l.main.flat().map((c) => c.id), ...l.bins.map((b) => b.cards.map((c) => c.id))];
};
const memStorage = () => {
  const mem = new Map<string, string>();
  return { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } as Storage;
};

describe('hand arrangement', () => {
  it('starts in the dealt order and keeps the player order through moves', () => {
    const a = new HandArranger();
    expect(shown(a)).toEqual([['a', 'b', 'c', 'd']]);
    a.move('h', hand, 'd', 0, 0);
    expect(shown(a)).toEqual([['d', 'a', 'b', 'c']]);
    a.move('h', hand, 'b', 0, 4); // to the end
    expect(shown(a)).toEqual([['d', 'a', 'c', 'b']]);
  });

  it('sets cards aside in bins, moves between bins, and disbands a bin back into the hand', () => {
    const a = new HandArranger();
    a.move('h', hand, 'a', 1, 0); // onto the "+": a new bin
    a.move('h', hand, 'c', 2, 0); // another new bin
    a.move('h', hand, 'd', 1, 1); // into the first bin, after a
    expect(shown(a)).toEqual([['b'], ['a', 'd'], ['c']]);
    a.move('h', hand, 'c', 1, 0); // the second bin empties and goes
    expect(shown(a)).toEqual([['b'], ['c', 'a', 'd']]);
    a.disband('h', 0);
    expect(shown(a)).toEqual([['b', 'c', 'a', 'd']]);
  });

  it('sort cycles through orders of the hand, leaves bins alone, and comes back to the player order', () => {
    const a = new HandArranger();
    a.move('h', hand, 'd', 0, 0);
    a.move('h', hand, 'a', 1, 0);
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const l = a.layout('h', hand);
      seen.push(l.current);
      expect(ids(l.bins.map((b) => b.cards))).toEqual([['a']]);
      a.cycleSort('h', hand);
    }
    expect(seen).toEqual(['your order', 'by suit', 'by rank']);
    expect(shown(a)).toEqual([['d', 'b', 'c'], ['a']]);
  });

  it('shows suits as runs with ranks in order; by rank puts sets together and lone cards side by side', () => {
    const a = new HandArranger();
    a.cycleSort('h', hand);
    expect(ids(a.layout('h', hand).main)).toEqual([['b', 'c'], ['a', 'd']]);
    a.cycleSort('h', hand);
    expect(ids(a.layout('h', hand).main)).toEqual([['b'], ['c', 'a'], ['d']]);
    const more = [...hand, card('e', '2c', 2, 1), card('f', '3c', 3, 1)];
    expect(ids(a.layout('h', more).main)).toEqual([['b', 'e', 'f'], ['c', 'a'], ['d']]);
  });

  it('reordering a sorted hand keeps what the player sees; binning from it keeps the sort', () => {
    const a = new HandArranger();
    a.cycleSort('h', hand); // by suit: b c | a d
    a.move('h', hand, 'a', 1, 0);
    expect(a.layout('h', hand).current).toBe('by suit');
    a.move('h', hand, 'd', 0, 0);
    const l = a.layout('h', hand);
    expect(l.current).toBe('your order');
    expect(shown(a)).toEqual([['d', 'b', 'c'], ['a']]);
  });

  it('drops played cards, puts drawn ones in the hand, and starts fresh on a new hand', () => {
    const a = new HandArranger();
    a.move('h', hand, 'a', 1, 0);
    const after = [hand[0], hand[1], hand[3], card('e', '2c', 2, 1)];
    expect(shown(a, after)).toEqual([['b', 'd', 'e'], ['a']]);
    const fresh = [card('x', '3d', 3, 2), card('y', '4d', 4, 2)];
    expect(shown(a, fresh)).toEqual([['x', 'y']]);
  });

  it('keeps the arrangement through a reload, and sort and bin colours from game to game', () => {
    const tab = memStorage();
    const device = memStorage();
    const a = new HandArranger(tab, 'game1', device);
    a.move('h', hand, 'd', 0, 0);
    a.move('h', hand, 'b', 1, 0);
    expect(a.layout('h', hand).bins[0]).toMatchObject({ name: '', colour: BIN_COLOURS[0] });
    a.recolour('h', 0, BIN_COLOURS[3]);
    a.rename('h', 0, 'hold for the endgame');
    expect(a.layout('h', hand).bins[0].name).toBe('hold for the endgame');
    a.cycleSort('h', hand);
    expect(shown(new HandArranger(tab, 'game1', device))).toEqual([['c', 'a', 'd'], ['b']]);
    // Next game: a different hand, same device.
    const b = new HandArranger(tab, 'game2', device);
    expect(b.layout('h', hand).current).toBe('by suit');
    b.move('h', hand, 'c', 1, 0);
    expect(b.layout('h', hand).bins[0]).toMatchObject({ name: '', colour: BIN_COLOURS[3] });
    b.move('h', hand, 'a', 2, 0); // a second bin takes a colour not in use
    expect(b.layout('h', hand).bins[1].colour).toBe(BIN_COLOURS[0]);
  });

  it('offers type and prop orders for any game, skipping props that do not vary', () => {
    const cs: CompView[] = [
      { id: '1', slot: 'p1', type: 'gem', props: { value: 3, cost: 1 } },
      { id: '2', slot: 'p2', type: 'tool', props: { value: 1, cost: 1 } },
    ];
    expect(ordersFor(cs).map((o) => o.label)).toEqual(['by value', 'by type']);
  });

  it('only the owner arranges, and never a zone whose order the rules fix', () => {
    const z: ZoneView = { name: 'hand', shape: 'set', owner: 's1', count: 4, items: hand };
    expect(arrangeable(z, 's1')).toBe(true);
    expect(arrangeable(z, 's2')).toBe(false);
    expect(arrangeable({ ...z, fixedOrder: true }, 's1')).toBe(false);
    expect(arrangeable({ ...z, shape: 'stack' }, 's1')).toBe(false);
  });
});
