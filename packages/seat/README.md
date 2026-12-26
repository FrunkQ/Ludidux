# Seat connector: your own AI app plays a seat

Adds Ludidux to the AI app you already use on your computer (Claude Code, Claude
Desktop, Codex, Antigravity). You ask the app to play; it uses your own plan with
that company, inside that company's own app. Ludidux never sees your sign-in.

## Set it up once

You need this repository on your computer, with `npm install` done. Replace
`C:\Development\Ludidux` with where it is.

**Claude Code**

    claude mcp add --scope user ludidux-seat -- node C:\Development\Ludidux\tools\seat.mjs

**Codex**

    codex mcp add ludidux-seat -- node C:\Development\Ludidux\tools\seat.mjs

**Claude Desktop** (Settings, Developer, Edit config) **and Antigravity** (its MCP
servers settings, raw config): add this, then restart the app.

    {
      "mcpServers": {
        "ludidux-seat": {
          "command": "node",
          "args": ["C:\\Development\\Ludidux\\tools\\seat.mjs"]
        }
      }
    }

## Play

**At a table.** Run `npm run workbench`, open <http://localhost:5199/table.html> and
start a game. Then ask your AI app: "Join the Ludidux table and play your seat."
Phones and other players join as usual.

**A practice game.** No page needed. Ask: "Start a Ludidux practice game of
hundred-four with 4 players and play it to the end." Finished practice games are
added to `runs/seat-games.jsonl` with the result and a file to replay them. The
model name there is what the app says it is, so check it yourself.

## What it may see

Only what a phone in that seat would be sent. Start the AI app in an empty folder
rather than in this repository: an app that can read files here could look things
up instead of playing. Each game uses some of your plan's allowance, and more
players or longer games use more.

## Options

Environment variables, or `--name value` after `seat.mjs`:

| | |
|---|---|
| `LUDIDUX_RULES`, `--rules` | A text file with the rules, used instead of the summary read from the game file |
| `LUDIDUX_NAMES`, `--names` | A JSON file with your own names for components: slot to name, or to `{ "name", "text" }` |
| `LUDIDUX_WORKBENCH`, `--workbench` | Where the workbench is, if not `http://localhost:5199` |

Rules and names files for published games stay on your computer. Do not commit them.
