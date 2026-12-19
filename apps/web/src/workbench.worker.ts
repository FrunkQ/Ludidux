// Workbench jobs off the main thread: bulk playouts (with game health findings)
// and single recorded games. No model, no tokens, nothing leaves the browser.
import { playMatch, simulate } from '@ludidux/referee';
import { findingsFromReport } from '@ludidux/workbench';
import type { GamePack } from '@ludidux/core';
import { packs } from './packs.js';

export type Job = (
  | { type: 'playouts'; pack: string; seats: number; games: number; players: string[]; rotate: boolean; keep: number; seed: string }
  | { type: 'match'; pack: string; seats: number; players: string[]; seed: string }
) & { /** For a pack the page loaded from elsewhere (a model run's own pack, local workbench only). */ url?: string };

self.onmessage = async (e: MessageEvent<Job>) => {
  const j = e.data;
  try {
    if (j.url && !packs[j.pack]) packs[j.pack] = ((await import(/* @vite-ignore */ j.url)) as { default: GamePack }).default;
    if (j.type === 'playouts') {
      const report = simulate(packs[j.pack], {
        seats: j.seats,
        games: j.games,
        seed: j.seed,
        players: j.players,
        rotate: j.rotate,
        keep: j.keep,
        secrecyEvery: 5,
        onProgress: (done) => self.postMessage({ type: 'progress', done, games: j.games }),
      });
      const findings = findingsFromReport(packs[j.pack], report, { minZ: 3, minN: 50 });
      self.postMessage({ type: 'playouts', report, findings });
    } else {
      const rec = await playMatch(packs[j.pack], { seed: j.seed, seats: j.seats, players: j.players, onMove: (m) => self.postMessage({ type: 'progress', done: m.n + 1 }) });
      self.postMessage({ type: 'match', rec });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: (err as Error).message });
  }
};
