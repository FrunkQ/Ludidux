// Bundled assets for the chess rule packs (ldx.chess, ldx.chess-six). Chess is
// public domain; every picture here is our own drawing (see art.ts).

import { ASSET_FORMAT, type AssetItem, type AssetPack } from '@ludidux/intake';
import type { BundledGame } from '../types.js';
import type { BoxColour } from '@ludidux/core';
import { ICON, INK, type Sides } from '../box/colours.js';
import { boardSvg, KINDS, pieceSvg, type Kind } from './art.js';
import { chessLearn } from './learn.js';

const NAME: Record<Kind, string> = { pawn: 'Pawn', knight: 'Knight', bishop: 'Bishop', rook: 'Rook', queen: 'Queen', king: 'King' };
const SIDE = { 1: 'White', 2: 'Black' } as const;
const key = (kind: Kind, side: 1 | 2) => `library/chess/${kind}-${side}.svg`;

function assets(rulePack: string, title: string, size: number, counts: Record<Kind, number>): AssetPack {
  const items: AssetItem[] = [];
  for (const side of [1, 2] as const)
    for (const kind of KINDS)
      items.push({
        id: `${kind}-${side}`,
        kind: 'piece',
        group: SIDE[side],
        name: `${SIDE[side]} ${NAME[kind]}`,
        count: counts[kind],
        face: { key: key(kind, side), mime: 'image/svg+xml', w: 100, h: 100 },
        faceOk: true,
        slot: `${kind}-${side}`,
      });
  items.push({ id: 'board', kind: 'board', name: `${size} x ${size} board`, count: 1, faceOk: true, shape: { k: 'rect', w: size, h: size }, face: { key: `library/chess/board-${size}.svg`, mime: 'image/svg+xml' } });
  return { format: ASSET_FORMAT, id: `library.${rulePack.replace(/^ldx\./, '')}`, title, rulePack, items, backs: [], sources: [{ kind: 'typed', name: 'Ludidux library: drawn by us, public domain game' }] };
}

const art: Record<string, string> = {
  'library/chess/board-8.svg': boardSvg(8, 8),
  'library/chess/board-6.svg': boardSvg(6, 6),
  'library/chess/board-8-flipped.svg': boardSvg(8, 8, undefined, true),
  'library/chess/board-6-flipped.svg': boardSvg(6, 6, undefined, true),
};
for (const side of [1, 2] as const) for (const kind of KINDS) art[key(kind, side)] = pieceSvg(kind, side);

/** Rule pack piece props: kind 1..6 = pawn, knight, bishop, rook, queen, king; side 1 or 2. */
function face(props: Record<string, unknown>): string | undefined {
  const kind = KINDS[Number(props.kind) - 1];
  const side = Number(props.side);
  return kind && (side === 1 || side === 2) ? key(kind, side) : undefined;
}

const SIDES: Sides = { names: ['White', 'Black'], colours: ['white', 'black'] };
const tinted = new Map<string, string>();
/** A piece in its player's colour, with that colour's icon on the base. The usual white and black stay as drawn. */
function tint(props: Record<string, unknown>, colour: BoxColour): string | undefined {
  const kind = KINDS[Number(props.kind) - 1];
  const side = Number(props.side);
  if (!kind || (side !== 1 && side !== 2) || colour === SIDES.colours[side - 1]) return undefined;
  const k = `${kind}|${side}|${colour}`;
  if (!tinted.has(k)) tinted.set(k, pieceSvg(kind, side, INK[colour], ICON[colour]));
  return tinted.get(k);
}

/** Board moves are prompt answers like "e2e4" or "e7e8q"; squares as [file, rank] from 0. */
export function moveSquares(choice: unknown): { from: [number, number]; to: [number, number]; extra?: string } | undefined {
  if (typeof choice !== 'string') return undefined;
  const m = /^([a-z])(\d+)([a-z])(\d+)([a-z]?)$/.exec(choice);
  if (!m) return undefined;
  const sq = (f: string, r: string): [number, number] => [f.charCodeAt(0) - 97, Number(r) - 1];
  return { from: sq(m[1], m[2]), to: sq(m[3], m[4]), extra: m[5] || undefined };
}

const PROMOTE: Record<string, string> = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };

function game(rulePack: string, title: string, size: number, counts: Record<Kind, number>): BundledGame {
  return {
    title,
    assets: assets(rulePack, title, size, counts),
    art,
    face,
    tint,
    sides: SIDES,
    name: (props) => {
      const kind = KINDS[Number(props.kind) - 1];
      return kind ? `${SIDE[Number(props.side) === 2 ? 2 : 1].toLowerCase()} ${kind}` : undefined;
    },
    learn: size === 8 ? chessLearn : undefined,
    quietZones: ['spares', 'box', 'promoted'],
    board: { zone: 'board', w: size, h: size, art: `library/chess/board-${size}.svg`, flipFor: ['s2'], artFlipped: `library/chess/board-${size}-flipped.svg`, moveSquares, extraName: (x) => PROMOTE[x] ?? x },
  };
}

export const chess = game('ldx.chess', 'Chess', 8, { pawn: 8, knight: 2, bishop: 2, rook: 2, queen: 1, king: 1 });
export const chessSix = game('ldx.chess-six', 'Chess on six by six', 6, { pawn: 6, knight: 2, bishop: 0, rook: 2, queen: 1, king: 1 });
