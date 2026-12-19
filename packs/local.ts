// Node tools only (referee CLI, pipeline): every registered pack plus any private
// pack in packs/local-*/pack.ts on this machine (git-ignored, never committed),
// listed under its folder name. The web pages do the same in apps/web/src/packs.ts.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { GamePack } from '@ludidux/core';
import { packs as registered } from './registry.js';

const here = dirname(fileURLToPath(import.meta.url));

/** Folder names of the local packs on this machine (packs/local-<name> with a pack.ts). */
export function localPackNames(dir = here): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('local-') && existsSync(join(dir, d.name, 'pack.ts')))
    .map((d) => d.name)
    .sort();
}

/** Registered packs plus local ones (a local pack never replaces a registered name). */
export async function allPacks(dir = here): Promise<Record<string, GamePack>> {
  const out: Record<string, GamePack> = { ...registered };
  for (const name of localPackNames(dir)) {
    if (out[name]) continue;
    const mod = (await import(pathToFileURL(join(dir, name, 'pack.ts')).href)) as { default?: GamePack };
    if (mod.default) out[name] = mod.default;
  }
  return out;
}
