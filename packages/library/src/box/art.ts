// Designer's Delight Box: cards and pieces drawn by code as SVG, all our own
// work. A piece is a flat outline given some thickness, so any silhouette becomes
// a meeple; the outline alone can be saved for cutting or extruding.

import { BOX_COLOURS, type BoxColour, type BoxPiece, type BoxSymbol } from '@ludidux/core';
import { ICON, INK, WOOD, type Ink } from './colours.js';

/** Symbols in a 100 x 100 box (even-odd filled). */
export const SYMBOL: Record<BoxSymbol, string> = {
  arrow: 'M50 5 L90 48 L66 48 L66 95 L34 95 L34 48 L10 48 Z',
  reverse: 'M10 46 C12 22 32 8 54 10 C66 11 76 17 83 26 L94 16 L94 50 L60 50 L71 38 C66 31 60 27 52 26 C40 25 29 33 26 46 Z M90 54 C88 78 68 92 46 90 C34 89 24 83 17 74 L6 84 L6 50 L40 50 L29 62 C34 69 40 73 48 74 C60 75 71 67 74 54 Z',
  stop: 'M31 5 L69 5 L95 31 L95 69 L69 95 L31 95 L5 69 L5 31 Z M22 41 L22 59 L78 59 L78 41 Z',
  plus: 'M38 8 L62 8 L62 38 L92 38 L92 62 L62 62 L62 92 L38 92 L38 62 L8 62 L8 38 L38 38 Z',
  minus: 'M8 38 L92 38 L92 62 L8 62 Z',
  swap: 'M62 8 L94 31 L62 54 L62 40 L8 40 L8 22 L62 22 Z M38 46 L38 60 L92 60 L92 78 L38 78 L38 92 L6 69 Z',
  star: ICON.yellow,
  bolt: 'M60 3 L16 56 L46 56 L36 97 L84 40 L54 40 Z',
  eye: 'M3 50 C18 26 34 16 50 16 C66 16 82 26 97 50 C82 74 66 84 50 84 C34 84 18 74 3 50 Z M50 28 A22 22 0 1 0 50 72 A22 22 0 1 0 50 28 Z M50 40 A10 10 0 1 1 50 60 A10 10 0 1 1 50 40 Z',
  shield: 'M50 4 C62 14 76 18 90 18 C91 54 80 82 50 97 C20 82 9 54 10 18 C24 18 38 14 50 4 Z',
  lock: 'M20 44 L26 44 L26 32 C26 14 36 5 50 5 C64 5 74 14 74 32 L74 44 L80 44 Q86 44 86 50 L86 89 Q86 95 80 95 L20 95 Q14 95 14 89 L14 50 Q14 44 20 44 Z M39 44 L61 44 L61 32 C61 23 57 18 50 18 C43 18 39 23 39 32 Z M44 60 L44 80 L56 80 L56 60 Z',
  crown: 'M8 24 L30 46 L50 12 L70 46 L92 24 L84 72 L16 72 Z M16 78 L84 78 L84 90 L16 90 Z',
};

/** A piece's outline in a 100 x 100 box, how far its thickness goes (right and up), and where its icon sits [x, y, size]. */
interface Outline { d: string; depth: [number, number]; icon: [number, number, number] }
const T: [number, number] = [9, -6];
export const OUTLINE: Record<BoxPiece, Outline> = {
  pawn: { d: 'M50 8 C61 8 69 16 69 27 C69 34 66 40 61 44 L65 47 Q67 52 62 52 L59 52 C60 66 68 74 76 80 C80 83 81 88 80 93 Q80 95 78 95 L22 95 Q20 95 20 93 C19 88 20 83 24 80 C32 74 40 66 41 52 L38 52 Q33 52 35 47 L39 44 C34 40 31 34 31 27 C31 16 39 8 50 8 Z', depth: T, icon: [50, 80, 20] },
  cube: { d: 'M10 13 Q10 10 13 10 L87 10 Q90 10 90 13 L90 87 Q90 90 87 90 L13 90 Q10 90 10 87 Z', depth: [30, -26], icon: [50, 50, 42] },
  disc: { d: 'M50 16 C76 16 95 28 95 43 C95 58 76 70 50 70 C24 70 5 58 5 43 C5 28 24 16 50 16 Z', depth: [0, 16], icon: [50, 43, 28] },
  cylinder: { d: 'M50 4 C71 4 86 12 86 22 C86 32 71 40 50 40 C29 40 14 32 14 22 C14 12 29 4 50 4 Z', depth: [0, 55], icon: [50, 22, 22] },
  house: { d: 'M50 10 L91 47 Q92 50 89 50 L82 50 L82 90 Q82 93 79 93 L21 93 Q18 93 18 90 L18 50 L11 50 Q8 50 9 47 Z', depth: [18, -12], icon: [50, 66, 30] },
  meeple: { d: 'M50 8 C60 8 67 15 67 25 C67 30 65 34 62 37 C73 40 89 47 91 55 C92 61 87 64 81 64 L69 63 C72 72 80 81 84 89 C85 92 83 94 80 94 L59 94 C57 94 56 93 55 91 L50 82 L45 91 C44 93 43 94 41 94 L20 94 C17 94 15 92 16 89 C20 81 28 72 31 63 L19 64 C13 64 8 61 9 55 C11 47 27 40 38 37 C35 34 33 30 33 25 C33 15 40 8 50 8 Z', depth: T, icon: [50, 57, 22] },
  wizard: { d: 'M54 4 L66 33 C75 34 81 37 81 40 C81 44 74 46 66 46 C66 51 64 55 61 58 C73 62 80 74 85 91 C85 94 84 95 82 95 L18 95 C16 95 15 94 15 91 C20 74 27 62 39 58 C36 55 34 51 34 46 C26 46 19 44 19 40 C19 37 25 34 34 33 Z', depth: T, icon: [50, 78, 22] },
  guard: { d: 'M44 10 C54 10 61 17 61 27 L61 32 C61 35 58 38 55 40 C64 42 74 46 80 50 L80 24 L75 24 L83.5 5 L92 24 L87 24 L87 94 L80 94 L80 63 L63 61 C65 71 72 81 74 90 C74 93 73 94 71 94 L52 94 L44 82 L36 94 L17 94 C15 94 14 93 14 90 C16 81 22 71 25 61 L14 62 C8 62 5 58 6 54 C8 47 23 42 33 40 C30 38 27 35 27 32 L27 27 C27 17 34 10 44 10 Z', depth: T, icon: [44, 57, 21] },
  robot: { d: 'M46 3 L54 3 L54 11 L69 11 Q73 11 73 15 L73 32 Q73 36 69 36 L58 36 L58 42 L77 42 L77 47 L87 47 Q90 47 90 50 L90 73 L79 73 L79 60 L73 60 L73 74 L71 74 L71 92 Q71 95 68 95 L54 95 L54 81 L46 81 L46 95 L32 95 Q29 95 29 92 L29 74 L27 74 L27 60 L21 60 L21 73 L10 73 L10 50 Q10 47 13 47 L23 47 L23 42 L42 42 L42 36 L31 36 Q27 36 27 32 L27 15 Q27 11 31 11 L46 11 Z', depth: T, icon: [50, 59, 22] },
  cat: { d: 'M22 10 L35 21 C39 19 47 19 51 21 L64 10 L65 34 C65 43 61 49 56 52 C68 57 75 67 76 79 C80 76 81 70 78 63 C76 57 83 52 88 57 C97 69 92 91 75 95 L27 95 C23 95 22 91 25 89 L31 85 C29 75 29 62 31 52 C25 49 21 43 21 34 Z', depth: T, icon: [50, 74, 22] },
  sheep: { d: 'M22 39 C14 37 6 43 6 51 C6 58 12 62 19 60 C20 68 25 73 32 74 L32 90 Q32 93 35 93 L41 93 Q44 93 44 90 L44 77 L62 77 L62 90 Q62 93 65 93 L71 93 Q74 93 74 90 L74 74 C85 73 93 65 91 55 C96 46 90 36 80 36 C76 27 64 24 57 30 C49 23 38 26 35 33 C29 31 23 34 22 39 Z', depth: T, icon: [55, 53, 24] },
  ship: { d: 'M46 5 L54 5 L54 12 C73 21 83 39 83 59 L54 59 L54 67 L93 67 C91 82 83 94 73 94 L27 94 C17 94 9 82 7 67 L46 67 L46 59 L20 59 C23 41 32 25 46 17 Z', depth: T, icon: [50, 81, 19] },
  tower: { d: 'M23 8 L37 8 L37 19 L43.5 19 L43.5 8 L56.5 8 L56.5 19 L63 19 L63 8 L77 8 L77 35 L69 43 L73 86 L80 86 L80 95 L20 95 L20 86 L27 86 L31 43 L23 35 Z', depth: T, icon: [50, 64, 24] },
  tree: { d: 'M50 5 C60 5 68 11 70 20 C81 21 89 31 87 41 C93 51 88 63 77 66 C72 72 64 74 57 72 L57 86 L68 92 Q68 95 65 95 L35 95 Q32 95 32 92 L43 86 L43 72 C36 74 28 72 23 66 C12 63 7 51 13 41 C11 31 19 21 30 20 C32 11 40 5 50 5 Z', depth: T, icon: [50, 43, 26] },
};

/** Pieces a person can swap for a shape of their own. */
export const OWN_PIECES: BoxPiece[] = (Object.keys(OUTLINE) as BoxPiece[]).filter((p) => OUTLINE[p].depth === T);
export interface OwnShape { d: string; icon: [number, number, number] }
const own = new Map<BoxPiece, OwnShape>();
/** An outline is only path letters and numbers, so a saved one can never carry anything else into a drawing. */
export const validShape = (s: unknown): s is OwnShape => {
  const v = s as OwnShape | null;
  return !!v && typeof v.d === 'string' && v.d.length < 20_000 && /^M[MLQCZ\d .-]+Z$/.test(v.d) && Array.isArray(v.icon) && v.icon.length === 3 && v.icon.every((n) => Number.isFinite(n));
};
/** Draw a piece in the person's own shape on this device from now on (null: back to ours). */
export function setOwnShape(piece: BoxPiece, shape: OwnShape | null): void {
  if (shape && validShape(shape) && OWN_PIECES.includes(piece)) own.set(piece, shape);
  else own.delete(piece);
  cache.clear();
}
export const ownShape = (piece: BoxPiece): OwnShape | undefined => own.get(piece);
const outlineOf = (piece: BoxPiece): Outline => ({ ...OUTLINE[piece], ...own.get(piece) });

const put = (d: string, [x, y, size]: [number, number, number], fill: string) =>
  `<path d="${d}" fill="${fill}" fill-rule="evenodd" transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 100})"/>`;

const cache = new Map<string, string>();
function once(key: string, make: () => string): string {
  let s = cache.get(key);
  if (!s) cache.set(key, (s = make()));
  return s;
}

/** A piece in a colour, or in bare wood. `mark` replaces the colour's icon. */
export const pieceArt = (piece: BoxPiece, colour?: BoxColour, mark?: BoxSymbol): string => once(`${piece}|${colour}|${mark}`, () => draw(outlineOf(piece), colour, mark));
/** A shape of the person's own, drawn as a piece. */
export const shapeArt = (shape: OwnShape, colour?: BoxColour): string => draw({ ...shape, depth: T }, colour);

function draw({ d, depth: [dx, dy], icon }: Outline, colour?: BoxColour, mark?: BoxSymbol): string {
  const ink: Ink = colour ? INK[colour] : WOOD;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  // The thickness: the outline swept to its far side, dark edge first, then the shaded side.
  const sweep = (attrs: string) => Array.from({ length: n + 1 }, (_, i) => `<path d="${d}" ${attrs} transform="translate(${(dx * (n - i)) / n} ${(dy * (n - i)) / n})"/>`).join('');
  // A piece seen from above has its thickness inside the box already; the others shrink to make room for it.
  const s = dy > 0 ? 1 : 100 / (100 + n);
  const tx = ((100 - (100 + dx) * s) / 2).toFixed(2), ty = (dy > 0 ? 0 : (100 - (100 - dy) * s) / 2 - dy * s).toFixed(2);
  const top = mark ? put(SYMBOL[mark], [icon[0], icon[1], icon[2] * 1.4], ink.detail) : colour ? put(ICON[colour], icon, ink.detail) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" class="box-piece" aria-hidden="true"><g transform="translate(${tx} ${ty}) scale(${s.toFixed(4)})">`
    + sweep(`fill="${ink.line}" stroke="${ink.line}" stroke-width="5" stroke-linejoin="round"`)
    + sweep(`fill="${ink.shade}" stroke="${ink.shade}" stroke-width="1" stroke-linejoin="round"`)
    + `<path d="${d}" fill="${ink.fill}" stroke="${ink.line}" stroke-width="2" stroke-linejoin="round"/>${top}</g></svg>`;
}

/** Just the outline, at a real size in millimetres: for a cutter, or to give thickness in a 3D program. */
export function outlineFile(shape: BoxPiece | OwnShape, mm = 16): string {
  const { d } = typeof shape === 'string' ? outlineOf(shape) : shape;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${mm}mm" height="${mm}mm" viewBox="0 0 100 100"><path d="${d}" fill="none" stroke="#000" stroke-width="0.5"/></svg>\n`;
}

/** The colour of a card's suit prop: 1 to 10, or none. */
export const suitColour = (suit: unknown): BoxColour | undefined => BOX_COLOURS[Number(suit) - 1];

/** A number or symbol card, from its props suit, value and symbol. */
export function numberCardArt(props: Record<string, unknown>): string {
  const colour = suitColour(props.suit);
  const symbol = typeof props.symbol === 'string' && Object.hasOwn(SYMBOL, props.symbol) ? (props.symbol as BoxSymbol) : undefined;
  const value = Number.isInteger(props.value) ? String(props.value) : '';
  return once(`card|${colour}|${symbol}|${value}`, () => {
    const ink: Ink = colour ? INK[colour] : { fill: '#e4ded0', line: '#3a372f', shade: '#8d8778', detail: '#3a372f' };
    const font = `font-family="system-ui, 'Segoe UI', sans-serif" font-weight="800" text-anchor="middle"`;
    const small = [40, 40, 36, 28][value.length] ?? 22;
    const cx = value.length > 1 ? 46 : 38;
    // A line under numbers that read as another number upside down (6 and 9, 16 and 91).
    const line = /^[01689]*[69][01689]*$/.test(value);
    const corner = (value ? `<text x="${cx}" y="54" font-size="${small}" fill="${ink.detail}" ${font}>${value}</text>` : symbol ? put(SYMBOL[symbol], [38, 40, 32], ink.detail) : '')
      + (colour ? put(ICON[colour], [cx, 80, 26], ink.detail) : '');
    const size = [0, 150, 118, 80][value.length] ?? 64;
    const base = 175 + size * 0.36;
    const middle = value
      ? `<text x="125" y="${base}" font-size="${size}" fill="${ink.line}" ${font}>${value}</text>${line ? `<rect x="${125 - size * 0.28}" y="${base + 10}" width="${size * 0.56}" height="8" rx="4" fill="${ink.line}"/>` : ''}`
      : symbol ? put(SYMBOL[symbol], [125, 175, 112], ink.line) : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350" class="pcard-svg" aria-hidden="true">`
      + `<rect x="2" y="2" width="246" height="346" rx="18" fill="#fffdf8" stroke="#b9b4a8" stroke-width="3"/>`
      + `<rect x="13" y="13" width="224" height="324" rx="11" fill="${ink.fill}" stroke="${ink.line}" stroke-width="2"/>`
      + `<rect x="45" y="100" width="160" height="150" rx="16" fill="#fffdf8" stroke="${ink.line}" stroke-width="3"/>`
      + `${middle}${corner}<g transform="rotate(180 125 175)">${corner}</g></svg>`;
  });
}

/** Plain words for a number card: "green 7", "red stop", "star". */
export function numberCardName(props: Record<string, unknown>): string {
  return [suitColour(props.suit), props.value, props.symbol].filter((x) => x !== undefined && x !== '').join(' ');
}
