// Faces drawn from text, for items with no picture good enough to show, and
// default backs drawn from a colour, a pattern and a label. Plain SVG strings,
// so they render anywhere (browser, table screen, a vision node's preview).

import type { AssetItem, BackDef, ImageRef } from './types.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Greedy word wrap by character count (good enough for a fallback face). */
export function wrap(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && (line + ' ' + word).length > width) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
  }
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1]!.replace(/.{0,2}$/, '…'); }
  return lines;
}

/** Width:height of an item's outline, defaulting by kind. */
export function aspect(item: Pick<AssetItem, 'kind' | 'shape'>): number {
  const s = item.shape;
  if (s?.k === 'rect') return s.w / s.h;
  if (s?.k === 'hex') return s.pointy ? Math.sqrt(3) / 2 : 2 / Math.sqrt(3);
  if (s?.k === 'circle') return 1;
  return item.kind === 'card' ? 63 / 88 : 1;
}

/** A clean face from an item's text: number, name, group, fields, then text. */
export function textFaceSvg(item: AssetItem, width = 250): string {
  const h = Math.round(width / aspect(item));
  const w = width;
  const pad = 12;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`);
  out.push(`<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${item.kind === 'card' ? 10 : 4}" fill="#fbf8f1" stroke="#555" stroke-width="2"/>`);
  let y = pad + 14;
  if (item.number) out.push(`<text x="${w - pad}" y="${y}" text-anchor="end" font-family="monospace" font-size="12" fill="#666">${esc(item.number)}</text>`);
  if (item.group) out.push(`<text x="${pad}" y="${y}" font-family="sans-serif" font-size="11" fill="#666">${esc(item.group)}</text>`);
  y += 8;
  for (const line of wrap(item.name ?? item.id, Math.floor((w - 2 * pad) / 9), 2)) {
    y += 18;
    out.push(`<text x="${w / 2}" y="${y}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="16" fill="#222">${esc(line)}</text>`);
  }
  y += 6;
  out.push(`<line x1="${pad}" y1="${y}" x2="${w - pad}" y2="${y}" stroke="#bbb"/>`);
  const fields = Object.entries(item.fields ?? {}).filter(([, v]) => v && v.length < 40).slice(0, 6);
  for (const [k, v] of fields) {
    y += 15;
    out.push(`<text x="${pad}" y="${y}" font-family="sans-serif" font-size="11" fill="#444"><tspan font-weight="700">${esc(k)}</tspan> ${esc(v)}</text>`);
  }
  if (item.text) {
    y += 8;
    const room = Math.max(1, Math.floor((h - y - pad) / 14));
    for (const line of wrap(item.text, Math.floor((w - 2 * pad) / 6.4), room)) {
      y += 14;
      out.push(`<text x="${pad}" y="${y}" font-family="serif" font-size="12" fill="#222">${esc(line)}</text>`);
    }
  }
  out.push('</svg>');
  return out.join('');
}

/** A default back: colour, pattern and an optional label (the deck's name). */
export function backSvg(gen: NonNullable<BackDef['generated']>, width = 250, ratio = 63 / 88): string {
  const w = width;
  const h = Math.round(width / ratio);
  const c = /^#[0-9a-f]{3,8}$/i.test(gen.colour) ? gen.colour : '#2c4a7a';
  const pat = {
    plain: '',
    stripes: '<path d="M0 10 L10 0" stroke="#fff" stroke-opacity=".25" stroke-width="3"/>',
    dots: '<circle cx="5" cy="5" r="1.8" fill="#fff" fill-opacity=".3"/>',
    diamonds: '<path d="M5 0 L10 5 L5 10 L0 5 Z" fill="#fff" fill-opacity=".18"/>',
  }[gen.pattern];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
    `<defs><pattern id="p" width="10" height="10" patternUnits="userSpaceOnUse">${pat}</pattern></defs>`,
    `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="10" fill="${c}" stroke="#222" stroke-width="2"/>`,
    `<rect x="12" y="12" width="${w - 24}" height="${h - 24}" rx="6" fill="url(#p)" stroke="#fff" stroke-opacity=".6" stroke-width="2"/>`,
    gen.label ? `<text x="${w / 2}" y="${h / 2 + 6}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="18" fill="#fff">${esc(gen.label)}</text>` : '',
    '</svg>',
  ].join('');
}

/** Pixels across the narrow side below which a face is too small to read. */
export const MIN_FACE_PX = 300;

/** Is a picture good enough to use as the face? Size only for now; blur and glare checks come with the camera step. */
export function faceGoodEnough(img: Pick<ImageRef, 'w' | 'h'>): boolean {
  if (!img.w || !img.h) return true;
  return Math.min(img.w, img.h) >= MIN_FACE_PX;
}

/** The back an item shows: its own picture, its shared back, or the pack default. */
export function backFor(item: AssetItem, backs: BackDef[], defaultBack?: string): BackDef | ImageRef | undefined {
  if (item.backImage) return item.backImage;
  const id = item.back ?? defaultBack;
  return backs.find((b) => b.id === id);
}
