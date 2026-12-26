// The figure maker (on /box.html): draw a shape, or give it a picture, and get a
// meeple in the chosen colour. All on this device.

import { type BoxColour, type BoxPiece } from '@ludidux/core';
import { traceSilhouette } from '@ludidux/intake';
import { OUTLINE, outlineFile, OWN_PIECES, ownShape, shapeArt, type OwnShape } from '@ludidux/library';
import { h } from './ui/render.js';
import { keepOwnPiece } from './ui/own-pieces.js';

const SIZE = 400;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function figureMaker(colour: () => BoxColour): { el: HTMLElement; recolour: () => void } {
  const pad = h('canvas', { class: 'fm-pad', width: String(SIZE), height: String(SIZE), role: 'img', 'aria-label': 'Drawing pad' });
  const g = pad.getContext('2d', { willReadFrequently: true })!;
  const out = h('div', { class: 'fm-out', role: 'img', 'aria-label': 'Your piece' });
  const said = h('p', { class: 'fm-said', role: 'status' });
  let shape: OwnShape | null = null;
  let picture: ImageData | null = null; // the picture being traced, when not drawing
  let tool: 'draw' | 'rub' = 'draw';
  const undo: ImageData[] = [];

  const clear = () => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, SIZE, SIZE);
  };
  const remember = () => {
    undo.push(g.getImageData(0, 0, SIZE, SIZE));
    if (undo.length > 30) undo.shift();
    back.disabled = false;
  };

  function show() {
    out.innerHTML = shape ? shapeArt(shape, colour()) : '';
    for (const b of [use, save]) b.disabled = !shape;
  }
  function read(empty = '') {
    const img = picture ?? g.getImageData(0, 0, SIZE, SIZE);
    const t = traceSilhouette({ data: img.data, w: img.width, h: img.height }, picture && fine.dataset.set ? { cut: Number(fine.value) / 100 } : {});
    shape = t.ok ? t.shape : null;
    said.textContent = t.ok ? '' : empty || t.why;
    show();
  }

  // Drawing. A closed line counts as the whole shape, so drawing round the edge is enough.
  const mirror = h('input', { type: 'checkbox', checked: '' });
  const size = h('input', { type: 'range', min: '6', max: '70', value: '22' });
  let last: [number, number] | null = null;
  const spot = (e: PointerEvent): [number, number] => {
    const r = pad.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE];
  };
  const stroke = (to: [number, number]) => {
    g.strokeStyle = tool === 'draw' ? '#222' : '#fff';
    g.lineWidth = Number(size.value);
    g.lineCap = g.lineJoin = 'round';
    for (const flip of mirror.checked ? [false, true] : [false]) {
      const x = (v: number) => (flip ? SIZE - v : v);
      g.beginPath();
      g.moveTo(x(last![0]), last![1]);
      g.lineTo(x(to[0]) + 0.01, to[1]);
      g.stroke();
    }
    last = to;
  };
  pad.onpointerdown = (e) => {
    if (e.button) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    if (picture) startDrawing();
    remember();
    last = spot(e);
    stroke(last);
  };
  pad.onpointermove = (e) => {
    if (last) for (const p of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) stroke(spot(p));
  };
  pad.onpointerup = pad.onpointercancel = () => {
    if (!last) return;
    last = null;
    read();
  };

  /** Leave the picture: carry on from the outline it gave. */
  function startDrawing() {
    picture = null;
    delete fine.dataset.set;
    fineRow.hidden = true;
    fill(shape?.d);
  }
  function fill(d: string | undefined) {
    clear();
    if (!d) return;
    g.setTransform(SIZE / 100, 0, 0, SIZE / 100, 0, 0);
    g.fillStyle = '#222';
    g.fill(new Path2D(d));
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  const tools = (['draw', 'rub'] as const).map((t) => {
    const b = h('button', { 'aria-pressed': String(t === tool) }, t === 'draw' ? 'Draw' : 'Rub out');
    b.onclick = () => {
      tool = t;
      tools.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
    return b;
  });
  const back = h('button', { disabled: '' }, 'Undo');
  back.onclick = () => {
    const was = undo.pop();
    if (was) {
      picture = null;
      fineRow.hidden = true;
      g.putImageData(was, 0, 0);
    }
    back.disabled = !undo.length;
    read(START);
  };
  const wipe = h('button', {}, 'Clear');
  wipe.onclick = () => {
    remember();
    picture = null;
    fineRow.hidden = true;
    clear();
    read(START);
  };
  const from = h('select', {}, h('option', { value: '' }, 'an empty pad'), ...OWN_PIECES.map((p) => h('option', { value: p }, `our ${p}`)));
  from.onchange = () => {
    remember();
    picture = null;
    fineRow.hidden = true;
    fill(from.value ? OUTLINE[from.value as BoxPiece].d : undefined);
    read(START);
  };

  // A picture: shrunk to the pad, then traced.
  const file = h('input', { type: 'file', accept: 'image/*' });
  const fine = h('input', { type: 'range', min: '2', max: '80', value: '25' });
  const fineRow = h('label', { hidden: '' }, 'How much to keep: more to less ', fine);
  fine.oninput = () => {
    fine.dataset.set = '1';
    read();
  };
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    // An <img> rather than createImageBitmap: that one refuses some SVG files.
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      said.textContent = 'This browser cannot open that file as a picture. Try a PNG or JPEG.';
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    remember();
    const s = SIZE / Math.max(img.naturalWidth || SIZE, img.naturalHeight || SIZE);
    const w = Math.max(1, Math.round((img.naturalWidth || SIZE) * s)), ht = Math.max(1, Math.round((img.naturalHeight || SIZE) * s));
    const small = h('canvas', { width: String(w), height: String(ht) });
    const sg = small.getContext('2d')!;
    sg.drawImage(img, 0, 0, w, ht);
    picture = sg.getImageData(0, 0, w, ht);
    clear();
    g.drawImage(small, (SIZE - w) / 2, (SIZE - ht) / 2);
    delete fine.dataset.set;
    fineRow.hidden = false;
    read();
  };

  // Keep it.
  const which = h('select', {}, ...OWN_PIECES.map((p) => h('option', { value: p }, p)));
  which.value = 'meeple';
  const use = h('button', {}, 'Use it');
  const ours = h('button', {}, 'Back to ours');
  const sync = () => (ours.hidden = !ownShape(which.value as BoxPiece));
  which.onchange = sync;
  use.onclick = () => {
    const kept = keepOwnPiece(which.value as BoxPiece, shape);
    said.textContent = kept ? `Every ${which.value} on this device now has your shape.` : 'Your shape is in use on this page, but this browser would not keep it. Save the outline to be safe.';
    sync();
  };
  ours.onclick = () => {
    keepOwnPiece(which.value as BoxPiece, null);
    said.textContent = `${cap(which.value)} is back to our shape.`;
    sync();
  };
  const save = h('button', {}, 'Save outline');
  save.onclick = () => {
    const url = URL.createObjectURL(new Blob([outlineFile(shape!)], { type: 'image/svg+xml' }));
    h('a', { href: url, download: 'my-meeple-outline.svg' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const START = 'Draw a shape, or just its edge with the ends joined up.';
  clear();
  read(START);
  sync();
  const el = h('section', { class: 'fm' },
    h('p', {}, 'Draw one, change one of ours, or use a picture: a dark shape on a plain light background works best. Pictures stay on this device.'),
    h('div', { class: 'fm-row' }, h('label', {}, 'Start from ', from), h('label', {}, 'or a picture ', file)),
    h('div', { class: 'fm-row' }, ...tools, back, wipe, h('label', {}, mirror, ' Mirror left and right'), h('label', {}, 'Pen size ', size)),
    fineRow,
    h('div', { class: 'fm-two' }, pad, out),
    said,
    h('div', { class: 'fm-row' }, h('label', {}, 'In games on this device, use it for every ', which), use, ours, save),
  );
  return { el, recolour: show };
}
