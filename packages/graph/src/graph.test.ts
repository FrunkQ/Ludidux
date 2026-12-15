import { describe, expect, it } from 'vitest';
import { canonical, hashOf, keyedInt, keyedPermutation, parseDice, rollDice, sha256Hex, numberBlocks, graphHash } from './index.js';

describe('sha256', () => {
  it('matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });
});

describe('canonical encoding', () => {
  it('sorts keys and drops undefined', () => {
    expect(canonical({ b: 1, a: [true, null, 'x'], c: undefined })).toBe('{"a":[true,null,"x"],"b":1}');
  });
  it('rejects floats', () => {
    expect(() => canonical({ x: 0.5 })).toThrow(/safe integers/);
  });
  it('hashes equal values equally', () => {
    expect(hashOf({ a: 1, b: 2 })).toBe(hashOf({ b: 2, a: 1 }));
  });
});

describe('keyed draws', () => {
  it('is a pure function of its inputs', () => {
    expect(keyedInt('seed', 's', 3, 6)).toBe(keyedInt('seed', 's', 3, 6));
    expect(keyedPermutation('seed', 'deck', 0, 16)).toEqual(keyedPermutation('seed', 'deck', 0, 16));
  });
  it('produces permutations', () => {
    const p = keyedPermutation('x', 'deck', 1, 104);
    expect([...p].sort((a, b) => a - b)).toEqual(Array.from({ length: 104 }, (_, i) => i));
  });
  it('is roughly uniform', () => {
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 6000; i++) counts[keyedInt('u', 'd6', i, 6)]++;
    for (const c of counts) expect(Math.abs(c - 1000)).toBeLessThan(150);
  });
});

describe('dice', () => {
  it('parses and rolls', () => {
    const e = parseDice('4d6k3+2');
    expect(e.terms[0]).toEqual({ count: 4, sides: 6, keep: { n: 3, lowest: false } });
    const seq = [5, 0, 2, 3]; // draws are 0-based
    const r = rollDice(e, () => seq.shift()!);
    expect(r.rolls[0]).toEqual([6, 1, 3, 4]);
    expect(r.total).toBe(6 + 4 + 3 + 2);
  });
});

describe('graph', () => {
  it('numbers blocks and hashes without ids', () => {
    const g = { k: 'seq', body: [{ k: 'move' }, { k: 'shuffle' }] };
    const idx = numberBlocks(g, 'flow');
    expect([...idx.keys()]).toEqual(['flow', 'flow.body.0', 'flow.body.1']);
    expect(graphHash(g)).toBe(graphHash({ k: 'seq', body: [{ k: 'move' }, { k: 'shuffle' }] }));
  });
});
