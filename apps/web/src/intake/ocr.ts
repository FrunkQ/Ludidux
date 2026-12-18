// Reading the text on a face in the browser (Tesseract, loaded on first use;
// free, nothing leaves the device). After Nine Pocket's reader: a face is read
// a few ways (whole, negative, the name bands enlarged) and reading stops as
// soon as the caller is satisfied.

import type { Worker } from 'tesseract.js';

let workerPromise: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('eng'));
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

export const warmUp = () => { void getWorker().catch(() => undefined); };

function redraw(src: HTMLCanvasElement, y: number, h: number, scale: number, filter: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const sy = Math.round(src.height * y), sh = Math.round(src.height * h);
  c.width = Math.round(src.width * scale);
  c.height = Math.round(sh * scale);
  const ctx = c.getContext('2d')!;
  ctx.filter = filter;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, sy, src.width, sh, 0, 0, c.width, c.height);
  return c;
}

function turned(src: HTMLCanvasElement, clockwise: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.height;
  c.height = src.width;
  const ctx = c.getContext('2d')!;
  if (clockwise) { ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); } else { ctx.translate(0, c.height); ctx.rotate(-Math.PI / 2); }
  ctx.drawImage(src, 0, 0);
  return c;
}

const PASSES: [string, (c: HTMLCanvasElement) => HTMLCanvasElement][] = [
  ['whole', (c) => c],
  ['top band', (c) => redraw(c, 0, 0.3, 1.8, 'grayscale(1) contrast(1.4)')],
  ['negative', (c) => redraw(c, 0, 1, 1, 'grayscale(1) invert(1) contrast(1.5)')],
  ['bottom band', (c) => redraw(c, 0.62, 0.38, 1.8, 'grayscale(1) contrast(1.4)')],
  // Names printed up the side, or a card found lying the other way round.
  ['turned right', (c) => turned(c, true)],
  ['turned left', (c) => turned(c, false)],
  ['upside down', (c) => turned(turned(c, true), true)],
];

/** Read pass by pass; `enough(textSoFar)` returning true stops early. */
export async function readFace(face: HTMLCanvasElement, enough: (text: string) => boolean = () => false): Promise<string> {
  const worker = await getWorker();
  let text = '';
  for (const [, prep] of PASSES) {
    const res = await worker.recognize(prep(face));
    text += res.data.text + '\n';
    if (enough(text)) break;
  }
  return text;
}
