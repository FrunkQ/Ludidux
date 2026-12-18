// The frozen context pack: what a builder model is shown besides the rulebook.
// Built once per batch and hashed, so every tier in a comparison sees the same
// thing. The game under test is always left out (its hand encoding, tests,
// answer key and held-back scenarios are never shown to a builder).

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { hashOf } from '@ludidux/graph';

export interface ContextPack {
  id: string;
  hash: string;
  text: string;
  files: string[];
}

export function buildContextPack(root: string, exclude: string[], hideModules: string[] = []): ContextPack {
  const files: string[] = [
    'docs/ENCODING.md',
    'packages/kit/src/builders.ts',
    'packages/kit/src/modules/deckbuilding.ts',
    'packages/kit/src/modules/market.ts',
    'packages/kit/src/modules/tiles.ts',
    'packages/kit/src/modules/playingcards.ts',
    'packages/kit/src/modules/rummy.ts',
    'packages/kit/src/modules/board/index.ts',
    'packages/kit/src/modules/board/spaces.ts',
    'packages/kit/src/modules/board/pieces.ts',
    'packages/kit/src/modules/board/lines.ts',
    'packages/kit/src/modules/board/game.ts',
    'packages/referee/src/scenario.ts',
  ].filter((f) => !hideModules.some((m) => f === `packages/kit/src/modules/${m}.ts` || f.startsWith(`packages/kit/src/modules/${m}/`)));
  const packsDir = join(root, 'packs');
  for (const name of readdirSync(packsDir).sort()) {
    if (exclude.includes(name) || !existsSync(join(packsDir, name, 'pack.ts'))) continue;
    files.push(`packs/${name}/pack.ts`);
    if (existsSync(join(packsDir, name, 'tests', 'rules.test.ts'))) files.push(`packs/${name}/tests/rules.test.ts`);
  }
  const text = files.map((f) => `<file path="${f}">\n${readFileSync(join(root, f), 'utf8')}\n</file>`).join('\n\n');
  const hash = hashOf(text);
  return { id: `ctx-${hash.slice(0, 8)}`, hash, text, files };
}
