// The frozen context pack: what a builder model is shown besides the rulebook.
// Built once per batch and hashed, so every tier in a comparison sees the same
// thing. The game under test is always left out (its hand encoding, tests,
// answer key and held-back scenarios are never shown to a builder).

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { hashOf } from '@ludidux/graph';
import { menuFiles, renderMenu } from '@ludidux/kit';

export interface ContextPack {
  id: string;
  hash: string;
  text: string;
  files: string[];
}

export function buildContextPack(root: string, exclude: string[], hideModules: string[] = []): ContextPack {
  // The helper menu comes first, so a builder chooses helpers before reading code. Every file a
  // menu row points at is included (the menu test checks every Kit module is on the menu).
  const hidden = (f: string) => hideModules.some((m) => f === `packages/kit/src/modules/${m}.ts` || f.startsWith(`packages/kit/src/modules/${m}/`));
  const files: string[] = [
    'docs/ENCODING.md',
    ...menuFiles(),
    'packages/referee/src/scenario.ts',
  ].filter((f) => !hidden(f));
  const packsDir = join(root, 'packs');
  for (const name of readdirSync(packsDir).sort()) {
    if (exclude.includes(name) || !existsSync(join(packsDir, name, 'pack.ts'))) continue;
    files.push(`packs/${name}/pack.ts`);
    if (existsSync(join(packsDir, name, 'tests', 'rules.test.ts'))) files.push(`packs/${name}/tests/rules.test.ts`);
  }
  const text = `<menu>\n${renderMenu({ files: true, hidden })}\n</menu>\n\n` + files.map((f) => `<file path="${f}">\n${readFileSync(join(root, f), 'utf8')}\n</file>`).join('\n\n');
  const hash = hashOf(text);
  return { id: `ctx-${hash.slice(0, 8)}`, hash, text, files };
}
