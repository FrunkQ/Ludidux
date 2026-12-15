// Determinization: rebuild a full game state that is consistent with what one
// seat knows, by shuffling every component that seat cannot see among the
// places such components sit, and replacing the secret seed. Bots (and later
// the search opponent) plan on these, so they never use hidden information.

import { keyedPermutation } from '@ludidux/graph';
import { canSee } from './knowledge.js';
import { remapIds } from './sealed.js';
import type { GameState, SeatId } from './types.js';

export function determinize(s: GameState, seat: SeatId, salt: string): GameState {
  // The log is not copied: planning needs the position, not its history.
  const { log: _log, ...rest } = s;
  const d = structuredClone(rest) as GameState;
  d.log = [];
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
  // A reference to a hidden component (in the flow, a var or a prompt) means
  // "the card in that place", so it follows the place, not the card. So does
  // who has seen it.
  const follow = new Map<string, string>();
  slots.forEach((slot, i) => {
    const id = ids[perm[i]];
    d.zones[slot.zone].items[slot.index] = id;
    d.where[id] = slot.zone;
    follow.set(ids[i], id);
    d.components[id].known = structuredClone(s.components[ids[i]].known);
  });
  d.stack = remapIds(d.stack, follow);
  d.vars = remapIds(d.vars, follow);
  d.prompts = remapIds(d.prompts, follow);
  d.seed = `${salt}:${seat}:${s.v}`;
  return d;
}
