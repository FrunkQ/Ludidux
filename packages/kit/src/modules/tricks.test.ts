import { describe, expect, it } from 'vitest';
import { tricks } from './tricks.js';

const c = (s: string) => ({ rank: 'A23456789TJQK'.indexOf(s[0]) + 1, suit: 'scdh'.indexOf(s[1]) });

describe('tricks', () => {
  it('highest of the suit led wins without trumps; aces high', () => {
    expect(tricks.winner(['9d', 'Ad', 'Kd', 'As'].map(c), null)).toBe(1);
  });
  it('any trump beats the suit led; highest trump wins', () => {
    expect(tricks.winner(['Ad', '2h', 'Kd', '5h'].map(c), 3)).toBe(3);
  });
  it('off-suit cards never win', () => {
    expect(tricks.winner(['3d', 'Ac', 'Ks'].map(c), null)).toBe(0);
  });
  it('must follow suit if able; leading an unbroken suit only when nothing else', () => {
    expect(tricks.follow(['3d', 'Ac', 'Kd'].map(c), 2)).toEqual([0, 2]);
    expect(tricks.follow(['3d', 'Ac'].map(c), 3)).toEqual([0, 1]);
    expect(tricks.leadUnbroken(['3s', 'Ac'].map(c), 0)).toEqual([1]);
    expect(tricks.leadUnbroken(['3s', 'As'].map(c), 0)).toEqual([0, 1]);
  });
});
