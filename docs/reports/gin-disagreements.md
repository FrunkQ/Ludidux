# Gin Rummy: why saved packs disagree with OpenSpiel

18 Dec 2026. Diagnosis only, no model calls. Seven saved packs from the 18 Dec runs,
each replayed against the four OpenSpiel fixtures in `tools/openspiel/fixtures`
(200 games each) with `tools/openspiel/compare-gin.ts --diffs 200`, which now
records every disagreeing game with its decision number, the four moves before it
and the cards left in stock.

A correction to the brief: the low scores (0.355 to 0.395) are on the **gin**
fixture (greedy play that knocks only with no deadwood), not the knocky one. The
0.94 to 0.99 scores are on **greedy**. Every pack scores 1.0 on random and knocky,
apart from one knocky game for opus-cards-unaided-search. The pipeline log prints the
fixtures in the order random / knocky / greedy / gin.

## Per pack

Game agreement on random / knocky / greedy / gin, then the failing games by the cause
of their first difference (greedy + gin + knocky). Causes are lettered as below.

| Pack (run folder) | random | knocky | greedy | gin | A | B | C | D | E |
|---|---|---|---|---|---|---|---|---|---|
| sonnet-none-3 (224040) | 1 | 1 | 0.975 | 0.395 | 2 + 118 | | | 3 + 3 | |
| sonnet-none-4 (224051) | 1 | 1 | 0.99 | 0.355 | 0 + 3 | | 2 + 126 | | |
| opus-cards-unaided #1 (221627) | 1 | 1 | 0.94 | 0.385 | 2 + 118 | 10 + 5 | | | |
| opus-none-3 (224035) | 1 | 1 | 0.95 | 0.975 | | 10 + 5 | | | |
| opus-none-4 (224046) | 1 | 1 | 0.95 | 0.975 | | 10 + 5 | | | |
| opus-cards-unaided #2 (222833) | 1 | 1 | 0.95 | 0.975 | | 10 + 5 | | | |
| opus-cards-unaided-search (225226) | 1 | 0.995 | 0.95 | 0.975 | | 10 + 5 | | | 1 (knocky) |

Every failing game is accounted for: 453 games across the seven packs, none
unexplained, no crashes. Greedy agreement also counts 3 to 8 games per pack that
differ only by the OpenSpiel 2.0.2 classes already allowed for (11-card knock,
layoff chains); those are not failures.

As a check on cause A, I replayed with the knocker's closing pass skipped when their
hand is empty: sonnet-none-3 rises to 0.985 / 0.985 (greedy / gin) and
opus-cards-unaided #1 to 0.95 / 0.975, the same as the other Opus packs. Sonnet-none-4
stays at 0.37 on gin, because cause C comes first in its games.

## Causes

### A. No closing pass after laying every card (240 games, 3 packs)

After a gin knock the knocker has laid all ten cards. OpenSpiel still asks the knocker
to pass, a one-option decision; the pack moves straight on. Everything after that
is the same, so the game's result agrees.

Example (gin fixture, game 0): the first player draws, knocks, discards the 4 of
clubs face down, then lays three aces, three threes and a four-card spade run from the
ace. The hand is empty. OpenSpiel's next decision is that player's pass; the pack has
already moved on to the other player.

Where it comes from: the rules text says the knocker ends by passing, and both
sonnet-none-3's spec (R11) and opus #1's spec say so too. The code is what departs: a
loop that stops as soon as the hand is empty, before the pass prompt (sonnet-none-3
`pack.ts` around line 233, opus #1 line 235). Sonnet-none-4 offers no pass on gin.

Verdict: a model fault against the text, but a slight one: a one-option step with no
effect on play, and it costs two thirds of the gin fixture.
Recommendation: **fix our rules text** so it cannot be missed: the knocker passes even
with no cards left, and the interface section should say that a step with only one
choice is still a decision. Count it as a model fault in the scorer; no scorer change.

### B. Layoffs that make a run longer than five cards (75 games, 5 packs)

OpenSpiel lets the defender lay off onto a run that already has five cards, or build a
run past five with several layoffs. These five Opus packs stop at five.

Example (greedy fixture, game 15): the knocker lays a diamond run from 9 to king. The
defender holds the 8 of diamonds. OpenSpiel offers it as a layoff; the pack offers only
pass. Example (greedy, game 60): the knocker lays the 3 to 6 of diamonds, the defender
lays off the 7, then OpenSpiel offers the 2 or the 8 (six cards); the pack offers only
pass.

Where it comes from: every one of these packs raised it as an ambiguity and chose "a
run stays at most five cards" (opus-none-3 `ambiguities.model.json` "max-five", opus #1
the same question), on the grounds that melds are defined as three to five cards and
that the reference checks layoffs against its list of melds. The second ground is
wrong: OpenSpiel accepts these layoffs, and so does our gold pack.

Verdict: a defensible reading of our rules text. The meld section caps runs at five and
the layoff section says a layoff extends a run, without saying whether the cap still
holds. Not an OpenSpiel quirk as far as our record goes: the fixtures, our rules text and our gold pack all allow it, and it is not one of the 2.0.2 differences.
Recommendation: **fix our rules text**: one sentence in Laying off saying that a run
may grow past five cards through layoffs (the five-card limit is for melds laid from
the hand). No scorer change.

### C. Knocker's melds limited to those that keep gin (128 games, sonnet-none-4)

When the knock has no deadwood, the pack offers only melds that leave the rest of the
hand with no deadwood. OpenSpiel offers every meld that belongs to some arrangement
with deadwood of 10 or less, gin or not.

Example (gin fixture, game 0): the knocker holds the ace to 4 of spades, three other
aces and three other threes. OpenSpiel offers 13 melds, including a set of three threes
with the 3 of spades (which leaves 10 deadwood); the pack offers 5.

Where it comes from: the spec (R7 b) has the rule right. The code (`knockerMelds`) uses
"deadwood 0" instead of "10 or less" once the knock is marked as gin.

Verdict: a genuine model fault; the text is clear. Recommendation: **count it as a
model fault**. If it recurs, add to the rules text that a gin hand may still be laid
badly; whether it is gin is decided by what is left.

### D. Choosing which meld a layoff goes on (6 games, sonnet-none-3)

When a layoff card fits two of the knocker's melds, the pack asks a second question:
which meld. OpenSpiel takes the card as one move.

Example (greedy fixture, game 59): the knocker lays three 8s and the 9 to queen of
clubs. The defender lays off the 8 of clubs, which fits both. OpenSpiel's next decision
is the defender's pass; the pack first asks which meld to put it on.

Where it comes from: the code (`layoff-meld` prompt, `pack.ts` around line 206), not
the spec, which says layoffs go one card at a time.

Verdict: a model fault against the interface ("a card for a layoff", one choice per
decision). Defensible as play, since the target can matter for later layoffs, but our
layoff rule already counts a card as extending every run it fits. Recommendation:
**count it as a model fault**; if it recurs, say in the interface that the layoff
choice is the card alone.

### E. Hand end at the 50th upcard take (1 game, opus-cards-unaided-search)

OpenSpiel ends the hand as soon as the upcard has been taken 50 times in normal draws.
The pack asks for the discard first and ends the hand after it.

Example (knocky fixture, game 166): both players keep taking the upcard; on the 50th
take OpenSpiel scores the hand 0 to 0 at once, while the pack still waits for a
discard.

Where it comes from: the run raised it as ambiguity A5 and chose "at the fiftieth
take", which is right, but the code checks the count in the discard step (R14 in
`discardCard`), not in the draw.

Verdict: a genuine fault, code against its own spec. Recommendation: **count it as a
model fault**. The referee could catch this class (a scenario test for each chosen
ambiguity reading).

## Scorer

No new legacy class is needed: none of the five causes is an OpenSpiel quirk. The only
scorer change is for diagnosis: `compareGin` takes `{ maxDiffs }` (CLI `--diffs N`),
each first difference carries `step`, `before` and `stock`, and a game that stops
because OpenSpiel took a move the pack does not offer is now recorded (as `stuck`)
instead of failing silently. Before this, the 75 cause-B games failed with no
difference listed. Test: `packages/workbench/src/compare-gin.test.ts`.
