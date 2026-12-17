// What an asset pack holds, at a glance, and a draft component sheet for the
// creation pipeline's component stage (counts and neutral ids only: names and
// text stay in the asset pack on the device).

import type { AssetPack, ItemKind } from './types.js';
import { faceGoodEnough } from './faces.js';

export interface InventoryLine {
  kind: ItemKind;
  group: string;
  items: number;
  copies: number;
  withFace: number;
  withText: number;
  linked: number;
}

export function inventory(pack: AssetPack): InventoryLine[] {
  const lines = new Map<string, InventoryLine>();
  for (const it of pack.items) {
    const group = it.group ?? '';
    const k = `${it.kind}\u0000${group}`;
    const l = lines.get(k) ?? { kind: it.kind, group, items: 0, copies: 0, withFace: 0, withText: 0, linked: 0 };
    l.items++;
    l.copies += it.count;
    if (it.face && it.faceOk !== false && faceGoodEnough(it.face)) l.withFace++;
    if (it.name || it.text) l.withText++;
    if (it.slot) l.linked++;
    lines.set(k, l);
  }
  return [...lines.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.group.localeCompare(b.group));
}

/**
 * Draft sheet in the pipeline's component shape. Slot ids are the asset pack's
 * local ids and types are the kind (plus a neutral group number), so the draft
 * carries no names or text from the game.
 */
export function componentDraft(pack: AssetPack): { components: { slot: string; type: string; count: number }[] } {
  const groups = [...new Set(pack.items.map((i) => `${i.kind}\u0000${i.group ?? ''}`))].sort();
  const typeOf = (kind: string, group: string) => {
    const inKind = groups.filter((g) => g.startsWith(`${kind}\u0000`));
    return inKind.length > 1 ? `${kind}-${inKind.indexOf(`${kind}\u0000${group}`) + 1}` : kind;
  };
  return { components: pack.items.map((i) => ({ slot: i.slot ?? i.id, type: typeOf(i.kind, i.group ?? ''), count: i.count })) };
}
