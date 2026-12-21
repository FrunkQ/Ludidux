// The helper menu: what a builder (person or model) reads first, before any
// source code. Grouped by the names a rulebook uses (dice, cards and decks,
// bags, tiles, boards, pieces and workers, counters and tracks, resources,
// markets, legacy), never by the shared capabilities underneath (faces, edges, marks,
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
  /**
   * Recognition words: synonyms and the phrases rulebooks and cards actually
   * use for this mechanism, often without naming it ("draw one per player, keep
   * one, pass the rest" is drafting). A model matches a rule to a row by these.
   * At least four, short, in plain words; no game titles or printed card text.
   */
  aka: string[];
  /** Component kinds it is usually applied to in that role. Any other component in the same role works too. */
  worksOn: ComponentRole[];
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

/** What a helper can be applied to. Every component is one kind underneath, so these are roles, not types. */
export type ComponentRole = 'cards' | 'tiles' | 'tokens' | 'dice' | 'pieces' | 'boards' | 'counters';

export interface MenuGroup {
  /** The entry point, named as a rulebook names it. */
  name: string;
  rows: MenuRow[];
}

const CORE = 'packages/kit/src/builders.ts';
const CARDS = (f: string) => `packages/kit/src/modules/cards/${f}.ts`;
const MAPS = ['packages/kit/src/modules/maps/index.ts', 'packages/kit/src/modules/maps/layout.ts', 'packages/kit/src/modules/maps/sight.ts', 'packages/kit/src/modules/maps/moves.ts', 'packages/kit/src/modules/maps/game.ts'];
const BOARD = ['packages/kit/src/modules/board/index.ts', 'packages/kit/src/modules/board/spaces.ts', 'packages/kit/src/modules/board/pieces.ts', 'packages/kit/src/modules/board/lines.ts', 'packages/kit/src/modules/board/game.ts'];

export const HELPER_MENU: MenuGroup[] = [
  {
    name: 'Dice',
    rows: [
      { id: 'dice.roll', name: 'Roll for a number', aka: ['roll', 'throw the dice', 'roll 2d6 and add', 'roll for it', 'a random number', 'roll a die to see what happens'], worksOn: ['dice'], how: "roll('2d6+1', 'n') (keep highest 3: '4d6k3')", useWhen: 'the rules only need the number and no die stays on the table', dontUseWhen: 'a die stays in play afterwards (in a pool, on a card, set aside, rerolled): use dice as components', files: [CORE] },
      { id: 'dice.faces', name: 'Dice that stay on the table', aka: ['keep the dice', 'set a die aside', 'reroll some', 'lock a die', 'turn a die to any face', 'raise or lower a die by one', 'place your die on', 'take a die from the shared pool', 'dice drafting', 'flip a coin'], worksOn: ['dice', 'tokens'], how: 'component with faces: [...]; rollFace(dice), setFace(d, n), faceOf(d), prop(d, "pips")', useWhen: 'dice are kept, drafted, rerolled in part, nudged, set to a chosen face, or placed somewhere', tips: ['Reroll some = rollFace on the chosen ones only.', 'A coin is a two-faced die (or a component with a back: flip).'], seeAlso: ['Counters: a die set to a face used as a counter', 'Pieces and workers: a die placed as a worker', 'Cards and decks: draft (dice drafting: roll a pool, each player takes one in turn, or pass what is left)'], files: [CORE] },
      { id: 'dice.pool', name: 'Dice pool, patterns, push your luck', aka: ['roll up to three times', 'keep and reroll', 'three of a kind', 'a straight', 'set aside scoring dice', 'roll again or stop', 'press your luck', 'bust'], worksOn: ['dice'], how: 'not built', useWhen: 'matching sets or straights in a roll, locking dice between rolls, a bust rule', built: false },
    ],
  },
  {
    name: 'Cards and decks',
    rows: [
      { id: 'cards.zones', name: 'Decks, hands, piles and rows', aka: ['deck', 'draw pile', 'stack', 'hand', 'discard pile', 'tableau', 'play area', 'in front of you', 'face down', 'face up', 'set aside', 'out of the game'], worksOn: ['cards', 'tiles', 'tokens', 'dice'], how: "zones: shape 'stack' | 'set' | 'row', visibility 'hidden' | 'owner' | 'public' | 'countOnly' | 'topPublic', perSeat", useWhen: 'every card game: a deck is a hidden stack, a hand an owner set, a discard pile topPublic', tips: ['Hidden information belongs to zone visibility, never to leaving things out of the flow.'], files: [CORE] },
      { id: 'cards.move', name: 'Draw, deal, discard, take', aka: ['draw', 'deal', 'discard', 'take', 'give', 'play a card', 'put it in front of you', 'put on top', 'put on the bottom', 'steal a card from', 'return to the box'], worksOn: ['cards', 'tiles', 'tokens', 'dice', 'pieces'], how: "draw(from, to, n), move(c, to, 'top'|'bottom'), moveAll, top(z), bottom(z), cards(z), count(cards(z))", useWhen: 'a card moves between zones at the top or bottom', dontUseWhen: 'a card goes to a position other than top or bottom (see deck-order), or the deck can run out mid-draw (deck-order draw says what happens)', tips: ['Counting cards in a zone is count(cards(z)): no script needed.', 'The top card of a zone is top(z); the last card dealt to a seat is top(zone(hand, seat)).'], files: [CORE] },
      { id: 'cards.shuffle', name: 'Shuffle a whole pile', aka: ['shuffle', 'mix', 'randomise', 'shuffle the discards to make a new deck', 'mix face down'], worksOn: ['cards', 'tiles', 'tokens'], how: 'shuffle(zone)', useWhen: 'a whole zone is shuffled', dontUseWhen: 'part of a deck, one pile into another (see shuffle-types), or stacked decks (see deck-setup)', files: [CORE] },
      { id: 'cards.reveal', name: 'Reveal, look at', aka: ['reveal', 'show', 'turn face up', 'look at', 'peek', 'secretly look at', 'show to one player'], worksOn: ['cards', 'tiles', 'tokens', 'dice'], how: 'reveal(c), peek(c, seats)', useWhen: 'a card is shown to everyone, or one player may look at it', files: [CORE] },
      { id: 'cards.state', name: 'A card turned, flipped, with tokens or cards under it', aka: ['tap', 'exhaust', 'turn sideways', 'rotate 90 degrees', 'ready', 'untap', 'flip to the other side', 'upgrade by flipping', 'put a token on', 'damage', 'tuck under', 'slide beneath', 'attach'], worksOn: ['cards', 'tiles', 'boards', 'pieces'], how: "turnTo(c, 1), flip(c), mark(c, 'egg', 1), marksOf, tuck(c2, 'under', c); zone option on: ['card'], keep: ['turn']", useWhen: 'a card is tapped/exhausted, double-sided, carries damage or tokens, or has cards tucked under it', tips: ['Never keep a card id in a var: use marks or a component zone.'], seeAlso: ['Tiles: a placed card turns the same way', 'Counters: marks are counts on a component'], files: [CORE] },
      { id: 'deckbuilding', name: 'Deck building', aka: ['your own deck', 'starting deck', 'buy cards to your discard pile', 'draw five', 'clean up', 'when your deck runs out shuffle your discards', 'trash a card'], worksOn: ['cards', 'tiles', 'tokens'], how: "import { deckbuilding } from '@ludidux/kit': deckZones, drawCards (reshuffles the discard when empty), cleanUp, ownedCards, ownedTotal", useWhen: 'each player has their own deck, hand, discard and play area and draws with a reshuffle', dontUseWhen: 'one shared deck', files: ['packages/kit/src/modules/deckbuilding.ts'] },
      { id: 'playingcards', name: 'Standard 52-card deck', aka: ['standard deck', 'ordinary playing cards', 'four suits', 'ace high', 'ranks and suits', 'jokers'], worksOn: ['cards'], how: "import { playingcards } from '@ludidux/kit': standardDeck(), rankOf, suitOf, slotOf", useWhen: 'the game uses ordinary playing cards', dontUseWhen: 'the game has its own deck', files: ['packages/kit/src/modules/playingcards.ts'] },
      { id: 'tricks', name: 'Trick taking', aka: ['lead', 'follow suit', 'must follow if able', 'trump', 'trick', 'win the trick', 'highest card of the suit led takes it'], worksOn: ['cards', 'tiles'], how: "import { tricks } from '@ludidux/kit': playTrick(), tricks.legal (follow suit), tricks.trickWinner, tricks.winner", useWhen: 'players each play one card to a trick, must follow suit, highest (or trump) wins', tips: ['playTrick asks for script blocks legal and trickWinner: make them one-line calls to tricks.legal and tricks.trickWinner.'], files: ['packages/kit/src/modules/tricks.ts'] },
      { id: 'rummy', name: 'Rummy melds', aka: ['meld', 'set', 'run', 'sequence', 'book', 'lay down', 'lay off', 'deadwood', 'knock', 'go out'], worksOn: ['cards', 'tiles'], how: "import { rummy } from '@ludidux/kit': allMelds, minDeadwood, legalMelds, layoffs", useWhen: 'sets and runs of playing cards, deadwood, laying off', files: ['packages/kit/src/modules/rummy.ts'] },
      { id: 'deck-setup', name: 'Build the starting decks', aka: ['setup', 'remove cards for fewer players', 'return unused cards to the box', 'deal N to each player', 'each player takes their starting cards', 'split into piles', 'shuffle one into each pile', 'sort by age, era, stage or level', 'put stage II under stage I', 'choose N at random'], worksOn: ['cards', 'tiles', 'tokens', 'boards', 'pieces'], how: "import { deckSetup } from '@ludidux/kit': removeForPlayers(from, to, 'players'), trimTo(deck, n, to), deal(from, 'hand', n), dealByOwner(from, 'supply', 'owner', where), takeMatching(from, to, where), pickRandom(from, to, n), stacked(deck, seeds, piles), tiers(deck, 'tier', [1, 2, 3]), stackPiles([pileI, pileII], deck)", useWhen: 'setting up before play: cards only in at some player counts, decks trimmed to a size, dealing round the table, starting decks per seat or faction, stacked decks (split into piles, one special card in each, shuffle each, stack), tiered decks (stage I over II over III), a few cards picked at random', dontUseWhen: 'mid-game card movement (deck-order, gain)', tips: ['A card used only from 4 players up gets a prop such as players: 4; removeForPlayers takes out everything above the seat count.', 'dealByOwner reads a seat number (1 = the first seat) from a prop: followers of a colour, asymmetric starting decks.', 'Shuffle the seeds pile first if which special card goes where should be random.'], seeAlso: ['Tiles: a stack of tiles is set up the same way', 'Pieces and workers: pieces handed out by owner colour', 'Boards: player boards dealt like cards'], files: [CARDS('setup'), CARDS('order')] },
      { id: 'deck-order', name: 'Put a card anywhere in a deck, and draw when it runs out', aka: ['put it third from the top', 'shuffle into the top five', 'look at the top three and put them back in any order', 'search your deck for', 'reveal cards until', 'if the deck runs out', 'when the draw pile is empty', 'draw from the bottom', 'put it anywhere in the deck'], worksOn: ['cards', 'tiles', 'tokens'], how: "import { deckOrder } from '@ludidux/kit': putAt(c, deck, 3), putRandom(c, deck, { from, to }), intoTop(c, deck, n), intoBottomHalf(c, deck), takeAt(from, to, n, { fromBottom }), drawBottom, moveTop(from, to, n), topN(z, n), nthFromTop(z, n), lookAndArrange(seat, deck, n, { mayBottom }), search(seat, deck, where, to), revealUntil(deck, where, to, others), draw(from, to, n, whenEmpty), turnOver(from, to, { keepTop }), shuffleOnTop(pile, deck)", useWhen: 'a card goes Nth from the top, at a random position, into the top N or the bottom half; taking the Nth card of a deck or hand; looking at the top N and putting them back in any order (some to the bottom); searching a deck; revealing until a match; what happens when the deck runs out (reshuffle the discards, turn them over unshuffled, stop, end the game, discards back on top)', dontUseWhen: 'plain top or bottom moves (move is enough)', tips: ['Positions count from the top, 1 = the top card.', 'draw(deck, hand, n, { refill: discard }) reshuffles the discards when the deck runs out; { refill: discard, shuffle: false, keepTop: 1 } turns them over leaving the top card; { run: endGame(...) } ends the game.', 'Random positions are keyed draws: a replay puts the card in the same place.'], seeAlso: ['Tiles: a tile put back into the stack at a position', 'Cards and decks: shuffle-types for shuffling part of a deck'], files: [CARDS('order')] },
      { id: 'shuffle-types', name: 'Shuffle part of a deck, or one pile into another', aka: ['shuffle into the deck', 'shuffle back in', 'shuffle the top N', 'shuffle the discards and put them on top', 'shuffle only these'], worksOn: ['cards', 'tiles', 'tokens'], how: "import { shuffling } from '@ludidux/kit': all(z), topPart(z, n), bottomPart(z, n), slice(z, fromPos, n), shuffleIn(c, deck), pileInto(pile, deck), pileOnTop(pile, deck); or shuffle(z, { top, skip })", useWhen: 'only the top N or bottom N are shuffled, a card is shuffled back in, a pile is shuffled into a deck, or shuffled on its own and put on top', dontUseWhen: 'a bag (no order at all): see bag', tips: ['A shuffled order is unknown to everyone: never read it except by drawing.'], seeAlso: ['Bags and draws: a bag is shuffled before every pull', 'Dice: dice shuffled in a pile keep their faces'], files: [CARDS('shuffle')] },
      { id: 'hand', name: 'Hands: who holds what, pairs and sets, limits, passing, drafting', aka: ['hand limit', 'discard down to', 'draw up to', 'refill your hand', 'the player holding X goes first', 'who has the', 'pairs', 'books', 'collect sets', 'held facing away'], worksOn: ['cards', 'tiles', 'tokens', 'dice'], how: "import { hands } from '@ludidux/kit': holders(where, 'hand'), holder(where, 'hand', otherwise), findHeld(where, 'hand'), withProp(z, prop, v), sets(z, prop, size), collectSets(z, to, prop, size, each), limit(seat, hand, max, to), drawUpTo(hand, deck, n, whenEmpty), passZone(), passHands('hand', { dir }), alternating(round), draftPick({ kept, dir })", useWhen: 'finding who holds a card with given props (who leads, who holds the odd card), laying down pairs or books, discarding down to a hand limit, drawing up to N, passing hands left or right, drafting a card and passing the rest (more drafting shapes: draft)', dontUseWhen: 'rummy melds of playing cards (rummy); a trick (tricks)', tips: ['A hand that must stay as dealt: zone fixedOrder. A hand only the others see (held facing away): visibility others.', 'Clues about your own hidden cards: marks on them, with the hand zone keep: [\'marks\'].', 'sets(hand, \'rank\', 4) gives the ranks held four times; collectSets with size 2 lays pairs and keeps the odd one of three.'], seeAlso: ['Tiles: tiles held in hand and passed like cards', 'Dice: a rack of dice is a hand'], files: [CARDS('hand')] },
      { id: 'draft', name: 'Take some, pass the rest on (drafting)', aka: ['draft', 'draw one per player, keep one, pass the rest', 'pick one and pass the rest', 'choose one and give the rest to your neighbour', 'in turn order each player takes one', 'pass your hand to the left', 'dice drafting'], worksOn: ['cards', 'tiles', 'dice', 'tokens'], how: "import { drafting } from '@ludidux/kit': passAround({ starter, draw: { from, n }, kept, take, dir, leftovers }), takeInTurn({ from, kept, starter, take, laps }), draftHands({ kept, pick, dir, deal, stopAt, leftovers }), draftPick({ kept, pick, dir }), takeSome(seat, from, to, { take }), offerZone('offer', { open })", useWhen: 'the rules say any of: draw one per player, keep one and pass the rest (to the left, round the table, to the next player); each player takes one and passes the others on; choose one and give the rest to your neighbour; reveal N, then in turn order each player takes one; everyone picks a card from their hand and passes the hand left (or right, alternating each round); open a pack, keep some, pass it; the last card is discarded (or kept). These are all drafting even when the word draft is never used, and the things passed may be cards, quests, contracts, tiles, dice, tokens or any other component', dontUseWhen: 'a whole hand is passed with no one keeping anything (hands.passHands); one player alone chooses from cards only they see, with nothing passed (deck-order lookAndArrange or a prompt); buying from a market', tips: ['One set handed from seat to seat (a card that makes the player draw one per player, keep one and pass the rest): passAround with starter = the card player and draw: { from: deck, n: seatCount() }. Only the starter draws; the others take from what is passed.', 'A face-up row or a rolled pool of dice everyone sees, taken in turn: takeInTurn. Dice keep the faces they were rolled with.', 'Everyone picks at the same time from their own hand, then hands pass: draftHands (needs hands.passZone() in the zones). dir: 1 = left, -1 = right, hands.alternating(round) to switch each round.', 'leftovers: \'stay\' where they are, \'keep\' (the last holder keeps them), or { to: discard } ({ to: deck, at: \'bottom\' } for the bottom of the deck).', 'A passed set sits in a per-seat zone only its holder sees: declare offerZone() (offerZone(\'offer\', { open: true }) if the rules show it to everyone).'], seeAlso: ['Dice: dice drafting (roll a pool, each takes one in turn)', 'Tiles: tiles drafted from a face-up row or passed in hand', 'Markets and displays: taking from a row in turn order'], files: [CARDS('draft')] },
      { id: 'gain', name: 'Cards getting in mid-game', aka: ['gain a card', 'add a wound, curse or status card', 'put it into your discard pile', 'upgrade', 'replace it with', 'trash', 'remove from the game', 'exile', 'banish'], worksOn: ['cards', 'tiles', 'tokens'], how: "import { gaining } from '@ludidux/kit': gain(c, to, 'top' | 'bottom' | 'random' | 'shuffle'), gainFrom(supply, where, to, at), upgrade(old, supply, where, to), banish(c, to)", useWhen: 'status, wound or curse cards put into someone\'s deck or discard pile, a card gained to the top or shuffled in, a card swapped for its upgraded version, a card removed from the game', dontUseWhen: 'buying from supply piles with a cost (market)', seeAlso: ['Bags and draws: cubes added to a bag', 'Markets: gain from a pile'], files: [CARDS('gain')] },
    ],
  },
  {
    name: 'Bags and draws',
    rows: [
      { id: 'bag', name: 'Draw at random from a bag', aka: ['draw from the bag', 'blind draw', 'pull a chit', 'draw a cube', 'put it back in the bag', 'keep drawing until', 'cup', 'pouch', 'bag building'], worksOn: ['tokens', 'tiles', 'dice', 'cards'], how: "import { bag } from '@ludidux/kit': bagZone('bag'), draw(bag, to, n), putBack(c, bag), pushYourLuck(seat, bag, to, { bust, onBust })", useWhen: 'chits, cubes, marbles, tiles or dice pulled blind, put back, pulled until you stop or go bust', tips: ['Each pull is a fresh keyed shuffle, so the bag never has an order anyone can know.', 'bust is worked out on what has been pulled, e.g. gt(sum(cards(drawn), c => prop(c, \'bad\')), 1).'], seeAlso: ['Cards and decks: a bag is a deck with no order', 'Cards getting in mid-game: cubes added to a bag', 'Dice: dice pulled from a bag and rolled'], files: [CARDS('bag')] },
    ],
  },
  {
    name: 'Tiles',
    rows: [
      { id: 'tiles', name: 'Place tiles by matching edges', aka: ['lay a tile', 'place a tile next to', 'edges must match', 'connect the roads', 'complete a city', 'extend the network', 'rotate the tile'], worksOn: ['tiles', 'cards'], how: "import { tiles } from '@ludidux/kit': tiles.board(api, 'board'), tiles.placements(api, b, comp, { turns }), tiles.regions(b), surrounding; component edges and shape as data", useWhen: 'tiles (or cards with paths) are laid on a grid and must match their neighbours; connected roads, cities or fields are scored', dontUseWhen: 'triangles or polyominoes (shapes only, no matching yet)', tips: ['A tile is a thick card: hold it in hand, draw it from a stack, exactly like a card.'], seeAlso: ['Cards and decks: a tile drawn into a hand', 'Cards and decks: draft (tiles taken from a row in turn, or passed on)', 'Boards: a map tile with spaces'], files: ['packages/kit/src/modules/tiles.ts'] },
      { id: 'tiles.shapes', name: 'Polyominoes, triangles, stacking with support', aka: ['polyomino', 'tetromino', 'fill your board', 'cover spaces', 'patch', 'stack on top', 'room shapes'], worksOn: ['tiles', 'pieces'], how: 'not built', useWhen: 'room shapes, multi-cell pieces, tiles stacked on tiles', built: false },
    ],
  },
  {
    name: 'Boards',
    rows: [
      { id: 'board.spaces', name: 'Board spaces', aka: ['adjacent', 'neighbouring', 'connected', 'within N spaces', 'distance', 'orthogonal', 'diagonal', 'region', 'area', 'territory', 'node', 'route'], worksOn: ['boards', 'tiles'], how: "import { board } from '@ludidux/kit': board.square(w, h), board.hex(r), board.graph(points, links), neighbours, reach", useWhen: 'any board with squares, hexes, named spaces, tracks or one-way links', dontUseWhen: 'never compute adjacency or distance by hand', files: BOARD },
      { id: 'board.game', name: 'A board game in one call', aka: ['move a piece', 'capture', 'checkmate', 'no legal move', 'stalemate', 'repetition', 'two-player abstract'], worksOn: ['pieces', 'boards'], how: 'board.define({...}) gives vars, hooks, setup(), turn(seat), stuck, inCheck, endWhenStuck, repeats, quiet, material', useWhen: 'a two-or-more player game of pieces moving on one board', tips: ['Spread its hooks into yours: hooks: { ...B.hooks, ...yours }. Its hooks need no script notes.'], files: BOARD },
      { id: 'board.owned', name: 'Player boards and shared boards', aka: ['player board', 'personal board', 'player mat', 'your area', 'shared with your neighbours', 'between you and the player on your left'], worksOn: ['boards', 'cards', 'tiles'], how: "zones perSeat: true; shared: 'neighbours' | 'pairs'; zone('castle', { seats: [a, b] }), zonesOf, ownersOf", useWhen: 'each player has a board, or a board sits between two players', files: [CORE] },
      { id: 'board.carriers', name: 'Boards that move (carriers)', aka: ['moves with it', 'carried on', 'rotate the disc', 'slide the row', 'shift the maze'], worksOn: ['boards', 'tiles'], how: "partly: a zone on a component (on: ['tile']) gives riders that move with it; no board-space helper yet", useWhen: 'river discs, cogs, sliding maze tiles carrying pieces', built: false },
    ],
  },
  {
    name: 'Map tiles, rooms and dungeons',
    rows: [
      { id: 'maps.tiles', name: 'Map tiles with spaces, joined at doorways', aka: ['dungeon tile', 'room', 'map section', 'modular board', 'door', 'doorway', 'corridor', 'wall', 'scenario map', 'hex grid'], worksOn: ['tiles', 'boards'], how: "component spaces: [{ at: [x, y], props, sides: { 1: 'door' } }] (grid: 'hex' for hexes; back.spaces for the other side); import { maps } from '@ludidux/kit': maps.define({ zone, figures, overlays, layout, border, kinds })", useWhen: 'the board is built from tiles, rooms or sections that carry their own squares or hexes and join at doorways (dungeon crawlers, modular boards, a scenario map)', dontUseWhen: 'one fixed board (board.spaces), or tiles matched by what runs to their edges (tiles)', tips: ['Sides: squares 0 n, 1 e, 2 s, 3 w; hexes 0 ne round to 5 nw. Unlisted sides are open inside a tile and plain edge on its border.', "Tiles join where a doorway or door is on either facing side; border: 'open' joins plain edges too.", "Kinds: wall, door (closed until M.openDoor), doorway, window (sight only); add your own with kinds: { rubble: { move: true, sight: true, cost: 1 } }.", 'A tile is a component like any other: placed with a turn, flipped to its back, tokens on it.'], seeAlso: ['Tiles: a map tile is a thick card', 'Boards: the stitched map gives cells like board.spaces'], files: MAPS },
      { id: 'maps.layout', name: 'Scenario layouts (the map layout editor)', aka: ['scenario setup', 'set up as shown', 'scenario book', 'place monsters as shown', 'when a door opens reveal the room'], worksOn: ['tiles', 'pieces', 'tokens'], how: 'maps.define({ layout: { tiles: [{ slot, at, turn, side }], pieces: [{ slot, at, players, group }] } }); M.setup(), M.reveal(group); lay it out at /maps.html', useWhen: 'a scenario says which tiles go where, which figures and overlays start where at each player count, and which rooms fill when a door opens', tips: ['Scenario layouts of published games go in a private asset pack, not the rule pack.', 'maps.check(map) finds overlaps, doorways to nowhere or into a wall, and spaces nobody can reach.'], files: MAPS },
      { id: 'maps.figures', name: 'Figures moving on a map', aka: ['move up to N spaces', 'difficult terrain', 'obstacle', 'trap', 'jump', 'fly', 'cannot move through enemies', 'may move through allies'], worksOn: ['pieces', 'tokens'], how: 'M.move(seat, figure, allowance), M.moves(figure, n), M.placeOn(figure, cell), M.cellOf(figure); maps.moves(map, figures, from, { max, open, over, passFriends, canEnter, cost })', useWhen: 'figures move space to space through rooms: walls and closed doors stop them, obstacles cannot be entered, costly terrain costs more, friends can be passed, enemies cannot', tips: ["Overlays (traps, rubble, obstacles) are components in an overlays zone: their props add to the space's (cost, obstacle, blocksSight).", 'over: true for jumping or flying.'], seeAlso: ['Pieces and workers: board.pieces for pieces that move by a pattern'], files: MAPS },
      { id: 'maps.sight', name: 'Line of sight and range', aka: ['line of sight', 'within range', 'range N', 'can see', 'blocked by walls', 'in view'], worksOn: ['pieces', 'tokens'], how: "M.sees(a, b), M.steps(a, b), M.targets(figure, list, { range, sight }); maps.sight(map, { from: 'centre' | 'corners', grazing, blocks }), maps.steps(map, a, b, { through })", useWhen: 'an attack or ability needs the target in sight or within range: walls, closed doors and blocking spaces stop a line, range counts round walls', tips: ["Corner-to-corner lines (from: 'corners') are the usual hex dungeon rule; centre lines the usual square-grid rule. Whether touching a wall blocks is grazing: 'blocks'.", "Range through walls (straight grid count) is steps(..., { through: 'walls' })."], files: MAPS },
      { id: 'maps.focus', name: 'Automatic opponents: who they go for and where they move', aka: ['focus', 'closest enemy', 'nearest target', 'moves towards', 'the enemy activates', 'automa moves'], worksOn: ['pieces', 'tokens'], how: 'M.focus(figure, targets, { range, sight }), M.approach(figure, targets, attack, allowance)', useWhen: 'monsters or other automatic figures pick a target and move towards it: the target they can attack after the fewest moves, then the nearest, then list order', dontUseWhen: 'the game has its own targeting order beyond that: write script around it and name this row', tips: ['Order the targets list by the game\'s last tie-break (initiative, seat order).'], files: MAPS },
      { id: 'maps.monsters', name: 'Fuller monster rules', aka: ['monster ability cards', 'area attack', 'summon', 'retreat', 'ranged attack', 'disadvantage'], worksOn: ['pieces', 'cards'], how: 'not built', useWhen: 'monsters avoid traps when they can, ranged monsters step away from point-blank, attacks on several targets, area shapes that turn, summons', built: false },
    ],
  },
  {
    name: 'Pieces and workers',
    rows: [
      { id: 'board.pieces', name: 'Pieces that move', aka: ['moves like', 'slides', 'leaps', 'jumps over', 'captures', 'promotes', 'captures in passing', 'castles'], worksOn: ['pieces', 'tokens', 'dice'], how: 'piece patterns as data in board.define: step, slide, leap, jump chains, capture may/only/never, first move, capture in passing, royal, must capture, castling, promotion', useWhen: 'pieces move cell to cell by a pattern', dontUseWhen: 'never write move generation, attack tests or path finding in script', files: BOARD },
      { id: 'board.lines', name: 'Lines and groups', aka: ['N in a row', 'connect', 'line', 'group', 'surrounded', 'captured by surrounding', 'liberties', 'longest route'], worksOn: ['pieces', 'tokens', 'tiles'], how: 'board.run, longestRun, group, liberties, deadGroups (with B.read(api).cells)', useWhen: 'n in a row, connected groups, surrounded groups', files: BOARD },
      { id: 'pieces.place', name: 'Put a piece on a space', aka: ['place', 'put on', 'deploy', 'build', 'claim', 'occupy', 'put a marker on', 'mark the space'], worksOn: ['pieces', 'tokens', 'dice', 'tiles', 'cards'], how: "place(c, zone('board'), [x, y], { turn }), posOf(c), at(zone, pos)", useWhen: 'a piece, worker or token goes to a spot', seeAlso: ['Dice: a die placed as a worker'], files: [CORE] },
      { id: 'workers', name: 'Worker placement', aka: ['place a worker', 'action space', 'occupied', 'blocked', 'bump', 'send your meeple', 'return your workers', 'agent', 'ambassador'], worksOn: ['pieces', 'dice', 'tokens', 'cards'], how: 'not built', useWhen: 'action spaces, blocking, bumping, returning workers at round end', built: false },
    ],
  },
  {
    name: 'Counters, tokens and tracks',
    rows: [
      { id: 'transfer', name: 'Pay, gain, give, take, score: moving a quantity', aka: ['pay', 'spend', 'costs N', 'gain', 'collect', 'earn', 'receive', 'take', 'steal', 'give', 'trade', 'lose', 'return to the supply', 'score N points'], worksOn: ['counters', 'tokens'], how: "transfer(amount, counter, from, to, short?) with from/to a seat, 'supply' or 'nowhere'. Pay: transfer(n, 'gold', me, 'supply'). Gain or collect: transfer(n, 'gold', 'supply', me). Give: transfer(n, 'gold', me, other). Take or steal: transfer(n, 'gold', other, me). Score: transfer(n, 'vp', 'nowhere', me). Lose, discard or return to the supply: transfer(n, x, me, 'supply'). short: 'skip' (default: nothing moves if the source has too little), 'partial' (move what there is), 'error'", useWhen: 'any rule that changes points, victory points, resources, money, coins, gold, cubes, tokens, energy or any other amount: pay, spend, cost, buy with, gain, get, collect, earn, receive, take, steal, give, donate, trade, lose, discard, return, score, award, bank', tips: ['Every quantity must come from somewhere and go somewhere: name both ends. Scoring is from nowhere.', 'A pool with a fixed size (25 cubes of a colour) is a global counter named as the per-seat counter’s supply.', 'Only counters declared kind: "bookkeeping" (round number, marker position) use setCounter or adjust.'], files: [CORE] },
      { id: 'counters', name: 'Scores and counts', aka: ['score', 'victory points', 'VP', 'coins', 'gold', 'money', 'health', 'life', 'round counter', 'points total'], worksOn: ['counters', 'tokens'], how: "counters: [...] declared with bounds; a quantity (points, resources, money, tokens) changes only by transfer(amount, name, from, to) with from/to a seat, 'supply' (the counter's supply: the counter def's supply names a global counter; without one the supply is unlimited) or 'nowhere' (the rule creates or destroys it, e.g. scoring); counters declared kind: 'bookkeeping' (rounds, markers) use setCounter/adjust; counter(name, seat) reads", useWhen: 'a number per player or for the game: score, coins, round number', tips: ['Counters are public. A hidden number is an owner-only var.'], files: [CORE] },
      { id: 'counters.marks', name: 'Tokens on a component', aka: ['put a token on', 'add a damage token', 'put N eggs on', 'doom', 'charge', 'cube on this card', 'counter on'], worksOn: ['tokens', 'cards', 'tiles', 'boards', 'pieces'], how: "mark(c, 'damage', 1), marksOf(c, 'damage')", useWhen: 'a plain count sits on a card or tile (damage, eggs, doom)', dontUseWhen: 'the tokens come from a limited supply that must run out: use real components', seeAlso: ['Cards and decks: card state'], files: [CORE] },
      { id: 'counters.die', name: 'A die used as a counter', aka: ['spin-down die', 'life counter die', 'set the die to', 'turn the die down by one'], worksOn: ['dice'], how: 'dice.faces: setFace(d, n) and prop(d, "pips")', useWhen: 'a die marks a number and is turned rather than rolled', seeAlso: ['Dice: dice that stay on the table'], files: [CORE] },
      { id: 'tracks', name: 'A marker on a track', aka: ['score track', 'move your marker', 'advance N spaces on the track', 'ladder', 'level up', 'turn order track'], worksOn: ['tokens', 'pieces', 'boards'], how: "zone shape 'track', or board.graph for a track with branches; place the marker", useWhen: 'a cube moves along a printed track', built: false },
    ],
  },
  {
    name: 'Resources and money',
    rows: [
      { id: 'resources', name: 'Costs, trades and limits', aka: ['pay', 'cost', 'spend', 'resource', 'any resource', 'wild', 'trade 2 for 1', 'exchange', 'convert', 'storage limit', 'from the general supply', 'if the supply runs out'], worksOn: ['tokens', 'counters', 'cards'], how: 'not built; today counters per seat', useWhen: 'costs in several resources, wilds and substitution, trading at rates, storage caps, a limited general supply', built: false },
    ],
  },
  {
    name: 'Markets and displays',
    rows: [
      { id: 'market', name: 'Supply piles', aka: ['supply', 'buy', 'purchase', 'piles', 'stock', 'acquire', 'recruit'], worksOn: ['cards', 'tiles', 'tokens'], how: "import { market } from '@ludidux/kit': supplyZones, piles, pilesWithin (affordable tops), topsOf, gain, emptyPiles", useWhen: 'piles of identical cards to buy from', seeAlso: ['Cards and decks: draft (a row everyone takes from in turn, with no price)'], files: ['packages/kit/src/modules/market.ts'] },
      { id: 'market.row', name: 'A row that refills, tiered displays, reserve', aka: ['market row', 'river', 'display', 'offer', 'face-up row', 'refill the row', 'slide down and refill', 'reserve a card'], worksOn: ['cards', 'tiles', 'dice', 'tokens'], how: 'not built', useWhen: 'a face-up row refilled from a deck or bag, three tiers of cards, holding a card to buy later', built: false },
    ],
  },
  {
    name: 'Legacy and campaigns',
    rows: [
      { id: 'legacy', name: 'Changes that last between games (legacy)', aka: ['destroy this card', 'tear up', 'open box', 'open envelope', 'unlock', 'sticker', 'write on', 'permanently', 'for the rest of the campaign', 'retire', 'campaign'], worksOn: ['cards', 'boards', 'tiles', 'pieces', 'tokens'], how: "import { legacy } from '@ludidux/kit': zones: [...legacy.zones()] (destroyed, retired, sealed); legacy.destroy(c), legacy.retire(c), legacy.unlock(cs, to), legacy.keepIn(cs, to), legacy.edit(c, 'power', 4), legacy.tally(c, 'xp', 1), legacy.addCounter('prosperity', 1), legacy.setCounter, legacy.setVar", useWhen: 'the rules change the game for every later game: a card torn up or destroyed for good, a sealed box or envelope opened, a sticker or writing on a card, board or character, boxes ticked, a character keeping items or retiring, campaign tracks such as prosperity or reputation, achievements', dontUseWhen: 'the change lasts only for this game (move, mark, adjust); or a card simply leaves the game until the next one (banish)', tips: ['It is a helper over the others, not a mode: decks, boards and markets see the changed components without knowing.', 'Never delete a component: destroyed, retired and unopened ones sit in zones, so legacy.zones() has all three.', 'Unopened boxes start in the hidden sealed zone; give their cards a prop (box: 3) and unlock filter(cards(zone("sealed")), c => eq(prop(c, "box"), 3)).', 'A sticker is legacy.edit: every helper reading that prop sees the new value, whatever side shows.', 'Change campaign counters only with legacy entries; a plain adjust is not kept.'], seeAlso: ['Cards and decks: a destroyed card is like a banished one, but for every later game', 'Counters: a campaign track is a counter changed by legacy.addCounter'], files: ['packages/kit/src/modules/legacy.ts'] },
    ],
  },
  {
    name: 'Turns and flow (not a component helper)',
    rows: [
      { id: 'flow', name: 'Turns, rounds, simultaneous choices', aka: ['turn', 'round', 'phase', 'in clockwise order', 'starting player', 'each player in turn', 'simultaneously', 'at the same time', 'choose one', 'pass', 'until all players pass'], worksOn: ['cards', 'tiles', 'tokens', 'dice', 'pieces', 'boards', 'counters'], how: 'seq, loop, repeat, eachSeat(clockwise()), allSeats, byKey, prompt with choose*, when, race', useWhen: 'every game: everything a player does is a prompt', files: [CORE] },
      { id: 'actors', name: 'Turn order that includes monsters and other actors', aka: ['initiative', 'monsters act', 'in initiative order', 'activation order', 'enemy turn', 'timer'], worksOn: ['pieces', 'cards', 'tokens'], how: "import { actors } from '@ludidux/kit': actors.round(list, { key, tieKeys, skip, seatTurn: (seat, a) => ..., autoTurn: (a) => ... }), actors.order, actors.seatOf(a), actors.playedBy, actors.automatic", useWhen: 'one turn order runs over players and things no seat plays (monster groups, a boss, a timer), sorted by initiative or another key', dontUseWhen: 'only seats take turns (eachSeat with byKey)', tips: ['An actor is a component; prop seat (1 = first seat) says which seat plays it, 0 or none = automatic.', 'The order is fixed when the round starts; skip passes over actors defeated before their turn.'], files: ['packages/kit/src/modules/maps/actors.ts'] },
      { id: 'flow.auction', name: 'Auctions, action selection, reactions, chains', aka: ['bid', 'auction', 'pass or raise', 'choose a role', 'select an action', 'rondel', 'in response', 'interrupt', 'when another player', 'chain'], worksOn: ['cards', 'tokens', 'pieces'], how: 'not built', useWhen: 'bidding, role picking, a rondel, playing a card in another player\'s turn, effects that set off others', built: false },
    ],
  },
];

/** Every row id on the menu (a script note's `closest` must be one of these, or none / unknown). */
export const menuIds = (): string[] => HELPER_MENU.flatMap((g) => g.rows.map((r) => r.id));

/** Every source file the menu points at, in menu order, once each. */
export const menuFiles = (): string[] => [...new Set(HELPER_MENU.flatMap((g) => g.rows.flatMap((r) => r.files ?? [])))];

/** How to match a rule to a row: by what it does, whatever words it uses. */
export const MATCHING = `How to find the right helper
- Match a rule by what it does, not by its words. Rules and cards rarely name the mechanism: "draw one per player, keep one, pass the rest" is drafting; "turn it sideways" is tapping; "look at the top three, put them back in any order" is deck order; "pull a cube from the cup" is a bag. "Also called" on each row lists the words rulebooks and cards use; "Works on" lists the usual components, and any other component in the same role is fine too.
- If two rows fit, use both. If nothing fits, say "none" in the script note.`;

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
export function renderMenu(opts: { files?: boolean; hidden?: (file: string) => boolean; /** false: leave out Also called, Works on and the matching paragraph (to measure what they add). */ recognition?: boolean } = {}): string {
  const out: string[] = ['# Helper menu', '', 'Pick from here before writing any code. Rows marked NOT BUILT are known gaps: write script, and name the row as closest in its script note.', '', 'Every helper works on any component, whatever it is called: a card, quest, contract, tile, token, cube, die, piece or board. Look up what happens to the thing (drawn, dealt, held, passed, kept, shuffled, placed), not what the thing is: dice that are drafted use the drafting helper under Cards and decks; a tile held in hand uses the hand helper.', '', ...(opts.recognition === false ? [] : [MATCHING, ''])];
  for (const g of HELPER_MENU) {
    out.push(`## ${g.name}`);
    for (const r of g.rows) {
      // A run without a module (--hide-module) leaves its rows off the menu too.
      if (opts.hidden && r.files?.length && r.files.every(opts.hidden)) continue;
      out.push(`- ${r.id}${r.built === false ? ' (NOT BUILT)' : ''}: ${r.name}. ${r.how}.`);
      if (opts.recognition !== false) {
        out.push(`  Also called: ${r.aka.join('; ')}.`);
        out.push(`  Works on: ${r.worksOn.join(', ')}.`);
      }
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
