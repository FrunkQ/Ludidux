// The game shelf: what the front page says about each rule pack, by pack id.
// Rule packs hold raw rules only, so this is where a pack gets a shelf name, a
// kind (for the box picture and the filters) and a line on how it plays.
//
// Names: public domain games use their common name (see CLAUDE.md, the library
// exception). Every other pack is named from its neutral id only ("Eight Ranks"),
// and its line describes the raw rules in our own words. Never a published game's
// title, card names, text or art here.
//
// A pack with no entry still appears on the shelf, under its humanised id.

import type { GamePack } from '@ludidux/core';
import { library } from '@ludidux/library';

export type ShelfKind = 'cards' | 'board' | 'tiles' | 'deck' | 'dungeon' | 'grid' | 'patience';

export interface ShelfEntry {
  /** Shelf name. Common name for public domain games, else from the neutral id. */
  name?: string;
  kind: ShelfKind;
  /** One or two sentences on how it plays, in our own words. */
  line: string;
  /** Plays together against the game rather than against each other. */
  coop?: boolean;
  /** Our own original game. */
  original?: boolean;
  /** Shown with drawn components already (e.g. standard playing cards), though not in the library. */
  drawn?: boolean;
  /** Small test packs that belong at the end of the shelf. */
  test?: boolean;
}

export const KIND_NAMES: Record<ShelfKind, string> = {
  cards: 'Card game',
  board: 'Board game',
  tiles: 'Tile laying',
  deck: 'Deck building',
  dungeon: 'Dungeon crawl',
  grid: 'Pencil and paper',
  patience: 'Patience (solo)',
};

export const SHELF: Record<string, ShelfEntry> = {
  'ldx.chess': { kind: 'board', line: 'The classic two-player war of wits on an eight by eight board. Checkmate the other king.' },
  'ldx.chess-six': { kind: 'board', line: 'Chess on a six by six board with no bishops: a quicker game, good for learning.' },
  'ldx.draughts': { name: 'Draughts', kind: 'board', line: 'Jump and capture diagonally, crown your men on the far row, and leave the other side with no move.' },
  'ldx.nine-cells': { name: 'Noughts and Crosses', kind: 'grid', line: 'Three in a line wins. The smallest game on the shelf.' },
  'ldx.nine-cells-misere': { name: 'Noughts and Crosses, upside down', kind: 'grid', line: 'The twist: make three in a line and you lose. Harder than it sounds.' },
  'ldx.wild-eights': { kind: 'cards', line: 'Match the suit or rank of the last card; eights are wild. First to empty their hand wins.' },
  'ldx.hearts-trick': { kind: 'cards', line: 'Four players take tricks and try to avoid hearts and the queen of spades.' },
  'ldx.rank-books': { kind: 'cards', line: 'Ask other players for ranks to collect sets of four. Good with children.' },
  'ldx.partner-tricks': { kind: 'cards', line: 'Two partnerships, trumps, and thirteen tricks to fight over.' },
  'ldx.bid-exact': { kind: 'cards', line: 'Bid exactly how many tricks you will take each hand, then try to hit it. No more, no less.' },
  'ldx.spade-trumps': { kind: 'cards', line: 'Partners bid tricks together; spades are always trumps.' },
  'ldx.open-melds': { kind: 'cards', line: 'Draw, lay down sets and runs, add to the table, and go out first.' },
  'ldx.odd-queen': { kind: 'cards', line: 'Pair up your cards and pass them round. Do not be left holding the odd queen.' },
  'ldx.gin-rummy': { name: 'Gin Rummy', kind: 'cards', drawn: true, line: 'Two players build melds and knock when their leftover cards are low enough.' },
  'ldx.seven-columns': { kind: 'patience', line: 'The classic patience game: build down in seven columns and up on the four foundations.' },
  'ldx.eight-ranks': { kind: 'cards', line: 'Sixteen cards ranked one to eight. Hold one card, draw one, play one: guess, peek, compare and knock others out of the round.' },
  'ldx.hundred-four': { name: 'Hundred and Four', kind: 'cards', line: 'Everyone picks a number card at once and it joins one of four rows. Take a row when it fills and you score its penalties. Lowest score wins. Up to ten players.' },
  'ldx.seventeen-piles': { kind: 'deck', line: 'Start with a small deck, buy better cards from seventeen piles and build an engine. Most points when the piles run out wins.' },
  'ldx.seventy-two-tiles': { name: 'Seventy-Two Tiles', kind: 'tiles', line: 'Draw a square tile, fit it to the landscape, and place a follower to score roads, walled areas, cloisters and fields.' },
  'ldx.three-rooms': { kind: 'dungeon', coop: true, original: true, line: 'Our own small dungeon game. One to four heroes work together through three rooms against the monsters.' },
  'ldx.four-sides': { kind: 'cards', original: true, test: true, line: 'Our own small test game: play host cards, choose half of a split card and fit it to one side of a host. Points come from what sits together.' },
  'ldx.four-trades': { kind: 'cards', original: true, test: true, line: 'Our own small test game: lead one of four trades with a card and the others may follow. Every card can be a trade, a material, a crew member or a building.' },
  'ldx.lasting-ranks': { kind: 'cards', original: true, line: 'Our own small legacy card game: the deck changes for good after every game, and a record is kept.' },
};

/** "seventy-two-tiles" -> "Seventy Two Tiles" (for packs with no shelf name). */
export function humanise(id: string): string {
  return id
    .replace(/^ldx\./, '')
    .replace(/^local-/, '')
    .split(/[-_.]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

/** The name the shelf shows for a pack. */
export function shelfName(pack: GamePack, key?: string): string {
  const lib = library[pack.id];
  if (lib?.title && !key?.startsWith('local-')) return lib.title;
  return SHELF[pack.id]?.name ?? humanise(key?.startsWith('local-') ? key : pack.id);
}

/** Shelf entry for a pack, with a plain fallback for packs not yet described. */
export function shelfEntry(pack: GamePack): ShelfEntry {
  return SHELF[pack.id] ?? { kind: 'cards', line: 'A rule pack ready to play. Its components show as plain numbers and labels for now.' };
}

/** "2 to 4 players", "1 player", "4 players". */
export function playersText(pack: GamePack): string {
  const { min, max } = pack.players;
  if (min === max) return `${min} player${min === 1 ? '' : 's'}`;
  return `${min} to ${max} players`;
}
