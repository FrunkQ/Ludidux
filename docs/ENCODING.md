# Encoding a game with the Kit

This is the working guide for anyone, person or model, turning a ruleset into a
Ludidux rule pack. It grows with every game encoded. The two reference packs are
`packs/eight-ranks` (hidden hands, targeting, elimination, rounds) and
`packs/hundred-four` (simultaneous choice, ordered resolution, rows, penalties).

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
14. A new pack folder is a new npm workspace: run `npm install` and commit
   `package-lock.json` with it, or `npm ci` (the deploy build) fails.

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
