// Built-in AI players at the table think here, off the page. No model, no tokens.
import { SeatedPlayers, type MoveRequest } from '@ludidux/referee';
import { packs } from './packs.js';

const seated = new SeatedPlayers();
self.onmessage = async (e: MessageEvent<{ id: number; pack: string; q: MoveRequest }>) => {
  const { id, pack, q } = e.data;
  try {
    self.postMessage({ id, reply: await seated.move(packs[pack], q) });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};
