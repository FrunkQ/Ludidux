// Every rule pack in this repo, by short name (used by the referee CLI and the web demo).
import chess, { chessSix } from './chess/pack.js';
import bidExact from './bid-exact/pack.js';
import draughts from './draughts/pack.js';
import eightRanks from './eight-ranks/pack.js';
import fourSides from './four-sides/pack.js';
import fourTrades from './four-trades/pack.js';
import ginRummy from './gin-rummy/pack.js';
import heartsTrick from './hearts-trick/pack.js';
import hundredFour from './hundred-four/pack.js';
import lastingRanks from './lasting-ranks/pack.js';
import nineCells, { misere as nineCellsMisere } from './nine-cells/pack.js';
import oddQueen from './odd-queen/pack.js';
import openMelds from './open-melds/pack.js';
import partnerTricks from './partner-tricks/pack.js';
import rankBooks from './rank-books/pack.js';
import spadeTrumps from './spade-trumps/pack.js';
import sevenColumns from './seven-columns/pack.js';
import seventeenPiles from './seventeen-piles/pack.js';
import seventyTwoTiles from './seventy-two-tiles/pack.js';
import wildEights from './wild-eights/pack.js';
import threeRooms from './three-rooms/pack.js';
import type { GamePack } from '@ludidux/core';

export const packs: Record<string, GamePack> = {
  chess,
  'chess-six': chessSix,
  'bid-exact': bidExact,
  draughts,
  'eight-ranks': eightRanks,
  'four-sides': fourSides,
  'four-trades': fourTrades,
  'gin-rummy': ginRummy,
  'hearts-trick': heartsTrick,
  'hundred-four': hundredFour,
  'lasting-ranks': lastingRanks,
  'nine-cells': nineCells,
  'nine-cells-misere': nineCellsMisere,
  'odd-queen': oddQueen,
  'open-melds': openMelds,
  'partner-tricks': partnerTricks,
  'rank-books': rankBooks,
  'seven-columns': sevenColumns,
  'spade-trumps': spadeTrumps,
  'seventeen-piles': seventeenPiles,
  'seventy-two-tiles': seventyTwoTiles,
  'three-rooms': threeRooms,
  'wild-eights': wildEights,
};
