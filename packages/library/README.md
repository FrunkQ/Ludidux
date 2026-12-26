# @ludidux/library

Public domain games that ship with Ludidux, ready to play: each links a neutral
rule pack (in `packs/`) to an asset pack of our own drawings, in the same
`ludidux.assets/1` format the import tool makes.

Rules for this folder:

- Public domain games only (traditional games whose rules nobody owns). Their
  common names may be used here; trademarked names may not.
- Every picture is drawn by us, as code or hand-written SVG. Nothing is copied
  or traced from another piece set, font or picture.
- Rule packs stay neutral (no titles, no art). The assets of published games
  never come here: they stay private on the person's own device.

## Rules at three levels, and animated examples

`Learn.levels` holds the rules written for a beginner, a regular player and an
expert; `Learn.points` is the exact rules text (`docs/games/<game>.md`) as a
checklist, one entry per rule, each with the key facts a paragraph must state.
Every paragraph lists the points it covers. A level may shorten or reorder, never
leave out or change; the advanced level may cover a point with a genre term
(`terms`). Keep advanced to a few lines: it is read to jog the memory before a
game. `apps/web/src/levels.test.ts` enforces all of this for every game that
has levels.

`Learn.examples` are short scripts: a deal, some moves, a caption per step. The
engine plays them (`apps/web/src/examples.ts`), so an illegal move or a wrong
`can` list fails the tests; the pictures come from the engine's own event log and
are drawn by the ordinary table view (`apps/web/src/ui/example.ts`). There is no
animation code per game. `cards/hearts-levels.ts` and `cards/hearts-examples.ts`
are the pattern to copy; for a drawn board, copy `chess/levels.ts` and
`chess/examples.ts` (`canFrom` limits a `can` list to one piece, `squares` lights
squares).
