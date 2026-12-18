// Traditional card games on the standard deck. The cards themselves are drawn by
// the table (apps/web/src/ui/cards.ts, our own design), so these entries carry
// only the game's common name and its learn-to-play pages.

import { ASSET_FORMAT } from '@ludidux/intake';
import type { BundledGame, Learn } from '../types.js';
import { crazyEights } from './crazy-eights.js';
import { hearts } from './hearts.js';

function cardGame(rulePack: string, title: string, learn: Learn): BundledGame {
  return {
    title,
    assets: { format: ASSET_FORMAT, id: `library.${rulePack.replace(/^ldx\./, '')}`, title, rulePack, items: [], backs: [], sources: [{ kind: 'typed', name: 'Ludidux library: standard playing cards drawn by us, public domain game' }] },
    art: {},
    learn,
  };
}

/** Bundled card games by rule pack id. */
export const cardGames: Record<string, BundledGame> = {
  'ldx.wild-eights': cardGame('ldx.wild-eights', 'Crazy Eights', crazyEights),
  'ldx.hearts-trick': cardGame('ldx.hearts-trick', 'Hearts', hearts),
};
