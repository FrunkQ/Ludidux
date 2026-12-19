// Box lids for the game shelf, drawn by us: a colour and pattern picked from the
// pack id (so every box looks different but stays the same), and a simple
// picture for the kind of game. No published art, ever.

import type { ShelfKind } from '../shelf.js';

const PALETTE = [
  ['#2f5d50', '#e9c46a'],
  ['#264653', '#f4a261'],
  ['#6d2e46', '#f2d0a4'],
  ['#3d405b', '#f2cc8f'],
  ['#1d3557', '#a8dadc'],
  ['#7f4f24', '#ffe8d6'],
  ['#5a189a', '#ffd6ff'],
  ['#386641', '#f2e8cf'],
  ['#9d0208', '#ffba08'],
  ['#005f73', '#e9d8a6'],
  ['#4a4e69', '#f2e9e4'],
  ['#283618', '#dda15e'],
];

/** Small stable hash of a string (FNV-1a). */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function pattern(n: number, ink: string, pid: string): string {
  switch (n % 4) {
    case 0:
      return `<pattern id="${pid}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="14" fill="${ink}" opacity="0.08"/></pattern>`;
    case 1:
      return `<pattern id="${pid}" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="2" fill="${ink}" opacity="0.12"/></pattern>`;
    case 2:
      return `<pattern id="${pid}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 10h20M10 0v20" stroke="${ink}" stroke-width="1" opacity="0.1"/></pattern>`;
    default:
      return `<pattern id="${pid}" width="24" height="12" patternUnits="userSpaceOnUse"><path d="M0 12 L6 0 L12 12 L18 0 L24 12" fill="none" stroke="${ink}" stroke-width="1.2" opacity="0.1"/></pattern>`;
  }
}

/** The picture for each kind, drawn in a 100 x 100 box, light ink on the box colour. */
function picture(kind: ShelfKind, ink: string, bg: string): string {
  const card = (x: number, y: number, r: number, mark: string) =>
    `<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-14" y="-20" width="28" height="40" rx="3.5" fill="${ink}" stroke="${bg}" stroke-width="1.5"/>${mark}</g>`;
  switch (kind) {
    case 'cards':
      return (
        card(34, 56, -16, `<circle r="5" fill="${bg}" opacity="0.8"/>`) +
        card(50, 52, 0, `<path d="M0 -7 L6 0 L0 7 L-6 0Z" fill="${bg}" opacity="0.8"/>`) +
        card(66, 56, 16, `<path d="M-6 -6h12v12h-12z" fill="${bg}" opacity="0.8"/>`)
      );
    case 'patience':
      return [0, 1, 2, 3].map((i) => `<rect x="${18 + i * 17}" y="${26 + i * 6}" width="14" height="20" rx="2" fill="${ink}" stroke="${bg}" stroke-width="1"/><rect x="${18 + i * 17}" y="${40 + i * 6}" width="14" height="20" rx="2" fill="${ink}" opacity="0.75" stroke="${bg}" stroke-width="1"/>`).join('');
    case 'board': {
      let s = `<rect x="22" y="22" width="56" height="56" fill="${ink}" opacity="0.25"/>`;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2 === 0) s += `<rect x="${22 + x * 14}" y="${22 + y * 14}" width="14" height="14" fill="${ink}"/>`;
      return s + `<circle cx="43" cy="57" r="5" fill="${bg}"/><circle cx="57" cy="43" r="5" fill="${bg}" stroke="${ink}" stroke-width="1.5"/>`;
    }
    case 'grid':
      return `<path d="M42 24v52M58 24v52M24 42h52M24 58h52" stroke="${ink}" stroke-width="3.5" stroke-linecap="round"/><path d="M29 29l8 8M37 29l-8 8M63 63l8 8M71 63l-8 8" stroke="${ink}" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="50" r="4.5" fill="none" stroke="${ink}" stroke-width="3"/>`;
    case 'tiles': {
      const t = (x: number, y: number) => `<rect x="${x}" y="${y}" width="22" height="22" rx="1.5" fill="${ink}" stroke="${bg}" stroke-width="1.5"/>`;
      return t(28, 28) + t(50, 28) + t(28, 50) + t(50, 50) + `<path d="M28 39h44M61 39v33" stroke="${bg}" stroke-width="3" fill="none" opacity="0.7"/><circle cx="39" cy="61" r="4" fill="${bg}" opacity="0.7"/>`;
    }
    case 'deck':
      return [0, 1, 2].map((i) => `<rect x="${24 + i * 20}" y="${30 - i * 2}" width="16" height="24" rx="2" fill="${ink}" stroke="${bg}" stroke-width="1"/><rect x="${24 + i * 20}" y="${34 - i * 2}" width="16" height="24" rx="2" fill="${ink}" stroke="${bg}" stroke-width="1"/>`).join('') +
        `<circle cx="50" cy="72" r="7" fill="none" stroke="${ink}" stroke-width="2.5"/><path d="M50 68v8" stroke="${ink}" stroke-width="2.5"/>`;
    case 'dungeon':
      return `<path d="M30 76V44a20 20 0 0 1 40 0v32Z" fill="${ink}"/><path d="M38 76V48a12 12 0 0 1 24 0v28Z" fill="${bg}" opacity="0.85"/><circle cx="56" cy="62" r="2" fill="${ink}"/><path d="M22 76h56" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
  }
}

/** SVG markup for a box lid. Decorative: callers mark it aria-hidden. */
export function boxArt(id: string, kind: ShelfKind): string {
  const n = hash(id);
  const [bg, ink] = PALETTE[n % PALETTE.length];
  const pid = `box-${n.toString(36)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><defs>${pattern(n >>> 4, ink, pid)}</defs><rect width="100" height="100" fill="${bg}"/><rect width="100" height="100" fill="url(#${pid})"/>${picture(kind, ink, bg)}</svg>`;
}
