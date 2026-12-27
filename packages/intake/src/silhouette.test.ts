import { describe, expect, it } from 'vitest';
import { traceSilhouette } from './silhouette.js';

/** A picture from a rule: is this pixel ink? */
function picture(w: number, h: number, ink: (x: number, y: number) => boolean, dark = 30, light = 235, alpha = false) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = ink(x, y);
    data.set([on ? dark : light, on ? dark : light, on ? dark : light, alpha && !on ? 0 : 255], (y * w + x) * 4);
  }
  return { data, w, h };
}
const shape = (t: ReturnType<typeof traceSilhouette>) => {
  if (!t.ok) throw new Error(t.why);
  return t.shape;
};
const points = (d: string) => (d.match(/-?[\d.]+ -?[\d.]+/g) ?? []).map((p) => p.split(' ').map(Number));

describe('silhouette', () => {
  const disc = (x: number, y: number) => Math.hypot(x - 80, y - 70) < 40;
  it('traces a shape as one closed outline standing on the bottom of its box', () => {
    const s = shape(traceSilhouette(picture(160, 140, disc)));
    expect(s.d).toMatch(/^M[^M]+Z$/);
    for (const [x, y] of points(s.d)) expect(Math.abs(Math.hypot(x - 50, y - 51) - 43)).toBeLessThan(1.2);
    expect(Math.hypot(s.icon[0] - 50, s.icon[1] - 51)).toBeLessThan(2);
  });
  it('gives the same outline for light on dark, see-through pictures, and a line drawn round the edge', () => {
    const want = shape(traceSilhouette(picture(160, 140, disc))).d;
    expect(shape(traceSilhouette(picture(160, 140, disc, 235, 30))).d).toBe(want);
    expect(shape(traceSilhouette(picture(160, 140, disc, 235, 235, true))).d).toBe(want);
    expect(shape(traceSilhouette(picture(160, 140, (x, y) => disc(x, y) && Math.hypot(x - 80, y - 70) > 36))).d).toBe(want);
  });
  it('keeps corners, and ignores specks', () => {
    const s = shape(traceSilhouette(picture(100, 100, (x, y) => (x >= 20 && x < 80 && y >= 20 && y < 80) || (x < 4 && y > 5 && y < 9))));
    const corner = Math.min(...points(s.d).map(([x, y]) => Math.hypot(x - 7, y - 8)));
    expect(corner).toBeLessThan(2.5);
  });
  it('copes with parts that touch only at a corner', () => {
    expect(traceSilhouette(picture(60, 60, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30) || (x >= 30 && x < 50 && y >= 30 && y < 50))).ok).toBe(true);
  });
  it('says what is wrong when there is no usable shape', () => {
    expect(traceSilhouette(picture(80, 80, () => false))).toMatchObject({ ok: false, why: expect.stringMatching(/No clear shape/) });
    expect(traceSilhouette(picture(200, 200, (x, y) => Math.abs(x - y) < 2 && x > 20 && x < 180))).toMatchObject({ ok: false, why: expect.stringMatching(/too thin/) });
  });
});
