// The table host: the single writer. It runs the Session, maps connected
// devices to seats, validates every answer against the open prompts and sends
// each device only its own view. Transport-neutral: anything that gives it a
// Link per connected device works.

import { hashOf } from '@ludidux/graph';
import { IllegalAnswer, Session, TABLE, seal, type GamePack, type SaveFile, type SeatId, type Viewer } from '@ludidux/core';
import type { Link } from './link.js';
import type { Capabilities, ClientMsg, HostMsg } from './protocol.js';

interface Peer {
  link: Link;
  unsubscribe: () => void;
  playerId?: string;
  name?: string;
  colour?: string;
  caps?: Capabilities;
  seat: SeatId | null;
}

export interface HostOptions {
  /** Called after every change with a save file, for persistence (IndexedDB on the table). */
  persist?: (file: SaveFile) => void;
  /** Seat owners from an earlier run (see exportOwners), so phones get their seats back after the table reloads. */
  owners?: Record<SeatId, SeatOwner>;
}

export interface SeatOwner {
  playerId: string;
  name: string;
  colour?: string;
}

export interface SeatInfo {
  seat: SeatId;
  playerId: string | null;
  name: string | null;
  colour: string | null;
  connected: boolean;
}

export class TableHost {
  readonly session: Session;
  private peers = new Map<string, Peer>();
  /** Seat ownership survives disconnects, so a phone that sleeps gets its seat back. */
  private owners = new Map<SeatId, SeatOwner>();
  private listeners = new Set<() => void>();

  constructor(game: Session | { pack: GamePack; seats: number; seed: string }, private readonly opts: HostOptions = {}) {
    this.session = game instanceof Session ? game : new Session(game.pack, game.seed, game.seats);
    for (const [seat, o] of Object.entries(opts.owners ?? {})) if (this.session.state.seats.includes(seat)) this.owners.set(seat, o);
  }

  /** Who holds which seat, for saving alongside the game. */
  exportOwners(): Record<SeatId, SeatOwner> {
    return Object.fromEntries(this.owners);
  }

  /** Free a seat (a player left for good); the next new device takes it. */
  releaseSeat(seat: SeatId): void {
    this.owners.delete(seat);
    for (const [id, p] of this.peers) if (p.seat === seat) this.disconnect(id);
    this.changed(false);
  }

  /** A device connected. The host waits for it to identify before giving it a seat. */
  connect(peerId: string, link: Link): void {
    this.disconnect(peerId);
    const peer: Peer = { link, seat: null, unsubscribe: () => {} };
    peer.unsubscribe = link.onReceive((v) => this.receive(peerId, v as ClientMsg));
    this.peers.set(peerId, peer);
    this.changed(false);
  }

  disconnect(peerId: string): void {
    const p = this.peers.get(peerId);
    if (!p) return;
    p.unsubscribe();
    this.peers.delete(peerId);
    this.changed(false);
  }

  /** Called whenever the game or the seat list changes (the table screen re-renders on it). */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  seats(): SeatInfo[] {
    const connected = new Set([...this.peers.values()].map((p) => p.seat).filter(Boolean));
    return this.session.state.seats.map((seat) => {
      const o = this.owners.get(seat);
      return { seat, playerId: o?.playerId ?? null, name: o?.name ?? null, colour: o?.colour ?? null, connected: connected.has(seat) };
    });
  }

  /** The table's own view (public information only). */
  tableView() {
    return this.session.view(TABLE);
  }

  /** Answer on behalf of a seat from the table itself (touching the shared board, or a bot seat). */
  answerAs(seat: SeatId, prompt: string, choice: unknown): string | null {
    try {
      this.session.answer({ seat, prompt, choice: choice as never });
    } catch (e) {
      if (e instanceof IllegalAnswer) return e.message;
      throw e;
    }
    this.changed(true);
    return null;
  }

  takeBack(force = false): boolean {
    const ok = this.session.takeBack(force);
    if (ok) this.changed(true);
    return ok;
  }

  private send(peer: Peer, msg: HostMsg): void {
    peer.link.send(msg);
  }

  private sendView(peer: Peer): void {
    const viewer: Viewer = peer.seat ?? TABLE;
    const view = this.session.view(viewer);
    const names = Object.fromEntries([...this.owners].map(([seat, o]) => [seat, o.name]));
    const colours = Object.fromEntries([...this.owners].filter(([, o]) => o.colour).map(([seat, o]) => [seat, o.colour!]));
    // Devices that run the Core get their sealed state too (never anything they may not see).
    const sealed = peer.caps?.engine && peer.seat ? seal(this.session.rt, this.session.state, peer.seat) : undefined;
    this.send(peer, { t: 'view', view, hash: hashOf(view), names, colours, sealed });
  }

  private changed(gameChanged: boolean): void {
    if (gameChanged) {
      for (const p of this.peers.values()) if (p.playerId) this.sendView(p);
      this.opts.persist?.(this.session.save());
    }
    for (const l of this.listeners) l();
  }

  private receive(peerId: string, msg: ClientMsg): void {
    const peer = this.peers.get(peerId);
    if (!peer || typeof msg !== 'object' || msg === null) return;
    switch (msg.t) {
      case 'identify':
        return this.identify(peer, msg);
      case 'answer': {
        if (!peer.seat) return this.send(peer, { t: 'rejected', reason: 'you are watching, not playing' });
        try {
          this.session.answer({ seat: peer.seat, prompt: msg.prompt, choice: msg.choice });
        } catch (e) {
          if (!(e instanceof IllegalAnswer)) throw e;
          this.send(peer, { t: 'rejected', reason: e.message });
          return this.sendView(peer);
        }
        return this.changed(true);
      }
      case 'resync':
        return this.sendView(peer);
      case 'ping':
        return this.send(peer, { t: 'pong' });
    }
  }

  private identify(peer: Peer, msg: Extract<ClientMsg, { t: 'identify' }>): void {
    peer.playerId = msg.playerId;
    peer.name = msg.name;
    peer.colour = msg.colour;
    peer.caps = msg.caps;
    // Same player as before: same seat. Otherwise the seat asked for, if free, else the first free seat.
    let seat = [...this.owners.entries()].find(([, o]) => o.playerId === msg.playerId)?.[0] ?? null;
    if (!seat) {
      const free = this.session.state.seats.filter((s) => !this.owners.has(s));
      seat = msg.wantSeat && free.includes(msg.wantSeat) ? msg.wantSeat : (free[0] ?? null);
    }
    if (seat) this.owners.set(seat, { playerId: msg.playerId, name: msg.name, colour: msg.colour });
    // A player can only be connected once: an older connection for the same player loses the seat.
    for (const [id, other] of this.peers) if (other !== peer && other.playerId === msg.playerId) this.disconnect(id);
    peer.seat = seat;
    const rt = this.session.rt;
    this.send(peer, { t: 'seat', seat, seats: [...this.session.state.seats], game: { pack: rt.graph.id, packVersion: rt.graph.version, packHash: rt.hash } });
    // Everyone gets a fresh view, so the new player's name shows on every device.
    for (const p of this.peers.values()) if (p.playerId) this.sendView(p);
    this.changed(false);
  }
}
