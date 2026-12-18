// CLI for packages/workbench/src/compare-gin.ts (see there for what is measured).
//   python3 tools/openspiel/gin_trajectories.py --games 1000 > /tmp/gin.jsonl
//   npx tsx tools/openspiel/compare-gin.ts /tmp/gin.jsonl [path/to/pack.ts] [--json out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { GamePack } from '@ludidux/core';
import { compareGin } from '../../packages/workbench/src/compare-gin.js';

const args = process.argv.slice(2);
const file = args[0];
const packPath = args[1] && !args[1].startsWith('--') ? args[1] : 'packs/gin-rummy/pack.ts';
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : undefined;
// --diffs N: keep the first N differing games (default 10).
const maxDiffs = args.includes('--diffs') ? Number(args[args.indexOf('--diffs') + 1]) : undefined;
const pack = (await import(pathToFileURL(resolve(packPath)).href)).default as GamePack;
const raw = readFileSync(file);
const report = compareGin(pack, file.endsWith('.gz') ? gunzipSync(raw).toString('utf8') : raw.toString('utf8'), { maxDiffs });
console.log(JSON.stringify(report, null, 1));
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1));
