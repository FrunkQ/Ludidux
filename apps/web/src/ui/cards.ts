// Standard playing cards drawn by code: faces, pips, court cards, jokers and a
// back, as SVG built at run time (no image files). Any component from the Kit's
// standard deck (slot "As".."Kh" or "X1".., props rank and suit) is drawn this way,
// in every pack that uses it. Traditional cards carry no rights; the court cards
// are our own simple design.

import type { GamePack } from '@ludidux/core';

const SLOT = /^([A2-9TJQK])([scdh])$|^X\d+$/;
const RANK_LABEL: Record<string, string> = { A: 'A', T: '10', J: 'J', Q: 'Q', K: 'K' };
const SUIT_NAME: Record<string, string> = { s: 'spades', c: 'clubs', d: 'diamonds', h: 'hearts' };
const RANK_NAME: Record<string, string> = { A: 'ace', T: 'ten', J: 'jack', Q: 'queen', K: 'king' };
const RED = '#c0262d';
const BLACK = '#1b1b1f';

/** Suit shapes in a 100 x 100 box. */
const SUIT_PATH: Record<string, string> = {
  d: 'M50 4 L88 50 L50 96 L12 50 Z',
  h: 'M50 92 C22 68 6 52 6 31 C6 15 18 5 31 5 C40 5 47 10 50 19 C53 10 60 5 69 5 C82 5 94 15 94 31 C94 52 78 68 50 92 Z',
  s: 'M50 4 C78 30 94 44 94 61 C94 75 84 84 71 84 C62 84 56 80 53 74 C54 84 58 91 65 96 L35 96 C42 91 46 84 47 74 C44 80 38 84 29 84 C16 84 6 75 6 61 C6 44 22 30 50 4 Z',
  c: 'M50 6 A20 20 0 0 1 66 39 A20 20 0 1 1 55 72 C56 83 59 90 66 96 L34 96 C41 90 44 83 45 72 A20 20 0 1 1 34 39 A20 20 0 0 1 50 6 Z',
};

const decks = new Map<string, string[]>();

/** Back colours by deck, in the order a pack's deck types first appear: [field, lattice]. */
const BACKS: [string, string][] = [['#24407a', '#3f63ad'], ['#8a1f2b', '#b8414d'], ['#1f5e3a', '#3c8a5c'], ['#4b2f73', '#7253a0'], ['#7a5a12', '#a8822f'], ['#2a2a2e', '#55555c']];

/** Note which component types in these packs are playing cards or number cards from the box (so face-down ones get a card back). */
export function registerStandardDecks(packs: Iterable<GamePack>): void {
  for (const p of packs) {
    const types = [...new Set(p.components.filter((c) => c.look?.std === 'number-card' || (SLOT.test(c.slot) && 'rank' in (c.props ?? {}) && 'suit' in (c.props ?? {}))).map((c) => c.type))];
    if (types.length) decks.set(p.id, types);
  }
}

export const isStandardCardType = (packId: string, type: string): boolean => decks.get(packId)?.includes(type) ?? false;
/** Which deck (0, 1, ...) a card type is in its pack, for the back colour. */
export const deckIndex = (packId: string, type: string): number => Math.max(0, decks.get(packId)?.indexOf(type) ?? 0);
export const isStandardCardSlot = (slot: string): boolean => SLOT.test(slot);

/** Plain words, e.g. "queen of hearts", "seven of clubs", "joker". */
export function cardName(slot: string): string {
  if (slot.startsWith('X')) return 'joker';
  const r = slot[0];
  const n = RANK_NAME[r] ?? ['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Number(r)];
  return `${n} of ${SUIT_NAME[slot[1]]}`;
}

const pip = (suit: string, x: number, y: number, size: number, flip = false, fill = suit === 'd' || suit === 'h' ? RED : BLACK) =>
  `<path d="${SUIT_PATH[suit]}" fill="${fill}" transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 100})${flip ? ` rotate(180 50 50)` : ''}"/>`;

// Pip positions on a 250 x 350 card: columns and rows of the usual layouts.
const L = 82, C = 125, R = 168;
const LAYOUT: Record<string, [number, number][]> = {
  '2': [[C, 78], [C, 272]],
  '3': [[C, 78], [C, 175], [C, 272]],
  '4': [[L, 78], [R, 78], [L, 272], [R, 272]],
  '5': [[L, 78], [R, 78], [C, 175], [L, 272], [R, 272]],
  '6': [[L, 78], [R, 78], [L, 175], [R, 175], [L, 272], [R, 272]],
  '7': [[L, 78], [R, 78], [C, 126], [L, 175], [R, 175], [L, 272], [R, 272]],
  '8': [[L, 78], [R, 78], [C, 126], [L, 175], [R, 175], [C, 224], [L, 272], [R, 272]],
  '9': [[L, 78], [R, 78], [L, 143], [R, 143], [C, 175], [L, 207], [R, 207], [L, 272], [R, 272]],
  T: [[L, 78], [R, 78], [C, 110], [L, 143], [R, 143], [L, 207], [R, 207], [C, 240], [L, 272], [R, 272]],
};

function court(rank: string, suit: string, ink: string): string {
  // A framed panel, mirrored top and bottom like a real court card: a crown (king,
  // queen) or a feathered cap (jack), the letter, the suit.
  const crown: Record<string, string> = {
    K: 'M-30 10 L-30 -14 L-15 0 L0 -20 L15 0 L30 -14 L30 10 Z',
    Q: 'M-26 10 L-26 -8 L-13 4 L0 -16 L13 4 L26 -8 L26 10 Z M-4 -22 A4 4 0 1 0 4 -22 A4 4 0 1 0 -4 -22',
    J: 'M-28 10 C-30 -4 -16 -14 0 -14 C16 -14 30 -6 30 6 L30 10 Z M10 -12 C14 -28 26 -38 38 -42 C34 -30 26 -18 16 -10 Z',
  };
  const half = `<g transform="translate(125 175)">
    <path d="${crown[rank]}" transform="translate(0 -92)" fill="#e9b949" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>
    <text x="0" y="-28" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="62" font-weight="700" fill="${ink}">${rank}</text>
    ${pip(suit, -46, -96, 24)}
  </g>`;
  return `<rect x="52" y="52" width="146" height="246" rx="8" fill="#fbf6ea" stroke="${ink}" stroke-width="3"/>
    <rect x="58" y="58" width="134" height="234" rx="5" fill="none" stroke="#e9b949" stroke-width="2"/>
    <line x1="58" y1="175" x2="192" y2="175" stroke="${ink}" stroke-width="2" opacity="0.5"/>
    ${half}<g transform="rotate(180 125 175)">${half}</g>`;
}

/** SVG markup for a card face by slot ("Qh", "Tc", "X1"). */
export function cardFaceSvg(slot: string): string {
  const frame = (body: string, ink: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350" class="pcard-svg" aria-hidden="true">
      <rect x="2" y="2" width="246" height="346" rx="18" fill="#fffdf8" stroke="#b9b4a8" stroke-width="3"/>${body.replace(/INK/g, ink)}</svg>`;
  if (slot.startsWith('X')) {
    const star = 'M0 -40 L11 -12 L40 -12 L17 6 L26 34 L0 17 L-26 34 L-17 6 L-40 -12 L-11 -12 Z';
    const ink = slot === 'X2' ? RED : BLACK;
    return frame(`<g fill="INK" font-family="Georgia, serif" font-weight="700" font-size="30" text-anchor="middle">
      <text x="24" y="44" font-size="22">J</text><text x="24" y="66" font-size="22">O</text><text x="24" y="88" font-size="22">K</text><text x="24" y="110" font-size="22">E</text><text x="24" y="132" font-size="22">R</text>
      <g transform="rotate(180 125 175)"><text x="24" y="44" font-size="22">J</text><text x="24" y="66" font-size="22">O</text><text x="24" y="88" font-size="22">K</text><text x="24" y="110" font-size="22">E</text><text x="24" y="132" font-size="22">R</text></g>
      <path d="${star}" transform="translate(125 175) scale(1.6)" fill="#e9b949" stroke="INK" stroke-width="2"/></g>`, ink);
  }
  const m = /^([A2-9TJQK])([scdh])$/.exec(slot);
  if (!m) return frame('', BLACK);
  const [, rank, suit] = m;
  const ink = suit === 'd' || suit === 'h' ? RED : BLACK;
  const label = RANK_LABEL[rank] ?? rank;
  const corner = `<text x="26" y="52" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${label.length > 1 ? 34 : 40}" font-weight="700" fill="INK" ${label.length > 1 ? 'letter-spacing="-3"' : ''}>${label}</text>${pip(suit, 26, 76, 26)}`;
  const corners = `${corner}<g transform="rotate(180 125 175)">${corner}</g>`;
  let body: string;
  if (rank === 'A') body = pip(suit, 125, 175, suit === 's' ? 120 : 90);
  else if (rank === 'J' || rank === 'Q' || rank === 'K') body = court(rank, suit, ink);
  else body = LAYOUT[rank].map(([x, y]) => pip(suit, x, y, 46, y > 176)).join('');
  return frame(corners + body, ink);
}

/** SVG markup for the card back: a lattice in a framed panel with a quiet Ludidux mark. Deck 0, 1, ... get different colours. */
export function cardBackSvg(deck = 0): string {
  const [field, line] = BACKS[deck % BACKS.length];
  const id = `ldx-back-${deck % BACKS.length}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350" class="pcard-svg" aria-hidden="true">
    <defs><pattern id="${id}" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="20" height="20" fill="${field}"/><path d="M0 10 H20 M10 0 V20" stroke="${line}" stroke-width="4"/></pattern></defs>
    <rect x="2" y="2" width="246" height="346" rx="18" fill="#fffdf8" stroke="#b9b4a8" stroke-width="3"/>
    <rect x="16" y="16" width="218" height="318" rx="10" fill="url(#${id})" stroke="${field}" stroke-width="3"/>
    <rect x="26" y="26" width="198" height="298" rx="6" fill="none" stroke="#e9b949" stroke-width="2"/>
    <rect x="48" y="152" width="154" height="46" rx="23" fill="${field}" stroke="#e9b949" stroke-width="2"/>
    <text x="125" y="182" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="19" letter-spacing="3" fill="#e9b949" opacity="0.9">LUDIDUX</text>
    <g fill="#e9b949" opacity="0.85"><path d="M125 60 L137 72 L125 84 L113 72 Z"/><path d="M125 266 L137 278 L125 290 L113 278 Z"/></g></svg>`;
}
