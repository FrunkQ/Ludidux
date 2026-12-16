// Every rule pack in this repo, by short name (used by the referee CLI and the web demo).
import eightRanks from './eight-ranks/pack.js';
import ginRummy from './gin-rummy/pack.js';
import hundredFour from './hundred-four/pack.js';
import seventeenPiles from './seventeen-piles/pack.js';
import seventyTwoTiles from './seventy-two-tiles/pack.js';
import type { GamePack } from '@ludidux/core';

export const packs: Record<string, GamePack> = {
  'eight-ranks': eightRanks,
  'gin-rummy': ginRummy,
  'hundred-four': hundredFour,
  'seventeen-piles': seventeenPiles,
  'seventy-two-tiles': seventyTwoTiles,
};
