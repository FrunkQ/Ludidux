// Keyed draws (after SSE4 ADR 0004). Every random result is a pure function of
// (secret seed, named stream, counter). No stateful generator, no Math.random,
// so any game replays exactly and bots can branch a game without disturbing it.

import { sha256 } from './sha256.js';

/** A uniform 32-bit unsigned integer for (seed, stream, counter). */
export function keyedU32(seed: string, stream: string, counter: number): number {
  const bytes = sha256(`${seed}\u0000${stream}\u0000${counter}`);
  return ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
}

/**
 * A uniform integer in [0, n). Uses rejection sampling on sub-counters so the
 * result has no modulo bias; still a pure function of its inputs.
 */
export function keyedInt(seed: string, stream: string, counter: number, n: number): number {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError(`keyedInt: n must be a positive integer, got ${n}`);
  const limit = Math.floor(0x100000000 / n) * n;
  for (let attempt = 0; ; attempt++) {
    const u = keyedU32(seed, stream, attempt === 0 ? counter : counter * 1000003 + attempt);
    if (u < limit) return u % n;
  }
}

/**
 * Fisher-Yates permutation of [0, n) driven by keyed draws.
 * `counter` names this shuffle within its stream (for example the Nth shuffle of a deck).
 */
export function keyedPermutation(seed: string, stream: string, counter: number, n: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = keyedInt(seed, `${stream}#${counter}`, i, i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
