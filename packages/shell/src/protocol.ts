// The seat protocol between the table (host) and seat devices. Ludidux-internal;
// messages between apps use Nuntidux. The host never sends a device anything
// but that device's own filtered view.

import type { Json } from '@ludidux/graph';
import type { SealedState, SeatId, SeatView } from '@ludidux/core';
import type { NotesView } from './notes.js';

/** What a client reports about itself, so the table can pick a layout and inputs. */
export interface Capabilities {
  screen: { width: number; height: number };
  inputs: ('touch' | 'keyboard' | 'gamepad' | 'switch' | 'gaze' | 'voice')[];
  outputs: ('screen' | 'screenReader' | 'speech' | 'sound' | 'vibration')[];
  /** The device runs the Core itself and wants its sealed state with each view. */
  engine?: boolean;
}

export type ClientMsg =
  | { t: 'identify'; playerId: string; name: string; colour?: string; lastV?: number; caps?: Capabilities; wantSeat?: SeatId; ai?: boolean }
  | { t: 'answer'; prompt: string; v: number; choice: Json }
  /** This player's own notepad, whole (with `base`, the text it was written from: lines others added since are kept).
   *  With `seat`, an edit of that AI player's notepad, made from the text `base`. */
  | { t: 'note'; text: string; seat?: SeatId; base?: string }
  /** Let the others read this player's notepad, or stop. */
  | { t: 'share'; shared: boolean }
  | { t: 'resync' }
  | { t: 'ping' };

export type HostMsg =
  | { t: 'seat'; seat: SeatId | null; seats: SeatId[]; game: { pack: string; packVersion: string; packHash: string } }
  | { t: 'view'; view: SeatView; hash: string; names?: Record<SeatId, string>; colours?: Record<SeatId, string>; sealed?: SealedState }
  | { t: 'notes'; notes: NotesView }
  | { t: 'rejected'; reason: string }
  | { t: 'pong' };
