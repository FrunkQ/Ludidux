# Ludidux

Ludidux is a board game framework and creation engine: a small, strict headless
engine (Core), a typed authoring kit (Kit), a referee that plays games thousands
of times to find broken rules, and later the table and phone apps (Shell) and a
staged pipeline that teaches a model to encode a ruleset reliably.

Live site: https://ludidux.sublime.co.uk (front page and game shelf; the bare engine is at /engine.html)

## Working on it

```
npm install
npm run check                                # type check + tests
npm run referee -- --pack eight-ranks --games 1000
npm run dev                                  # the web page
npm run build                                # builds apps/web/dist (Cloudflare deploys it)
```

Start with `docs/ARCHITECTURE.md`; to encode a game, `docs/ENCODING.md`.

## Rule packs

| Pack | Seats | Encodes the rules of (compatibility note) |
| --- | --- | --- |
| `ldx.eight-ranks` | 2-4 | Love Letter (classic 16-card edition) |
| `ldx.hundred-four` | 2-10 | 6 nimmt! |
| `ldx.seventeen-piles` | 2-4 | Dominion (second edition base, recommended first-game set) |
| `ldx.seventy-two-tiles` | 2-5 | Carcassonne (base game, 72 tiles, with fields) |

Rule packs hold raw rules only: no names, card text or art from the games.

Licence: not final, see `LICENSING.md`.
