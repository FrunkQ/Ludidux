// An asset pack as one file, to back up or move to another device: a stored
// zip with assets.json and the pictures under img/. Private to the person;
// never committed or uploaded by Ludidux.

import { listZip, readEntry, bytesSource, writeZip, type ByteSource } from './zip.js';
import { ASSET_FORMAT, type AssetPack, type ImageRef } from './types.js';

export const PACK_FILE_EXT = '.ldxassets';

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' };
const MIME: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
MIME.jpeg = 'image/jpeg';

export function mimeOf(path: string): string {
  return MIME[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
}

/** Content key for a picture: "img/" + first 20 hex digits of its SHA-256. */
export async function imageKey(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return 'img/' + [...d.subarray(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Every picture a pack refers to. */
export function imageRefs(pack: AssetPack): ImageRef[] {
  const out = new Map<string, ImageRef>();
  const add = (r?: ImageRef) => { if (r) out.set(r.key, r); };
  for (const it of pack.items) {
    add(it.face); add(it.backImage);
    for (const f of it.die?.faces ?? []) add(f.image);
  }
  for (const b of pack.backs) add(b.image);
  return [...out.values()];
}

export function fileName(r: ImageRef): string {
  return `${r.key}.${EXT[r.mime] ?? 'bin'}`;
}

export async function writePackFile(pack: AssetPack, getImage: (key: string) => Promise<Uint8Array | null>): Promise<Uint8Array> {
  const files: { name: string; data: Uint8Array }[] = [{ name: 'assets.json', data: new TextEncoder().encode(JSON.stringify(pack, null, 1)) }];
  for (const r of imageRefs(pack)) {
    const data = await getImage(r.key);
    if (data) files.push({ name: fileName(r), data });
  }
  return writeZip(files);
}

export async function readPackFile(src: ByteSource | Uint8Array): Promise<{ pack: AssetPack; images: Map<string, { mime: string; data: Uint8Array }> }> {
  const s = src instanceof Uint8Array ? bytesSource(src) : src;
  const entries = await listZip(s);
  const json = entries.find((e) => e.name === 'assets.json');
  if (!json) throw new Error('not an asset pack file (no assets.json)');
  const pack = JSON.parse(new TextDecoder().decode(await readEntry(s, json))) as AssetPack;
  if (pack.format !== ASSET_FORMAT) throw new Error(`unknown asset pack format ${String(pack.format)}`);
  const images = new Map<string, { mime: string; data: Uint8Array }>();
  for (const e of entries) {
    if (!e.name.startsWith('img/')) continue;
    images.set(e.name.replace(/\.[a-z0-9]+$/i, ''), { mime: mimeOf(e.name), data: await readEntry(s, e) });
  }
  return { pack, images };
}

/** Problems a person should see before saving: duplicate ids, missing pictures, bad counts. */
export function checkPack(pack: AssetPack, hasImage: (key: string) => boolean = () => true): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const slots = new Set<string>();
  for (const it of pack.items) {
    if (ids.has(it.id)) out.push(`two items share the id ${it.id}`);
    ids.add(it.id);
    if (it.slot) { if (slots.has(it.slot)) out.push(`two items are linked to slot ${it.slot}`); slots.add(it.slot); }
    if (!Number.isInteger(it.count) || it.count < 1) out.push(`${it.id}: count must be a whole number of at least 1`);
  }
  for (const r of imageRefs(pack)) if (!hasImage(r.key)) out.push(`picture ${r.key} is missing`);
  const backIds = new Set(pack.backs.map((b) => b.id));
  if (pack.defaultBack && !backIds.has(pack.defaultBack)) out.push(`default back ${pack.defaultBack} does not exist`);
  for (const it of pack.items) if (it.back && !backIds.has(it.back)) out.push(`${it.id}: back ${it.back} does not exist`);
  return out;
}
