// Rummy helpers (melds, deadwood, knocks, layoffs) on card indices from the
// playing cards module. They follow OpenSpiel's gin_rummy utilities (Apache-2.0)
// so that a pack built on them can be checked step by step against it.

import { rankOf, suitOf } from './playingcards.js';

export namespace rummy {
  /** Deadwood value: ace 1, two to ten face value, court cards 10. */
  export const value = (c: number): number => Math.min(10, rankOf(c));
  export const total = (cards: readonly number[]): number => cards.reduce((a, c) => a + value(c), 0);
  const key = (m: readonly number[]) => [...m].sort((a, b) => a - b).join(',');

  /** Every meld of three to five cards: three or four of a rank, or a run of three to five in one suit (ace low). */
  export function allMelds(cards: readonly number[]): number[][] {
    const has = new Set(cards);
    const out: number[][] = [];
    for (let r = 0; r < 13; r++) {
      const same = [0, 1, 2, 3].map((s) => s * 13 + r).filter((c) => has.has(c));
      if (same.length === 4) out.push(same, ...[0, 1, 2, 3].map((skip) => same.filter((_, i) => i !== skip)));
      else if (same.length === 3) out.push(same);
    }
    for (let s = 0; s < 4; s++) {
      for (let len = 3; len <= 5; len++) {
        for (let r = 0; r + len <= 13; r++) {
          const run = Array.from({ length: len }, (_, i) => s * 13 + r + i);
          if (run.every((c) => has.has(c))) out.push(run);
        }
      }
    }
    return out.map((m) => [...m].sort((a, b) => a - b));
  }

  /**
   * Arrangements of non-overlapping melds (every maximal one, plus some of their
   * subsets, which never change a minimum or a legal-meld set).
   */
  export function meldGroups(cards: readonly number[]): number[][][] {
    const melds = allMelds(cards);
    const out: number[][][] = [];
    const walk = (path: number[][], from: number, used: Set<number>) => {
      let extended = false;
      for (let i = from; i < melds.length; i++) {
        const m = melds[i];
        if (m.some((c) => used.has(c))) continue;
        extended = true;
        const u = new Set(used);
        for (const c of m) u.add(c);
        walk([...path, m], i + 1, u);
      }
      if (!extended && path.length) out.push(path);
    };
    walk([], 0, new Set());
    return out;
  }

  /** Smallest deadwood for a hand; a hand one over size counts its best discard. */
  export function minDeadwood(hand: readonly number[], handSize = 10): number {
    if (hand.length === handSize + 1) {
      let best = total(hand);
      for (let i = 0; i < hand.length && best > 0; i++) best = Math.min(best, minDeadwood(hand.filter((_, j) => j !== i), handSize));
      return best;
    }
    let bestMelded = 0;
    for (const g of meldGroups(hand)) bestMelded = Math.max(bestMelded, g.reduce((a, m) => a + total(m), 0));
    return total(hand) - bestMelded;
  }

  /**
   * OpenSpiel releases up to 2.0.2 scored a hand one over size differently: the
   * best arrangement of all its cards (the first found, in OpenSpiel's search
   * order), less its highest-ranked deadwood card. That can disagree with the
   * rule (current OpenSpiel source follows the rule, as minDeadwood does). Kept
   * only to tell those cases apart when checking against an older OpenSpiel.
   */
  export function minDeadwoodLegacy(hand: readonly number[], handSize = 10): number {
    const byRank = (a: number, b: number) => rankOf(a) - rankOf(b) || suitOf(a) - suitOf(b);
    const melds: number[][] = [];
    const r = [...hand].sort(byRank);
    for (let i = 0; i + 3 < r.length; i++) {
      if (rankOf(r[i]) === rankOf(r[i + 3])) melds.push(r.slice(i, i + 4), [r[i], r[i + 1], r[i + 3]], [r[i], r[i + 2], r[i + 3]]);
    }
    for (let i = 0; i + 2 < r.length; i++) if (rankOf(r[i]) === rankOf(r[i + 2])) melds.push(r.slice(i, i + 3));
    const q = [...hand].sort((a, b) => a - b);
    for (const len of [5, 4, 3]) {
      for (let i = 0; i + len - 1 < q.length; i++) {
        if (q[i] === q[i + len - 1] - (len - 1) && suitOf(q[i]) === suitOf(q[i + len - 1])) melds.push(q.slice(i, i + len));
      }
    }
    let best = 0;
    let bestGroup: number[][] = [];
    const paths = (m: number[], from: number[][], path: number[][]) => {
      path.push(m);
      const kids = from.filter((o) => !o.some((c) => m.includes(c)));
      if (!kids.length) {
        const v = path.reduce((a, x) => a + total(x), 0);
        if (v > best) {
          best = v;
          bestGroup = [...path];
        }
      } else for (const k of kids) paths(k, kids, path);
      path.pop();
    };
    for (const m of melds) paths(m, melds, []);
    const used = new Set(bestGroup.flat());
    const dead = hand.filter((c) => !used.has(c)).sort(byRank);
    if (hand.length === handSize + 1 && dead.length) dead.pop();
    return total(dead);
  }

  /** Melds that belong to some arrangement leaving at most `limit` deadwood. */
  export function legalMelds(hand: readonly number[], limit: number): number[][] {
    const t = total(hand);
    const seen = new Map<string, number[]>();
    for (const g of meldGroups(hand)) {
      if (t - g.reduce((a, m) => a + total(m), 0) > limit) continue;
      for (const m of g) seen.set(key(m), m);
    }
    return [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, m]) => m);
  }

  /** Discards after a knock that still leave a hand at or under the limit. */
  export function knockDiscards(hand: readonly number[], limit: number, handSize = 10): number[] {
    return hand.filter((_, i) => minDeadwood(hand.filter((__, j) => j !== i), handSize) <= limit);
  }

  /** OpenSpiel up to 2.0.2: a run is extended by earlier layoffs only once, so chains (8, then 7, then 6) stop early. For comparisons only. */
  export function layoffsLegacy(melds: readonly (readonly number[])[], previous: readonly number[]): number[] {
    const out = new Set<number>();
    const ends = (run: number[]) => {
      const e: number[] = [];
      if (Math.min(...run) % 13 > 0) e.push(Math.min(...run) - 1);
      if (Math.max(...run) % 13 < 12) e.push(Math.max(...run) + 1);
      return e;
    };
    for (const m0 of melds) {
      const m = [...m0];
      if (m.every((c) => rankOf(c) === rankOf(m[0]))) {
        if (m.length === 3) for (let s = 0; s < 4; s++) if (!m.some((c) => suitOf(c) === s)) out.add(s * 13 + rankOf(m[0]) - 1);
        continue;
      }
      const first = ends(m);
      for (const c of previous) if (first.includes(c)) m.push(c);
      for (const c of ends(m)) out.add(c);
    }
    return [...out].sort((a, b) => a - b);
  }

  /** Cards that may be laid off on the knocker's melds, given the cards already laid off (in order). */
  export function layoffs(melds: readonly (readonly number[])[], previous: readonly number[]): number[] {
    const out = new Set<number>();
    for (const m0 of melds) {
      const m = [...m0];
      const sameRank = m.every((c) => rankOf(c) === rankOf(m[0]));
      if (sameRank) {
        if (m.length === 3) for (let s = 0; s < 4; s++) if (!m.some((c) => suitOf(c) === s)) out.add(s * 13 + rankOf(m[0]) - 1);
        continue;
      }
      const ends = (run: number[]) => {
        const lo = Math.min(...run);
        const hi = Math.max(...run);
        const e: number[] = [];
        if (lo % 13 > 0) e.push(lo - 1);
        if (hi % 13 < 12) e.push(hi + 1);
        return e;
      };
      let e = ends(m);
      for (let grew = true; grew; ) {
        grew = false;
        for (const c of previous) {
          if (e.includes(c) && !m.includes(c)) {
            m.push(c);
            e = ends(m);
            grew = true;
          }
        }
      }
      for (const c of e) out.add(c);
    }
    return [...out].sort((a, b) => a - b);
  }
}
