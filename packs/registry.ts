// Every rule pack in this repo, by short name (used by the referee CLI and the web demo).
import chess, { chessSix } from './chess/pack.js';
import eightRanks from './eight-ranks/pack.js';
import ginRummy from './gin-rummy/pack.js';
import heartsTrick from './hearts-trick/pack.js';
import hundredFour from './hundred-four/pack.js';
import nineCells, { misere as nineCellsMisere } from './nine-cells/pack.js';
import rankBooks from './rank-books/pack.js';
import sevenColumns from './seven-columns/pack.js';
import seventeenPiles from './seventeen-piles/pack.js';
import seventyTwoTiles from './seventy-two-tiles/pack.js';
import wildEights from './wild-eights/pack.js';
import type { GamePack } from '@ludidux/core';

export const packs: Record<string, GamePack> = {
  chess,
  'chess-six': chessSix,
  'eight-ranks': eightRanks,
  'gin-rummy': ginRummy,
  'hearts-trick': heartsTrick,
  'hundred-four': hundredFour,
  'nine-cells': nineCells,
  'nine-cells-misere': nineCellsMisere,
  'rank-books': rankBooks,
  'seven-columns': sevenColumns,
  'seventeen-piles': seventeenPiles,
  'seventy-two-tiles': seventyTwoTiles,
  'wild-eights': wildEights,
};
