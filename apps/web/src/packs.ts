/// <reference types="vite/client" />
// The packs the web pages offer: every pack in packs/registry.ts, plus any private
// pack in packs/local-*/pack.ts on this machine (git-ignored, never deployed: the
// Cloudflare build has none). A local pack is listed under its folder name.
import { packs as registered } from '../../../packs/registry.js';
import type { GamePack } from '@ludidux/core';
import { library, type BundledGame } from '@ludidux/library';

const local = import.meta.glob<{ default: GamePack }>('../../../packs/local-*/pack.ts', { eager: true });

// A local pack may sit beside a display.ts (its drawn faces and plain names, in the
// shape of a bundled game), so it is readable on screen. Never deployed either. Note: npm run build
// on this machine bundles local packs and displays into dist; do not deploy that build.
const displays = import.meta.glob<{ default: Partial<BundledGame> }>('../../../packs/local-*/display.ts', { eager: true });

export const packs: Record<string, GamePack> = { ...registered };
for (const [path, mod] of Object.entries(local)) {
  const name = /packs\/(local-[^/]+)\/pack\.ts$/.exec(path)?.[1];
  if (!name || !mod.default) continue;
  packs[name] = mod.default;
  const shown = displays[path.replace(/pack\.ts$/, 'display.ts')]?.default;
  if (shown && !library[mod.default.id]) library[mod.default.id] = { title: name, assets: { cards: [] } as never, art: {}, ...shown } as BundledGame;
}
