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
- Spending cap: `--cap` (default 25 US dollars) over the whole ledger. A call is refused
  before it is sent if its worst case could pass the cap.
- Calibration: the game's answer key (`packs/<game>/key/answer-key.json`) stands in for
  the person at the checkpoints, after the model's own attempt has been scored. The
  context pack leaves the game under test out. Fidelity against the hand encoding and
  the held-back scenarios are measured at the end and never shown to the model.
