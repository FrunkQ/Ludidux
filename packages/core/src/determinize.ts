// Determinization: rebuild a full game state that is consistent with what one
// seat knows, by shuffling every component that seat cannot see among the
// places such components sit, and replacing the secret seed. Bots (and later
// the search opponent) plan on these, so they never use hidden information.

import { keyedPermutation } from '@ludidux/graph';
import { canSee } from './knowledge.js';
import { remapIds, remapKeys } from './sealed.js';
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
  // A seat sees the type of a hidden component (a card back, a tile back), so
  // components are only shuffled among places holding the same type.
  const follow = new Map<string, string>();
  const types = [...new Set(ids.map((id) => s.components[id].type))].sort();
  for (const type of types) {
    const idx = ids.map((id, i) => (s.components[id].type === type ? i : -1)).filter((i) => i >= 0);
    const perm = keyedPermutation(`${salt}`, `determinize.${seat}.${type}`, s.v, idx.length);
    // A reference to a hidden component (in the flow, a var or a prompt) means
    // "the component in that place", so it follows the place, not the component.
    // So does who has seen it.
    idx.forEach((i, j) => {
      const slot = slots[i];
      const id = ids[idx[perm[j]]];
      d.zones[slot.zone].items[slot.index] = id;
      d.where[id] = slot.zone;
      follow.set(ids[i], id);
      // How a component lies and the tokens on it belong to the place too.
      const was = s.components[ids[i]], now = d.components[id];
      now.known = structuredClone(was.known);
      if (was.turn) now.turn = was.turn;
      else delete now.turn;
      if (was.marks) now.marks = structuredClone(was.marks);
      else delete now.marks;
    });
  }
  // A zone belonging to a hidden component belongs to its place, like its position.
  if ([...follow].some(([a, b]) => a !== b && Object.keys(d.zones).some((z) => z.endsWith(`@${a}`)))) {
    // Only the zones' names change here: their items were placed above.
    d.zones = remapKeys(d.zones, follow);
    for (const [zid, z] of Object.entries(d.zones)) z.id = zid;
    d.where = {};
    for (const z of Object.values(d.zones)) for (const id of z.items) d.where[id] = z.id;
  }
  // Positions belong to places too (a face-down tile on the board stays where it is).
  const posFollow = new Map([...follow].filter(([a, b]) => a !== b));
  const oldPos = d.pos;
  d.pos = {};
  for (const [id, p] of Object.entries(oldPos)) if (!posFollow.has(id)) d.pos[id] = p;
  for (const [a, b] of posFollow) if (oldPos[a]) d.pos[b] = oldPos[a];
  d.stack = remapIds(d.stack, follow);
  d.vars = remapIds(d.vars, follow);
  d.prompts = remapIds(d.prompts, follow);
  d.seed = `${salt}:${seat}:${s.v}`;
  return d;
}
