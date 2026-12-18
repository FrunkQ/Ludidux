// The helper menu: what a builder (person or model) reads first, before any
// source code. Grouped by the names a rulebook uses (dice, cards and decks,
// bags, tiles, boards, pieces and workers, counters and tracks, resources,
// markets), never by the shared capabilities underneath (faces, edges, marks,
// component zones), which are ours to maintain and stay out of view.
//
// The same helper can appear under two or three entry points in that
// component's own words (a die set to a face is also a counter). Rows marked
// `built: false` are helpers we know are missing: they tell a builder to write
// script, say so in a script note, and name the row as the closest helper, so
// the gap report counts the demand.
//
// Every file a menu row points at goes into the builder's context pack, so a
// helper cannot be on the menu and missing from the context (the trick-taking
// helper once was). The menu test checks every module file is on the menu.

export interface MenuRow {
  /** Stable id a script note names as its closest helper (`deck-order`, `board.pieces`). */
  id: string;
  /** The helper in rulebook words. */
  name: string;
  /** How to reach it in a pack (an import, a block, a zone option). */
  how: string;
  useWhen: string;
  dontUseWhen?: string;
  /** Rules of thumb. */
  tips?: string[];
  /** Cross-use: the same thing found under another entry point. */
  seeAlso?: string[];
  /** Source files a builder should read for it (repo paths). */
  files?: string[];
  /** false: not built yet. Write script, and name this row as `closest` in its script note. */
  built?: boolean;
}

export interface MenuGroup {
  /** The entry point, named as a rulebook names it. */
  name: string;
  rows: MenuRow[];
}

const CORE = 'packages/kit/src/builders.ts';
const BOARD = ['packages/kit/src/modules/board/index.ts', 'packages/kit/src/modules/board/spaces.ts', 'packages/kit/src/modules/board/pieces.ts', 'packages/kit/src/modules/board/lines.ts', 'packages/kit/src/modules/board/game.ts'];

export const HELPER_MENU: MenuGroup[] = [
  {
    name: 'Dice',
    rows: [
      { id: 'dice.roll', name: 'Roll for a number', how: "roll('2d6+1', 'n') (keep highest 3: '4d6k3')", useWhen: 'the rules only need the number and no die stays on the table', dontUseWhen: 'a die stays in play afterwards (in a pool, on a card, set aside, rerolled): use dice as components', files: [CORE] },
      { id: 'dice.faces', name: 'Dice that stay on the table', how: 'component with faces: [...]; rollFace(dice), setFace(d, n), faceOf(d), prop(d, "pips")', useWhen: 'dice are kept, drafted, rerolled in part, nudged, set to a chosen face, or placed somewhere', tips: ['Reroll some = rollFace on the chosen ones only.', 'A coin is a two-faced die (or a component with a back: flip).'], seeAlso: ['Counters: a die set to a face used as a counter', 'Pieces and workers: a die placed as a worker'], files: [CORE] },
      { id: 'dice.pool', name: 'Dice pool, patterns, push your luck', how: 'not built', useWhen: 'matching sets or straights in a roll, locking dice between rolls, a bust rule', built: false },
    ],
  },
  {
    name: 'Cards and decks',
    rows: [
      { id: 'cards.zones', name: 'Decks, hands, piles and rows', how: "zones: shape 'stack' | 'set' | 'row', visibility 'hidden' | 'owner' | 'public' | 'countOnly' | 'topPublic', perSeat", useWhen: 'every card game: a deck is a hidden stack, a hand an owner set, a discard pile topPublic', tips: ['Hidden information belongs to zone visibility, never to leaving things out of the flow.'], files: [CORE] },
      { id: 'cards.move', name: 'Draw, deal, discard, take', how: "draw(from, to, n), move(c, to, 'top'|'bottom'), moveAll, top(z), bottom(z), cards(z), count(cards(z))", useWhen: 'a card moves between zones at the top or bottom', dontUseWhen: 'a card goes to a position other than top or bottom (see deck-order, not built)', tips: ['Counting cards in a zone is count(cards(z)): no script needed.'], files: [CORE] },
      { id: 'cards.shuffle', name: 'Shuffle a whole pile', how: 'shuffle(zone)', useWhen: 'a whole zone is shuffled', dontUseWhen: 'part of a deck, one pile into another, or stacked decks (see deck-setup, not built)', files: [CORE] },
      { id: 'cards.reveal', name: 'Reveal, look at', how: 'reveal(c), peek(c, seats)', useWhen: 'a card is shown to everyone, or one player may look at it', files: [CORE] },
      { id: 'cards.state', name: 'A card turned, flipped, with tokens or cards under it', how: "turnTo(c, 1), flip(c), mark(c, 'egg', 1), marksOf, tuck(c2, 'under', c); zone option on: ['card'], keep: ['turn']", useWhen: 'a card is tapped/exhausted, double-sided, carries damage or tokens, or has cards tucked under it', tips: ['Never keep a card id in a var: use marks or a component zone.'], seeAlso: ['Tiles: a placed card turns the same way', 'Counters: marks are counts on a component'], files: [CORE] },
      { id: 'deckbuilding', name: 'Deck building', how: "import { deckbuilding } from '@ludidux/kit': deckZones, drawCards (reshuffles the discard when empty), cleanUp, ownedCards, ownedTotal", useWhen: 'each player has their own deck, hand, discard and play area and draws with a reshuffle', dontUseWhen: 'one shared deck', files: ['packages/kit/src/modules/deckbuilding.ts'] },
      { id: 'playingcards', name: 'Standard 52-card deck', how: "import { playingcards } from '@ludidux/kit': standardDeck(), rankOf, suitOf, slotOf", useWhen: 'the game uses ordinary playing cards', dontUseWhen: 'the game has its own deck', files: ['packages/kit/src/modules/playingcards.ts'] },
      { id: 'tricks', name: 'Trick taking', how: "import { tricks } from '@ludidux/kit': playTrick(), tricks.legal (follow suit), tricks.trickWinner, tricks.winner", useWhen: 'players each play one card to a trick, must follow suit, highest (or trump) wins', tips: ['playTrick asks for script blocks legal and trickWinner: make them one-line calls to tricks.legal and tricks.trickWinner.'], files: ['packages/kit/src/modules/tricks.ts'] },
      { id: 'rummy', name: 'Rummy melds', how: "import { rummy } from '@ludidux/kit': allMelds, minDeadwood, legalMelds, layoffs", useWhen: 'sets and runs of playing cards, deadwood, laying off', files: ['packages/kit/src/modules/rummy.ts'] },
      { id: 'deck-setup', name: 'Build the starting decks', how: 'not built', useWhen: 'cards in only at some player counts, decks trimmed per count, stacked decks (split, seed, stack), tiered decks', built: false },
      { id: 'deck-order', name: 'Put a card anywhere in a deck', how: 'not built', useWhen: 'Nth from the top, a random position, look at the top N and reorder, search the deck, reveal until a match', built: false },
      { id: 'hand', name: 'Hand limits and passing', how: 'not built', useWhen: 'discard down to a limit, draw up to N, pass hands left or right for drafting', built: false },
    ],
  },
  {
    name: 'Bags and draws',
    rows: [
      { id: 'bag', name: 'Draw at random from a bag', how: "not built as its own helper; today a hidden stack you shuffle(zone) before each draw", useWhen: 'chits, cubes or tiles pulled blind, put back, bust limits', tips: ['Until it is built: shuffle then draw from a hidden stack, and say so in a script note if you need more.'], seeAlso: ['Cards and decks: a bag is a deck with no order'], built: false },
    ],
  },
  {
    name: 'Tiles',
    rows: [
      { id: 'tiles', name: 'Place tiles by matching edges', how: "import { tiles } from '@ludidux/kit': tiles.board(api, 'board'), tiles.placements(api, b, comp, { turns }), tiles.regions(b), surrounding; component edges and shape as data", useWhen: 'tiles (or cards with paths) are laid on a grid and must match their neighbours; connected roads, cities or fields are scored', dontUseWhen: 'triangles or polyominoes (shapes only, no matching yet)', tips: ['A tile is a thick card: hold it in hand, draw it from a stack, exactly like a card.'], seeAlso: ['Cards and decks: a tile drawn into a hand', 'Boards: a map tile with spaces'], files: ['packages/kit/src/modules/tiles.ts'] },
      { id: 'tiles.shapes', name: 'Polyominoes, triangles, stacking with support', how: 'not built', useWhen: 'room shapes, multi-cell pieces, tiles stacked on tiles', built: false },
    ],
  },
  {
    name: 'Boards',
    rows: [
      { id: 'board.spaces', name: 'Board spaces', how: "import { board } from '@ludidux/kit': board.square(w, h), board.hex(r), board.graph(points, links), neighbours, reach", useWhen: 'any board with squares, hexes, named spaces, tracks or one-way links', dontUseWhen: 'never compute adjacency or distance by hand', files: BOARD },
      { id: 'board.game', name: 'A board game in one call', how: 'board.define({...}) gives vars, hooks, setup(), turn(seat), stuck, inCheck, endWhenStuck, repeats, quiet, material', useWhen: 'a two-or-more player game of pieces moving on one board', tips: ['Spread its hooks into yours: hooks: { ...B.hooks, ...yours }. Its hooks need no script notes.'], files: BOARD },
      { id: 'board.owned', name: 'Player boards and shared boards', how: "zones perSeat: true; shared: 'neighbours' | 'pairs'; zone('castle', { seats: [a, b] }), zonesOf, ownersOf", useWhen: 'each player has a board, or a board sits between two players', files: [CORE] },
      { id: 'board.carriers', name: 'Boards that move (carriers)', how: "partly: a zone on a component (on: ['tile']) gives riders that move with it; no board-space helper yet", useWhen: 'river discs, cogs, sliding maze tiles carrying pieces', built: false },
    ],
  },
  {
    name: 'Pieces and workers',
    rows: [
      { id: 'board.pieces', name: 'Pieces that move', how: 'piece patterns as data in board.define: step, slide, leap, jump chains, capture may/only/never, first move, capture in passing, royal, must capture, castling, promotion', useWhen: 'pieces move cell to cell by a pattern', dontUseWhen: 'never write move generation, attack tests or path finding in script', files: BOARD },
      { id: 'board.lines', name: 'Lines and groups', how: 'board.run, longestRun, group, liberties, deadGroups (with B.read(api).cells)', useWhen: 'n in a row, connected groups, surrounded groups', files: BOARD },
      { id: 'pieces.place', name: 'Put a piece on a space', how: "place(c, zone('board'), [x, y], { turn }), posOf(c), at(zone, pos)", useWhen: 'a piece, worker or token goes to a spot', seeAlso: ['Dice: a die placed as a worker'], files: [CORE] },
      { id: 'workers', name: 'Worker placement', how: 'not built', useWhen: 'action spaces, blocking, bumping, returning workers at round end', built: false },
    ],
  },
  {
    name: 'Counters, tokens and tracks',
    rows: [
      { id: 'counters', name: 'Scores and counts', how: 'counters: [...] declared with bounds; adjust(name, seat, n), setCounter, counter(name, seat)', useWhen: 'a number per player or for the game: score, coins, round number', tips: ['Counters are public. A hidden number is an owner-only var.'], files: [CORE] },
      { id: 'counters.marks', name: 'Tokens on a component', how: "mark(c, 'damage', 1), marksOf(c, 'damage')", useWhen: 'a plain count sits on a card or tile (damage, eggs, doom)', dontUseWhen: 'the tokens come from a limited supply that must run out: use real components', seeAlso: ['Cards and decks: card state'], files: [CORE] },
      { id: 'counters.die', name: 'A die used as a counter', how: 'dice.faces: setFace(d, n) and prop(d, "pips")', useWhen: 'a die marks a number and is turned rather than rolled', seeAlso: ['Dice: dice that stay on the table'], files: [CORE] },
      { id: 'tracks', name: 'A marker on a track', how: "zone shape 'track', or board.graph for a track with branches; place the marker", useWhen: 'a cube moves along a printed track', built: false },
    ],
  },
  {
    name: 'Resources and money',
    rows: [
      { id: 'resources', name: 'Costs, trades and limits', how: 'not built; today counters per seat', useWhen: 'costs in several resources, wilds and substitution, trading at rates, storage caps, a limited general supply', built: false },
    ],
  },
  {
    name: 'Markets and displays',
    rows: [
      { id: 'market', name: 'Supply piles', how: "import { market } from '@ludidux/kit': supplyZones, piles, pilesWithin (affordable tops), topsOf, gain, emptyPiles", useWhen: 'piles of identical cards to buy from', files: ['packages/kit/src/modules/market.ts'] },
      { id: 'market.row', name: 'A row that refills, tiered displays, reserve', how: 'not built', useWhen: 'a face-up row refilled from a deck or bag, three tiers of cards, holding a card to buy later', built: false },
    ],
  },
  {
    name: 'Turns and flow (not a component helper)',
    rows: [
      { id: 'flow', name: 'Turns, rounds, simultaneous choices', how: 'seq, loop, repeat, eachSeat(clockwise()), allSeats, byKey, prompt with choose*, when, race', useWhen: 'every game: everything a player does is a prompt', files: [CORE] },
      { id: 'flow.auction', name: 'Auctions, action selection, reactions, chains', how: 'not built', useWhen: 'bidding, role picking, a rondel, playing a card in another player\'s turn, effects that set off others', built: false },
    ],
  },
];

/** Every row id on the menu (a script note's `closest` must be one of these, or none / unknown). */
export const menuIds = (): string[] => HELPER_MENU.flatMap((g) => g.rows.map((r) => r.id));

/** Every source file the menu points at, in menu order, once each. */
export const menuFiles = (): string[] => [...new Set(HELPER_MENU.flatMap((g) => g.rows.flatMap((r) => r.files ?? [])))];

/** What every builder is told about choosing helpers and writing script. */
export const SCRIPT_RULES = `How to choose helpers, and when script is fine
- Read the menu first and pick helpers before writing code. Combine several when one is not enough.
- Use only helpers on the menu. Never invent a helper, a parameter or a field.
- Script blocks (pack hooks) are fine for the game's own logic: a scoring formula, a special win condition, one card's odd effect. That is "game logic".
- Script that handles components (moving, shuffling, dealing, stacking, placing, finding or counting cards, tiles, dice, pieces, boards) should have been a helper. If you must write it, that is "component handling": write it, and say so.
- Every script block needs a note in the pack's scriptNotes, keyed by its hook name:
  { rule: 'R7' (or 'glue' for a few lines that only join helpers), kind: 'game logic' | 'component handling', does: 'what it does, in plain words', closest: 'the closest menu row id, or none, or unknown', whyNot: 'why that helper did not fit (missing, too narrow, would need a change); glue for glue' }
  The pack checker refuses a script block without a note.
- "none" (no helper fits) and "unknown" (I don't know which helper fits) are honest answers and never count against you. They tell us where the menu is unclear or a helper is missing. Do not guess a helper to avoid saying so.
- Helpers' own script blocks (spread in from board.define) need no notes.`;

/** The menu as text for a prompt: entry points, rows, rules of thumb, cross-use. */
export function renderMenu(opts: { files?: boolean; hidden?: (file: string) => boolean } = {}): string {
  const out: string[] = ['# Helper menu', '', 'Pick from here before writing any code. Rows marked NOT BUILT are known gaps: write script, and name the row as closest in its script note.', ''];
  for (const g of HELPER_MENU) {
    out.push(`## ${g.name}`);
    for (const r of g.rows) {
      // A run without a module (--hide-module) leaves its rows off the menu too.
      if (opts.hidden && r.files?.length && r.files.every(opts.hidden)) continue;
      out.push(`- ${r.id}${r.built === false ? ' (NOT BUILT)' : ''}: ${r.name}. ${r.how}.`);
      out.push(`  Use when: ${r.useWhen}.`);
      if (r.dontUseWhen) out.push(`  Don't use when: ${r.dontUseWhen}.`);
      for (const t of r.tips ?? []) out.push(`  Tip: ${t}`);
      for (const s of r.seeAlso ?? []) out.push(`  See also: ${s}.`);
      if (opts.files && r.files?.length) out.push(`  Source: ${r.files.join(', ')}`);
    }
    out.push('');
  }
  out.push(SCRIPT_RULES);
  return out.join('\n');
}
