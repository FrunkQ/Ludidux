# Creation pipeline: running it

Rulebook in, rule pack out. Stages, gates and measures are described at the top of
`packages/workbench/src/pipeline/pipeline.ts`; the design is in the design doc
("Proposal: creation pipeline and workbench").

```
# Dry run: the gold game's own files play the model. No network, no cost.
npx tsx packages/workbench/src/pipeline/cli.ts --game hundred-four --fake
npx tsx packages/workbench/src/pipeline/cli.ts --game hundred-four --fake --fault   # goes through a repair round

# Calibration run with a real model (needs ANTHROPIC_API_KEY)
npx tsx packages/workbench/src/pipeline/cli.ts --game hundred-four --model claude-haiku-5-5 --rulebook <path to the rulebook pdf>

# Add finished runs and the spend total to the workbench page
npx tsx packages/workbench/src/pipeline/publish.ts
```

- Rulebooks are sent to the model as attachments and are never copied into the repo.
  Everything a run writes goes under `runs/` (git-ignored): replies, spec, candidate pack,
  `run.json`, and the shared spending ledger `runs/ledger.jsonl`.
- Spending cap: `--cap` (default 100 US dollars) over the whole ledger. A call is refused
  before it is sent if its worst case could pass the cap.
- Referee gate: the candidate needs at least a third of the spec's rule count in passing scenario tests (at least 5, at most 20), so a near-empty test file cannot pass. A repair reply whose pack.ts is not a whole pack (a placeholder) is refused and the last real pack kept.
- Card gates, for sheets whose components carry notes (card text). Referee: random playouts record what choosing each card changes; a card chosen at least twice that never changes anything is a stub and fails the pack, named in the repair finding. The judge reading playout traces is advisory only (gate `cards-from-playouts`, never a failure): on a reference pack that matches every card it still flagged 13 to 27 of 68.
- Items (cards, tiles, board spaces with a note on the sheet), from the design of 20 Dec: the usual failure is a model reading one item without enough context. So the spec stage is 3a core rules, then 3b a game systems brief (every variable thing and how it changes, who can be affected, how each kind of component is used, the Kit helpers that fit), then 3c the items in batches of 12, each call with the brief, each item as a structured line (timing, cost, effects with resource, amount and who, choices, conditions, once or ongoing). With `--card-check jev|<claude model id>|fake` (default off, cost in the ledger) a judge compares each line with the item's words through seven fixed questions (resources and amounts, nothing added, players affected, timing, choices, costs and conditions, overall), with hints for the common faults. A "no" goes back to the model once with the failed questions; "don't know", or an overall no against all-yes details, goes on the ambiguity list for the person. The checked lines go into the scenario and encode prompts. Jev takes all seven questions in one call (about $0.00002 an item) and counts a no only when at least 0.8 sure: on 40 correct lines it flagged 1 to 2 (as questions, never as fixes), and it caught 36 of 36 lines with a planted fault (opponent part dropped 12/12, free mix read as fixed 4/4, second option dropped 8/8, cost dropped 12/12). On the first real run the questions sent back 95 of 166 lines, mostly for true general rules the model added (a space must be empty, supply limits); they now ignore general rules and ask only about added gains, losses and payments, which on the same lines sends back 24 and queries 51. The check covers the line, not the code: in that run 7 of the 9 wrong cards nothing flagged had a correct line and wrong code. It cannot judge a trace of one test position as a line: a reference pack's traces were flagged 44 of 49, because one position is not the rule.
- Line-to-code checks (`--line-checks quote,tests,playout`, `--line-model` default a small model, `--line-agree N` default 1), once the pack passes everything else, for one repair round: (a) the line model quotes the code that carries out each item and the judge compares the quote with the item's line; (b) the line model writes one scenario test per item from its line alone, never seeing the code, run against the pack (in calibration a test the gold pack fails too is dropped as a bad test); (c) the playout summary of each item against its line. A failed item test counts double toward `--line-agree`. Measured on four saved packs against the card-checked reference (57 wrong cards, 139 right): any one check flags 54 wrong (3 undetected) but also 107 right; item tests alone flag 22 wrong and 9 right; a failed test or quote and playout together flags 36 wrong and 42 right, which is what `--line-agree 2` sends to repair. Item tests are written with the real test API listed (read from the Scenario source), type-checked, sent back once with their errors and dropped if they still fail. With `--line-test-model claude-sonnet-5-5` they found 39 of 57 wrong cards with 16 false alarms (Haiku: 21, 14; Sonnet costs about $0.60 per 60 items); `--line-repair test` sends only failed item tests to repair and reports the other checks. Every doubt is kept in the run's linecheck.json and the gate's findings.
- Component sheets written as one JSON object per line (a header, then one object per component) are read as one sheet; the prompt asks for one object.
- `--faq <file>`, `--errata <file>`, `--cards <file>`, `--house <file>` (each repeatable): further sources, attached and labelled for the model next to the rulebook. The pack follows the rules the table plays by (Alex, 19 Dec): FAQ and errata, official or fan-compiled (the person knows the provenance), override the rulebook, and house rules override everything. The run records its sources in run.json. Ask for FAQ and errata whenever a game has them.
- `--unaided`: rulebook alone. Calibration still scores the model's component sheet and ambiguity list, but the run keeps its own sheet and readings (no approved sheet, no answer-key rulings).
- Kit modules (deck building, market, tiles, playing cards, rummy) are in the context pack; `--hide-module <name>` leaves one out (gin runs: `--hide-module rummy` keeps the general card deck but hides the rummy helpers) for a run without the mechanism library.
- Calibration: the game's answer key (`packs/<game>/key/answer-key.json`) stands in for
  the person at the checkpoints, after the model's own attempt has been scored. The
  context pack leaves the game under test out. Fidelity against the hand encoding and
  the held-back scenarios are measured at the end and never shown to the model.

## Settling ambiguities by web search

After the rules spec, each ambiguity the model found gets an ordinary general web
search (Anthropic's server-side tool, `--searches`, default 10 per run, $0.01 each plus
result tokens, all in the ledger). The model picks the reading the evidence supports
and records its reason in its own words with the source links (`runs/<id>/settled.json`).
Low-confidence or unsettled questions stay open for a person. Rules (Alex, 16 Dec):

- Whatever an ordinary general search returns may be read, BGG pages included.
- BoardGameGeek's API is never used by this route. Anything from the API (if a key
  arrives) is shown to a person only and never passed to a model.
- Ludidux runs no crawler: the search tool's own crawler honours robots.txt.
- Only links and own-words reasons are kept. No page text or quotes, and nothing from
  BGG goes into training or fine-tuning data.
- Rule packs carry only the encoded rule and the links.

The workbench's Ambiguity board also offers the person route: "Search the web" and
"Search the BGG rules forums" open an ordinary results page in the browser.

## Script notes, the helper check and gap reports

Every script block in a candidate pack needs a note (rule, kind, what it does, the
closest helper on the menu, why it did not fit); the Kit lint refuses one without.
After the referee passes, the checker audits each script block from its code and a
few playouts and writes `runs/<id>/scripts.json`.

`--helper-check jev|<claude model>|fake|fake-yes` adds the double check: for each
component-handling block, the judge sees only the helper menu and that block and
answers yes (which helper), no, or I don't know. A yes sends the pack back for one
round to use the helper (if that round fails, the last passing pack is kept); no and
I don't know go on the gap list. Jev answers through OpenRouter's Choice endpoint
(`OPENROUTER_API_KEY`) and its reported cost goes in the ledger. Off by default.

`npx tsx packages/workbench/src/gaps.ts --packs` prints the gap report (our own packs'
notes plus every run's `scripts.json`), grouped and counted per helper; `--json file`
saves it. `publish.ts` puts it on the workbench's Helper gaps view.

## Local workbench: start, watch and steer runs from the page

`npm run workbench` (on the machine with the API keys and the rulebooks) serves
the workbench page at http://localhost:5199/workbench.html#live, listening on
that machine only. Options: `--rulebooks <folder>` (default
`C:\Development\rulebooks`, else `./rulebooks`, git-ignored), `--port`, `--cap`
(default 125), `--ledger` (shared with the CLI).

- **Start.** Pick the game (one with an answer key), the model (or a free dry
  run), the effort, and the files from the rulebooks folder, each marked as
  rulebook, FAQ, errata, card list or house rules. Nothing is spent until the
  person presses Start after seeing the estimate (past runs of that model from
  the ledger, plus a rough figure from the source sizes) and what is left under
  the cap. Each run has its own limit: a call that could take the run past it is
  refused before it is sent. The page sees source file names only.
- **Watch.** Stages, every model call and its cost arrive as they happen
  (server-sent events); Stop ends the run before its next model call.
- **Steer** ("Pause for me at the checkpoints"): `PersonHooks` in
  `pipeline.ts` ask the person after stage 2 (approved, model's or edited sheet),
  after stage 3 (pick readings, add rulings or house rules in plain words; these
  override everything else) and before each repair round (a note for the
  builder, or stop and keep the last passing pack). Unticked, the run goes on by
  itself exactly as from the CLI.
- **Play.** A finished run's own pack opens in Playouts and Watch a game
  (loaded through Vite from `runs/<id>/candidate/pack.ts`).

The server is `packages/workbench/src/pipeline/server.ts`; the view is
`apps/web/src/workbench-live.ts`. On the public site the view only says how to
start it.

## Keys and models (bring your own key, with or without Ovid)

The public site holds no keys and makes no model calls. Model runs happen on the
person's own computer through the local workbench, with the person's own keys.

Under **Keys and models** on the "Model runs live" view:

- **Your keys.** One per provider (Anthropic, OpenRouter, an OpenAI-style server) or
  one for a single model. A key typed there is sent once to this computer's
  workbench, kept in `~/.ludidux/keys.json` (owner-only), and never sent back or
  logged: the page shows only "set". Environment variables (`ANTHROPIC_API_KEY`,
  `OPENROUTER_API_KEY`, `OPENAI_API_KEY`) still work and come second.
- **Models.** Each Claude model straight from Anthropic is built in. Add others: an
  OpenRouter model id (e.g. `anthropic/claude-sonnet-5.5`; OpenRouter reports what
  each call cost and the ledger records that), LM Studio, Ollama, or any
  OpenAI-style address. Other providers need a price per million tokens (0 for a
  free local model) so the spending cap can count them.
- **Ovid server.** Optional. Give its address and the join code it shows; once its
  person says yes, this computer is a joined device (token in `~/.ludidux/ovid.json`).
  Keys the Ovid server lends are then used through it (`/hosted/<key name>/`), so
  they never come to this computer, and local models on its computer are reached
  through `/local/<port>/`. A key of your own here wins over a lent one. Leave
  undoes it.

The wiring is `packages/links`; the same calls will serve stand-in AI players in
a visitor's browser later (their key in their browser, asked before spending).
Note: Ovid's server lends OpenRouter keys today; a Claude link through Ovid needs
either an OpenRouter model id or an Anthropic key added on the Ovid side.
