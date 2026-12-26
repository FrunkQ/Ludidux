// Draughts on its board (ldx.draughts). The pieces are standard discs from the
// Designer's Delight Box, in each player's own colour; only the board is here.

import { ASSET_FORMAT } from '@ludidux/intake';
import { boardSvg } from '../chess/art.js';
import { moveSquares } from '../chess/index.js';
import type { BundledGame } from '../types.js';

const NAMES = ['Black', 'White'];
export const draughts: BundledGame = {
  title: 'Draughts',
  assets: {
    format: ASSET_FORMAT, id: 'library.draughts', title: 'Draughts', rulePack: 'ldx.draughts', backs: [],
    items: [{ id: 'board', kind: 'board', name: '8 x 8 board', count: 1, faceOk: true, shape: { k: 'rect', w: 8, h: 8 }, face: { key: 'library/draughts/board.svg', mime: 'image/svg+xml' } }],
    sources: [{ kind: 'typed', name: 'Ludidux library: drawn by us, public domain game' }],
  },
  art: { 'library/draughts/board.svg': boardSvg(8, 8), 'library/draughts/board-flipped.svg': boardSvg(8, 8, undefined, true) },
  // The darker side moves first.
  sides: { names: NAMES, colours: ['black', 'white'] },
  name: (p) => (NAMES[Number(p.side) - 1] ? `${NAMES[Number(p.side) - 1].toLowerCase()} ${p.kind === 2 ? 'king' : 'man'}` : undefined),
  quietZones: ['box', 'kings', 'crowned'],
  board: { zone: 'board', w: 8, h: 8, art: 'library/draughts/board.svg', flipFor: ['s2'], artFlipped: 'library/draughts/board-flipped.svg', moveSquares },
};
