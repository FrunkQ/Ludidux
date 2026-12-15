# Architecture (build phase 1)

The design lives in the Ludidux design document (Claude Doc). This file maps it
onto the code.

| Package | What it is |
| --- | --- |
| `packages/graph` | Game-agnostic substrate, kept separate so role-playing rules (Lexidux) can reuse it: canonical encoding and hashes (after SSE4 ADR 0003), SHA-256, keyed draws (after SSE4 ADR 0004), dice expressions, and the block tree (walk, number, hash). |
| `packages/core` | The headless engine. State is one JSON tree; the flow is a block graph walked with an explicit, serializable stack, so games save mid-effect. Primitive operations are the single effect point (with a ruling hook that always accepts), and every change is logged with its visibility. Views are built per seat from zone visibility and per-component knowledge. Sessions add take-back and save/resume. |
| `packages/kit` | Typed builders that produce the block graph, plus lints that reject broken packs before they run. Phantom types stop a seat being passed where a number belongs. |
| `packages/referee` | Bots (random, greedy on determinized states), generic invariants (conservation, bounds, progress, termination, secrecy, determinism, legality, ending), playout reports, a CLI, and the scenario test helper. |
| `packs/*` | Rule packs, hand-encoded. Raw rules only. |
| `apps/web` | Vite page deployed to Cloudflare. Today an engine demo; the table and phone Shell come in phase 2. |

## Decisions applied (Alex agreed to all nine on 15 Dec 2026)

1. Rules encoded with a TypeScript Kit: manifest, effect vocabulary as data, script blocks as the escape hatch.
2. Own Core, borrowing ideas from boardgame.io, Boardzilla and BGA.
3. The table is the single writer; phones will run the Core on their sealed view (phase 2).
4. The builder agent starts as a harness, not a fine-tune (later phases; its workbench UI needs design first).
5. Generic renderers plus theming (phase 2).
6. Real-time games: the `race` block exists in the Core now.
7. Rulebook ambiguities: the person answers at the spec checkpoint (pipeline, later).
8. Vanilla TypeScript and Vite for the web side.
9. The block graph is the source of truth. Kit builders produce it; a graph-to-Kit printer comes with the block editor (phase 4).

## Not yet built (by design, per the build plan)

Shell and transport (phase 2), mechanism library modules (phase 3), the
creation pipeline and its workbench (phase 4, after its UI design), the graph
printer and block editor (phase 4), search AI opponent (after phase 3).
