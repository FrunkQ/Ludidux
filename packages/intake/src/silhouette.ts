// A drawing or a picture turned into one clean outline, for a meeple of the
// person's own (the Designer's Delight Box page). Plain bytes in, path out;
// nothing leaves the device.

/** One closed outline in a 100 x 100 box, and where an icon fits best on it [x, y, size]. */
export interface Silhouette {
  d: string;
  icon: [number, number, number];
}
export type Traced = { ok: true; shape: Silhouette } | { ok: false; why: string };

export interface TraceOptions {
  /** 0 to 1: how different from the background a pixel must be. Default: worked out from the picture. */
  cut?: number;
}

type Rgba = { data: ArrayLike<number>; w: number; h: number };

/** Which pixels are the shape: the solid part of a see-through picture, else what differs from the colour round the edge. */
export function shapeMask({ data, w, h }: Rgba, o: TraceOptions = {}): Uint8Array {
  const n = w * h, mask = new Uint8Array(n);
  let clear = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 128) clear++;
  if (clear > n * 0.02) {
    for (let i = 0; i < n; i++) mask[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    return mask;
  }
  const rim: number[] = [];
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) rim.push(y * w, y * w + w - 1);
  const mid = [0, 1, 2].map((c) => rim.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[rim.length >> 1]);
  const far = new Uint8Array(n);
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < n; i++) {
    const d = Math.sqrt([0, 1, 2].reduce((s, c) => s + (data[i * 4 + c] - mid[c]) ** 2, 0) / 3);
    hist[(far[i] = Math.min(255, Math.round(d)))]++;
  }
  const cut = o.cut === undefined ? Math.max(18, otsu(hist, n)) : Math.max(1, o.cut * 255);
  for (let i = 0; i < n; i++) mask[i] = far[i] > cut ? 1 : 0;
  return mask;
}

/** The level that best splits a histogram in two. */
function otsu(hist: number[], n: number): number {
  const total = hist.reduce((s, c, v) => s + c * v, 0);
  let below = 0, sum = 0, best = 0, at = 0;
  for (let v = 0; v < 256; v++) {
    below += hist[v];
    if (!below || below === n) continue;
    sum += v * hist[v];
    const gap = sum / below - (total - sum) / (n - below);
    const score = below * (n - below) * gap * gap;
    if (score > best) [best, at] = [score, v];
  }
  return at;
}

/** The largest joined-up part, with its holes filled (so a drawn line round a shape is the whole shape). */
function solid(mask: Uint8Array, w: number, h: number): { m: Uint8Array; area: number } {
  const label = new Int32Array(w * h);
  const spread = (from: number, id: number, on: number): number => {
    const stack = [from];
    label[from] = id;
    let size = 0;
    while (stack.length) {
      const i = stack.pop()!, x = i % w;
      size++;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !label[j] && mask[j] === on) {
        label[j] = id;
        stack.push(j);
      }
    }
    return size;
  };
  let best = 0, bestId = 0, id = 0;
  for (let i = 0; i < w * h; i++) if (mask[i] && !label[i]) {
    const size = spread(i, ++id, 1);
    if (size > best) [best, bestId] = [size, id];
  }
  const m = new Uint8Array(w * h);
  if (!bestId) return { m, area: 0 };
  // Everything the outside cannot reach belongs to the shape.
  for (let i = 0; i < w * h; i++) m[i] = label[i] === bestId ? 1 : 0;
  const out = new Uint8Array(w * h), stack: number[] = [];
  const visit = (i: number) => {
    if (!m[i] && !out[i]) {
      out[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) (visit(x), visit((h - 1) * w + x));
  for (let y = 0; y < h; y++) (visit(y * w), visit(y * w + w - 1));
  while (stack.length) {
    const i = stack.pop()!, x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  let area = 0;
  for (let i = 0; i < w * h; i++) area += m[i] = out[i] ? 0 : 1;
  return { m, area };
}

type Pt = [number, number];
const STEP: Pt[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Walk round the shape along pixel edges, clockwise. */
function walk(m: Uint8Array, w: number, h: number): Pt[] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  // The pixel on the right and on the left of an edge leaving (x, y) in direction d.
  const right = (x: number, y: number, d: number) => [at(x, y), at(x - 1, y), at(x - 1, y - 1), at(x, y - 1)][d];
  const left = (x: number, y: number, d: number) => right(x, y, (d + 3) % 4);
  const start = m.indexOf(1);
  const sx = start % w, sy = Math.floor(start / w);
  const pts: Pt[] = [];
  let x = sx, y = sy, d = 0;
  do {
    pts.push([x, y]);
    x += STEP[d][0];
    y += STEP[d][1];
    d = [(d + 1) % 4, d, (d + 3) % 4].find((t) => right(x, y, t) && !left(x, y, t))!;
  } while (x !== sx || y !== sy || d !== 0);
  return pts;
}

/** Take the steps out of a pixel edge: a weighted average along the loop. */
function smooth(p: Pt[], sigma: number): Pt[] {
  const r = Math.ceil(sigma * 2.5);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b, 0);
  return p.map((_, i) => {
    let x = 0, y = 0;
    k.forEach((v, j) => {
      const q = p[(((i + j - r) % p.length) + p.length) % p.length];
      x += q[0] * v;
      y += q[1] * v;
    });
    return [x / sum, y / sum];
  });
}

/** Drop points that lie on the line between their neighbours (Ramer, Douglas and Peucker). */
function thin(p: Pt[], eps: number): Pt[] {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const todo: Pt[] = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, len = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = len ? Math.abs((p[i][0] - ax) * dy - (p[i][1] - ay) * dx) / len : Math.hypot(p[i][0] - ax, p[i][1] - ay);
      if (d > far) [far, at] = [d, i];
    }
    if (far > eps) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

/** The deepest point inside, and how deep. */
function deepest(m: Uint8Array, w: number, h: number): [number, number, number] {
  const W = w + 2, D = new Float32Array(W * (h + 2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) D[(y + 1) * W + x + 1] = 1e6;
  const pass = (i: number, n: number[]) => {
    if (D[i]) for (const [j, c] of [[n[0], 1], [n[1], 1], [n[2], Math.SQRT2], [n[3], Math.SQRT2]]) D[i] = Math.min(D[i], D[i + j] + c);
  };
  for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) pass(y * W + x, [-1, -W, -W - 1, -W + 1]);
  for (let y = h; y >= 1; y--) for (let x = w; x >= 1; x--) pass(y * W + x, [1, W, W + 1, W - 1]);
  let best = 0;
  for (let i = 0; i < D.length; i++) if (D[i] > D[best]) best = i;
  return [(best % W) - 0.5, Math.floor(best / W) - 0.5, D[best]];
}

/** Turn a picture (or a drawing on a plain ground) into one outline, standing on the bottom of its box. */
export function traceSilhouette(img: Rgba, o: TraceOptions = {}): Traced {
  const { w, h } = img;
  const { m, area } = solid(shapeMask(img, o), w, h);
  if (area < 60 || area < w * h * 0.004) return { ok: false, why: 'No clear shape there. Use a dark shape on a plain light background, or the other way round.' };
  if (area > w * h * 0.95) return { ok: false, why: 'The shape fills the whole picture. Leave some plain background all round it.' };
  const loop = walk(m, w, h);
  const xs = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
  const lo = (v: number[]) => v.reduce((a, b) => Math.min(a, b)), hi = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
  const x0 = lo(xs), x1 = hi(xs), y0 = lo(ys), y1 = hi(ys);
  const s = 86 / Math.max(x1 - x0, y1 - y0);
  const fit = ([x, y]: Pt): Pt => [50 + (x - (x0 + x1) / 2) * s, 94 + (y - y1) * s];
  const [dx, dy, deep] = deepest(m, w, h);
  if (deep * s < 3) return { ok: false, why: 'That is too thin to be a piece. If you drew round the edge, join up the ends of the line.' };
  const p = thin(smooth(loop, Math.max(1, 0.9 / s)).map(fit), 0.22);
  if (Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1) p.pop();
  const f = (q: Pt) => q.map((v) => Math.round(v * 10) / 10).join(' ');
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  // Gentle bends become curves; sharp corners stay sharp.
  let d = `M${f(mid(p[p.length - 1], p[0]))}`;
  p.forEach((q, i) => {
    const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length];
    const turn = Math.abs(Math.atan2((q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]), (q[0] - a[0]) * (b[0] - q[0]) + (q[1] - a[1]) * (b[1] - q[1])));
    d += turn > 0.9 ? ` L${f(q)} L${f(mid(q, b))}` : ` Q${f(q)} ${f(mid(q, b))}`;
  });
  const [ix, iy] = fit([dx, dy]);
  return { ok: true, shape: { d: `${d} Z`, icon: [Math.round(ix), Math.round(iy), Math.round(Math.max(8, Math.min(28, deep * s * 1.15)))] } };
}
