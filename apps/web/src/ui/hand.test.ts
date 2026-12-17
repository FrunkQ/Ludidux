import { describe, expect, it } from 'vitest';
import type { CompView, ZoneView } from '@ludidux/core';
import { arrangeable, HandArranger, ordersFor } from './hand.js';

const card = (id: string, slot: string, rank: number, suit: number): CompView => ({ id, slot, type: 'card', props: { rank, suit } });
const hand = [card('a', '7h', 7, 3), card('b', 'As', 1, 0), card('c', '7s', 7, 0), card('d', 'Kh', 13, 3)];
const ids = (groups: CompView[][]) => groups.map((g) => g.map((c) => c.id));

describe('hand arrangement', () => {
  it('starts in the dealt order and keeps the player arrangement through moves', () => {
    const a = new HandArranger();
    expect(ids(a.layout('hand@s1', hand).groups)).toEqual([['a', 'b', 'c', 'd']]);
    a.move('hand@s1', hand, 'd', 0, 0);
    expect(ids(a.layout('hand@s1', hand).groups)).toEqual([['d', 'a', 'b', 'c']]);
    a.move('hand@s1', hand, 'a', 1, 0); // a new group
    expect(ids(a.layout('hand@s1', hand).groups)).toEqual([['d', 'b', 'c'], ['a']]);
    a.move('hand@s1', hand, 'b', 0, 3); // to the end of its own group
    expect(ids(a.layout('hand@s1', hand).groups)).toEqual([['d', 'c', 'b'], ['a']]);
  });

  it('sort cycles through orders and comes back to the player arrangement', () => {
    const a = new HandArranger();
    a.move('h', hand, 'd', 0, 0);
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const l = a.layout('h', hand);
      seen.push(l.current);
      a.cycleSort('h', hand);
    }
    expect(seen).toEqual(['your order', 'by suit', 'by rank']);
    expect(ids(a.layout('h', hand).groups)).toEqual([['d', 'a', 'b', 'c']]);
  });

  it('groups by suit with ranks in order; by rank puts sets together and lone cards side by side', () => {
    const a = new HandArranger();
    a.cycleSort('h', hand);
    expect(ids(a.layout('h', hand).groups)).toEqual([['b', 'c'], ['a', 'd']]);
    a.cycleSort('h', hand);
    expect(ids(a.layout('h', hand).groups)).toEqual([['b'], ['c', 'a'], ['d']]);
    const more = [...hand, card('e', '2c', 2, 1), card('f', '3c', 3, 1)];
    expect(ids(a.layout('h', more).groups)).toEqual([['b', 'e', 'f'], ['c', 'a'], ['d']]);
  });

  it('dragging while sorted keeps what the player sees', () => {
    const a = new HandArranger();
    a.cycleSort('h', hand); // by suit: [b c] [a d]
    a.move('h', hand, 'd', 0, 0);
    const l = a.layout('h', hand);
    expect(l.current).toBe('your order');
    expect(ids(l.groups)).toEqual([['d', 'b', 'c'], ['a']]);
  });

  it('drops played cards, adds drawn ones to the last group, and starts fresh on a new hand', () => {
    const a = new HandArranger();
    a.move('h', hand, 'a', 1, 0);
    const after = [hand[1], hand[2], hand[0], card('e', '2c', 2, 1)].filter((c) => c.id !== 'c');
    expect(ids(a.layout('h', after).groups)).toEqual([['b', 'd'].filter((x) => after.some((c) => c.id === x)), ['a', 'e']]);
    const fresh = [card('x', '3d', 3, 2), card('y', '4d', 4, 2)];
    expect(ids(a.layout('h', fresh).groups)).toEqual([['x', 'y']]);
  });

  it('keeps the arrangement in storage', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) } as Storage;
    new HandArranger(storage, 'k').move('h', hand, 'd', 0, 0);
    expect(ids(new HandArranger(storage, 'k').layout('h', hand).groups)).toEqual([['d', 'a', 'b', 'c']]);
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
