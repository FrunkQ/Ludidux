// Runs playouts off the main thread so the page stays responsive.
import { formatReport, simulate } from '@ludidux/referee';
import { packs } from '../../../packs/registry.js';

interface Job {
  pack: string;
  seats: number;
  games: number;
  seed: string;
}

self.onmessage = (e: MessageEvent<Job>) => {
  const { pack, seats, games, seed } = e.data;
  const report = simulate(packs[pack], {
    seats,
    games,
    seed,
    secrecyEvery: 5,
    onProgress: (done) => self.postMessage({ progress: done, games }),
  });
  self.postMessage({ text: formatReport(report) });
};
