// Lining up read text with a list. Text read off a picture is rough (letters
// wrong, words split or run together), so every list item is scored loosely
// against it: a printed number agreeing is strong evidence, name words agreeing
// add to it. Each picture gets its best item and how sure that is; pictures are
// then given items one-to-one, surest first. Unsure ones go to the person.

import { normNumber } from './list.js';
import { fold, numbersIn } from './match.js';
import type { AssetItem } from './types.js';

export interface ReadCandidate { itemId: string; score: number; why: string[] }

/** Similarity of two words, 0..1 (1 - edit distance / longer length). */
export function wordSim(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n]! / Math.max(m, n);
}

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'for', 'at', 'by']);

/** How well the read text carries an item's name, 0..1. */
export function nameScore(name: string, readWords: string[], readJoined: string): number {
  const words = fold(name).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
  if (!words.length) return 0;
  // Words run together ("powerplant") still count.
  if (words.length > 1 && readJoined.includes(words.join(''))) return 1;
  let s = 0;
  for (const w of words) {
    let best = 0;
    for (const r of readWords) { const v = wordSim(w, r); if (v > best) best = v; if (best === 1) break; }
    s += best >= 0.75 ? best : 0;
  }
  return s / words.length;
}

export function scoreItems(text: string, items: AssetItem[], top = 5): ReadCandidate[] {
  const readWords = [...new Set(fold(text).split(' ').filter((w) => w.length > 1))];
  const readJoined = readWords.join('');
  const nums = new Set(numbersIn(text.replace(/\n/g, ' ')));
  const out: ReadCandidate[] = [];
  for (const it of items) {
    const why: string[] = [];
    let score = 0;
    if (it.number && nums.has(normNumber(it.number))) { score += 0.5; why.push(`number ${it.number}`); }
    if (it.name) {
      const ns = nameScore(it.name, readWords, readJoined);
      if (ns > 0) { score += 0.6 * ns; why.push(`name ${Math.round(ns * 100)}%`); }
    }
    if (score > 0) out.push({ itemId: it.id, score, why });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, top);
}

export interface ReadAssignment { picture: number; itemId?: string; sure: boolean; candidates: ReadCandidate[] }

/**
 * One item per picture, surest pairs first. Sure = clear score and well ahead
 * of the runner-up (or number and name both agree).
 */
export function assignByText(texts: string[], items: AssetItem[]): ReadAssignment[] {
  const cands = texts.map((t) => scoreItems(t, items));
  const pairs: { p: number; c: ReadCandidate; margin: number }[] = [];
  cands.forEach((list, p) => list.forEach((c, i) => pairs.push({ p, c, margin: c.score - (list[i === 0 ? 1 : 0]?.score ?? 0) })));
  pairs.sort((a, b) => b.c.score - a.c.score || b.margin - a.margin);
  const out: ReadAssignment[] = texts.map((_, p) => ({ picture: p, sure: false, candidates: cands[p]! }));
  const taken = new Set<string>();
  for (const { p, c, margin } of pairs) {
    if (out[p]!.itemId || taken.has(c.itemId)) continue;
    out[p]!.itemId = c.itemId;
    out[p]!.sure = (c.score >= 0.5 && margin >= 0.2) || c.score >= 0.95;
    taken.add(c.itemId);
  }
  return out;
}
