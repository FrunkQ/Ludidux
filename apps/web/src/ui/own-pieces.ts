// Pieces in the person's own shapes, made on /box.html and kept in this browser
// only. Every page that draws pieces loads them, so a table screen shows its
// owner's meeples to the whole room; other devices keep the standard ones.

import { BOX_PIECES, type BoxPiece } from '@ludidux/core';
import { ownShape, setOwnShape, validShape, type OwnShape } from '@ludidux/library';

const KEY = 'ludidux.box.own';
const listeners = new Set<() => void>();
/** Call `redraw` when a shape changes. */
export const onOwnPieces = (redraw: () => void) => listeners.add(redraw);

function load() {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    // No storage, or not ours: the standard shapes stand.
  }
  for (const p of BOX_PIECES) setOwnShape(p, validShape(saved[p]) ? saved[p] : null);
}

/** Use a shape for a piece on this device (null: back to the standard one). False if this browser would not keep it. */
export function keepOwnPiece(piece: BoxPiece, shape: OwnShape | null): boolean {
  setOwnShape(piece, shape);
  let kept = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(BOX_PIECES.filter(ownShape).map((p) => [p, ownShape(p)]))));
  } catch {
    kept = false;
  }
  for (const f of listeners) f();
  return kept;
}

if (typeof localStorage !== 'undefined') {
  load();
  // Made in one tab, seen at once in a game open in another.
  addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    load();
    for (const f of listeners) f();
  });
}
