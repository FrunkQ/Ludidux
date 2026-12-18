// Traditional card games on the standard deck. The cards themselves are drawn by
// the table (apps/web/src/ui/cards.ts, our own design), so these entries carry
// only the game's common name and its learn-to-play pages.

import { ASSET_FORMAT } from '@ludidux/intake';
import type { BundledGame, Learn, SpreadCell, SpreadSpec } from '../types.js';
import { crazyEights } from './crazy-eights.js';
import { hearts } from './hearts.js';
import { goFish } from './go-fish.js';
import { klondike } from './klondike.js';

function cardGame(rulePack: string, title: string, learn: Learn, extra: Partial<BundledGame> = {}): BundledGame {
  return {
    ...extra,
    title,
    assets: { format: ASSET_FORMAT, id: `library.${rulePack.replace(/^ldx\./, '')}`, title, rulePack, items: [], backs: [], sources: [{ kind: 'typed', name: 'Ludidux library: standard playing cards drawn by us, public domain game' }] },
    art: {},
    learn,
  };
}

const RANK_PLURAL = ['', 'aces', 'twos', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings'];
/** Go Fish asks are "seat:rank". */
const askLabel = (o: unknown, name: (s: string) => string) => {
  const m = typeof o === 'string' ? /^(s\d+):(\d+)$/.exec(o) : null;
  return m ? `Ask ${name(m[1])} for ${RANK_PLURAL[Number(m[2])]}` : undefined;
};

/** Patience move codes: "draw", "w>f", "w>3", "2>f", "4.1>6". */
const moveLabel = (o: unknown) => {
  if (typeof o !== 'string') return undefined;
  if (o === 'draw') return 'Draw from the stock';
  if (o === 'redeal') return 'Turn the waste over';
  if (o === 'stuck') return 'No moves left: end';
  if (o === 'w>f') return 'Waste card home';
  let m = /^w>(\d)$/.exec(o);
  if (m) return `Waste card to column ${m[1]}`;
  m = /^(\d)>f$/.exec(o);
  if (m) return `Column ${m[1]} card home`;
  m = /^(\d)\.(\d+)>(\d)$/.exec(o);
  if (m) return `Column ${m[1]}${m[2] === '0' ? '' : ` (from card ${Number(m[2]) + 1})`} to column ${m[3]}`;
  return undefined;
};

const COLS = [1, 2, 3, 4, 5, 6, 7];
/** Klondike as a spread: stock, waste, gap, four foundations; then seven columns. */
const klondikeSpread: SpreadSpec = {
  rows: [
    [
      { zone: 'stock', label: 'stock', show: 'top' },
      { zone: 'waste', label: 'waste', show: 'top' },
      ...['s', 'c', 'd', 'h'].map((s): SpreadCell => ({ zone: `found-${s}`, show: 'top' })),
    ],
    COLS.map((n): SpreadCell => ({ zone: `up${n}`, show: 'fan', under: `down${n}` })),
  ],
  tap: (from, to) => {
    const dest = to.startsWith('found-') ? 'f' : /^up(\d)$/.exec(to)?.[1];
    if (!dest) return undefined;
    if (from.zone === 'waste') return `w>${dest}`;
    const n = /^up(\d)$/.exec(from.zone)?.[1];
    if (!n) return undefined;
    return dest === 'f' ? `${n}>f` : `${n}.${from.index}>${dest}`;
  },
  tapOne: (zone) => (zone === 'stock' ? ['draw', 'redeal', 'stuck'] : []),
};

/** Bundled card games by rule pack id. */
export const cardGames: Record<string, BundledGame> = {
  'ldx.wild-eights': cardGame('ldx.wild-eights', 'Crazy Eights', crazyEights),
  'ldx.hearts-trick': cardGame('ldx.hearts-trick', 'Hearts', hearts),
  'ldx.rank-books': cardGame('ldx.rank-books', 'Go Fish', goFish, { optionLabel: askLabel }),
  'ldx.seven-columns': cardGame('ldx.seven-columns', 'Klondike', klondike, { optionLabel: moveLabel, spread: klondikeSpread }),
};
