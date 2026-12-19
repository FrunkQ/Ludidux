// The knowledge model: who may see which component. Resolved in order from the
// per-component override (face up, or seats that peeked), then the zone's rule.

import { TABLE, type CompId, type GameState, type SeatId, type Viewer } from './types.js';

export function canSee(s: GameState, viewer: Viewer, comp: CompId): boolean {
  const c = s.components[comp];
  if (c.known === 'all') return true;
  if (viewer !== TABLE && c.known.includes(viewer)) return true;
  const z = s.zones[s.where[comp]];
  switch (z.visibility) {
    case 'public':
      return true;
    case 'owner':
    case 'countOnly':
      return viewer !== TABLE && (viewer === z.owner || (z.owners?.includes(viewer) ?? false));
    case 'others':
      return viewer !== TABLE && viewer !== z.owner && !(z.owners?.includes(viewer) ?? false);
    case 'hidden':
      return false;
    case 'topPublic':
      return z.items[z.items.length - 1] === comp;
  }
}

/** Seats (not the table) that can currently see a component. */
export function seatsSeeing(s: GameState, comp: CompId): SeatId[] {
  return s.seats.filter((seat) => canSee(s, seat, comp));
}
