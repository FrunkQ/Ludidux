// CLI for packages/workbench/src/compare-chess.ts (see there for what is measured).
//   npx tsx tools/chess/compare-chess.ts [path/to/pack.ts] [--games N] [--seed s] [--json out.json]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GamePack } from '@ludidux/core';
import { compareChess } from '../../packages/workbench/src/compare-chess.js';

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const packPath = args[0] && !args[0].startsWith('--') ? args[0] : 'packs/chess/pack.ts';
const pack = (await import(pathToFileURL(resolve(packPath)).href)).default as GamePack;
const report = compareChess(pack, { games: Number(opt('games') ?? 30), seed: opt('seed') });
console.log(JSON.stringify(report, null, 1));
const out = opt('json');
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
