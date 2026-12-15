// The rule graph: rules are data. Every block is a plain JSON object with a kind
// `k`; blocks hold other blocks in their fields. This module knows nothing about
// board games: it walks, numbers and hashes any block tree, so the same runtime
// can carry board game flows (Ludidux) and later role-playing procedures (Lexidux).

import { hashOf } from './canonical.js';

export interface Block {
  /** Block kind, e.g. "seq", "prompt", "move". */
  k: string;
  /** Stable block id. Assigned by `numberBlocks` when absent. */
  id?: string;
  /** Rule id this block implements, e.g. "R14". Links to the rulebook reference. */
  rule?: string;
  [field: string]: unknown;
}

export function isBlock(v: unknown): v is Block {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as Block).k === 'string';
}

/** Visit every block in a tree, depth first, parents before children. */
export function walkBlocks(root: unknown, visit: (b: Block, path: string) => void, path = ''): void {
  if (Array.isArray(root)) {
    root.forEach((v, i) => walkBlocks(v, visit, `${path}.${i}`));
    return;
  }
  if (typeof root !== 'object' || root === null) return;
  if (isBlock(root)) visit(root, path);
  for (const [key, value] of Object.entries(root)) {
    if (key === 'k' || key === 'id' || key === 'rule') continue;
    if (typeof value === 'object' && value !== null) walkBlocks(value, visit, `${path}.${key}`);
  }
}

/**
 * Give every block without an id a deterministic, path-based id under `prefix`
 * and return an index of id to block. Ids that are already set are kept and
 * must be unique.
 */
export function numberBlocks(root: unknown, prefix: string, index = new Map<string, Block>()): Map<string, Block> {
  walkBlocks(root, (b, path) => {
    if (!b.id) b.id = `${prefix}${path}`;
    if (index.has(b.id) && index.get(b.id) !== b) throw new Error(`duplicate block id "${b.id}"`);
    index.set(b.id, b);
  });
  return index;
}

/** Strip ids so a hash only reflects behaviour, not numbering. Layout is never part of the graph. */
export function graphHash(root: unknown): string {
  return hashOf(JSON.parse(JSON.stringify(root, (k, v) => (k === 'id' ? undefined : v))));
}

export interface TraceStep {
  /** Block id that produced the change. */
  block: string;
  /** Rule id the block implements, if any. */
  rule?: string;
}
