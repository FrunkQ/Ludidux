// Node helpers for the PC: decode and encode pictures, and cut every item out
// of a folder of scanned sheets. The type of each sheet comes from its
// subfolder (sheets/quest/scan1.png -> "quest") or from a declared type.
// Output stays wherever the person points it (never in the repository).

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { backClues, cutSheet, layoutPrint, likelyBack, turnHalf, upsideDownPrints, type SheetOptions } from './sheet.js';
import type { Point, Raster } from './vision.js';

export function decodeImage(bytes: Uint8Array): Raster {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const png = PNG.sync.read(Buffer.from(bytes));
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048, maxResolutionInMP: 400 });
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length) };
  }
  throw new Error('only PNG and JPEG are read here: save scans as PNG or JPEG');
}

export function encodePng(r: Raster): Uint8Array {
  const png = new PNG({ width: r.width, height: r.height });
  png.data = Buffer.from(r.data.buffer, r.data.byteOffset, r.data.length);
  return PNG.sync.write(png);
}

export function encodeJpeg(r: Raster, quality = 90): Uint8Array {
  return jpeg.encode({ width: r.width, height: r.height, data: Buffer.from(r.data.buffer, r.data.byteOffset, r.data.length) }, quality).data;
}

export interface CutRecord {
  /** Crop file, relative to the output folder. */
  file: string;
  /** Sheet it came from, relative to the input folder. */
  sheet: string;
  index: number;
  type?: string;
  corners: Point[];
  shape: string;
  width: number;
  height: number;
  check: string[];
  /** This crop shows the card back for its type: a sheet named "back…", or the odd one out among the type's crops. */
  back?: boolean;
  /** Turned half round to match the rest of its type (it was scanned upside down). */
  turned?: boolean;
}

function sheetsIn(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sheetsIn(p));
    else if (/\.(png|jpe?g)$/i.test(name)) out.push(p);
  }
  return out;
}

/**
 * Cut every item from every sheet under `inDir` into `outDir`, writing
 * crops.json (one record per item) and returning the records. Sheets already
 * cut (same name in crops.json) are skipped unless `again` is set.
 */
export function cutFolder(inDir: string, outDir: string, o: SheetOptions & { again?: boolean; log?: (s: string) => void } = {}): CutRecord[] {
  mkdirSync(outDir, { recursive: true });
  const indexFile = join(outDir, 'crops.json');
  let records: CutRecord[] = [];
  try { records = JSON.parse(readFileSync(indexFile, 'utf8')) as CutRecord[]; } catch { /* first run */ }
  const done = new Set(records.map((r) => r.sheet));
  const prints = new Map<string, { rec: CutRecord; clues: ReturnType<typeof backClues>; layout: number[] }[]>();
  for (const path of sheetsIn(inDir)) {
    const sheet = relative(inDir, path).split(sep).join('/');
    if (done.has(sheet) && !o.again) continue;
    records = records.filter((r) => r.sheet !== sheet);
    const folders = sheet.split('/').slice(0, -1);
    const type = o.type ?? folders[folders.length - 1];
    const res = cutSheet(decodeImage(readFileSync(path)), { ...o, ...(type ? { type } : {}) });
    const stem = sheet.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_');
    for (const n of res.notes) o.log?.(`${sheet}: ${n}`);
    for (const c of res.crops) {
      const file = `${stem}-${String(c.index).padStart(2, '0')}.${c.shape === 'rect' ? 'jpg' : 'png'}`;
      writeFileSync(join(outDir, file), c.shape === 'rect' ? encodeJpeg(c.face) : encodePng(c.face));
      const rec: CutRecord = { file, sheet, index: c.index, ...(c.type ? { type: c.type } : {}), corners: c.corners.map(([x, y]) => [Math.round(x), Math.round(y)] as Point), shape: c.shape, width: c.face.width, height: c.face.height, check: c.check };
      if (/back/i.test(basename(sheet))) rec.back = true;
      records.push(rec);
      const key = type ?? '';
      prints.set(key, [...(prints.get(key) ?? []), { rec, clues: backClues(c.face), layout: layoutPrint(c.face) }]);
    }
    o.log?.(`${sheet}: ${res.crops.length} items (${res.layout})${type ? `, type ${type}` : ''}${res.crops.some((c) => c.check.length) ? `, ${res.crops.filter((c) => c.check.length).length} to check` : ''}`);
  }
  // One card face down per type gives that type's back: find it if no sheet was named for it.
  for (const [type, list] of prints) {
    if (records.some((r) => r.back && (r.type ?? '') === type)) continue;
    const i = likelyBack(list.map((x) => x.clues));
    if (i >= 0) { list[i]!.rec.back = true; o.log?.(`${type || 'untyped'}: ${list[i]!.rec.file} looks like the card back`); }
    else o.log?.(`${type || 'untyped'}: no card back found; scan one card face down with this type to get its back`);
  }
  // Cards of a type share a layout: turn the ones scanned upside down to match the rest.
  for (const list of prints.values()) {
    const faces = list.filter((x) => !x.rec.back);
    const flip = upsideDownPrints(faces.map((x) => x.layout));
    faces.forEach((x, i) => {
      if (!flip[i]) return;
      const path = join(outDir, x.rec.file), turned = turnHalf(decodeImage(readFileSync(path)));
      writeFileSync(path, x.rec.shape === 'rect' ? encodeJpeg(turned) : encodePng(turned));
      x.rec.turned = true;
    });
    if (flip.some(Boolean)) o.log?.(`${list[0]!.rec.type ?? 'untyped'}: turned ${flip.filter(Boolean).length} upside-down crops`);
  }
  writeFileSync(indexFile, JSON.stringify(records, null, 1));
  return records;
}

export const cropName = (sheetPath: string, index: number) => `${basename(sheetPath, extname(sheetPath))}-${index}`;
