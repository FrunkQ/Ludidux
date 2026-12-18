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
