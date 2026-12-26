// A seat device (phone, tablet, PC, accessible controller). It shows only the
// view the host sent it, checks the view's hash, and sends answers back.

import { hashOf } from '@ludidux/graph';
import type { Json } from '@ludidux/graph';
import type { SealedState, SeatId, SeatView } from '@ludidux/core';
import type { Link } from './link.js';
import type { NotesView } from './notes.js';
import type { Capabilities, ClientMsg, HostMsg } from './protocol.js';

export interface Identity {
  playerId: string;
  name: string;
  colour?: string;
  /** An AI plays this seat (the person's own AI app): its notepad follows the rules for AI players' notes. */
  ai?: boolean;
}

export class SeatClient {
  seat: SeatId | null = null;
  view: SeatView | null = null;
  /** Player names by seat, as the table knows them. */
  names: Record<SeatId, string> = {};
  /** Colours the players chose, by seat. */
  colours: Record<SeatId, string> = {};
  /** This seat's sealed state, when the device asked for it (capabilities.engine). */
  sealed: SealedState | null = null;
  /** The game the table is running (pack id, version and graph hash). */
  game: { pack: string; packVersion: string; packHash: string } | null = null;
  lastRejection: string | null = null;
  /** Views whose hash did not match (should stay 0; each one is logged as a bug and resynced). */
  hashMismatches = 0;
  /** The notepads this device may read, its own first. Null until the table sends them. */
  notes: NotesView | null = null;
  /** Own notes sent but not yet confirmed by the table; sent again after a reconnect. */
  private unsaved: string | null = null;
  private noteListeners = new Set<() => void>();
  private listeners = new Set<() => void>();
  private unsubscribe: () => void;

  constructor(private link: Link, private identity: Identity, private caps?: Capabilities, private wantSeat?: SeatId) {
    this.unsubscribe = link.onReceive((v) => this.receive(v as HostMsg));
  }

  start(): void {
    this.post({ t: 'identify', ...this.identity, lastV: this.view?.v, caps: this.caps, wantSeat: this.wantSeat });
  }

  /** Swap in a new link after a reconnect and identify again; the host gives back the same seat. */
  reconnect(link: Link): void {
    this.unsubscribe();
    this.link = link;
    this.unsubscribe = link.onReceive((v) => this.receive(v as HostMsg));
    this.start();
  }

  onUpdate(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Called when a notepad changes (kept apart from onUpdate, so typing never redraws the game). */
  onNotes(cb: () => void): () => void {
    this.noteListeners.add(cb);
    return () => this.noteListeners.delete(cb);
  }

  /** Save this player's own notepad. */
  writeNotes(text: string): void {
    if (!this.notes?.own) return;
    this.notes = { ...this.notes, own: { ...this.notes.own, text } };
    this.unsaved = text;
    this.post({ t: 'note', text });
  }

  /** Rewrite the notepad from the text `base`; the table keeps any lines someone else added meanwhile (an AI's notes in a learning game). */
  rewriteNotes(text: string, base: string): void {
    this.post({ t: 'note', text, base });
  }

  shareNotes(shared: boolean): void {
    this.post({ t: 'share', shared });
  }

  /** Type over an AI player's notepad (learning games only); `base` is the text the edit started from. */
  editNotes(seat: SeatId, text: string, base: string): void {
    this.post({ t: 'note', seat, text, base });
  }

  answer(prompt: string, choice: Json): void {
    this.lastRejection = null;
    this.post({ t: 'answer', prompt, v: this.view?.v ?? 0, choice });
  }

  close(): void {
    this.unsubscribe();
    this.link.close();
  }

  private post(msg: ClientMsg): void {
    this.link.send(msg);
  }

  private receive(msg: HostMsg): void {
    switch (msg.t) {
      case 'seat':
        this.seat = msg.seat;
        this.game = msg.game;
        if (this.unsaved !== null && this.seat) this.post({ t: 'note', text: this.unsaved });
        break;
      case 'notes': {
        const own = msg.notes.own;
        if (own && this.unsaved !== null) {
          // An older copy may arrive while newer typing is on its way: keep the newer.
          if (own.text === this.unsaved) this.unsaved = null;
          else own.text = this.unsaved;
        }
        this.notes = msg.notes;
        for (const l of this.noteListeners) l();
        return;
      }
      case 'view':
        if (hashOf(msg.view) !== msg.hash) {
          this.hashMismatches++;
          console.warn('ludidux: view hash mismatch, asking for a fresh view');
          this.post({ t: 'resync' });
          return;
        }
        this.view = msg.view;
        this.names = msg.names ?? this.names;
        this.colours = msg.colours ?? this.colours;
        this.sealed = msg.sealed ?? null;
        break;
      case 'rejected':
        this.lastRejection = msg.reason;
        break;
      case 'pong':
        return;
    }
    for (const l of this.listeners) l();
  }
}
