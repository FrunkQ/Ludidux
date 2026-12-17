# Strategy learning: first experiments (17 Dec 2026)

Question (Alex): can a cheap model work out a strategy by playing, and explain it in plain English?
Code: `packages/workbench/src/strategy` (CLI `cli.ts`; `--tested` for claim testing). Packs: `ldx.nine-cells`
(3x3 lines), `ldx.nine-cells-misere` (three in a line loses), `ldx.hundred-four` at four seats, one hand.
Total model spend for everything below: about $1.76.

## 1. Model plays, reads its records, rewrites notes

| Game | Model | Result | Cost |
| --- | --- | --- | --- |
| 3x3 lines | Haiku 5.5 | Perfect from round 0 (recall, not learning). Correct, clear explanation. | $0.09 |
| Line loses | Haiku 5.5 | No learning. Missed "first player: centre, then mirror". Wrongly judged the centre no better, against its own records. | $0.14 |
| Line loses, results by opening shown | Haiku, Sonnet 5.5 | Neither found the mirror. In their own games, centre + mirror lost 0 of 10 and centre without it lost 14 of 17; grouping by first move hid this. | $0.75 |
| Row game | Haiku 5.5 | Followed its notes, no clear learning; lost to a one-line rule of thumb (15.4 vs 10.7 penalty a hand). | $0.40 |

Lesson: fluent notes are not evidence. Models state claims their own data contradicts.

## 2. Tested claims (`--tested`)

The model writes notes plus a policy (ordered preferences over a fixed menu of game facts). The policy is played
out free over hundreds of games; each rule is scored with and without it (and in pairs) on the same deals; the
best policy is rechecked on fresh deals. About two model calls a round.

| Game (fresh deals) | Random | Haiku best | Sonnet best | Bar |
| --- | --- | --- | --- | --- |
| Line loses, overall | 0.29 | 0.66 | 0.67 | 0.69 perfect play |
| Line loses, first player vs perfect | 0.00 | 0.47 | 0.44 | 0.50 perfect play |
| Row game, 4 seats | 0.34 | 0.64 | 0.64 | 0.64 rule of thumb |

- Both models reach near-perfect play on the line-loses game, and Haiku does as well as Sonnet at a tenth of the price.
- Neither combined "centre first" with "mirror the opponent", although both facts were on the menu; centre + mirror added to their policies gives 0.50.
- On the row game nobody beat the rule of thumb; in-run gains came from the deals and vanished on fresh ones.
- Notes improved but still hold false claims (e.g. "not tested" for rules that were tested; a misread of the sixth-card rule).
- Sonnet recognised the row game by name, so some of its advice may be memory.

## 3. Self-play and blind search (17 Dec afternoon, about $0.07)

- Blind search control (`evolve.ts`, no model, free): line-loses 0.54, row game 0.57 on fresh deals.
- League (`--league`): opponents are the model's own earlier kept policies plus the fixed opponents; a new policy must
  win by 0.01. Plain self-play first kept ties and threw away better policies; mixing in fixed opponents fixed that.
- Haiku did not explore (resubmitted the same policy, never tried some facts). After repeats were refused and the
  prompt listed untried facts and its weakest line, Haiku found centre first + opposite the opponent's last mark in
  the line-loses game: 0.500 going first vs perfect play (the maximum), 0.691 overall on fresh deals (hand-written
  answer 0.683). One run only.
- Row game: still level with the rule of thumb (0.637 vs 0.645 fresh); every round landed within 0.634-0.641, so the
  fact menu is probably the limit (no fact for unseen cards that could slip into a gap).
- Notes still mislabel tested ideas as untested and compare scores against different opponents.

## Next ideas

Compare policies by the moves they make (catch cosmetic repeats); weight the weakest match-up; test a dropped idea
near the top and per seat before discarding it; check every claim in the notes against the test log automatically;
then a richer, less-known game.
