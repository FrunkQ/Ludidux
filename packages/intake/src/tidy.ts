// Turning a found item into a clean face: flatten it, even out its colour,
// sharpen it, and optionally match it to a reference face so a set looks alike
// whatever photo, scan or download each card came from. Plain pixel buffers.

import { makeRaster, type Point, type Raster } from './vision.js';

/** Homography taking the unit square corners (0,0)(1,0)(1,1)(0,1) to quad q. */
function squareToQuad(q: Point[]): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q as [Point, Point, Point, Point];
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const d = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / d;
    h = (dx1 * sy - sx * dy1) / d;
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

function sample(src: Raster, x: number, y: number, out: Uint8ClampedArray, o: number) {
  const { width: w, height: h, data: d } = src;
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) { out[o + 3] = 0; return; }
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  for (let c = 0; c < 4; c++) {
    const a = d[(y0 * w + x0) * 4 + c]!, b = d[(y0 * w + x1) * 4 + c]!, e = d[(y1 * w + x0) * 4 + c]!, f = d[(y1 * w + x1) * 4 + c]!;
    out[o + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + f * fx) * fy;
  }
}

/** Flatten a four-cornered item (corners clockwise from top-left) to w x h. */
export function warp(src: Raster, corners: Point[], w: number, h: number): Raster {
  const [a, b, c, d, e, f, g, hh] = squareToQuad(corners);
  const out = makeRaster(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const z = g! * u + hh! * v + 1;
      sample(src, (a! * u + b! * v + c!) / z, (d! * u + e! * v + f!) / z, out.data, (y * w + x) * 4);
    }
  }
  return out;
}

/** Output size for a found quad: its side lengths, long side capped at `max`. */
export function quadSize(corners: Point[], max = 1000): [number, number] {
  const L = (i: number, j: number) => Math.hypot(corners[i]![0] - corners[j]![0], corners[i]![1] - corners[j]![1]);
  let w = (L(0, 1) + L(3, 2)) / 2, h = (L(0, 3) + L(1, 2)) / 2;
  const k = Math.min(1, max / Math.max(w, h));
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  return [w, h];
}

/** The bounding box of any outline, cut out upright, with outside the outline made transparent. */
export function cutOut(src: Raster, poly: Point[], max = 1000): Raster {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(src.width, Math.ceil(Math.max(...xs))), y1 = Math.min(src.height, Math.ceil(Math.max(...ys)));
  const k = Math.min(1, max / Math.max(x1 - x0, y1 - y0));
  const w = Math.max(1, Math.round((x1 - x0) * k)), h = Math.max(1, Math.round((y1 - y0) * k));
  const out = makeRaster(w, h);
  const inside = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x0 + (x + 0.5) / k, sy = y0 + (y + 0.5) / k;
    const o = (y * w + x) * 4;
    if (inside(sx, sy)) sample(src, sx, sy, out.data, o); else out.data[o + 3] = 0;
  }
  return out;
}

/** Turn a quarter turn clockwise (for cards found lying sideways). */
export function rotate90(src: Raster): Raster {
  const out = makeRaster(src.height, src.width);
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    const i = (y * src.width + x) * 4, o = (x * out.width + (src.height - 1 - y)) * 4;
    for (let c = 0; c < 4; c++) out.data[o + c] = src.data[i + c]!;
  }
  return out;
}

export interface ColourStats { mean: [number, number, number]; sd: [number, number, number] }

export function colourStats(r: Raster): ColourStats {
  const s = [0, 0, 0], q = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < r.data.length; i += 4) {
    if (r.data[i + 3]! < 128) continue;
    for (let c = 0; c < 3; c++) { const v = r.data[i + c]!; s[c]! += v; q[c]! += v * v; }
    n++;
  }
  n = n || 1;
  const mean = s.map((v) => v / n) as [number, number, number];
  const sd = q.map((v, c) => Math.sqrt(Math.max(1, v / n - mean[c]! ** 2))) as [number, number, number];
  return { mean, sd };
}

/** Even out brightness and contrast: stretch between the 1st and 99th percentile, in place. */
export function normalise(r: Raster, clip = 0.01): Raster {
  // One stretch for all three channels, so colours keep their hue (a separate
  // stretch per channel would shift every colour on the card).
  let lo = 255, hi = 0;
  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < r.data.length; i += 4) if (r.data[i + 3]! >= 128) { hist[r.data[i + c]!]++; n++; }
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]!; if (acc >= n * clip) { lo = Math.min(lo, v); break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]!; if (acc >= n * clip) { hi = Math.max(hi, v); break; } }
  }
  if (hi - lo < 10) return r;
  const k = 255 / (hi - lo);
  for (let i = 0; i < r.data.length; i += 4) for (let c = 0; c < 3; c++) r.data[i + c] = (r.data[i + c]! - lo) * k;
  return r;
}

/** Match colour to a reference face of the same set (mean and spread per channel), in place. */
export function matchColour(r: Raster, ref: ColourStats): Raster {
  const me = colourStats(r);
  for (let c = 0; c < 3; c++) {
    const k = ref.sd[c]! / me.sd[c]!;
    for (let i = c; i < r.data.length; i += 4) r.data[i] = (r.data[i]! - me.mean[c]!) * k + ref.mean[c]!;
  }
  return r;
}

/** Light unsharp mask: original + amount x (original - 3x3 blur). Returns a new raster. */
export function sharpen(r: Raster, amount = 0.6): Raster {
  const { width: w, height: h, data: d } = r;
  const out = makeRaster(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        s += d[(yy * w + xx) * 4 + c]!; n++;
      }
      out.data[o + c] = d[o + c]! + amount * (d[o + c]! - s / n);
    }
    out.data[o + 3] = d[o + 3]!;
  }
  return out;
}

/** How sharp a picture is: mean absolute Laplacian of brightness. Below ~4 reads as blurred. */
export function sharpness(r: Raster): number {
  const { width: w, height: h, data: d } = r;
  const Y = (i: number) => 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!;
  let s = 0, n = 0;
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = y * w + x;
    s += Math.abs(4 * Y(i) - Y(i - 1) - Y(i + 1) - Y(i - w) - Y(i + w)); n++;
  }
  return n ? s / n : 0;
}

/** Share of near-white blown-out pixels (glare). */
export function glare(r: Raster): number {
  let n = 0, g = 0;
  for (let i = 0; i < r.data.length; i += 4) {
    if (r.data[i + 3]! < 128) continue;
    n++;
    if (r.data[i]! > 250 && r.data[i + 1]! > 250 && r.data[i + 2]! > 250) g++;
  }
  return n ? g / n : 0;
}

export interface TidyOptions { inset?: number; normalise?: boolean; sharpen?: number; reference?: ColourStats; max?: number; portrait?: boolean }

/** The full tidy-up for one found item: flatten, even out colour, match a reference, sharpen. */
export function tidyFace(src: Raster, corners: Point[], shape: 'rect' | 'hex' | 'free', o: TidyOptions = {}): Raster {
  let r: Raster;
  // Pull the outline in slightly so no sliver of table shows at the edges.
  const cx = corners.reduce((s, p) => s + p[0], 0) / corners.length, cy = corners.reduce((s, p) => s + p[1], 0) / corners.length;
  const k = 1 - (o.inset ?? 0.012);
  corners = corners.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k] as Point);
  if (shape === 'rect' && corners.length === 4) {
    const [w, h] = quadSize(corners, o.max ?? 1000);
    r = warp(src, corners, w, h);
    if (o.portrait !== false && w > h * 1.05) r = rotate90(r);
  } else r = cutOut(src, corners, o.max ?? 1000);
  if (o.normalise !== false) normalise(r);
  if (o.reference) matchColour(r, o.reference);
  if ((o.sharpen ?? 0.6) > 0) r = sharpen(r, o.sharpen ?? 0.6);
  return r;
}
