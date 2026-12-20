import { describe, expect, it } from 'vitest';
import { assignByText, colourStats, findGrid, findItems, makeRaster, matchColour, normalise, readingOrder, scoreItems, sharpness, sharpen, tidyFace, type AssetItem, type Point, type Raster } from './index.js';

/** Deterministic noise so tests do not depend on Math.random. */
function noise(i: number) { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); }

function table(w: number, h: number): Raster {
  const r = makeRaster(w, h);
  for (let i = 0; i < w * h; i++) { const n = noise(i) * 14; r.data[i * 4] = 70 + n; r.data[i * 4 + 1] = 110 + n; r.data[i * 4 + 2] = 70 + n; }
  return r;
}

function inside(poly: Point[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Paint a polygon: light body with a table-coloured patch in the middle (art) to test hole filling. */
function paint(r: Raster, poly: Point[], body: [number, number, number]) {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) {
    if (!inside(poly, x + 0.5, y + 0.5)) continue;
    const o = (y * r.width + x) * 4;
    const art = Math.abs(x - cx) < 8 && Math.abs(y - cy) < 8;
    const c = art ? [75, 115, 75] : body;
    r.data[o] = c[0]!; r.data[o + 1] = c[1]!; r.data[o + 2] = c[2]!;
  }
}

const rectAt = (cx: number, cy: number, w: number, h: number, deg: number): Point[] => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as Point[]).map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
};
const hexAt = (cx: number, cy: number, R: number): Point[] => Array.from({ length: 6 }, (_, i) => [cx + R * Math.cos((Math.PI / 3) * i), cy + R * Math.sin((Math.PI / 3) * i)] as Point);

describe('finding items with no layout given', () => {
  it('finds loose cards (one tilted) and a hex tile, with their shapes', () => {
    const r = table(420, 300);
    paint(r, rectAt(80, 90, 63, 88, 0), [235, 230, 220]);
    paint(r, rectAt(200, 95, 63, 88, 12), [230, 220, 200]);
    paint(r, hexAt(330, 200, 45), [200, 160, 90]);
    paint(r, rectAt(90, 225, 63, 88, 90), [240, 240, 240]);
    const found = findItems(r);
    expect(found).toHaveLength(4);
    const hex = found.filter((f) => f.shape === 'hex');
    expect(hex).toHaveLength(1);
    const rects = found.filter((f) => f.shape === 'rect');
    expect(rects).toHaveLength(3);
    for (const f of rects) { expect(f.size[0]).toBeGreaterThan(80); expect(f.size[0]).toBeLessThan(96); expect(f.size[1]).toBeGreaterThan(56); expect(f.size[1]).toBeLessThan(70); }
    const tilted = rects.find((f) => Math.abs(Math.abs(f.angle) - 12) < 4);
    expect(tilted).toBeDefined();
    expect(found.some((f) => f.cutOff)).toBe(false);
    const order = readingOrder(found);
    expect(order[0]!.corners[0]![1]).toBeLessThan(order[order.length - 1]!.corners[0]![1]);
  });

  it('flags two touching cards as maybe several', () => {
    const r = table(500, 200);
    paint(r, rectAt(60, 100, 63, 88, 0), [235, 230, 220]);
    paint(r, rectAt(160, 100, 63, 88, 0), [235, 230, 220]);
    paint(r, rectAt(300, 100, 63, 88, 0), [235, 230, 220]);
    paint(r, rectAt(363, 100, 63, 88, 0), [230, 225, 215]); // touching its neighbour
    const found = findItems(r);
    expect(found).toHaveLength(3);
    expect(found[0]!.maybeSeveral).toBe(true);
  });

  it('works out rows and columns of an edge-to-edge sheet', () => {
    const W = 3 * 120, H = 2 * 150;
    const r = makeRaster(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const cx = x % 120, cy = y % 150;
      const line = cx < 3 || cy < 3;
      const cell = Math.floor(x / 120) + 3 * Math.floor(y / 150);
      const v = line ? 20 : 120 + ((cell * 37) % 100) + noise(cx * 7 + cy) * 30;
      r.data[o] = v; r.data[o + 1] = 255 - v; r.data[o + 2] = (v * 3) % 255;
    }
    const g = findGrid(r)!;
    expect(g).not.toBeNull();
    expect([g.cols, g.rows]).toEqual([3, 2]);
    expect(Math.abs(g.cellW - 120)).toBeLessThan(3);
  });
});

describe('tidy-up', () => {
  it('flattens a tilted card to portrait and keeps its size', () => {
    const r = table(300, 300);
    const q = rectAt(150, 150, 120, 168, 20);
    paint(r, q, [220, 200, 180]);
    const f = findItems(r)[0]!;
    const face = tidyFace(r, f.corners, f.shape, { normalise: false, sharpen: 0 });
    expect(face.height).toBeGreaterThan(face.width);
    expect(Math.abs(face.height - 168)).toBeLessThan(10);
    // Middle of the face is the body colour, not table.
    const o = (Math.floor(face.height * 0.25) * face.width + Math.floor(face.width / 2)) * 4;
    expect(face.data[o]).toBeGreaterThan(200);
  });

  it('evens out colour, matches a reference and sharpens', () => {
    const dull = makeRaster(20, 20);
    for (let i = 0; i < 400; i++) { const v = 100 + (i % 20) * 3; dull.data[i * 4] = v; dull.data[i * 4 + 1] = v - 10; dull.data[i * 4 + 2] = v - 20; }
    normalise(dull);
    expect(Math.max(...Array.from({ length: 400 }, (_, i) => dull.data[i * 4]!))).toBe(255);
    const ref = colourStats(makeRaster(4, 4, [10, 20, 30]));
    const m = matchColour(makeRaster(4, 4, [200, 200, 200]), ref);
    expect(Array.from(m.data.slice(0, 3))).toEqual([10, 20, 30]);
    const soft = makeRaster(20, 20);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { const v = x < 10 ? 80 : 180; const o = (y * 20 + x) * 4; soft.data[o] = v; soft.data[o + 1] = v; soft.data[o + 2] = v; }
    expect(sharpness(sharpen(soft, 1))).toBeGreaterThan(sharpness(soft));
  });
});

describe('lining up read text with a list', () => {
  const items: AssetItem[] = [
    { id: 'c1', kind: 'card', count: 1, number: '047', name: 'Algae Farm' },
    { id: 'c2', kind: 'card', count: 1, number: '048', name: 'Power Plant' },
    { id: 'c3', kind: 'card', count: 1, number: '112', name: 'Big Asteroid' },
  ];
  it('scores loose readings: misread letters, run-together words, numbers', () => {
    expect(scoreItems('ALGAF FARM\n047 Requires 5 ocean', items)[0]).toMatchObject({ itemId: 'c1' });
    expect(scoreItems('powerplant blah', items)[0]!.itemId).toBe('c2');
    expect(scoreItems('nothing useful here', items)).toEqual([]);
  });
  it('assigns one item per picture, surest first, and marks unsure ones', () => {
    const a = assignByText(['047 Algae Farm', 'POWER PLANT 048', 'asteroid'], items);
    expect(a.map((x) => x.itemId)).toEqual(['c1', 'c2', 'c3']);
    expect(a.map((x) => x.sure)).toEqual([true, true, false]);
  });
});

describe('scanned sheets', () => {
  it('cuts every card off a sheet, flags one at the edge, and works from Node files', async () => {
    const { cutSheet } = await import('./sheet.js');
    const { decodeImage, encodePng, cutFolder } = await import('./node.js');
    const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const r = table(500, 360);
    paint(r, rectAt(90, 120, 126, 176, 7), [235, 230, 220]);
    paint(r, rectAt(260, 120, 126, 176, -15), [230, 220, 200]);
    paint(r, rectAt(420, 200, 126, 176, 3), [240, 240, 240]);
    paint(r, rectAt(80, 330, 126, 176, 0), [240, 235, 230]); // runs off the bottom
    const res = cutSheet(r, { type: 'quest' });
    expect(res.crops).toHaveLength(4);
    expect(res.crops.every((c) => c.type === 'quest' && c.face.height > c.face.width)).toBe(true);
    expect(res.crops.filter((c) => c.check.some((x) => x.includes('edge')))).toHaveLength(1);
    const dir = mkdtempSync(join(tmpdir(), 'sheets-'));
    mkdirSync(join(dir, 'in', 'quest'), { recursive: true });
    writeFileSync(join(dir, 'in', 'quest', 'scan1.png'), encodePng(r));
    expect(decodeImage(readFileSync(join(dir, 'in', 'quest', 'scan1.png'))).width).toBe(500);
    const recs = cutFolder(join(dir, 'in'), join(dir, 'out'));
    expect(recs).toHaveLength(4);
    expect(recs[0]).toMatchObject({ sheet: 'quest/scan1.png', type: 'quest', file: 'quest_scan1-01.jpg' });
    expect(cutFolder(join(dir, 'in'), join(dir, 'out'))).toHaveLength(4); // second run skips, keeps records
  });
  it('white scanner bed with black-edged cards (lid closed): every card found, edge one flagged', async () => {
    const { cutSheet } = await import('./sheet.js');
    const w = 520, h = 380, r = makeRaster(w, h);
    for (let i = 0; i < w * h; i++) { const n = noise(i) * 8, y = Math.floor(i / w); const v = 246 - (y / h) * 10 + n; r.data[i * 4] = v; r.data[i * 4 + 1] = v; r.data[i * 4 + 2] = v - 3; }
    const card = (poly: Point[], art: [number, number, number]) => {
      const cx = poly.reduce((s, p) => s + p[0], 0) / 4, cy = poly.reduce((s, p) => s + p[1], 0) / 4;
      const inner = poly.map(([x, y]) => [cx + (x - cx) * 0.86, cy + (y - cy) * 0.9] as Point);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!inside(poly, x + 0.5, y + 0.5)) continue;
        const o = (y * w + x) * 4, c = inside(inner, x + 0.5, y + 0.5) ? (((x >> 3) + (y >> 3)) % 3 === 0 ? [250, 248, 240] : art) : [18, 16, 20];
        r.data[o] = c[0]!; r.data[o + 1] = c[1]!; r.data[o + 2] = c[2]!;
      }
    };
    card(rectAt(95, 125, 126, 176, 6), [200, 60, 50]);
    card(rectAt(265, 125, 126, 176, -12), [240, 235, 225]); // pale art, only the black edge stands out
    card(rectAt(430, 190, 126, 176, 2), [60, 90, 170]);
    card(rectAt(85, 350, 126, 176, 0), [90, 160, 80]); // runs off the bottom
    const res = cutSheet(r, { type: 'quest' });
    expect(res.crops).toHaveLength(4);
    expect(res.crops.filter((c) => c.shape === 'rect').length).toBeGreaterThanOrEqual(3);
    expect(res.crops.every((c) => c.face.height > c.face.width)).toBe(true);
    expect(res.crops.filter((c) => c.check.some((x) => x.includes('edge')))).toHaveLength(1);
  });
  it('spots the one card laid face down among a type\'s faces, and finds none when there is none', async () => {
    const { backClues, likelyBack } = await import('./sheet.js');
    // Faces share a frame: black edge, gold title band, cream body with lines of text that differ per card.
    const face = (seed: number) => {
      const r = makeRaster(140, 196);
      for (let y = 0; y < 196; y++) for (let x = 0; x < 140; x++) {
        const o = (y * 140 + x) * 4, edge = x < 6 || y < 6 || x > 133 || y > 189;
        const text = y > 100 && y < 180 && (y >> 3) % 2 === 0 && x > 14 && x < 126 && noise(seed * 977 + (x >> 2) + y * 31) > 0.45;
        const c = edge ? [15, 15, 15] : y < 34 ? [200, 160, 60] : text ? [40, 35, 30] : [235, 225, 200];
        r.data[o] = c[0]!; r.data[o + 1] = c[1]!; r.data[o + 2] = c[2]!; r.data[o + 3] = 255;
      }
      return r;
    };
    const back = makeRaster(140, 196); // a symmetric pattern, as backs are
    for (let i = 0; i < 140 * 196; i++) { const x = i % 140, y = Math.floor(i / 140), d = ((Math.abs(x - 69.5) + Math.abs(y - 97.5)) >> 4) % 2; back.data[i * 4] = d ? 120 : 90; back.data[i * 4 + 1] = d ? 30 : 20; back.data[i * 4 + 2] = d ? 40 : 30; back.data[i * 4 + 3] = 255; }
    const faces = Array.from({ length: 8 }, (_, i) => backClues(face(i + 1)));
    expect(likelyBack([...faces, backClues(back)])).toBe(8);
    expect(likelyBack([faces[0]!, backClues(back), ...faces.slice(1)])).toBe(1);
    expect(likelyBack(faces)).toBe(-1);
    expect(likelyBack([faces[0]!, backClues(back)])).toBe(-1); // too few to tell
  });
  it('cards laid edge to edge are cut apart by the usual card size', async () => {
    const { cutSheet } = await import('./sheet.js');
    const w = 700, h = 460, r = makeRaster(w, h, [246, 246, 243]);
    const card = (x0: number, y0: number, cw: number, ch: number) => {
      for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) {
        const o = (y * w + x) * 4, edge = x < x0 + 5 || y < y0 + 5 || x >= x0 + cw - 5 || y >= y0 + ch - 5;
        const c = edge ? [20, 20, 20] : [200, 150, 70];
        r.data[o] = c[0]!; r.data[o + 1] = c[1]!; r.data[o + 2] = c[2]!;
      }
    };
    card(30, 30, 126, 176); card(190, 30, 126, 176); card(350, 30, 126, 176);
    card(30, 250, 126, 176); card(156, 250, 126, 176); // these two touch
    card(350, 250, 126, 176);
    const res = cutSheet(r, { type: 'quest' });
    expect(res.crops).toHaveLength(6);
    expect(res.crops.every((c) => Math.abs(c.face.width / c.face.height - 126 / 176) < 0.08)).toBe(true);
  });
  it('turns the cards of a type that were scanned upside down', async () => {
    const { upsideDown, turnHalf } = await import('./sheet.js');
    const face = (seed: number) => {
      const r = makeRaster(70, 98);
      for (let y = 0; y < 98; y++) for (let x = 0; x < 70; x++) {
        const o = (y * 70 + x) * 4, art = y > 20 && y < 55 && noise(seed * 131 + x + y * 70) > 0.3;
        const c = y < 16 ? [30, 30, 30] : art ? [90 + seed * 10, 60, 120] : [235, 225, 200];
        r.data[o] = c[0]!; r.data[o + 1] = c[1]!; r.data[o + 2] = c[2]!;
      }
      return r;
    };
    const faces = Array.from({ length: 7 }, (_, i) => (i === 2 || i === 5 ? turnHalf(face(i)) : face(i)));
    expect(upsideDown(faces)).toEqual([false, false, true, false, false, true, false]);
    expect(upsideDown(faces.slice(0, 2))).toEqual([false, false]);
  });
  it('cards laid almost touching: a few odd outlines give way to a grid that sees more', async () => {
    const { preferGrid } = await import('./sheet.js');
    // A real 3 by 3 flatbed scan with hairline gaps came out as 4 odd outlines; the grid saw all 9.
    expect(preferGrid([{ shape: 'free' }, { shape: 'free' }, { shape: 'free' }, { shape: 'free' }], 9)).toBe(true);
    expect(preferGrid([{ shape: 'rect' }, { shape: 'rect' }, { shape: 'rect' }, { shape: 'free' }], 9)).toBe(false);
    expect(preferGrid([{ shape: 'free' }, { shape: 'free' }], 2)).toBe(false);
    expect(preferGrid([], 9)).toBe(false);
  });
});
