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
- Referee gate: the candidate needs at least max(5, half the spec's rule count) passing scenario tests, so a near-empty test file cannot pass.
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
