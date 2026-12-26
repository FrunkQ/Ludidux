// The ten colours of the Designer's Delight Box, for cards, pieces and players.
// Each has its own icon, so nobody has to tell two colours apart by hue.

import { BOX_COLOURS, type BoxColour } from '@ludidux/core';

export interface Ink {
  fill: string;
  /** Outline. */
  line: string;
  /** The side of a thick piece. */
  shade: string;
  /** Marks on the fill: readable on it. */
  detail: string;
}

export const INK: Record<BoxColour, Ink> = {
  red: { fill: '#d64545', line: '#571414', shade: '#9c2828', detail: '#fff6ee' },
  orange: { fill: '#ee8a2b', line: '#5c2c05', shade: '#b35d10', detail: '#3a1b02' },
  yellow: { fill: '#f4d03f', line: '#5c4705', shade: '#bd9717', detail: '#443402' },
  green: { fill: '#2f9e4f', line: '#0d3d1b', shade: '#1d6e34', detail: '#fff6ee' },
  blue: { fill: '#3f97e8', line: '#0c345c', shade: '#2169ad', detail: '#06213d' },
  indigo: { fill: '#3d3a9c', line: '#14123f', shade: '#28266c', detail: '#fff6ee' },
  violet: { fill: '#a35fd6', line: '#3a1657', shade: '#74399f', detail: '#fff6ee' },
  black: { fill: '#2e2b33', line: '#0f0e12', shade: '#17151a', detail: '#e8e2d2' },
  white: { fill: '#f6f1e4', line: '#2a2723', shade: '#c9c1ac', detail: '#2a2723' },
  brown: { fill: '#7d4c2c', line: '#2f1a0c', shade: '#54301a', detail: '#fff6ee' },
};
/** Bare wood, for a piece nobody owns. */
export const WOOD: Ink = { fill: '#d9b98a', line: '#4d3a20', shade: '#ab8a5a', detail: '#4d3a20' };

/** One icon per colour, in a 100 x 100 box. */
export const ICON: Record<BoxColour, string> = {
  red: 'M50 8 A42 42 0 1 0 50 92 A42 42 0 1 0 50 8 Z',
  orange: 'M50 8 L96 88 L4 88 Z',
  yellow: 'M50 4 L62 37 L97 38 L69 59 L79 93 L50 73 L21 93 L31 59 L3 38 L38 37 Z',
  green: 'M27 10 L73 10 L96 50 L73 90 L27 90 L4 50 Z',
  blue: 'M50 3 C62 26 82 44 82 64 A32 32 0 0 1 18 64 C18 44 38 26 50 3 Z',
  indigo: 'M66 6 A45 45 0 1 0 94 68 A38 38 0 1 1 66 6 Z',
  violet: 'M50 3 L88 50 L50 97 L12 50 Z',
  black: 'M36 6 L64 6 L64 36 L94 36 L94 64 L64 64 L64 94 L36 94 L36 64 L6 64 L6 36 L36 36 Z',
  white: 'M50 5 A45 45 0 1 0 50 95 A45 45 0 1 0 50 5 Z M50 29 A21 21 0 1 1 50 71 A21 21 0 1 1 50 29 Z',
  brown: 'M12 12 L88 12 L88 88 L12 88 Z',
};

export const colourHex = (c: BoxColour): string => INK[c].fill;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/**
 * The box colour nearest a hex value: players may still hold a colour from before
 * the ten, and what another device sends never reaches a drawing as it is.
 */
export function colourOf(hex: string | null | undefined): BoxColour | undefined {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  const a = rgb(hex);
  const far = (c: BoxColour) => rgb(INK[c].fill).reduce((n, v, i) => n + (v - a[i]) ** 2, 0);
  return BOX_COLOURS.reduce((best, c) => (far(c) < far(best) ? c : best));
}

const FALLBACK: BoxColour[] = ['red', 'blue', 'yellow', 'green', 'violet', 'orange', 'white', 'black', 'brown', 'indigo'];
/**
 * A different colour for every seat: what each player picked, first seat first.
 * A player whose colour is taken, or who picked none, gets the game's usual colour
 * for that seat if it is free, else the next free one.
 */
export function seatColours(seats: string[], picked: Record<string, string> = {}, usual: BoxColour[] = []): Record<string, BoxColour> {
  const out: Record<string, BoxColour> = {};
  const used = new Set<BoxColour>();
  const give = (s: string, c: BoxColour) => {
    out[s] = c;
    used.add(c);
  };
  for (const s of seats) {
    const c = colourOf(picked[s]);
    if (c && !used.has(c)) give(s, c);
  }
  seats.forEach((s, i) => {
    if (out[s]) return;
    const own = usual[i];
    give(s, own && !used.has(own) ? own : [...usual, ...FALLBACK].find((c) => !used.has(c)) ?? FALLBACK[i % FALLBACK.length]);
  });
  return out;
}

/** The names a game's rules give its sides, by seat (chess: White, Black). */
export interface Sides {
  names: string[];
  colours: BoxColour[];
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What a side is called at this table: "Orange (as White)", or just "White" when that is its colour. */
export function sideTitle(sides: Sides, i: number, colour: BoxColour): string {
  return sides.colours[i] === colour ? sides.names[i] : `${cap(colour)} (as ${sides.names[i]})`;
}

/**
 * Rules text in the players' own colours: "White goes first" reads "Orange (as
 * White) goes first" when orange plays White. The side is named once in each text,
 * then the colour alone; "white pieces" becomes "orange pieces".
 */
export function inPlayersColours(text: string, sides: Sides | undefined, colours: BoxColour[]): string {
  if (!sides || sides.colours.every((c, i) => c === colours[i])) return text;
  const seen = new Set<number>();
  const low = sides.names.map((n) => n.toLowerCase());
  return text.replace(new RegExp(`\\b(${[...sides.names, ...low].join('|')})\\b(['’]s)?(?! squares?\\b)`, 'g'), (all, word: string, s = '') => {
    const lower = low.indexOf(word);
    const i = lower >= 0 ? lower : sides.names.indexOf(word);
    const c = colours[i];
    if (!c || c === sides.colours[i]) return all;
    if (lower >= 0) return `${c}${s}`;
    const first = !seen.has(i);
    seen.add(i);
    return `${cap(c)}${s}${first ? ` (as ${sides.names[i]})` : ''}`;
  });
}
