// Finding items in a picture, with no camera, page or layout assumed: plain
// RGBA pixel buffers in, outlines out. Works the same on a phone photo, a
// flatbed scan, a print-and-play sheet or (later) a table camera.
//
//   findItems   loose items on a plain background (cards laid out, tiles
//               spread on a table): the colours round the rim of the picture
//               are taken as the background (after Nine Pocket's straighten),
//               everything else is split into separate patches, each fitted
//               with a rectangle, a hexagon or its own outline.
//   findGrid    a sheet with items edge to edge (print-and-play, sprite
//               sheets, punchboard scans): rows and columns from the regular
//               spacing of edges, with no layout given beforehand.

export interface Raster {
  width: number;
  height: number;
  /** RGBA, row by row. */
  data: Uint8ClampedArray;
}

export type Point = [number, number];

export interface Found {
  /** Corners in source pixels, clockwise from top-left (4 for rect, 6 for hex, more for free). */
  corners: Point[];
  shape: 'rect' | 'hex' | 'free';
  /** Pixels covered, in source pixels. */
  area: number;
  /** Rotation of the fitted rectangle, degrees. */
  angle: number;
  /** Size of the fitted rectangle in source pixels (long side, short side). */
  size: [number, number];
  /** Looks like two or more items touching (area far above the others). */
  maybeSeveral: boolean;
  /** Touches the picture's edge, so it may be cut off. */
  cutOff: boolean;
}

export function makeRaster(width: number, height: number, fill: [number, number, number] = [255, 255, 255]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) { data[i * 4] = fill[0]; data[i * 4 + 1] = fill[1]; data[i * 4 + 2] = fill[2]; data[i * 4 + 3] = 255; }
  return { width, height, data };
}

/** Box-filtered downscale so the long side is at most `max`. */
export function shrinkRaster(src: Raster, max: number): { r: Raster; k: number } {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  if (k === 1) return { r: src, k };
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / k), y1 = Math.min(src.height, Math.floor((y + 1) / k));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / k), x1 = Math.min(src.width, Math.floor((x + 1) / k));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < Math.max(y1, y0 + 1); yy++) for (let xx = x0; xx < Math.max(x1, x0 + 1); xx++) {
        const i = (yy * src.width + xx) * 4;
        r += src.data[i]!; g += src.data[i + 1]!; b += src.data[i + 2]!; n++;
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { r: { width: w, height: h, data: out }, k };
}

// ---------------------------------------------------------------- background mask

const YB = 16, CB = 32;
function bin(d: Uint8ClampedArray, i: number): [number, number, number] {
  const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const u = b - y, v = r - y; // -255..255
  return [Math.min(YB - 1, Math.floor(y / (256 / YB))), Math.min(CB - 1, Math.floor((u + 256) / (512 / CB))), Math.min(CB - 1, Math.floor((v + 256) / (512 / CB)))];
}

/** True where a pixel is not background. Background = colours common round the rim. */
export function foregroundMask(r: Raster, rim = 0.03): Uint8Array {
  const { width: w, height: h, data } = r;
  const counts = new Map<number, number>();
  const edge = Math.max(2, Math.round(Math.min(w, h) * rim));
  let total = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= edge && x < w - edge && y >= edge && y < h - edge) continue;
    const [a, b, c] = bin(data, (y * w + x) * 4);
    const k = (a * CB + b) * CB + c;
    counts.set(k, (counts.get(k) ?? 0) + 1);
    total++;
  }
  // The table is the colours that make up most of the rim. Rarer rim colours
  // are items that reach the edge, and must not count as background.
  const bg = new Set<number>();
  let covered = 0;
  for (const [k, n] of [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    if (covered >= total * 0.85 || n < total * 0.004) break;
    bg.add(k);
    covered += n;
  }
  // Spread by one step in each axis, so slight shading of the table stays background.
  const grown = new Set<number>();
  for (const k of bg) {
    const a = Math.floor(k / (CB * CB)), b = Math.floor(k / CB) % CB, c = k % CB;
    for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (let dc = -1; dc <= 1; dc++) {
      const A = a + da, B = b + db, C = c + dc;
      if (A >= 0 && A < YB && B >= 0 && B < CB && C >= 0 && C < CB) grown.add((A * CB + B) * CB + C);
    }
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const [a, b, c] = bin(data, i * 4);
    mask[i] = grown.has((a * CB + b) * CB + c) ? 0 : 1;
  }
  return mask;
}

function morph(m: Uint8Array, w: number, h: number, dilate: boolean): Uint8Array {
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = dilate ? 0 : 1;
    for (let dy = -1; dy <= 1 && v === (dilate ? 0 : 1); dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      const p = m[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))]!; // edges repeat, so items at the edge keep touching it
      if (dilate && p) { v = 1; break; }
      if (!dilate && !p) { v = 0; break; }
    }
    out[y * w + x] = v;
  }
  return out;
}

/** Fill holes: background not reachable from the border becomes foreground (art inside a card). */
function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(m.length);
  const stack: number[] = [];
  const push = (i: number) => { if (!m[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w);
  }
  const out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

// ---------------------------------------------------------------- geometry

function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Point[] = [], up: Point[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]!; while (up.length >= 2 && cross(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop();
  return lo.concat(up);
}

const polyArea = (q: Point[]) => Math.abs(q.reduce((s, p, i) => s + p[0] * q[(i + 1) % q.length]![1] - q[(i + 1) % q.length]![0] * p[1], 0)) / 2;

/** Smallest rectangle round a convex outline (rotating calipers over its edges). */
export function minRect(h: Point[]): { corners: Point[]; angle: number; w: number; h: number } {
  let best = { area: Infinity, corners: [] as Point[], angle: 0, w: 0, h: 0 };
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of h) {
      const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area) {
      const pt = (u: number, v: number): Point => [u * ux - v * uy, u * uy + v * ux];
      best = { area, corners: [pt(minU, minV), pt(maxU, minV), pt(maxU, maxV), pt(minU, maxV)], angle: (Math.atan2(uy, ux) * 180) / Math.PI, w: maxU - minU, h: maxV - minV };
    }
  }
  return best;
}

/** Corners clockwise from the top-left one (smallest x+y). */
export function orderCorners(c: Point[]): Point[] {
  const cx = c.reduce((s, p) => s + p[0], 0) / c.length, cy = c.reduce((s, p) => s + p[1], 0) / c.length;
  const sorted = [...c].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i]![0] + sorted[i]![1] < sorted[start]![0] + sorted[start]![1]) start = i;
  return [...sorted.slice(start), ...sorted.slice(0, start)];
}

/** Simplify a closed outline to its main corners (Douglas-Peucker). */
function simplify(poly: Point[], tol: number): Point[] {
  if (poly.length < 4) return poly;
  // Split at the two farthest-apart points, simplify each half.
  let i0 = 0, i1 = 0, far = -1;
  for (let i = 0; i < poly.length; i++) for (let j = i + 1; j < poly.length; j++) {
    const d = (poly[i]![0] - poly[j]![0]) ** 2 + (poly[i]![1] - poly[j]![1]) ** 2;
    if (d > far) { far = d; i0 = i; i1 = j; }
  }
  const dp = (pts: Point[]): Point[] => {
    if (pts.length < 3) return pts;
    const a = pts[0]!, b = pts[pts.length - 1]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let idx = 0, dmax = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i]![1]) - (a[0] - pts[i]![0]) * (b[1] - a[1])) / L;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax <= tol) return [a, b];
    const l = dp(pts.slice(0, idx + 1)), r = dp(pts.slice(idx));
    return [...l.slice(0, -1), ...r];
  };
  const first = dp(poly.slice(i0, i1 + 1));
  const second = dp([...poly.slice(i1), ...poly.slice(0, i0 + 1)]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

// ---------------------------------------------------------------- loose items

export interface FindOptions {
  /** Work size for the search (long side). */
  work?: number;
  /** Smallest item, as a share of the picture's area. */
  minShare?: number;
}

/** Every separate item on a plain background, largest first. */
export function findItems(src: Raster, opts: FindOptions = {}): Found[] {
  const { r, k } = shrinkRaster(src, opts.work ?? 500);
  const { width: w, height: h } = r;
  let m = foregroundMask(r);
  m = morph(morph(m, w, h, false), w, h, true); // open: drop specks
  m = morph(morph(m, w, h, true), w, h, false); // close: mend gaps along edges
  m = fillHoles(m, w, h);
  const label = new Int32Array(w * h);
  const blobs: { pts: Point[]; area: number; touches: boolean }[] = [];
  const minArea = (opts.minShare ?? 0.002) * w * h;
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || label[s]) continue;
    const id = blobs.length + 1;
    const stack = [s];
    label[s] = id;
    let area = 0, touches = false;
    const boundary: Point[] = [];
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i - x) / w;
      area++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      let edge = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) { edge = true; continue; }
        const j = yy * w + xx;
        if (!m[j]) { edge = true; continue; }
        if (!label[j]) { label[j] = id; stack.push(j); }
      }
      if (edge) boundary.push([x + 0.5, y + 0.5]);
    }
    blobs.push({ pts: boundary, area, touches });
  }
  const kept = blobs.filter((b) => b.area >= minArea && b.pts.length >= 8);
  const areas = kept.map((b) => b.area).sort((a, b) => a - b);
  const median = areas[Math.floor(areas.length / 2)] ?? 0;
  const out: Found[] = kept.map((b) => {
    const hl = hull(b.pts);
    const rect = minRect(hl);
    const rectArea = rect.w * rect.h || 1;
    const fill = b.area / rectArea;
    let shape: Found['shape'] = 'rect';
    let corners = rect.corners;
    if (fill < 0.9) {
      const simp = simplify(hl, Math.max(1.5, Math.min(rect.w, rect.h) * 0.06));
      if (simp.length === 6 && Math.abs(polyArea(simp) - b.area) / b.area < 0.12) { shape = 'hex'; corners = simp; }
      else if (fill < 0.82) { shape = 'free'; corners = simp; }
    }
    const scale = (p: Point): Point => [p[0] / k, p[1] / k];
    return {
      corners: orderCorners(corners.map(scale)),
      shape,
      area: b.area / (k * k),
      angle: ((rect.angle % 90) + 90) % 90 > 45 ? (((rect.angle % 90) + 90) % 90) - 90 : ((rect.angle % 90) + 90) % 90,
      size: [Math.max(rect.w, rect.h) / k, Math.min(rect.w, rect.h) / k],
      maybeSeveral: kept.length >= 3 && b.area > median * 1.7,
      cutOff: b.touches,
    };
  });
  return out.sort((a, b) => b.area - a.area);
}

/** Reading order: top to bottom in rows, left to right within a row. */
export function readingOrder(items: Found[]): Found[] {
  const c = (f: Found) => [f.corners.reduce((s, p) => s + p[0], 0) / f.corners.length, f.corners.reduce((s, p) => s + p[1], 0) / f.corners.length] as Point;
  const rowH = Math.max(1, Math.min(...items.map((f) => f.size[1])) * 0.5);
  return [...items].sort((a, b) => {
    const [ax, ay] = c(a), [bx, by] = c(b);
    return Math.abs(ay - by) > rowH ? ay - by : ax - bx;
  });
}

// ---------------------------------------------------------------- sheets

export interface Grid { cols: number; rows: number; x0: number; y0: number; cellW: number; cellH: number }

function gray(r: Raster): Float32Array {
  const g = new Float32Array(r.width * r.height);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * r.data[i * 4]! + 0.587 * r.data[i * 4 + 1]! + 0.114 * r.data[i * 4 + 2]!;
  return g;
}

/** Period of a 1-D profile by autocorrelation, between lo and hi; 0 if none clear. */
function period(p: Float32Array, lo: number, hi: number): { lag: number; strength: number } {
  const n = p.length;
  const mean = p.reduce((s, v) => s + v, 0) / n;
  const q = p.map((v) => v - mean);
  const ac = (lag: number) => { let s = 0; for (let i = 0; i + lag < n; i++) s += q[i]! * q[i + lag]!; return s / (n - lag); };
  const zero = ac(0) || 1;
  let best = { lag: 0, strength: 0 };
  for (let lag = Math.max(2, lo); lag <= Math.min(hi, n - 2); lag++) {
    const v = ac(lag) / zero;
    if (v > best.strength + 1e-6 && v >= ac(lag - 1) / zero && v >= ac(lag + 1) / zero) best = { lag, strength: v };
  }
  // Prefer the smallest lag whose peak is nearly as strong (a multiple of the true period also peaks).
  for (let lag = Math.max(2, lo); lag < best.lag; lag++) {
    const v = ac(lag) / zero;
    if (v >= best.strength * 0.85 && v >= ac(lag - 1) / zero && v >= ac(lag + 1) / zero) return { lag, strength: v };
  }
  return best;
}

/** Offset of the grid lines: the phase where edge energy lines up best. */
function phase(p: Float32Array, lag: number): number {
  let best = 0, bestV = -1;
  for (let o = 0; o < lag; o++) { let s = 0; for (let i = o; i < p.length; i += lag) s += p[i]!; if (s > bestV) { bestV = s; best = o; } }
  return best;
}

/**
 * Rows and columns of a sheet of items edge to edge, from the regular spacing
 * of straight edges. Null when no clear repeat is found (then the person boxes
 * one item and gives the count).
 */
export function findGrid(src: Raster, opts: { work?: number; maxPerSide?: number } = {}): Grid | null {
  const { r, k } = shrinkRaster(src, opts.work ?? 800);
  const { width: w, height: h } = r;
  const g = gray(r);
  const colP = new Float32Array(w), rowP = new Float32Array(h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    colP[x] += Math.abs(g[i + 1]! - g[i - 1]!);
    rowP[y] += Math.abs(g[i + w]! - g[i - w]!);
  }
  // Keep only spikes above the local level, so busy art inside items does not drown the gutters.
  const spikes = (p: Float32Array) => {
    const out = new Float32Array(p.length);
    for (let i = 0; i < p.length; i++) {
      const win: number[] = [];
      for (let j = Math.max(0, i - 7); j <= Math.min(p.length - 1, i + 7); j++) win.push(p[j]!);
      win.sort((a, b) => a - b);
      out[i] = Math.max(0, p[i]! - win[Math.floor(win.length / 2)]! * 1.5);
    }
    return out;
  };
  colP.set(spikes(colP)); rowP.set(spikes(rowP));
  const maxN = opts.maxPerSide ?? 12;
  const pc = period(colP, Math.floor(w / maxN), Math.floor(w / 1.5));
  const pr = period(rowP, Math.floor(h / maxN), Math.floor(h / 1.5));
  if (pc.strength < 0.15 && pr.strength < 0.15) return null;
  const mk = (p: { lag: number; strength: number }, size: number, prof: Float32Array) => {
    if (p.strength < 0.15 || !p.lag) return { n: 1, start: 0, cell: size };
    const off = phase(prof, p.lag);
    const n = Math.max(1, Math.round((size - off) / p.lag) || 1);
    return { n: Math.min(n, Math.floor(size / p.lag)), start: off, cell: p.lag };
  };
  const c = mk(pc, w, colP), rr = mk(pr, h, rowP);
  if (c.n * rr.n < 2) return null;
  return { cols: c.n, rows: rr.n, x0: c.start / k, y0: rr.start / k, cellW: c.cell / k, cellH: rr.cell / k };
}

/** The cells of a grid as rectangles (corners clockwise from top-left). */
export function gridCells(gr: Grid, inset = 0): Point[][] {
  const out: Point[][] = [];
  for (let row = 0; row < gr.rows; row++) for (let col = 0; col < gr.cols; col++) {
    const x = gr.x0 + col * gr.cellW + inset, y = gr.y0 + row * gr.cellH + inset;
    const W = gr.cellW - 2 * inset, H = gr.cellH - 2 * inset;
    out.push([[x, y], [x + W, y], [x + W, y + H], [x, y + H]]);
  }
  return out;
}
