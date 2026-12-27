// Chess pieces and board, drawn by us as SVG from simple shapes (no outside
// piece set is copied or traced). Each piece sits in a 100 x 100 box on a plinth.
// Shapes differ clearly by outline so pieces read without colour, and the two
// sides differ by fill and by outline, so a recoloured side still reads.

export type Kind = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king';
export const KINDS: Kind[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

export interface Ink {
  fill: string;
  line: string;
  /** Inner detail lines (eye, slit, bands). */
  detail: string;
}

export const SIDE_INK: Record<1 | 2, Ink> = {
  1: { fill: '#f6f1e4', line: '#2a2723', detail: '#2a2723' },
  2: { fill: '#2e2b33', line: '#0f0e12', detail: '#e8e2d2' },
};

const BASE = 'M22 90 L78 90 Q80 90 80 87 L80 84 Q80 80 75 79 L25 79 Q20 80 20 84 L20 87 Q20 90 22 90 Z';

/** Outline shapes (filled) and detail strokes, per kind. */
const SHAPES: Record<Kind, { body: string[]; detail?: string[]; dots?: [number, number, number][] }> = {
  pawn: {
    body: [
      'M33 79 C37 70 42 63 43 57 L57 57 C58 63 63 70 67 79 Z',
      'M37 57 Q37 52 50 52 Q63 52 63 57 Q63 60 50 60 Q37 60 37 57 Z',
    ],
    dots: [[50, 40, 12.5]],
  },
  rook: {
    body: [
      'M32 79 L35 43 L65 43 L68 79 Z',
      'M29 44 L29 21 L38 21 L38 28 L45 28 L45 21 L55 21 L55 28 L62 28 L62 21 L71 21 L71 44 Z',
    ],
    detail: ['M36 50 L64 50', 'M34 71 L66 71'],
  },
  bishop: {
    body: [
      'M33 79 C39 70 43 64 44 57 L56 57 C57 64 61 70 67 79 Z',
      'M38 57 Q38 52 50 52 Q62 52 62 57 Q62 61 50 61 Q38 61 38 57 Z',
      'M50 17 C63 27 66 39 61 51 L39 51 C34 39 37 27 50 17 Z',
    ],
    detail: ['M55 27 L46 41'],
    dots: [[50, 13, 4.5]],
  },
  knight: {
    // A horse's head facing left: ears, forehead, muzzle, jaw, then the neck down to the plinth.
    body: [
      'M31 79 C30 69 35 61 43 55 C46 53 46 50 44 49 L35 54 C30 57 24 56 22 52 L20 47 C19 44 21 41 24 39 C31 31 36 24 41 19 L42 11 L48 17 L52 11 L55 19 C66 26 71 38 71 52 C71 62 69 71 69 79 Z',
    ],
    detail: ['M61 26 C66 36 67 48 66 60 C65 68 65 73 65 76', 'M23 45 L26 45'],
    dots: [[40, 30, 2.6]],
  },
  queen: {
    body: [
      'M32 79 C40 69 43 57 42 46 L58 46 C57 57 60 69 68 79 Z',
      'M36 46 Q36 41 50 41 Q64 41 64 46 Q64 50 50 50 Q36 50 36 46 Z',
      'M36 42 L29 22 L41 33 L45 17 L50 31 L55 17 L59 33 L71 22 L64 42 Z',
    ],
    detail: ['M38 64 L62 64'],
    dots: [[29, 20, 3.8], [45, 15, 3.8], [55, 15, 3.8], [71, 20, 3.8]],
  },
  king: {
    body: [
      'M32 79 C40 69 43 57 42 46 L58 46 C57 57 60 69 68 79 Z',
      'M36 46 Q36 41 50 41 Q64 41 64 46 Q64 50 50 50 Q36 50 36 46 Z',
      'M37 42 C33 35 35 28 42 27 L58 27 C65 28 67 35 63 42 Z',
      'M47 27 L47 19 L41 19 L41 13 L47 13 L47 6 L53 6 L53 13 L59 13 L59 19 L53 19 L53 27 Z',
    ],
    detail: ['M38 64 L62 64', 'M39 35 L61 35'],
  },
};

/** One piece as a standalone SVG document. */
export function pieceSvg(kind: Kind, side: 1 | 2, ink: Ink = SIDE_INK[side], icon?: string): string {
  const s = SHAPES[kind];
  const stroke = `stroke="${ink.line}" stroke-width="2.4" stroke-linejoin="round"`;
  const parts = [
    `<path d="${BASE}" fill="${ink.fill}" ${stroke}/>`,
    ...s.body.map((d) => `<path d="${d}" fill="${ink.fill}" ${stroke}/>`),
    ...(s.dots ?? []).map(([x, y, r]) =>
      kind === 'knight'
        ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${ink.detail}"/>`
        : `<circle cx="${x}" cy="${y}" r="${r}" fill="${ink.fill}" ${stroke}/>`,
    ),
    ...(s.detail ?? []).map((d) => `<path d="${d}" fill="none" stroke="${ink.detail}" stroke-width="2" stroke-linecap="round"/>`),
    icon ? `<path d="${icon}" fill="${ink.detail}" fill-rule="evenodd" transform="translate(44.5 79) scale(0.11)"/>` : '',
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" class="piece-svg" role="img" aria-label="${side === 1 ? 'light' : 'dark'} ${kind}">${parts.join('')}</svg>`;
}

export const BOARD_INK = { light: '#efe2c4', dark: '#a7764f', edge: '#4a3426', label: '#efe2c4' };

/** An empty board of w x h squares with file letters and rank numbers, a1 bottom left (light side's view), or top right when flipped (dark side's view). */
export function boardSvg(w = 8, h = 8, ink = BOARD_INK, flipped = false): string {
  const sq = 100, m = 36;
  const cells: string[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dark = (x + y) % 2 === 0; // a1 is a dark square
      cells.push(`<rect x="${m + (flipped ? w - 1 - x : x) * sq}" y="${m + (flipped ? y : h - 1 - y) * sq}" width="${sq}" height="${sq}" fill="${dark ? ink.dark : ink.light}"/>`);
    }
  const labels: string[] = [];
  for (let x = 0; x < w; x++)
    labels.push(`<text x="${m + (flipped ? w - 1 - x : x) * sq + sq / 2}" y="${m + h * sq + 26}" text-anchor="middle">${String.fromCharCode(97 + x)}</text>`);
  for (let y = 0; y < h; y++) labels.push(`<text x="${m / 2}" y="${m + (flipped ? y : h - 1 - y) * sq + sq / 2 + 9}" text-anchor="middle">${y + 1}</text>`);
  const W = w * sq + 2 * m, H = h * sq + 2 * m;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="board-svg" role="img" aria-label="${w} by ${h} board">`
    + `<rect width="${W}" height="${H}" rx="14" fill="${ink.edge}"/>${cells.join('')}`
    + `<g font-family="system-ui, sans-serif" font-size="24" fill="${ink.label}">${labels.join('')}</g></svg>`;
}
