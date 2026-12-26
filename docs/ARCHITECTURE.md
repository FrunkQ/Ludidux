# Architecture (build phases 1 to 3)

The design lives in the Ludidux design document (Claude Doc). This file maps it
onto the code.

| Package | What it is |
| --- | --- |
| `packages/graph` | Game-agnostic substrate, kept separate so role-playing rules (Lexidux) can reuse it: canonical encoding and hashes (after SSE4 ADR 0003), SHA-256, keyed draws (after SSE4 ADR 0004), dice expressions, and the block tree (walk, number, hash). |
| `packages/core` | The headless engine. State is one JSON tree; the flow is a block graph walked with an explicit, serializable stack, so games save mid-effect. Primitive operations are the single effect point (with a ruling hook that always accepts), and every change is logged with its visibility. Views are built per seat from zone visibility and per-component knowledge. Sessions add take-back and save/resume. |
| `packages/kit` | Typed builders that produce the block graph, plus lints that reject broken packs before they run. Phantom types stop a seat being passed where a number belongs. |
| `packages/referee` | Bots (random, greedy on determinized states), generic invariants (conservation, bounds, progress, termination, secrecy incl. sealed state, determinism, legality, ending), playout reports, a CLI, and the scenario test helper. |
| `packages/intake` | Getting real components in as a private asset pack (names, text, pictures, backs, shapes, dice) on the person's own device: card lists (CSV, JSON, text), pictures from files, folders or zips (zip64, read on demand), matching by number, name or order, text-drawn faces and generated backs, finding every item in a photo or scan with no layout given (loose items on a plain background, or rows and columns of an edge-to-edge sheet), flattening, colour evening, reference colour matching and sharpening, lining up read text with the list (`readmatch`; the page reads text with tesseract.js, in the browser), a pack file for backup, a draft component sheet for the pipeline. The engine part takes plain data and bytes (no camera or page), so Mensadux and Mappadux can reuse it; `@ludidux/intake/store` is the browser store. Page: `apps/web/import.html`. `npm run intake -- zip <file>` looks inside a big archive. |
| `packages/shell` | Transport-neutral table host and seat client. The host is the single writer: it validates answers and sends each device only its own view (with a hash, names, and on request its sealed state). Clients keep their seat by player id across reconnects. |
| `packages/kit/src/menu.ts`, `scripts.ts` | The helper menu builders read first (grouped by rulebook names; every module file is on it, checked by a test), the script-note rules, and the classifier that tells component handling from game logic. `packages/workbench/src/scripts.ts` audits a pack's script blocks, `pipeline/helper-check.ts` is the swappable double check (Jev, Claude, or a free stand-in), `gaps.ts` the gap report. |
| `packages/kit/src/modules` | Mechanism library (the soft landing): `deckbuilding` (deck, hand, discard, play; draw with reshuffle; clean-up), `market` (supply piles, affordable tops), `resources` (kinds of resource held as counters or as components, costs with wilds and any-kind, paying to the supply or another seat, gaining from a supply that runs out, trading at rates, converting, storage limits; every counter amount through `transfer`), `tiles` (edge matching for any component with edges: squares, cards, hexes; turns, legal placements, connected areas), `board` (four small parts: spaces, piece moves, lines and groups, game; see docs/ENCODING.md), `cards/*` (six small card and deck helpers: deck setup, deck order, shuffle types, hands, cards gained mid-game, bags; they read what a component can do, never its type), `maps` (map tiles that carry their own spaces, stitched into one map at doorways; doors; line of sight and range in exact whole-number geometry; figures moving; a first focus-and-path rule for automatic opponents; scenario layouts as setup data), `ending` (game end set off now and happening later: end of turn, end of round, one more turn each, more rounds; fixed round counts; cascading tie-breaks), `scoring` (majorities with tie rules, set collection, scoring tables, per-item bonuses, every seat worked out before any is added), `objectives` (goals any component can carry: quests and contracts held with requirements and rewards, secret objectives dealt and kept, progress marks, shared goals claimed first, by each seat or in order with falling prizes, goal scoring at the end), `workers` (worker placement over any components: pools of workers, action spaces with capacity, per-player and one-player limits, bumping, neutral blockers, several at once, later resolution in space order, recall home or to a shared pool), `auction` (open, once round, sealed and descending auctions over any lot; bids in money or components; who pays what to whom: second price, all pay, to the bank, the seller or the other seats; results as turn orders), `selection` (action and role selection over any components: picks in turn or in secret, carried out in printed order, followers, clashes, bonuses on roles nobody took, no repeats; a rondel), `tracks` (a marker on numbered spaces, per seat or shared: bonuses on reaching, passing, landing on or dropping below a space, first-only prizes, every Nth space, steps past the end, values printed on spaces, turn order by position; a score track is the score counter moved by `transfer`), `turnorder` (the first player marker passed on or taken, the order set by a track, score, bid, passing or a list, snake order, reversing direction, skipping, extra turns, passing out of a round, continuous play) and `maps/actors.ts` (one turn order over seats' figures and actors no seat plays). Packs keep game-specific scoring. |
| `packages/referee/src/players.ts`, `match.ts` | Pluggable players: a player answers a prompt for a seat and may say why (a one-line summary, the options it weighed with scores, or free notes). Built in: random, one step ahead, one step ahead careful, always first. `registerPlayer` adds a kind (a model-backed or search player; `sync: false` players may answer later, `paid` ones are not offered on the page yet). `playMatch` plays one game keeping every move and its reasons; `simulate` takes `players`, `rotate` (turn players a seat each game) and `keep` (record the first games whole) and reports wins per player. |
| `packages/links` | Model wiring, the same shape as Ovid's: a link = one model at one provider (Anthropic, OpenRouter, OpenAI-style, LM Studio, Ollama); keys per provider (`provider:<id>`) or per link (`conn:<id>`) kept on the machine that calls (browser storage, `~/.ludidux/keys.json`, or the environment), never logged or shown. `route()` is the one switch: with no Ovid server a call goes straight to the provider with the local key; with an Ovid server joined (`joinOvid`, device token only) the same call goes through it (`/hosted/<key name>/` for a key the server lends, `/local/<port>/` for a program on its computer). `chat()` speaks both request shapes. The pipeline's `link-model.ts` turns a link into its model client. |
| `apps/web/workbench.html` | The designer's workbench. Live in the browser on any pack, free: playouts with chosen players per seat (wins by seat and by player, failures, rules that never ran, findings), watch a game move by move with "Why?" on each move (from playouts, a failed game, or a new game), game health and the component explorer from those playouts, the ambiguity board from every answer key. Saved model runs, model comparison and helper gaps read `public/workbench/data.json`. Jobs run in `src/workbench.worker.ts`. |
| `packs/*` | Rule packs, hand-encoded. Raw rules only. `cooperative: true` marks a game the players win or lose together. |
| `apps/web` | Vite pages deployed to Cloudflare: `index.html` front page and game shelf (`src/home.ts`, shelf names and lines in `src/shelf.ts`: add an entry for every new pack), `engine.html` bare engine demo, `table.html` (table host, room code and QR), `play.html` (seat device), `mockup.html` (table and every phone on one page, with a timeline). Transport is Nuntidux (`nuntidux/transport`): PeerJS for other devices, BroadcastChannel for other windows (`play.html?local`). Generic renderers in `src/ui/render.ts`; input plug-ins (keyboard, gamepad, switch scanning) move only between legal choices. |

## Positions

Components on grid-like zones carry a position (`state.pos`, a list of
integers such as [x, y]; a rotation is the component's turn); `place` puts a component somewhere with a
position, any other move clears it, and views show it as `at`. Determinization
keeps positions with places, and only swaps hidden components of the same type.

## One component kind (cards and tiles alike)

A component is a slot, a type, props and a zone, whatever it is. What differs
between a card, a tile, a hex or a token is data on its definition: `shape`,
`edges` (moved off the tile pack's own code) and `back` (a second side) or
`faces` (more than two, as on a die; `rollFace` shows a random one from the
keyed draws). In play
each component also has a side (`flip`), a turn (`turn`, also a placed tile's
rotation) and marks (tokens as counts, `mark`), and a zone declared with
`on: [types]` gives every component of those types a zone of its own
(`name@<component>`) for cards tucked under it or pieces riding on it. Moving to
another zone straightens a component and clears its marks unless that zone
`keep`s them; its own zones go with it. How a component lies (turn, marks) is public even when its face is hidden;
its side is part of its face. A zone belonging to a component the viewer cannot
see is named by place in views and sealed copies (`under@x3`), and as `under@?`
in the log, so no hidden id leaks; determinization keeps such zones, turns and
marks with the place.

Zones can also be shared by a set of seats (`shared: 'neighbours' | 'pairs'`,
id `name@s1+s2`, owners listed on the zone): each owner sees what an owner may.
Code checks capability (has faces, has edges, has owners), never a component's
type.

## Deck positions and partial shuffles

`move` can put a component at a depth counted from the top (`index`, 0 = on
top) or at a random depth between two bounds (`between`, one keyed draw per
component, stream `depth.<zone>`). `shuffle` can shuffle a part of a zone
(`top` items starting `skip` down from the top). Visibility `others` shows a
zone to every seat but its owner. Expressions `distinct` and `typeOf` help the
hand helpers. Under the `content` draw mode a random depth depends only on how
many positions there are, and a partial shuffle only on the slots shuffled.

## Sealed state (phones run the Core)

`seal(rt, state, seat)` gives the state as that seat may hold it: no seed, log
or coverage counters, other seats' owner-only vars and prompt options removed,
and every component the seat cannot see renamed to an opaque `xN` with no slot
or props (real ids follow catalogue order, so they would leak). `unseal`
fills the opaque components from the catalogue at random, giving a runnable
determinization on the phone (used by the phone's Hint button). The referee
checks that a seat's sealed state does not change when only hidden information
changes, and that unsealing gives back exactly the seat's view.

Known limit: a flow that branches on a hidden value and then waits on another
seat inside that branch shows the branch in its stack position, and a `let`
holding a hidden prop would carry the value. Encode hidden-dependent effects
so they resolve in one step (both current packs do).

## Legacy: changes kept between games

Legacy is a helper over every other helper, not a mode (Alex, 18 Dec 2026): a
legacy game is an ordinary pack whose rules record entries with the `legacy`
block (`packages/core/src/legacy.ts`; Kit words in `@ludidux/kit` `legacy`).

- **Live.** An entry takes effect at once (a card moves to `destroyed`, a prop
  gets a sticker) and is logged as op `legacy` with the visibility of what it
  touched, so a card torn up from a hidden hand is seen only by its holder.
- **Kept.** At the end of a game its entries are read back from the log into the
  campaign file (`packages/core/src/campaign.ts`), a place of its own outside
  any one game's save. Components are named there by slot (`card-7`, or
  `card-7#2` for copies), so the log survives a pack update; a campaign kept
  with another pack version is refused unless `allowOtherVersion`.
- **Overlay.** `newGame(rt, seed, seats, { start })` (and `Session`'s `start`)
  replays the entries over the pack before the flow runs: components start
  where the log put them, with saved `edits` laid over their printed props
  (whatever face shows), and campaign counters and vars start at their values.
  Every other helper reads the changed components without knowing legacy
  exists. Nothing is ever deleted, so ids stay stable and conservation holds.
- **Undo.** Removing an entry (`removeEntry`) is how a mistake is undone; the
  next game replays the rest. `describeEntry` reads an entry in plain words.
- **Referee.** Packs that record entries are played in chained campaigns (3
  games each by default, `--campaign n`): each game starts from what the earlier
  ones recorded, replays deterministically with its start, and the campaign
  file must read back exactly what the game recorded (invariant `campaign`).
- **Table.** The table app keeps one campaign per legacy pack in the browser,
  lists its changes with a "Take out" button each, shows this game's lasting
  changes, and lays the campaign over every new game.
- Saved edits on a hidden card are part of its face: a phone's sealed copy
  does not carry them (as with the side a hidden card shows).

## Designer's Delight Box (standard parts and colours)

Parts any game can use without art of its own (Alex, 26 Dec 2026): number and symbol
cards, six plain pieces and more meeple outlines, in ten colours (the rainbow, black,
white, brown), each colour with its own icon. A component's `look` names a part as
neutral data (`packages/core/src/look.ts`); `packages/library/src/box` draws it; the
Kit's `standard` helpers write the rows. Drawing order: the person's own pictures,
the library's art, the look, then the plain box. Everything is on `/box.html`.

**Players' colours.** Players pick from the ten. `seatColours` gives each seat a
different one: a player whose colour is taken, or who picked none, gets the game's
usual colour if free, else the next free. Every device works it out the same way from
the table's list. A bundled game names its sides and their usual colours (`sides`:
chess has White and Black); its pieces are then drawn in the players' colours and the
rules text and examples at the table follow: "Orange (as White) goes first"
(`inPlayersColours`). The Learn pages keep the usual names.

**A person's own shapes.** On `/box.html` a person draws a shape, changes one of ours
or gives a picture; `packages/intake/src/silhouette.ts` (plain bytes in, one closed
outline out) traces it. It can stand in for any upright piece on that device
(`setOwnShape`, kept in browser storage by `apps/web/src/ui/own-pieces.ts`) or be saved
as an SVG. It is never sent anywhere, so other devices draw the standard piece.

## Interactive manual (rules helper)

`packages/core/src/manual.ts` reads a pack's rule graph with fixed code, no
model: for every rule its rulebook reference, the zones it reads, changes or
lets players choose from, the counters, vars and component props it uses, the
choices it asks for, its script blocks (with their script notes), and a few
plain-words lines written from its blocks ("Shuffles the deck", "Asks a player
to choose one of row 1, row 2, ..."). It also indexes zones (what they are,
who sees them, what starts there), component types and each component's own
effect. `whatNow` answers "what can I do now?" from the viewer's own prompts
(each prompt carries its rule), so a phone never learns more than its view.

`apps/web/src/ui/manual.ts` is the panel on the table, phone and mockup pages:
a Rules button, "What can I do now?" first, search, and every rule in
rulebook order. "Click for rules" outlines every zone by kind with its name and
makes clicks (or Enter) on a zone, component or counter explain it instead of
playing it. Rendered zones carry `data-zone`, `data-zone-name` and
`data-zone-shape`; counters carry `data-counter`.

## Notepads (every seat, person or AI)

Every seat has a private notepad for plans and reads of the other players
(Alex, 23 Dec 2026): one tool, used by people and AI players alike.
`packages/shell/src/notes.ts` holds the rules and `TableHost.notesFor(seat)` is
the one place that decides who may read what. Notes travel in their own `notes`
message, never in a view, sealed state or save file, and a device is not told
about a notepad it may not read.

- **A person's notes** are theirs alone unless they tick "Let the others read
  them". They are kept by player id, so they follow the person to a new phone
  and a new player in the same seat starts empty.
- **An AI player's notes** are open to everyone in a learning game. If the
  player reads its notepad (`readsNotes`), anyone seated, or at the table
  screen, may type over it; it reads the result on its next turn. An edit sent
  while the AI rewrites its notes keeps the person's added lines (`mergeNote`).
- **A competition game** closes every notepad, shared ones too, and cannot be
  turned back into a learning game until it ends.

The table saves notes, the kind of game and its AI players beside the game in
progress, and drops them when a new game starts.

**AI players at the table.** `TableHost.seatPlayer` takes a `SeatPlayer`; the
table page fills a free seat with one. Built-in players run in
`apps/web/src/table-ai.worker.ts` and leave a record of their reasons as their
notes. Model players appear only when the page is served by the local workbench
(`npm run workbench`, then `/table.html`), which holds the keys and answers one
move at a time (`/api/move`, `packages/referee/src/decide.ts`).

## Decisions applied (Alex agreed to all nine on 15 Dec 2026)

1. Rules encoded with a TypeScript Kit: manifest, effect vocabulary as data, script blocks as the escape hatch.
2. Own Core, borrowing ideas from boardgame.io, Boardzilla and BGA.
3. The table is the single writer; phones run the Core on their sealed state (see below).
4. The builder agent starts as a harness, not a fine-tune (later phases; its workbench UI needs design first).
5. Generic renderers plus theming (phase 2).
6. Real-time games: the `race` block exists in the Core now.
7. Rulebook ambiguities: the person answers at the spec checkpoint (pipeline, later).
8. Vanilla TypeScript and Vite for the web side.
9. The block graph is the source of truth. Kit builders produce it; a graph-to-Kit printer comes with the block editor (phase 4).

## Not yet built (by design, per the build plan)

Phase 2 gate (a real game on the TapTop with phones), mechanism library modules (phase 3), the
creation pipeline and its workbench (phase 4, after its UI design), the graph
printer and block editor (phase 4), search AI opponent (after phase 3).
