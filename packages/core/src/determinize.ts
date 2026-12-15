// Determinization: rebuild a full game state that is consistent with what one
// seat knows, by shuffling every component that seat cannot see among the
// places such components sit, and replacing the secret seed. Bots (and later
// the search opponent) plan on these, so they never use hidden information.

import { keyedPermutation } from '@ludidux/graph';
import { canSee } from './knowledge.js';
import type { GameState, SeatId } from './types.js';

export function determinize(s: GameState, seat: SeatId, salt: string): GameState {
  const d: GameState = structuredClone(s);
  const slots: { zone: string; index: number }[] = [];
  const ids: string[] = [];
  for (const z of Object.values(d.zones)) {
    z.items.forEach((id, index) => {
      if (!canSee(s, seat, id)) {
        slots.push({ zone: z.id, index });
        ids.push(id);
      }
    });
  }
  const perm = keyedPermutation(`${salt}`, `determinize.${seat}`, s.v, ids.length);
  slots.forEach((slot, i) => {
    const id = ids[perm[i]];
    d.zones[slot.zone].items[slot.index] = id;
    d.where[id] = slot.zone;
  });
  d.seed = `${salt}:${seat}:${s.v}`;
  return d;
}
