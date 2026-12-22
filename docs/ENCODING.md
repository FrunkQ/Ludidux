# Encoding a game with the Kit

This is the working guide for anyone, person or model, turning a ruleset into a
Ludidux rule pack. It grows with every game encoded. The two reference packs are
`packs/eight-ranks` (hidden hands, targeting, elimination, rounds) and
`packs/hundred-four` (simultaneous choice, ordered resolution, rows, penalties).

## Start with the helper menu

Before writing code, pick helpers from the helper menu (`packages/kit/src/menu.ts`;
builder models see it first, above everything else). It is grouped the way a
rulebook talks: dice, cards and decks, bags, tiles, boards, pieces and workers,
counters and tracks, resources, markets. Each row says "use me when", "don't use
me when", a rule of thumb or two, and "see also" where a component is used as
something else (a die set to a face is a counter; a tile is held in a hand like
a card). Rows marked NOT BUILT are known gaps: write script, and name the row as
the closest helper in its note, so we can count the demand.

Every row also has "Also called" (the words rulebooks and cards use for it,
often without naming the mechanism: "draw one per player, keep one, pass the
rest" is drafting) and "Works on" (the components it is usually used with).
Match a rule by what it does, never by the noun: see the next section.

## Script blocks need a reason

Script blocks (`hooks`) are fine for a game's own logic: a scoring formula, a
special win condition, one card's odd effect. Script that handles components
(moving, shuffling, dealing, stacking, placing, finding or counting cards,
tiles, dice, pieces, boards) should have been a helper. Either way, every
script block the pack writes itself carries a note in `scriptNotes`, keyed by
its hook name; the Kit lint refuses a pack without one:

```ts
scriptNotes: {
  restock: { rule: 'R5', kind: 'component handling', does: 'turns the discard pile over into the stock, keeping its top', closest: 'deck-order', whyNot: 'running out of the deck this way is missing' },
  isMeld: { rule: 'glue', kind: 'game logic', does: 'is the answer a meld', closest: 'flow', whyNot: 'glue' },
}
```

- `rule`: the rule id it implements, or `glue` for a few lines that only join helpers.
- `kind`: `game logic` or `component handling`. The pack checker also works the kind out
  for itself from the code and a few playouts; its view wins.
- `closest`: a menu row id, `none` (no helper fits) or `unknown` (I don't know which fits).
  Both are honest answers and never count against a pack. Never invent a helper.
- Helpers' own script blocks (spread in from `board.define`) need no notes.

Component-handling blocks can then be double-checked: a second, cheap reader sees
only the menu and that block and answers yes (which helper), no, or I don't
know. A yes sends the pack back once to use that helper; the rest go on the
helper gap list (`npx tsx packages/workbench/src/gaps.ts --packs`, and the
workbench's Helper gaps view), counted per helper across games and runs.

## The shape of a pack

A pack is one `definePack({...})` call (see `packs/*/pack.ts`):

| Field | What goes in it |
| --- | --- |
| `id`, `version` | Neutral id such as `ldx.eight-ranks`. Never the game's title. |
| `players` | `{ min, max }` |
| `rules` | `{ id: 'R5', ref: 'Turn ¶2' }`: a pointer to the rulebook section. Never quoted text. |
| `zones` | Every place a component can be, with a shape and a visibility. `perSeat: true` makes one per seat (`hand@s2`). `fixedOrder: true` when the rules fix the order of a zone's items (a hand that must stay as dealt); otherwise players may drag and sort their own hand on their own screen, which never touches game state. |
| `components` | One row per distinct component: neutral `slot`, `type`, `count`, integer `props`, starting `zone`, optional tier-2 `effect`. |
| `counters`, `vars` | Declared up front with bounds (counters) or initial values (vars). Nothing ad hoc. |
| `flow` | The whole game, setup included, as blocks. |
| `scoreCounter`, `lowScoreWins` | Which counter is the final score. |
| `evaluate` | Optional: how good a position is for `$seat`, for the greedy bot. |
| `hooks` | Script blocks (tier 3). Only when nothing else fits. |
| `scriptNotes` | One note per script block: rule, kind, what it does, closest helper, why not (see above). |

Raw rules only: no names, card text, flavour or art in a rule pack. A card is its
numbers and its effect under a neutral slot id. The `raw-rules-only` lint warns
on text-like props.

## The one idea

Everything a player does is answering a prompt. Turns, simultaneous choices and
"each other player discards" are all prompts on a stack. The engine enumerates
every legal answer, so bots, validation and phone buttons come for free. Never
model a player decision any other way.

## Blocks you will use most

- Flow: `seq`, `loop(body, { label, until, while, max })`, `repeat(n, body)`,
  `brk(label)`, `phase`, `eachSeat(order, seat => body)`,
  `allSeats(seat => body)` (simultaneous; each seat runs its own sub-flow),
  `forEach(list, it => body)`, `when(cond, then, else)`, `let_(name, value)`.
- Prompts: `prompt(seat, choice, bindName, { ifNone: 'skip' })` with
  `chooseComponent`, `chooseSeat`, `chooseZone`, `chooseOption`, `chooseNumber`,
  `confirm`. The answer is bound as `$<Type>(bindName)` for the blocks after it.
- Orders: `clockwise(from?)`, `counterClockwise`, `byKey(seat => key)` (lowest
  first; this is "play in order of revealed card"), `seatOrder(list)`.
- Effects: `move`, `moveAll`, `gather` (round reset), `shuffle`, `draw`,
  `reveal`, `peek`, `adjust`, `setCounter`, `setVar`, `setStatus`, `emit`,
  `roll('2d6+1', bind)`, `endGame(winners)`, `runEffect(card)`.
- Logic: `eq`, `lt`, `and`, `or`, `not`, `cond`, `count`, `isEmpty`, `filter`,
  `map`, `sum`, `max`, `min`, `best(list, key)` (all items with the top key),
  `sortBy`, `first`, `last`, `has`, `any`.
- `R('R7', block)` tags a block with the rule it implements. Every block inside
  inherits it, and the referee reports rules that never fire.

Kit macros are plain TypeScript functions returning blocks (see `eliminate` and
`chooseTarget` in `eight-ranks`). Use them freely: they expand to data.

## Components: one kind for cards, tiles, tokens, dice, pieces and boards

There is one kind of component. A tile is a thick card, a coin is a two-sided
token, a die is a token with six faces: anything you can do with one (hold it
in a hand, deal it, draft it, place it on a grid, edge-match it, turn it, flip
it, put tokens on it, tuck it under another, shuffle it into a stack) works on
the others. Never ask whether something is a card or a tile; what differs is
data on its row.

So concepts are not tied to components. Flipping is flipping, whether the rules
flip a card, a tile, a coin or a board; a quest, contract, ship or building is a
component under the game's own name. When a rule says "card", ask whether the
same thing could happen to any other component, and use the same helper if it
could. Rules give numbers as parameters: "worth two", "draw three" and "the top
five" are worth X, draw N and the top N, passed to the helper, never written
into it.

The data on a component's row:

| Field on the component | What it says |
| --- | --- |
| `shape` | `card` (default), `square`, `hex`, `triangle`, `polyomino` (with `cells: [[x, y], ...]`), `token`, `die`, `piece`. Only the placing helpers and the screen read it. |
| `edges` | What runs to its edges (roads, walls, rivers, a path printed on a card) and inner features, for edge matching: `{ kind, ports, props?, borders? }`. Three points per side, clockwise: square or card north 0 1 2, east 3 4 5, south 6 7 8, west 9 10 11; hex north-east 0 1 2 round to north-west 15 16 17. |
| `back` | The other side of a two-sided component: `{ props?, edges? }`. Its props replace the front's of the same name while it shows. Only components with a back (or faces) can be flipped. Face down is not a side: hidden cards are a zone's visibility. |
| `faces` | Every face of a component with more than two, such as a die: `faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } }))`. Face 0 shows at the start; the props of the face showing replace the base props. |

Every component also carries, during play, how it lies:

- `flip(c)` (or `flip(c, 1)`) shows the back; `sideOf(c)` is 0 or 1.
- Dice: a die is a component with faces, so it can sit in a pool, be drafted,
  placed as a worker or used as a counter like anything else. `rollFace(dice)`
  shows a random face on each, `setFace(d, 4)` sets one (nudging, choosing a
  face), `faceOf(d)` reads it (from 0) and `prop(d, 'pips')` reads that face's
  numbers. `roll('2d6', 'n')` stays the shortcut when the rules only need a
  number and no die stays on the table.
- `turnTo(c, 1)` turns a used card sideways; `turnBy(c)` turns one step; `turnOf(c)`
  reads it. Steps are quarters for cards and squares, sixths for hexes. A placed
  tile's rotation is its turn: `place(t, zone('board'), [x, y], { turn: r })`.
- `mark(c, 'egg', 1)` puts tokens on it, `mark(c, 'egg', -1)` takes one off (never
  below zero); `marksOf(c, 'egg')` counts them. Use marks for plain counts on a
  component (damage, eggs, doom). Use real components when the tokens come from a
  limited supply that must be counted.
- Moving to another zone, a component is straightened and its marks come off (a
  used card is discarded upright). It keeps its side. A zone where the rules say
  otherwise keeps them: `{ name: 'tableau', ..., keep: ['turn'] }` for cards laid
  crosswise, `keep: ['marks']` for units that carry their damage with them.
- Zones that belong to components: declare `{ name: 'under', shape: 'stack',
  visibility: 'public', on: ['card'] }` and every card gets its own `under`
  zone. `zone('under', { of: c })` reaches it, `tuck(c2, 'under', c)` puts a card
  under another, `hostOf(z)` gives the owner back. What is in it stays with its
  component wherever that component goes (cards tucked under a card in hand,
  pieces riding on a board tile). Never keep this in vars keyed by component (pitfall 9).
- Zones shared by a set of seats: `{ name: 'castle', shape: 'grid', visibility:
  'public', shared: 'neighbours' }` gives one zone for each pair of seats sitting
  next to each other (a board between two players; just one with two seats), and
  `shared: 'pairs'` one for every pair. Every seat in the set is an owner, so an
  `owner` visibility shows it to all of them. `zone('castle', { seats: [a, b] })`
  reaches one (either order), `zonesOf('castle', seat)` lists the ones a seat
  shares, `ownersOf(z)` gives its seats.

Edge matching (`import { tiles } from '@ludidux/kit'`) reads all of this from the
components: `tiles.board(api, 'board')` gives what is placed with its turn and
the edges of the side showing, `tiles.placements(api, b, comp)` every legal
`[x, y, turn]` (cards and squares any quarter turn, a card may lie crosswise;
hexes any sixth; pass `{ turns: [0, 2] }` when the rules keep cards upright or
upside down), `tiles.regions(b)` the connected roads, walls and fields. See
`packs/seventy-two-tiles`. Triangles and polyominoes are shapes only for now (no
matching or placing helper yet).

## Cards, decks and stacks: small helpers for anything drawn, held or shuffled

Do not write deck handling in script blocks. Small helpers cover it; pick the
ones the game needs and combine them. None of them asks what a component is, so
a stack of tiles, a pile of player boards, a hand of tiles or a bag of dice works
the same as a deck of cards.

| Helper | Import | For |
| --- | --- | --- |
| Deck setup | `deckSetup` | Components only in at some player counts (`removeForPlayers`, prop `players`), `trimTo`, `deal` round the table, `dealByOwner` (a prop names the seat number), `takeMatching`, `pickRandom`, `stacked` (split into piles, one seed card in each, each pile shuffled, stacked), `tiers` (stage I over II over III), `stackPiles`. |
| Deck order | `deckOrder` | Positions from the top, 1 = the top card: `putAt`, `putRandom` (anywhere or between two positions), `intoTop`, `intoBottomHalf`, `takeAt` (also from the bottom), `drawBottom`, `moveTop` (a run, order kept), `topN`, `nthFromTop`, `lookAndArrange` (look at the top N, put them back in any order, some to the bottom), `search`, `revealUntil`, `draw` with what happens when the deck runs out, `turnOver`, `shuffleOnTop`. |
| Shuffle types | `shuffling` | `all`, `topPart`, `bottomPart`, `slice`, `shuffleIn` (one item shuffled back in), `pileInto`, `pileOnTop`. The block itself: `shuffle(z, { top, skip })`. |
| Hands | `hands` | `holders` / `holder` (who holds an item with given props), `findHeld`, `withProp`, `sets` (values held at least n times), `collectSets` (pairs, books), `limit` (discard down), `drawUpTo`, `passZone` + `passHands` (left, right, alternating), `draftPick` (see Drafting). |
| Drafting | `drafting` | Take some, pass the rest on, whether or not the rules say "draft": `passAround` (one set from a starting seat goes once round the table, each keeps one: "draw one per player, keep one, pass the rest left"; only the starter draws), `takeInTurn` (an open row or rolled dice pool, taken in turn order), `draftHands` (everyone picks from their own hand at once and passes, rounds until the hands run down; `deal`, `pick`, `dir`, `stopAt`, `leftovers`), `draftPick` (one such pick), `offerZone` (where a passed set sits). Works the same for quests, contracts, tiles, dice and tokens. |
| Components getting in mid-game | `gaining` | `gain(c, to, 'top' \| 'bottom' \| 'random' \| 'shuffle')`, `gainFrom(supply, where, to)` (a wound into someone's discard pile), `upgrade` (swap for the upgraded version), `banish`. |
| Bags | `bag` | `bagZone`, `draw` (each pull a fresh keyed shuffle), `putBack`, `pushYourLuck` (pull until you stop or go bust). A bag is the deck code in bag words. |

Running out (of cards, tiles, anything drawn) is part of the draw, not a separate check:
`deckOrder.draw(zone('deck', s), zone('hand', s), 2, { refill: zone('discard', s) })`
reshuffles the discards; `{ refill, shuffle: false, keepTop: 1 }` turns them over
leaving the top card; `'stop'` stops drawing; `{ run: endGame(...) }` ends the game.

Two zone options go with these: `visibility: 'others'` for a hand held facing
away (everyone sees it but its owner), and `keep: ['marks']` on a hand so clue
marks on hidden cards stay with them.

Pin a component before moving others round it: "the top card of the hand" is a
different card once something else lands there. Use `let_('c', ...)` first, then
`$<Comp>('c')` (pitfall 15).

## Ending the game, winners and scoring: `ending` and `scoring`

Do not hand-write end-of-game bookkeeping or scoring formulas that a helper
covers (`import { ending, scoring } from '@ludidux/kit'`). Both read numbers
and props only, so they work the same for cards, tiles, dice, cubes, tokens
and pieces.

- **Set off now, happens later.** `ending.trigger(then, seat)` (or
  `ending.triggerWhen(cond, then, seat)`) marks the end as coming and tells
  everyone. `then` is `'end of turn'`, `'end of round'` (finish the round),
  `'others one more turn'`, `'everyone one more turn'`, `{ rounds: k }` or
  `{ turns: k }`. Only the first trigger counts. Declare
  `vars: [...ending.vars()]`, label the game loop, and put
  `ending.afterTurn('game')` after every turn and `ending.afterRound('game')`
  after every round, or let `ending.rounds({ turn, rounds?, order? })` build
  the round loop (it also counts rounds and announces the last of a fixed
  number).
- **What sets it off** is a condition: `ending.reached('vp', 20)`,
  `ending.emptied(zone('bag'))`, `ending.atMost(z, 2)`,
  `ending.emptyCount([piles], 3)`, `ending.standing(1)`. A deck running out
  mid-draw: `deckOrder.draw(deck, hand, n, { run: ending.trigger('end of round') })`.
- **Winners and tie-breaks.** `ending.end([keys], { score })` scores, then
  narrows the tied seats key by key: `[(s) => counter('vp', s), (s) =>
  counter('coins', s), { key: (s) => counter('turns', s), lowest: true }]`.
  Still tied after the last key: they share the win (`stillTied: 'nobody'`
  for no winner). `ending.turnOrder(s, first)` is a key for "earlier/later in
  turn order". `ending.winners(keys)` is the same as an expression.
- **Scoring.** `scoring.awardAll('vp', (s) => points)` works out every seat's
  points first, then adds them by transfer from `'nowhere'` (pass `{ award }`
  for your own step). Points: `scoring.majority(s, amountOf, [10, 5], { ties:
  'split' | 'all' | 'drop' | 'none', fewest })`, `scoring.table(n, [0, 1, 3,
  6, 10])`, `scoring.triangle(n)`, `scoring.per(coins, 3, 1)`,
  `scoring.differentSets(items, kindOf, table)` (one of each kind per set),
  `scoring.fullSets(items, kindOf, [1, 2, 3])`, `scoring.sameKind(items,
  kindOf, table | { every: 2, points: 5 })`, `scoring.each(items, 'vp' | 2 |
  (c) => ..., where?)`.

See `packs/hundred-four` (race to a penalty total, lowest wins) and
`packs/seventeen-piles` (most points, then fewest turns).

## Tracks with bonuses: the `tracks` helper

A marker moving along numbered spaces (score, reputation, fame, tech levels,
temperature, threat, time, turn order) is a number, whatever shows it on the
board: a cube, disc, pawn, a die or card used as a marker. Do not move a
marker component and read its place; `import { tracks } from '@ludidux/kit'`.

- **Define it.** `const T = tracks.define({ name: 'fame', last: 10, first?,
  start?, perSeat?: true, end?: 'stop' | 'loop', spaces?, values?, past?,
  eachStep? })`; declare `counters: [...T.counters()]` and
  `vars: [...T.vars()]`. One track per tech, god or level when there are
  several.
- **Move it.** `T.advance(me, n)` stops at the last space (steps beyond go to
  `past(seat, extra)`) unless the track loops; `T.retreat(me, n)` stops at the
  first space; `T.moveTo(me, k)`. Read `T.pos`, `T.space`, `T.laps`,
  `T.atLeast(me, k)`, `T.atEnd(me)`, `T.value(me)` (the number printed on
  the space), `T.leaders()`.
- **Bonuses.** `spaces: [{ at: 5, then: (s) => ... }]`, or `{ every: 10 }`.
  `when: 'reach'` (default: each seat once, first time it reaches or passes),
  `'each pass'`, `'land'` (ends exactly there), `'drop below'`. `first:
  'only'` gives `then` to the first seat to get there and `later` to the rest.
  `eachStep(seat, steps)` once per move ("1 point per step"). Bonuses fire
  after the marker moves, in the order of travel.
- **A shared track** (`perSeat: false`): temperature, threat, doom. The seat
  passed to `advance` takes the bonuses; `T.atEnd()` is the end trigger
  condition for `ending.triggerWhen`.
- **A score track** is the score: `{ counter: 'vp', quantity: true, end:
  'loop' }` moves the points by `transfer` from `'nowhere'`, so each point
  still says where it came from.
- **Turn order**: `eachSeat(seatOrder(T.order({ lowest?, ties: 'first arrived
  first' | 'last arrived first' })), ...)`.

## Boards and pieces that move: the `board` helpers

Do not write move generation, attack tests or path finding in script blocks. The
Kit's `board` helpers (`import { board } from '@ludidux/kit'`) are four small parts
that combine; pick the ones the game needs:

| Part | File | For |
| --- | --- | --- |
| Spaces | `modules/board/spaces.ts` | Every board: `board.square(w, h)`, `board.hex(r)`, `board.graph(points, links)` (named spaces, tracks, one-way links), `neighbours`, `reach` (up to n spaces). |
| Piece moves | `modules/board/pieces.ts` | Pieces moving cell to cell, as data: step, slide, leap, jump (chains), capture may/only/never, first move, capture in passing, royal piece, must capture, castling, promotion. |
| Lines and groups | `modules/board/lines.ts` | n in a row (`run`, `longestRun`), connected groups, liberties, captured groups. |
| Game | `modules/board/game.ts` | `board.define({...})` gives `vars`, `hooks` and flow blocks: `setup()`, `turn(seat)`, `stuck`, `inCheck`, `endWhenStuck`, `repeats`, `quiet`, `material`. |

A pack using it is mostly data: see `packs/draughts` (the whole game is the
`board.define` call plus a five-line end check) and `packs/chess` (only the dead
position test is a script block). Tag each pattern with its rule (`rule: 'R4'`);
`captureRule`, `passingRule` and the promotion's `rule` tag the rest. Move names
are cell names run together (`e2e4`, `e7e8q`, `c3e5g7`). Inside your own script
blocks, `B.read(api).cells` gives the board for the lines and groups helpers.

## Map tiles, rooms and dungeons: the `maps` helpers

When the board is built from tiles or rooms that carry their own squares or
hexes (dungeon crawlers, modular boards, a scenario map), put the spaces on the
tile and let the `maps` helpers stitch them (`import { maps, actors } from
'@ludidux/kit'`). A map tile is a component like any other (placed with a turn,
flipped, tokens on it):

```ts
{ slot: 'tile-2', type: 'tile', count: 1, shape: 'polyomino',
  spaces: [{ at: [0, 0] }, { at: [1, 0] }, { at: [2, 0], sides: { 1: 'door' } }, ...] }
```

- Sides: squares 0 n, 1 e, 2 s, 3 w; hexes (`grid: 'hex'`) 0 ne round to 5 nw.
  Unlisted sides are open inside the tile and plain edge on its border. Tiles join
  where a `doorway` or `door` is on either facing side (`border: 'open'` joins
  plain edges too). `wall` blocks; `door` blocks until opened; `window` lets sight
  through; packs add kinds with `kinds: { rubble: { move: true, sight: true, cost: 1 } }`.
- Space props (`props: { obstacle: 1, blocksSight: 1, cost: 2 }`) and overlays
  (components in an `overlays` zone, whose props add to the space's) are terrain.
- `const M = maps.define({ zone: 'map', figures: ['figures'], overlays: ['overlays'], layout })`
  gives `vars`, `hooks` and blocks: `M.setup()` (tiles and starting pieces for the
  seat count), `M.reveal(group)` (a room filling when its door opens), `M.move(seat,
  figure, allowance)`, `M.targets(figure, list, { range, sight })`, `M.sees`,
  `M.steps`, `M.doorsNear`, `M.openDoor`, and for automatic opponents `M.focus` and
  `M.approach` (fewest moves to an attack spot, then nearest, then list order).
- The layout is what the map layout editor (`/maps.html`) saves: tiles with
  position, turn and side; pieces with a space, player counts and a group.
  Scenario layouts of published games go in a private asset pack, not the rule pack.
- One turn order over players and monsters: `actors.round(list, { key, tieKeys,
  skip, seatTurn, autoTurn })`. An actor is a component; its `seat` prop (1 = the
  first seat) says who plays it, 0 = automatic.
- A co-operative game sets `cooperative: true` on the pack: `endGame(list())` is
  then a shared loss.

See `packs/three-rooms` (our own small dungeon game).

## Changes that last between games: the `legacy` helper

A legacy game is an ordinary pack plus the `legacy` helper
(`import { legacy } from '@ludidux/kit'`). Each call takes effect now and is
kept in the campaign's permanent log, which is laid over every later game
before its flow runs. Decks, boards, markets and every other helper then see
the changed components without knowing about legacy.

| Call | For |
| --- | --- |
| `zones: [...legacy.zones()]` | The three zones legacy uses: `destroyed`, `retired` (public) and `sealed` (hidden). Unopened boxes and envelopes start in `sealed`. |
| `legacy.destroy(c)` | Torn up or crossed out for good. Never delete a component: it goes to `destroyed`. |
| `legacy.retire(c)` | A character or card retired for good. |
| `legacy.unlock(cs, to)` | A sealed box or envelope opened: give its cards a prop (`box: 3`) and unlock `filter(cards(zone('sealed')), c => eq(prop(c, 'box'), 3))`. |
| `legacy.keepIn(cs, to)` | From now on these start in `to`: a character keeps an item (`zone('items', { of: hero })`), a card joins a deck for good. |
| `legacy.edit(c, 'power', 4)` | A sticker or writing: a prop changed for good, over the printed one, whatever face shows. `null` peels it off. |
| `legacy.tally(c, 'xp', 1)` | Ticking boxes: a number prop goes up for good (from 0 if the card has none). |
| `legacy.addCounter('prosperity', 1)`, `legacy.setCounter`, `legacy.setVar` | Campaign tracks and achievements. An owner-only var's entry is seen by its seat only. |

Rules of thumb: change campaign counters only with these calls (a plain
`adjust` is not kept); work out "as it was played" values before the stickers
go on; guard anything that shrinks the deck so later games can still deal (see
`packs/lasting-ranks`, a small original legacy game, rules in
`docs/games/lasting-ranks.md`). The referee plays legacy packs as chained
campaigns of three games.

## Resources, costs and money: the `resources` helper

Rulebooks call them resources, goods, materials, money, coins, gems, energy,
food or cubes; a cost is a price, fee, upkeep or requirement. Do not write cost
checks, wild substitution, trading or limits in script blocks. Declare the kinds
once and use the calls (`import { resources } from '@ludidux/kit'`):

```ts
const R = resources.define({
  kinds: [{ name: 'ore', supply: 19 }, 'wood', 'vp'],   // a counter per seat; ore-supply holds 19
  wild: 'gold',                                       // stands in for one unit of any kind
  cap: { each: 10, total: 7 },                        // storage limits
});
counters: [...R.counters()],
```

| Call | For |
| --- | --- |
| `R.has(me, { wood: 2, any: 1 })` | Can the seat pay? Offer only what it can afford ("must have the resources to play"). |
| `R.pay(me, cost, { to, wilds })` | Pay: named kinds first, wilds covering what is missing, then `any` in kinds the payer picks. `to`: `'supply'` (default), `'nowhere'`, or a seat (rent, tolls). `wilds: 'choose'` lets the payer spend wilds anyway. Amounts are worked out once at the start. |
| `R.gain(me, bundle, { from, short })` | Gain from the supply (or `'nowhere'`, or a seat). Per-kind limits keep the excess in the supply; `short: 'partial'` (default) takes what is left, `'skip'` none. |
| `R.shareOut(kind, seats, s => n, { whenShort })` | Everyone gains at once (production, income) from a supply that may be short: `'inOrder'`, `'none'`, `'noneUnlessOne'`. |
| `R.trade(me, { rate, give, get, times })` | Trade with the bank at a rate (a function of kind and seat for ports or buildings) until the seat says `done`. |
| `R.exchange(me, cost, bundle)` | Convert, craft, cook, upgrade, buy: pay then gain, only if affordable. |
| `R.discardDownTo(me, limit?)` | A storage or hand limit, checked where the rules say; the seat chooses what goes. |
| `R.costOf(c)`, `R.affordable(me, list, R.costOf)` | Costs printed on cards, tiles or action spaces as props `cost_<kind>` (and `cost_any`). |
| `R.choice(me, 'k')` + `R.forChosen('k', k => ...)` | "Gain one resource of your choice." |

A kind does not have to be a number. Cards of one colour in a hand, dice showing
a six, gem tokens: give the kind a `zone` (per seat), `where` (props it must
have) and a `supplyZone` (where paid ones go and gained ones come from), and
every call above works the same. Wild cards that count as any colour are the
`wild` kind with `where: { colour: 0 }`. The seat picks which components it pays
with; when every one it holds must go, nothing is asked.

Every counter amount moves through `transfer` (pitfall 16), so the referee can
see where each point came from and went.

## Markets and displays: rows that refill

Anything laid out face up for players to pick from, and topped up when one is
taken, is a display: a market row, river, offer, conveyor, the face-up quests or
buildings for sale. Cards, tiles, dice, tokens: the helper does not care.

```ts
import { market, rollFace } from '@ludidux/kit';
const row = market.row({ from: zone('deck'), size: 5, fill: 'slide', costs: [0, 1, 2, 3, 4] });
zones: [..., ...row.zones(), market.reserveZone()]
row.refill()                                   // first deal, and after every take
row.choose(seat, 'pick', { where: (c) => le(row.price(c), counter('coins', seat)) })
row.buy(seat, $('pick'), zone('tableau', seat), { counter: 'coins' })
```

- `fill: 'inPlace'` (default) puts the new item in the gap; `'slide'` moves
  everything toward slot 1 (the cheap end) and adds at the far end.
- Price = printed `cost` prop + `costs[slot - 1]`. `fee: { counter }` instead
  leaves a coin on each item passed over, collected by whoever takes it.
  Several resources: `costProp: null` and
  `buy(..., { pay: (extra, c) => R.pay(seat, { ...R.costOf(c), any: extra }) })`.
- `market.tiers([{ from, size }, ...])`: one line per level, each from its own
  deck; lines count from 1.
- `row.reserve(seat, c, { limit, then })` and `market.reserveTop(seat, deck)`
  hold an item for later; buying it later pays the printed price only.
- `row.wipe(discard)`, `row.wipeWhile(cond, discard, { max })` ("if three wilds
  show, discard the row and deal again"), `row.drop(discard)` (the item in slot
  1 leaves each round).
- Dice on offer: `onFill: (d) => rollFace(d)`.

## Goals, objectives and quests: the `objectives` helper

A goal is any component with a requirement and a reward: a quest, contract,
order, mission, bounty, ticket, secret objective, public objective, milestone
or achievement, printed on a card, tile, token or board space. Rulebooks rarely
say "objective"; match the rule by what happens: a player holds it and hands in
goods to finish it (held), it is dealt secretly and scored at the end (held,
`secret: true`), or it lies on the table for whoever gets there first (shared).

```ts
import { objectives } from '@ludidux/kit';
const { need, reward } = objectives;
const Q = objectives.held({
  zones: { active: 'quests', done: 'questsDone' },
  needs: need.resources(R, { pay: true }),            // need_wood, need_any... on the card, paid to the supply
  reward: reward.all(reward.points('vp'), reward.resources(R)), // prop vp, reward_<kind> from the supply
  limit: 3,                                           // most open at once
});
zones: [..., ...Q.zones()]
Q.take(seat, $('pick'))           // after row.take / a draw; does nothing past the limit
Q.completeOne(seat, { optional: true })   // "complete one quest" as an action
Q.completeAll(seat)               // complete everything that is met, now
scoring.awardAll('vp', (s) => Q.endPoints(s, { metAtEnd: true, unfinished: 'lose' }))
```

- Requirements: `need.resources(R, { pay })` (pay or only hold what is
  printed), `need.items({ zone, where: (item, goal) => ..., prop: 'need' })`
  (have N matching cards, tiles, dice or pieces), `need.amount((seat, goal) =>
  n, 'need')`, `need.progress()` (marks on the goal reach its `steps`; add them
  with `Q.advance(goal)`), `need.byKind('kind', { 1: ..., 2: ... })`,
  `need.all(...)`, `need.test((seat, goal) => ...)` for the game's own test
  (that one is game logic), `need.none()`.
- Rewards: `reward.points(counter, prop | n)` (transfer from 'nowhere'),
  `reward.resources(R)`, `reward.run((seat, goal) => ...)`, `reward.all(...)`.
- Completing pays first, moves the goal to the done zone (public unless
  `doneSecret`), then rewards, and emits `goalDone`. The goal is bound once, so
  `Q.complete(seat, top(zone('quests', seat)))` is safe.
- `Q.deal(seat, deck, 3, { keep: 2 })`: "draw three, keep at least two"; the
  drawn goals wait in an offer zone only that seat sees; the rest go to the
  bottom of the deck.
- Shared goals: `objectives.shared({ zone, needs, claim: 'first' | 'each' |
  'ranked', prizes: [5, 3], counter: 'vp', totalLimit: 3 })`; `G.claimOne`,
  `G.claimAll`, `G.claimAllSeats()`, `G.endPoints(seat)`. A claim is a mark on
  the goal per seat position (the order it was claimed), so the goal stays
  where it is. Majority awards scored at the end:
  `G.atEnd(seat, { most: (seat, goal) => amount, prizes: [5, 2], ties: 'split' })`.

## Worker placement: the `workers` helper

Players put workers on action spaces to take the space's action. Rulebooks say
agents, meeples, family members, followers, worker dice, ambassadors; action
spaces, buildings, locations, stations; "occupied", "blocked until the end of
the round", "any number may go here", "send the worker there back". Any
component can be a worker (pieces, dice, discs, cards played to a location)
and any component can be a space (board spaces as components, cards in a row,
bought buildings, tiles).

```ts
import { workers } from '@ludidux/kit';
const W = workers.define({
  spaceTypes: ['space', 'building'],     // types that act as spaces; each gets an occupants zone
  spaces: zone('spaces'),                // where the spaces lie (a market row works)
  capacity: 1,                           // default; a space's own capacity prop wins, 0 = any number
  fits: (w, sp) => ge(faceOf(w), prop(sp, 'need')),   // dice: the face must reach the space
  chooseWorker: true,                    // the seat picks which die or special worker
  pay: (seat, sp) => transfer(prop(sp, 'fee'), 'coins', seat, 'supply'),
  onPlace: (seat, sp, w, n) => ...,      // the action; default runEffect(sp)
  bump: { to: 'home' },                  // optional: a full space takes the newcomer
});
zones: [W.spaceZone(), ...W.zones()], vars: [...W.vars()]
W.hire(seat, zone('box'), { n: 2, where })    // fill the pools at setup, or gain a worker
W.rounds({ canPass: true })                    // take turns until nobody can place or all passed
W.resolve((seat, sp, w) => ..., { order: (sp) => prop(sp, 'order') })  // later resolution
W.recall()                                     // everyone takes their workers back
```

- Space rules are props: `capacity`, `perPlayer` (most of one seat's workers
  there), `onePlayer: 1` (once a seat is there nobody else joins). `allowed`
  adds the game's own test (closed this round, a requirement).
- A placed worker carries a mark `by` (the seat's number), so recall knows
  whose it is even for dice from a shared pool; `recall({ to: zone('pool') })`
  sends dice back to be rolled again. Workers with prop `temporary` go to
  `temporaryTo`. `W.block(space, piece)` puts a neutral blocker; it stays at
  recall unless `neutralTo` is given.
- Occupants are listed oldest first; bumping sends the oldest other worker
  away, never the placer's own.
- `several: true` asks how many to place at once (room and limits permitting);
  `onPlace` then runs once with that number.

## Auctions and bidding: the `auction` helper

Players bid for something: a card, tile, building, share, the first-player
marker, or nothing but turn order. Rulebooks say auction, bid, raise or pass,
outbid, "once you pass you are out", "hidden in your fist", "the price drops
until someone takes it". Do not write bidding rounds in script blocks
(`import { auction } from '@ludidux/kit'`):

```ts
const A = auction.define({ kind: 'open', money: 'coins', min: 1, to: 'seller' });
vars: [...A.vars()], zones: [...A.zones()]
eachSeat(clockwise(), (s) => A.run({ starter: s, seller: s, lot: top(zone('offer')), lotTo: (w) => zone('tableau', w) }))
```

| Kind | What happens |
| --- | --- |
| `open` | In turn each seat raises the high bid (by at least `step`; `raise: 'step'` for a fixed raise) or passes, until it comes back to the high bidder. Once out, out, unless `mayReenter`. |
| `onceRound` | Each seat bids once in turn, beating the last bid, or passes. Auctioneer last: `order: clockwise(nextSeat(auctioneer))`. |
| `sealed` | Everyone bids at once in secret; all are revealed together. 0 is no bid. `ties: 'order'` (earliest from the starter), `'none'`, or a key. `bidWith: { from, value, to }` bids cards (tiles, dice) from hand face down, added up. |
| `descending` | The price starts at `start` and drops by `step` each time round; the first seat to take it pays that price. Below `min`, unsold. |

- **Who pays what to whom.** `price: 'second'` (sealed: the second highest bid),
  `allPay: true` (every bidder pays its own bid), `to: 'supply' | 'nowhere' |
  'seller' | 'others' | (payer) => seat` (a seller buying its own lot pays the
  bank; 'others' splits evenly, the remainder to the bank). Every payment is a
  `transfer` (or your own `pay: (seat, n, to) => R.pay(...)`).
- Nobody can bid more than `most(seat)` (default: its `money`). `eligible`
  leaves seats out (already won a lot this round). `unsold` runs when nobody
  bids; `onWin(seat, price)` replaces the default "lot to `lotTo`"; `A.lot` is
  the pinned lot.
- **Results for turn order.** `A.winner()`, `A.won(s)`, `A.price()`,
  `A.bidOf(s)`, `A.passOrder(s)` (1 = first to pass; `onPass(seat, n)` runs as
  each passes), and the orders `A.byBid()` and `A.byPassing()` for
  `eachSeat(A.byBid(), ...)`.

## Action selection and rondels: the `selection` helper

Each player picks an action, role or character, in turn or all at once in
secret, and then the picks are carried out. Rulebooks say choose a role, pick a
character, select an action, plan face down, "in order of the number on your
card", "the others may follow", "roles nobody took get a coin". Any component
can stand for an action: role cards, tiles, tokens, each seat's own hand of
action cards (`import { selection } from '@ludidux/kit'`):

```ts
const P = selection.define({
  from: zone('roles'),                    // shared; or (seat) => zone('hand', seat) for each seat's own
  run: (seat, c) => ...,                  // what the pick does (default runEffect(c), seat in $('pickSeat'))
  follow: (seat, c, picker) => ...,       // then every other seat, in turn from the picker
  order: (c) => prop(c, 'init'),          // carry out lowest first (default: the order picked)
  bonus: { counter: 'coins' },            // roles nobody picked gain one; the next picker takes them
});
zones: [...P.zones()], vars: [...P.vars()]
P.round({ now: true })                    // in turn: pick and carry out at once
P.round()                                 // in turn: all pick, then carry out in order
P.round({ secret: true })                 // all at once face down, revealed together, then in order
```

- Secret picks need each seat's own zone (`from: (seat) => ...`); picks sit in
  each seat's `picked` zone, hidden until everyone has chosen.
- `clash: { same: (c) => prop(c, 'act'), rule: 'none' | 'first' }`: two seats
  that chose the same action both lose it, or only the first in order acts.
- `noRepeat: true`: not the same pick as last round. `after: (seat) =>
  zone('used', seat)`: picks stay out (locked) instead of going back.
- Lower level: `P.pickInTurn({ order, laps, now })`, `P.pickSecret({ n })`,
  `P.resolve()`, `P.cleanup()`, `P.picks(seat)`, `P.pickedBy(c)`.
- **Rondel**: `const Rd = selection.rondel({ spaces: zone('wheel'), free: 3,
  canPay: (s, extra) => ..., pay: (s, extra) => transfer(extra, 'coins', s,
  'supply'), run: (s, space) => ... })`; `Rd.turn(seat)` moves clockwise (the
  first move starts anywhere) and carries out the space landed on.
## Abilities on things in play: the `abilities` helper

Cards and other components that say *when*, *whenever*, *each time*, *after*,
*at the start of your turn*, *while in play*, *once per turn* or *you may, in
another player's turn* are triggered abilities. Never hand-write the loop that
finds them. One `abilities.define` lists them all:

```ts
const A = abilities.define({ zones, inPlay: ['tableau'], abilities: [
  { id: 'plot-gold', on: 'gain', cards: (c) => eq(prop(c, 'goldPlot'), 1),
    when: (it) => and(eq(it.event('seat'), it.owner), eq(it.event('what'), 'gold')),
    do: (it) => transfer(1, 'gold', 'supply', it.owner) },
  { id: 'block', on: 'attack', in: ['hand'], whose: 'others', may: true,
    cards: (c) => eq(prop(c, 'blocks'), 1), do: (it) => ... },
] });
// pack: triggers: A.triggers, hooks: { ...A.hooks }, vars: [...A.vars]
// flow: A.turnStart(seat) at each turn start; A.fire('gain', { seat, what: lit('gold') }) where the rule says it happens.
```

- It works on any component: which ones carry an ability is a test on props or
  type; where it works is a list of zones (a tableau, a player board, a hand for
  reactions, a shared row).
- Several at once: the player whose turn it is resolves first, then clockwise;
  a player with two or more chooses the order. Each one is checked again just
  before it resolves.
- An ability that fires another event finishes that event's abilities first
  (a chain). Which abilities fire is fixed when the event happens.
- `once: 'turn' | 'round' | 'game'` limits each component; `turnStart` and
  `roundStart` clear the counters.
- `on: 'action'` makes a power the owner chooses to use: `A.useOne(seat)`,
  `A.useAny(seat)`. Static bonuses with no event: `A.total(seat, 'handSize')`,
  `A.counting(seat, where)`.
- Inside an ability, read the event with `it.event('name')` (the Core's
  `field(record, name)`).

## Split cards and cards attached to cards: `uses` and `attach`

Two different things look alike on the table:

- **The same card means different things by where it lies** (a hand card that can
  be a material, a worker, a building or points). That is only zones: one per
  meaning, and each rule reads the prop it needs. No helper.
- **A card is split into uses and playing it picks one.** Write it with
  `uses.card({ slot, type, count, uses: [{ side: 1, cost: 2 }, { side: 2, cost: 0 }] })`.
  In hand every use is readable (`use1_cost`, `use2_cost`); `uses.show(c, 2)` after
  the move leaves only the chosen use's props, so the other half can never be
  scored by mistake. Moved back to a hand or deck, every use is open again.

`attach` puts cards on the sides of a host card, one per side unless `room` or
`share` says otherwise:

```ts
const A = attach.define({ hosts: ['area'], types: ['host', 'guest'],
  share: (read, there) => and(eq(read('guest'), 2), not(any(there, (x) => ne(prop(x, 'guest'), 2)))) });
zones: [...A.zones()]
uses.choose(me, { from: cards(hand), allowed: (read, c, no) => not(isEmpty(A.open(me, read('side'), c, no))) },
  (c, use) => A.attach(me, c, { use, side: (read) => read('side') }))
```

- Score with `A.all(seat)`, `A.on(host)`, `A.at(host, 'top')`, `A.host(c)`,
  `A.sharing(c)`, `A.across(c, 'left', 'right')`, `A.full(host)`.
- An attached card belongs to whoever has its host (`ownersOf` follows the host).
  For its abilities to work, list the sides too:
  `abilities.define({ inPlay: ['area', ...A.sideNames] })`.
- A card laid face down as a host needs a zone its owner can see (visibility
  `owner`): a player cannot be offered a place on a card nobody may look at.

See `packs/four-sides`, our own small game (rules in `docs/games/four-sides.md`).

## One card, many jobs: `leadFollow`, `projects` and `limits`

In some games a component is an action in hand, a material in one place, a helper in
another and a building in a third. The places are only zones (see above). Three
helpers cover the rules that usually come with them; each also works alone, and
on any component.

```ts
const P = projects.define({ types: ['card'], need: (p) => prop(p, 'worth') });       // parts: same 'kind' by default
const L = limits.define({ items: crew, most: (s) => add(2, count(P.done(s))),        // the limit moves
  takes: (c) => cond<Num>(eq(prop(c, 'kind'), 4), 0, 1) });                          // and has exceptions
const F = leadFollow.define({ from: hand, actions: 4, standsFor: (c) => list(prop(c, 'kind')),
  run: { 1: gather, 2: build, 3: (s) => P.addOne(s, store(s)), 4: hire },
  extra: (s, a) => count(filter(crew(s), (c) => eq(prop(c, 'kind'), a))),            // goes even without following
  pass: drawCards, after: () => zone('pool') });
zones: [...P.zones(), ...F.zones()], vars: [...F.vars()]
F.turn(leader)
```

- **`leadFollow`**: `turn` is lead, follow, act, clear away. Use the parts
  (`lead`, `followAll`, `actAll`, `clear`) when something happens in between.
- **`projects`**: finished ones lie in their own zone, so a power that starts when
  the building is finished is `abilities.define({ inPlay: [P.names.done] })`.
  `base` takes a foundation from a supply that can run out.
- **`limits`**: `most` is worked out each time it is asked. Prompt with
  `L.fitting(seat, list)`; call `L.trim` only if the rules make a player give
  something up when the limit drops.

See `packs/four-trades`, our own small game (rules in `docs/games/four-trades.md`).

## Wild, "either A or B", "counts as", worth X: `standsFor`

These are one thing. A component carries the **set of kinds it can stand for**,
and whoever uses it picks one at that moment. An ordinary one has a set of one, a
wild has every kind, and "while you have this, your blue ones count as green"
adds green to the set of the blue ones. It works on any component.

```ts
const W = standsFor.define({ kinds: 4, own: (c) => prop(c, 'kind'), any: (c) => eq(prop(c, 'wild'), 1),
  also: [{ which: (c) => eq(prop(c, 'kind'), 3), as: 1, when: (s) => any(P.done(s), isHarbour) }] });
hooks: { ...W.hooks }, vars: [...W.vars()]                       // for canPay and pay
when(W.canPay(me, mine, { 1: 2, 3: 1 }), W.pay(me, mine, { 1: 2, 3: 1 }, zone('discard')))
```

| The rules say | Write |
| --- | --- |
| only in a phase, a place, or beside something | the test goes in `which` or `when` |
| a wild that cannot be some kinds | `as: [1, 2]` instead of `any` |
| worth X | `worth: (c) => prop(c, 'units')` |
| its kind stays as named | a marker placed with it, read by `fixed` |
| you may use a neighbour's | join the lists: `flat(list(mine, theirs))` (a fee is a `transfer`) |
| ignore one requirement | `ignore: 1`: it lowers the need, it is not a wild |
| take a placed wild back for the real thing | two moves: the real one in, the wild out |

- Amounts held as numbers: `resources.define({ standsFor: { hybrid: { as: ['wood', 'brick'] } } })`.
  Any N of one kind for one of another is `R.trade`.
- **Final scoring is different**, because nobody is asked. `scoring.groups` needs
  to be told whether a component that fits several groups counts `'once'` (the
  best way of sharing them out is worked out) or `'many'` times. If the rules do
  not say, raise it as an ambiguity.
- A component that becomes a **copy** of another, power and all, is not covered yet.

## Turn order and the first player: the `turnOrder` helper

Rulebooks say first player, start player, lead player, dealer; "pass the start
player token to the left", "the last player becomes first player", "turn order
follows the track", "the player in last place goes first", "bid for turn
order", "snake order", "reverse", "skip the next player", "take another turn",
"once you pass you are out of the round", "the first to pass starts next
round". One helper keeps the order (a list of seats), the first player, the
direction of play, and per seat the turns to skip, extra turns owed and when it
passed. All of it is public.

```ts
import { turnOrder } from '@ludidux/kit';
const T = turnOrder.define({ marker: true });   // marker: any component, kept in a per-seat zone firstPlayer
zones: [...T.zones()], vars: [...T.vars()]
T.start(seat | 'random', { markerFrom: zone('box') })   // default: the first seat
T.round((s) => body)            // every seat takes a turn in this round's order (T.turn inside)
eachSeat(T.order(), ...)        // or give T.order() to ending.rounds / workers.rounds
T.passMarker('next' | 'back' | 'last'); T.setFirst(seat)
T.setBy((s) => counter('track', s), { desc: true, ties: 'previous' })   // track, score, previous result
T.bid({ max: (s) => counter('coins', s), sealed: true, pay: (s, n) => transfer(n, 'coins', s, 'supply') })
T.setTo(list); T.reverseOrder()                 // an order picked elsewhere; snake order
T.untilAllPass((s) => ... T.pass(s) ...)        // turns go round until everyone has passed
T.setBy((s) => T.passedAt(s))                   // first to pass goes first next round
T.play((s) => body, { until })                  // continuous play: T.reverse(), T.skip(T.next(s)), T.extraTurn(s), T.nextIs(seat)
```

- Changes to the order made during a round count from the next round
  (`eachSeat` reads the order when the round starts). In continuous play
  (`T.play`) the next seat is worked out after every turn, so reversing and
  skipping take effect at once.
- `T.turn(seat, body)` is one turn with skips and extra turns; `T.round`,
  `T.untilAllPass` and `T.play` use it. An extra turn is lost if the seat
  passed or went out meanwhile. Seats that are out are never next.
- Ties in `setBy` keep the order they had (`'previous'`), swap round
  (`'reverse'`) or go round the table from the first player (`'table'`). The
  first of the new order takes the marker.
- Passing uses the seat status `passed`; `untilAllPass` brings every seat back
  in at its start and end, and `passedAt` is kept until the next one.
- `T.position(seat)` (from 1) is a key for "later in turn order wins the tie".
- Other helpers work the order out, this one keeps it: `T.setTo(fame.order())`
  from a track, `T.setBy((s) => A.bidOf(s), { desc: true })` or
  `T.setBy((s) => A.passOrder(s))` after an auction. `T.bid` is a plain
  one-bid-each for turn order; for raise-or-pass bidding use `auction`.

## Pitfalls (each one has bitten a past attempt)

1. A prompt that can be empty needs `ifNone: 'skip'`, or the game stops. The
   referee reports it as a progress failure.
2. With two seats, an elimination usually ends the round at once. Tests must
   look at the outcome (tokens, the log), not at a status that the next round
   has already reset.
3. Prompt options are fixed when the prompt is asked. In `allSeats`, a seat's
   options do not change when another seat answers first.
4. "Each other player" means `filter(seats('active'), s => ne(s, me))`, not all seats.
5. Ties: every `endGame` and every round winner must say what happens on a tie.
   `best(...)` returns all tied seats; decide whether they all win.
6. Never compute adjacency, order or "next seat" by hand: use `nextSeat`,
   `clockwise`, `byKey` and the zone shapes.
7. Use `gather` to reset components between rounds: components never appear or
   vanish, they only move (the referee checks conservation every step).
8. Hidden information belongs to zones. Do not hide things by leaving them out
   of the flow. `owner` for hands, `hidden` for decks, `countOnly` for piles
   others may count, `peek` when a rule lets someone look.
9. Never keep a component id in a var or counter. Vars are public, and an id that
   later moves into a hidden zone tells every phone which card it is (the referee's
   sealed-copy check fails). Store the slot or a number instead: a script value
   such as `(api, id) => api.state.components[id].slot`, then find the card again
   by slot when it is needed.
10. A choice list computed from a hidden zone must never be empty. A phone runs the
   game on a copy where other players' hidden cards are stand-ins, so a list that
   is empty only with the stand-ins stalls or diverges there (the referee's
   phone-copy check). Give a fallback, such as the whole hand; `ifNone: 'skip'` is
   not the fix, because it changes the flow on the phone only.
   `orElse(matching, hand)` writes that fallback: check that something matches
   first, then prompt with it.
   The referee makes this check every 25th secrecy check, so raising `--secrecy-every`
   to save time all but switches it off: pass `--sealed-every 1` with it.
11. Work out a prompt's choices inside the prompt (`chooseOption(scriptValue(...))`
   or the choice spec), not in an earlier block that stores them in a binding or
   var. Scenario tests rig hands after a prompt has opened and then re-ask it;
   only choices computed by the prompt itself are worked out again.
12. In scenario tests, each card exists once (or as many times as its count). When
   `arrange` deals hands, give every hand, pile and the stock different cards;
   asking for the same card twice fails the test before the rules even run.
13. `repeat(0, body)` does not mean "no times": the Kit turns it into a loop with
   no limit. Leave the block out when a count can be zero (see the column deal in
   `packs/seven-columns`).
14. A name bound by a prompt, let or roll lives in the seq it sits in: later
   blocks of that seq, and blocks inside them, can use it; nothing after that seq
   can. `when(c, seq(prompt(..., 'x'), ...))` followed by a use of `$x` outside the
   `when` fails at run time. Put the use inside the seq, or the prompt directly in
   the outer seq (an `if` passes a bare branch's binding up). The lint reports it
   as `binding-out-of-scope`.
15. A new pack folder is a new npm workspace: run `npm install` and commit
   `package-lock.json` with it, or `npm ci` (the deploy build) fails.

15. An expression such as `top(zone('hand', s))` or `hands.findHeld(...)` is worked
   out again every time a block reads it. After the card moves, it names another
   card (or none). Bind it once with `let_` and use `$<Comp>(name)` in the blocks
   after (`gaining.upgrade` does this for you).

16. Every quantity (points, victory points, resources, money, cubes, tokens) comes from
   somewhere and goes somewhere. Change it with `transfer(amount, counter, from, to)`,
   each end a seat, `'supply'` or `'nowhere'`: paying is seat to supply, gaining is supply
   to seat, giving and stealing are seat to seat, scoring is nowhere to seat. A pool of
   fixed size is a global counter named as the counter's `supply`. Only counters
   declared `kind: 'bookkeeping'` (round number, marker positions, flags) use
   `setCounter` or `adjust`; the lint refuses them on any other counter. Tokens piled on a card or space are an end too: `{ on: comp, mark }`.

## Checking your work

```
npm run typecheck                      # wrong block types fail here
npm test                               # scenario tests per rule
npm run referee -- --pack <name> --games 1000
```

Write scenario tests (`packs/*/tests/rules.test.ts`) from the rulebook's examples
before encoding the rule: `Scenario.given(pack, { seats }).arrange({...})`, then
`.play(seat, slotOrChoice)`, then assert on `slots`, `counter`, `status`, and
`visibleSlots(viewer, zone)` for secrecy.
