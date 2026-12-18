/// <reference types="vite/client" />
// The packs the web pages offer: every pack in packs/registry.ts, plus any private
// pack in packs/local-*/pack.ts on this machine (git-ignored, never deployed: the
// Cloudflare build has none). A local pack is listed under its folder name.
import { packs as registered } from '../../../packs/registry.js';
import type { GamePack } from '@ludidux/core';

const local = import.meta.glob<{ default: GamePack }>('../../../packs/local-*/pack.ts', { eager: true });

export const packs: Record<string, GamePack> = { ...registered };
for (const [path, mod] of Object.entries(local)) {
  const name = /packs\/(local-[^/]+)\/pack\.ts$/.exec(path)?.[1];
  if (name && mod.default) packs[name] = mod.default;
}
