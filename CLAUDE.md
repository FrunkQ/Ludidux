# Notes for Claude and other agents

- Read `docs/ARCHITECTURE.md` first, then `docs/ENCODING.md` before touching a pack.
- `npm run check` (type check + tests) must pass before any commit. The referee gate is
  `npm run referee -- --games 1000` (zero failures for every pack and player count).
- Rule packs hold raw rules only: neutral ids and slots, integer props, rulebook refs by
  section. No game titles, card names, printed text or art.
- Determinism: no `Math.random`, wall clock or unordered iteration inside the Core or packs.
  Randomness only through keyed draws (`shuffle`, `roll`).
- No hardware assumptions anywhere: devices, screens and cameras are abstract endpoints.
- Alex prefers few, larger pull requests and one build agent per repo.
