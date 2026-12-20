// One scanned sheet (or photo) of several items in, every item out: the shared
// reader used by the import page in the browser and by Node tools on the PC.
// Cards should be grouped by type, one type per sheet, so the type is declared
// for the whole sheet rather than guessed per card.

import { findGrid, findItems, gridCells, readingOrder, type Found, type Point, type Raster } from './vision.js';
import { glare, rotate90, sharpness, tidyFace, type ColourStats } from './tidy.js';

export interface Crop {
  /** 1-based position on the sheet, in reading order. */
  index: number;
  face: Raster;
  corners: Point[];
  shape: 'rect' | 'hex' | 'free';
  /** Declared type for the sheet, e.g. "quest". */
  type?: string;
  /** Reasons a person should look at this one. Empty = looks fine. */
  check: string[];
}

export interface SheetResult {
  layout: 'loose' | 'grid' | 'none';
  crops: Crop[];
  /** Problems with the sheet as a whole. */
  notes: string[];
}

export interface SheetOptions {
  type?: string;
  /** Turn landscape crops upright (cards). Default true. */
  portrait?: boolean;
  tidy?: boolean;
  reference?: ColourStats;
  /** Long side of each crop in pixels. */
  max?: number;
}

/** Cards close together run into one another: when most loose outlines are odd shapes and a grid sees more items, use the grid. */
export function preferGrid(found: { shape: string }[], gridCells: number): boolean {
  return found.length > 0 && found.filter((f) => f.shape === 'free').length * 2 >= found.length && gridCells > found.length;
}

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * Cards laid edge to edge come out as one big rectangle. When a rectangle is
 * close to a whole number of the sheet's usual card (n across by m down, in
 * either orientation), cut it into those n x m cards.
 */
export function splitTouching(found: Found[]): Found[] {
  const singles = found.filter((f) => f.shape === 'rect' && !f.maybeSeveral && !f.cutOff);
  if (singles.length < 2) return found;
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
  const L = med(singles.map((f) => f.size[0])), S = med(singles.map((f) => f.size[1]));
  const out: Found[] = [];
  for (const f of found) {
    if (f.shape !== 'rect' || f.size[0] * f.size[1] < 1.6 * L * S || f.corners.length !== 4) { out.push(f); continue; }
    const [c0, c1, c2, c3] = f.corners as [Point, Point, Point, Point];
    const e01 = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), e12 = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]);
    const fit = (a: number, b: number) => {
      const n = Math.max(1, Math.round(a / S)), m = Math.max(1, Math.round(b / L));
      return { n, m, err: Math.abs(a / n - S) / S + Math.abs(b / m - L) / L };
    };
    const across = fit(e01, e12), down = fit(e12, e01);
    const best = across.err <= down.err ? across : { n: down.m, m: down.n, err: down.err };
    if (best.n * best.m < 2 || best.err > 0.2) { out.push(f); continue; }
    for (let j = 0; j < best.m; j++) for (let i = 0; i < best.n; i++) {
      const at = (u: number, v: number) => lerp(lerp(c0, c1, u), lerp(c3, c2, u), v);
      const corners: Point[] = [at(i / best.n, j / best.m), at((i + 1) / best.n, j / best.m), at((i + 1) / best.n, (j + 1) / best.m), at(i / best.n, (j + 1) / best.m)];
      out.push({ ...f, corners, area: f.area / (best.n * best.m), size: [L, S], maybeSeveral: false });
    }
  }
  return out;
}

export function cutSheet(src: Raster, o: SheetOptions = {}): SheetResult {
  const notes: string[] = [];
  let found = findItems(src);
  let layout: SheetResult['layout'] = 'loose';
  let outlines: { corners: Point[]; shape: Crop['shape']; check: string[] }[] = [];
  const whole = found.length === 1 && found[0]!.area > src.width * src.height * 0.6;
  // Cards laid close together on a pale background run into one another: the loose finder then
  // returns a few odd outlines. Try the grid as well, and keep it when it sees more items.
  if (!whole && found.length) {
    const g = findGrid(src);
    if (g && preferGrid(found, g.cols * g.rows)) {
      layout = 'grid';
      outlines = gridCells(g, 2).map((c) => ({ corners: c, shape: 'rect', check: [] }));
      notes.push('cards were too close to split one by one, so they were cut as a grid: leave a finger-width gap between cards, on a background that contrasts with the card edges, for the best crops');
    }
  }
  if (layout === 'loose' && (!found.length || whole)) {
    const g = findGrid(src);
    if (g && g.cols * g.rows > 1) { layout = 'grid'; outlines = gridCells(g, 2).map((c) => ({ corners: c, shape: 'rect', check: [] })); }
    else if (!found.length) { layout = 'none'; notes.push('no items found: use a plain background that contrasts with the card edges (white for dark-edged cards, a black cloth or the lid open in a dim room for light-edged cards), and leave space between items'); }
  }
  if (layout === 'loose') {
    found = readingOrder(splitTouching(found));
    const sizes = found.filter((f) => f.shape === 'rect').map((f) => f.size[0]).sort((a, b) => a - b);
    const median = sizes[Math.floor(sizes.length / 2)] ?? 0;
    outlines = found.map((f) => {
      const check: string[] = [];
      if (f.cutOff) check.push('touches the edge of the scan: may be cut off');
      if (f.maybeSeveral) check.push('may be two or more items touching: move them apart and scan again');
      if (median && f.shape === 'rect' && Math.abs(f.size[0] - median) / median > 0.2) check.push('a different size from the others on this sheet');
      if (f.shape === 'free') check.push('odd outline: check the crop');
      return { corners: f.corners, shape: f.shape, check };
    });
  }
  const crops: Crop[] = outlines.map((ol, i) => {
    const face = tidyFace(src, ol.corners, ol.shape, {
      portrait: o.portrait !== false, max: o.max ?? 1400, reference: o.reference,
      ...(o.tidy === false ? { normalise: false, sharpen: 0 } : {}),
    });
    const check = [...ol.check];
    if (sharpness(face) < 3) check.push('looks blurred');
    // Glare is judged on the untouched crop: the tidy-up stretches light areas to white on purpose.
    const raw = tidyFace(src, ol.corners, ol.shape, { normalise: false, sharpen: 0, max: 300, portrait: false });
    if (glare(raw) > 0.08) check.push('glare on the surface');
    return { index: i + 1, face, corners: ol.corners, shape: ol.shape, ...(o.type ? { type: o.type } : {}), check };
  });
  return { layout, crops, notes };
}

// ---------------------------------------------------------------- card backs

/**
 * A small summary of a crop for comparing crops with one another: mean colour
 * and amount of fine detail (text, icons) in each cell of a 4 by 6 grid.
 */
export function fingerprint(r: Raster): number[] {
  const C = 4, R = 6, out: number[] = [];
  const { width: w, height: h, data } = r;
  for (let gy = 0; gy < R; gy++) for (let gx = 0; gx < C; gx++) {
    const x0 = Math.floor((gx * w) / C), x1 = Math.floor(((gx + 1) * w) / C), y0 = Math.floor((gy * h) / R), y1 = Math.floor(((gy + 1) * h) / R);
    const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 24));
    let sr = 0, sg = 0, sb = 0, edge = 0, n = 0;
    for (let y = y0; y < y1 - step; y += step) for (let x = x0; x < x1 - step; x += step) {
      const o = (y * w + x) * 4, ox = o + step * 4, oy = o + step * w * 4;
      sr += data[o]!; sg += data[o + 1]!; sb += data[o + 2]!;
      const l = data[o]! + data[o + 1]! + data[o + 2]!;
      edge += Math.abs(l - (data[ox]! + data[ox + 1]! + data[ox + 2]!)) + Math.abs(l - (data[oy]! + data[oy + 1]! + data[oy + 2]!));
      n++;
    }
    n = Math.max(1, n);
    out.push(sr / n, sg / n, sb / n, edge / n / 2);
  }
  return out;
}

const fpDistance = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / a.length;
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]!; };

/**
 * How far a crop is from its own mirror images (left-right plus top-bottom),
 * on a 40 by 56 grey grid. Card backs are nearly always drawn symmetric;
 * faces, with a title on top and text below, are not. Lower = more symmetric.
 */
export function asymmetry(r: Raster): number {
  const C = 40, R = 56, g = new Float64Array(C * R);
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
    const x0 = Math.floor((x * r.width) / C), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * r.width) / C));
    const y0 = Math.floor((y * r.height) / R), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * r.height) / R));
    let s = 0, n = 0;
    for (let yy = y0; yy < y1; yy += 2) for (let xx = x0; xx < x1; xx += 2) { const o = (yy * r.width + xx) * 4; s += r.data[o]! + r.data[o + 1]! + r.data[o + 2]!; n++; }
    g[y * C + x] = s / Math.max(1, n) / 3;
  }
  let d = 0;
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) { const v = g[y * C + x]!; d += Math.abs(v - g[y * C + C - 1 - x]!) + Math.abs(v - g[(R - 1 - y) * C + x]!); }
  return d / (C * R);
}

export interface BackClues { print: number[]; asymmetry: number }

/** What likelyBack needs to know about one crop. */
export function backClues(face: Raster): BackClues {
  return { print: fingerprint(face), asymmetry: asymmetry(face) };
}

/**
 * Which crop of one card type shows the back? Faces of one type share a frame
 * and layout and carry a title and text; the back is the odd one out and is
 * drawn symmetric. Each crop scores (how odd it is) x (how symmetric it is),
 * both against the type's median. People are asked to add one card face down
 * per type. Returns the index into `clues`, or -1 when none stands out clearly.
 * Checked on real 300 DPI scans of two types: backs scored 3.4 and 2.6, no face above 2.1 (a single sheet of faces alone included).
 */
export function likelyBack(clues: BackClues[]): number {
  if (clues.length < 3) return -1;
  const odd = clues.map((c, i) => median(clues.filter((_, j) => j !== i).map((q) => fpDistance(c.print, q.print))));
  const mOdd = median(odd) || 1, mSym = median(clues.map((c) => c.asymmetry)) || 1;
  const score = clues.map((c, i) => (odd[i]! / mOdd) * (mSym / Math.max(1, c.asymmetry)));
  const order = score.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const [best, second] = [order[0]!, order[1]!];
  return best[0] >= 2.4 && best[0] >= second[0] * 1.3 ? best[1] : -1;
}

// ---------------------------------------------------------------- which way up

/** Grey levels on an 8 by 12 grid, read top-left to bottom-right. */
export function layoutPrint(r: Raster): number[] {
  const C = 8, R = 12, out: number[] = [];
  for (let gy = 0; gy < R; gy++) for (let gx = 0; gx < C; gx++) {
    const x0 = Math.floor((gx * r.width) / C), x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * r.width) / C));
    const y0 = Math.floor((gy * r.height) / R), y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * r.height) / R));
    let s = 0, n = 0;
    for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) { const o = (y * r.width + x) * 4; s += r.data[o]! + r.data[o + 1]! + r.data[o + 2]!; n++; }
    out.push(s / Math.max(1, n) / 3);
  }
  return out;
}

/**
 * Cards of one type share a layout (title band, picture, text box), but the
 * scanner gets them whichever way up they were laid. Returns, for each face,
 * whether turning it half round lines it up with most of the others.
 * Needs three or more faces; a type laid mostly upside down comes out upside down.
 */
export function upsideDown(faces: Raster[]): boolean[] {
  return upsideDownPrints(faces.map(layoutPrint));
}

/** As upsideDown, from each face's layoutPrint (so big faces need not stay in memory). */
export function upsideDownPrints(p0: number[][]): boolean[] {
  const faces = p0;
  const flip = faces.map(() => false);
  if (faces.length < 3) return flip;
  const p180 = p0.map((p) => [...p].reverse());
  const dist = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0);
  for (let round = 0; round < 3; round++) {
    const chosen = p0.map((p, i) => (flip[i] ? p180[i]! : p));
    const ref = chosen[0]!.map((_, k) => { const col = chosen.map((c) => c[k]!).sort((a, b) => a - b); return col[Math.floor(col.length / 2)]!; });
    let changed = false;
    p0.forEach((p, i) => { const f = dist(p180[i]!, ref) < dist(p, ref) * 0.85; if (f !== flip[i]) { flip[i] = f; changed = true; } });
    if (!changed) break;
  }
  // Keep the majority as it was scanned.
  if (flip.filter(Boolean).length * 2 > faces.length) return flip.map((f) => !f);
  return flip;
}

export const turnHalf = (r: Raster): Raster => rotate90(rotate90(r));
