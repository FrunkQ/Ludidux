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
