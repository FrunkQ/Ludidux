// One scanned sheet (or photo) of several items in, every item out: the shared
// reader used by the import page in the browser and by Node tools on the PC.
// Cards should be grouped by type, one type per sheet, so the type is declared
// for the whole sheet rather than guessed per card.

import { findGrid, findItems, gridCells, readingOrder, type Point, type Raster } from './vision.js';
import { glare, sharpness, tidyFace, type ColourStats } from './tidy.js';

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
    found = readingOrder(found);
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

/**
 * Which crop of one card type shows the back? Faces of one type share a frame
 * and layout; the back is the odd one out. People are asked to add one card
 * face down per type (usually the last one), so ties go to the later crop.
 * Returns the index into `prints`, or -1 when no crop stands out clearly.
 */
export function likelyBack(prints: number[][]): number {
  if (prints.length < 3) return -1;
  const typical = prints.map((p, i) => {
    const d = prints.filter((_, j) => j !== i).map((q) => fpDistance(p, q)).sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)]!;
  });
  let best = -1;
  typical.forEach((t, i) => { if (best < 0 || t >= typical[best]!) best = i; });
  const others = typical.filter((_, i) => i !== best).sort((a, b) => a - b);
  const usual = others[Math.floor(others.length / 2)]!;
  return typical[best]! > Math.max(usual * 1.6, usual + 12) ? best : -1;
}
