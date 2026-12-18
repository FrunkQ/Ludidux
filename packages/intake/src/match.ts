// Matching pictures to items. Pictures usually arrive as files whose names say
// which item they are (a number, a name), sometimes only in the right order.
// Every match carries its reason, and the person checks them all on the pocket
// screen before anything is saved.

import { normNumber } from './list.js';
import type { AssetItem } from './types.js';

export interface PictureFile {
  /** Path inside a zip or folder, e.g. "Projects/047 Algae.jpg". */
  path: string;
}

export type MatchReason = 'number' | 'name' | 'order' | 'text' | 'none';

export interface PictureMatch {
  path: string;
  itemId?: string;
  reason: MatchReason;
  /** The picture looks like a back (file or folder says "back"). */
  back: boolean;
}

const IMAGE = /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i;
export const isImagePath = (p: string) => IMAGE.test(p) && !/(^|\/)(__MACOSX|\.)/.test(p);

export function fold(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const base = (p: string) => p.split('/').pop()!.replace(IMAGE, '');

/** Number-like tokens in a file name, normalised: "TM_047b-front" -> ["47b"]. */
export function numbersIn(name: string): string[] {
  const out: string[] = [];
  for (const m of name.matchAll(/(?:^|[^A-Za-z0-9])([A-Za-z]{0,2})[-_ ]?0*(\d{1,4})([A-Za-z]?)(?=$|[^A-Za-z0-9])/g)) {
    out.push(normNumber(`${m[1]}${m[2]}${m[3]}`));
    if (m[1]) out.push(normNumber(`${m[2]}${m[3]}`));
  }
  return out;
}

/** Natural sort: "card 2" before "card 10". */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Match each picture to an item, first by number, then by name, then (only if
 * nothing else matched and the counts agree) by order. A picture never takes an
 * item another picture already took.
 */
export function matchPictures(pictures: PictureFile[], items: AssetItem[]): PictureMatch[] {
  const files = pictures.filter((p) => isImagePath(p.path)).sort((a, b) => naturalCompare(a.path, b.path));
  const out: PictureMatch[] = files.map((f) => ({ path: f.path, reason: 'none', back: /(^|[^a-z])back(s)?([^a-z]|$)|reverse/i.test(f.path) }));
  const taken = new Set<string>();

  const byNumber = new Map<string, AssetItem[]>();
  for (const it of items) if (it.number) {
    const k = normNumber(it.number);
    byNumber.set(k, [...(byNumber.get(k) ?? []), it]);
  }
  for (const m of out) {
    if (m.back) continue;
    for (const n of numbersIn(base(m.path))) {
      const hit = byNumber.get(n)?.find((it) => !taken.has(it.id));
      if (hit) { m.itemId = hit.id; m.reason = 'number'; taken.add(hit.id); break; }
    }
  }

  const named = items.filter((it) => it.name && fold(it.name).length >= 3).map((it) => ({ it, key: fold(it.name!) }))
    .sort((a, b) => b.key.length - a.key.length); // longest names first, so "Big Thing" beats "Thing"
  for (const m of out) {
    if (m.back || m.itemId) continue;
    const f = ` ${fold(base(m.path))} `;
    const hit = named.find(({ it, key }) => !taken.has(it.id) && f.includes(` ${key} `));
    if (hit) { m.itemId = hit.it.id; m.reason = 'name'; taken.add(hit.it.id); }
  }

  const loose = out.filter((m) => !m.back && !m.itemId);
  const free = items.filter((it) => !taken.has(it.id));
  if (taken.size === 0 && loose.length === free.length) {
    loose.forEach((m, i) => { m.itemId = free[i]!.id; m.reason = 'order'; });
  }
  return out;
}

/** Items for pictures that matched nothing, one per picture (for games with no list). */
export function itemsFromPictures(paths: string[], kind: AssetItem['kind'], start = 1): AssetItem[] {
  return paths.filter(isImagePath).sort(naturalCompare).map((p, i) => {
    const name = base(p).replace(/[_-]+/g, ' ').trim();
    const nums = numbersIn(base(p));
    const item: AssetItem = { id: `${kind}-${String(start + i).padStart(3, '0')}`, kind, count: 1, name };
    if (nums[0]) item.number = nums[0];
    const folder = p.includes('/') ? p.split('/').slice(-2, -1)[0] : undefined;
    if (folder) item.group = folder;
    return item;
  });
}

/** A rule pack component, as far as linking needs it. */
export interface SlotDef { slot: string; type: string; count: number; props?: Record<string, number | string> }

/**
 * Suggest a rule pack slot for each item: same printed number as a slot's
 * "number" prop or trailing digits of the slot id, with matching counts.
 */
export function suggestSlots(items: AssetItem[], slots: SlotDef[]): Record<string, string> {
  const out: Record<string, string> = {};
  const taken = new Set<string>();
  const key = (s: SlotDef) => {
    const n = s.props?.number;
    if (n !== undefined) return normNumber(String(n));
    const m = /(\d+[a-z]?)$/i.exec(s.slot);
    return m ? normNumber(m[1]) : s.slot.toLowerCase();
  };
  const bySlotKey = new Map(slots.map((s) => [key(s), s]));
  for (const it of items) {
    const s = it.number ? bySlotKey.get(normNumber(it.number)) : bySlotKey.get(it.id.toLowerCase());
    if (s && !taken.has(s.slot)) { out[it.id] = s.slot; taken.add(s.slot); }
  }
  return out;
}
