// The table host: the single writer. It runs the Session, maps connected
// devices to seats, validates every answer against the open prompts and sends
// each device only its own view. Transport-neutral: anything that gives it a
// Link per connected device works.

import { hashOf } from '@ludidux/graph';
import { IllegalAnswer, Session, TABLE, seal, type Answer, type GamePack, type SaveFile, type SeatId, type Viewer } from '@ludidux/core';
import type { Link } from './link.js';
import { clipNote, emptyNotes, mergeNote, type GameMode, type NotesFile, type NotesView } from './notes.js';
import type { Capabilities, ClientMsg, HostMsg } from './protocol.js';

interface Peer {
  link: Link;
  unsubscribe: () => void;
  playerId?: string;
  name?: string;
  colour?: string;
  caps?: Capabilities;
  seat: SeatId | null;
  /** The notepads last sent, so nothing is sent twice. */
  sentNotes?: string;
}

/** An AI player sitting at the table. It plays through the host like anyone else. */
export interface SeatPlayer {
  /** What it is, for the table to seat it again after a reload. */
  kind: string;
  name: string;
  /** True when it reads its notepad before each move, so a person's edits reach it. */
  readsNotes: boolean;
  /** Choose an answer. `pad` is its notepad now; `notes` its notepad afterwards; `why` one plain sentence. */
  decide(session: Session, seat: SeatId, pad: string): Promise<{ answer: Answer; notes?: string; why?: string }>;
}

interface Seated {
  player: SeatPlayer;
  thinking: boolean;
  error: string | null;
}

export interface HostOptions {
  /** Notepads and kind of game from an earlier run (see exportNotes). */
  notes?: NotesFile;
  /** Kind of game for a new table (default learning). */
  mode?: GameMode;
  /** Called after every notepad change, for persistence beside the game. */
  persistNotes?: (file: NotesFile) => void;
  /** Milliseconds an AI player waits before moving, so people can follow (default 0). */
  aiPause?: number;
  /** Called after every change with a save file, for persistence (IndexedDB on the table). */
  persist?: (file: SaveFile) => void;
  /** Seat owners from an earlier run (see exportOwners), so phones get their seats back after the table reloads. */
  owners?: Record<SeatId, SeatOwner>;
}

export interface SeatOwner {
  playerId: string;
  name: string;
  colour?: string;
  /** An AI plays this seat from its own app (the seat connector). */
  ai?: boolean;
}

export interface SeatInfo {
  seat: SeatId;
  playerId: string | null;
  name: string | null;
  colour: string | null;
  connected: boolean;
  /** Set when an AI player sits here. */
  ai: { kind: string; thinking: boolean; error: string | null } | null;
}

export class TableHost {
  readonly session: Session;
  private peers = new Map<string, Peer>();
  /** Seat ownership survives disconnects, so a phone that sleeps gets its seat back. */
  private owners = new Map<SeatId, SeatOwner>();
  private listeners = new Set<() => void>();
  private noteListeners = new Set<() => void>();
  private notes: NotesFile;
  private ais = new Map<SeatId, Seated>();
  /** Goes up on every take-back: an AI's answer to an undone position is dropped. */
  private epoch = 0;
  private closed = false;

  constructor(game: Session | { pack: GamePack; seats: number; seed: string }, private readonly opts: HostOptions = {}) {
    this.session = game instanceof Session ? game : new Session(game.pack, game.seed, game.seats);
    for (const [seat, o] of Object.entries(opts.owners ?? {})) if (this.session.state.seats.includes(seat)) this.owners.set(seat, o);
    this.notes = opts.notes ? structuredClone(opts.notes) : emptyNotes(opts.mode);
  }

  /** Stop for good: AI players stop playing and no device is answered. */
  close(): void {
    this.closed = true;
    this.listeners.clear();
    this.noteListeners.clear();
    for (const id of [...this.peers.keys()]) this.disconnect(id);
  }

  /** Who holds which seat, for saving alongside the game. */
  exportOwners(): Record<SeatId, SeatOwner> {
    return Object.fromEntries(this.owners);
  }

  /** Free a seat (a player left for good); the next new device takes it. */
  releaseSeat(seat: SeatId): void {
    this.owners.delete(seat);
    if (this.ais.delete(seat)) {
      delete this.notes.ai[seat];
      for (const p of this.peers.values()) if (p.playerId) this.sendView(p);
    }
    for (const [id, p] of this.peers) if (p.seat === seat) this.disconnect(id);
    this.changed(false);
    this.notesChanged();
  }

  // ---- AI players ---------------------------------------------------------------

  /** Seat an AI player in a free seat. Its notepad carries over when the table is reopened with saved notes. */
  seatPlayer(seat: SeatId, player: SeatPlayer): boolean {
    if (!this.session.state.seats.includes(seat) || this.owners.has(seat) || this.ais.has(seat)) return false;
    this.ais.set(seat, { player, thinking: false, error: null });
    this.notes.ai[seat] ??= '';
    for (const p of this.peers.values()) if (p.playerId) this.sendView(p);
    this.changed(false);
    this.notesChanged();
    this.wakePlayers();
    return true;
  }

  /** Let an AI player that stopped on an error (network, no key) try again. */
  retryPlayer(seat: SeatId): void {
    const ai = this.ais.get(seat);
    if (!ai) return;
    ai.error = null;
    this.changed(false);
    this.wakePlayers();
  }

  private toMove(seat: SeatId): boolean {
    return !this.session.over && this.session.state.prompts.some((p) => p.seat === seat);
  }

  private wakePlayers(): void {
    if (this.closed) return;
    for (const [seat, ai] of this.ais) if (!ai.thinking && !ai.error && this.toMove(seat)) void this.think(seat, ai);
  }

  private async think(seat: SeatId, ai: Seated): Promise<void> {
    ai.thinking = true;
    const stale = (epoch: number) => this.closed || this.ais.get(seat) !== ai || epoch !== this.epoch || !this.toMove(seat);
    let played = false;
    try {
      const epoch = this.epoch;
      await new Promise((ok) => setTimeout(ok, this.opts.aiPause ?? 0));
      if (stale(epoch)) return;
      const pad = this.notes.ai[seat] ?? '';
      const d = await ai.player.decide(this.session, seat, pad);
      if (stale(epoch)) return;
      const move = this.session.history.length + 1;
      this.session.answer({ ...d.answer, seat });
      played = true;
      // A player that keeps no notes of its own leaves a short record of its reasons instead.
      const next = ai.player.readsNotes ? (d.notes ?? pad) : d.why ? [...pad.split('\n').filter(Boolean), `Move ${move}: ${d.why}`].slice(-12).join('\n') : pad;
      // Someone may have typed over the notepad while it was thinking: their lines stay for its next turn.
      const now = this.notes.ai[seat] ?? '';
      this.notes.ai[seat] = clipNote(mergeNote(pad, now, next === pad ? now : next), true);
    } catch (e) {
      ai.error = e instanceof Error ? e.message : String(e);
    } finally {
      ai.thinking = false;
      if (!this.closed) {
        if (played) this.notesChanged();
        this.changed(played);
        this.wakePlayers();
      }
    }
  }

  // ---- notepads -----------------------------------------------------------------

  get mode(): GameMode {
    return this.notes.mode;
  }

  /** A competition game under way cannot be turned into a learning game: that would open notes made in confidence. */
  canSetMode(mode: GameMode): boolean {
    return mode === this.notes.mode || mode === 'competition' || !this.session.history.length || this.session.over;
  }

  setMode(mode: GameMode): boolean {
    if (!this.canSetMode(mode)) return false;
    this.notes.mode = mode;
    // Sharing ends with a competition game; going back to learning does not quietly reopen anyone's notes.
    if (mode === 'competition') for (const n of Object.values(this.notes.people)) n.shared = false;
    this.notesChanged();
    this.changed(false);
    return true;
  }

  exportNotes(): NotesFile {
    return structuredClone(this.notes);
  }

  /** Called whenever a notepad or the kind of game changes. */
  onNotes(cb: () => void): () => void {
    this.noteListeners.add(cb);
    return () => this.noteListeners.delete(cb);
  }

  /** The notepads a seat may read; with no seat, what may be shown to everyone (the table screen, watchers). */
  notesFor(seat: SeatId | null): NotesView {
    const { mode, people, ai } = this.notes;
    const me = seat ? this.owners.get(seat) : undefined;
    const mine = me && people[me.playerId];
    const others: NotesView['others'] = [];
    if (mode === 'learning') {
      for (const s of this.session.state.seats) {
        if (s === seat) continue;
        const bot = this.ais.get(s);
        const who = this.owners.get(s);
        const note = who && people[who.playerId];
        if (bot) others.push({ seat: s, ai: true, text: ai[s] ?? '', editable: bot.player.readsNotes });
        // An AI that joined from its own app: its notes are open like any AI player's, and it reads them each turn.
        else if (who?.ai) others.push({ seat: s, ai: true, text: note?.text ?? '', editable: true });
        else if (note?.shared) others.push({ seat: s, ai: false, text: note.text, editable: false });
      }
    }
    return { mode, own: me ? { text: mine?.text ?? '', shared: mine?.shared ?? false } : null, others };
  }

  /** Type over an AI player's notepad, as a suggestion it reads on its next turn. Learning games only. */
  editPlayerNotes(seat: SeatId, text: string, base?: string): boolean {
    if (this.notes.mode !== 'learning') return false;
    const edited = (now: string) => (base === undefined || base === now ? clipNote(text) : clipNote(mergeNote(base, text, now), true));
    const guest = this.owners.get(seat);
    if (guest?.ai) {
      const note = (this.notes.people[guest.playerId] ??= { text: '', shared: false });
      note.text = edited(note.text);
    } else if (this.ais.get(seat)?.player.readsNotes) this.notes.ai[seat] = edited(this.notes.ai[seat] ?? '');
    else return false;
    this.notesChanged();
    return true;
  }

  private sendNotes(peer: Peer, always = false): void {
    if (!peer.playerId) return;
    const notes = this.notesFor(peer.seat);
    const key = JSON.stringify(notes);
    if (!always && key === peer.sentNotes) return;
    peer.sentNotes = key;
    this.send(peer, { t: 'notes', notes });
  }

  private notesChanged(): void {
    for (const p of this.peers.values()) this.sendNotes(p);
    this.opts.persistNotes?.(this.exportNotes());
    for (const l of this.noteListeners) l();
  }

  /** A person's own notepad, made when first written to. */
  private ownNote(peer: Peer) {
    const who = peer.seat && this.owners.get(peer.seat);
    return who ? (this.notes.people[who.playerId] ??= { text: '', shared: false }) : null;
  }

  // ---- devices ------------------------------------------------------------------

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
      const ai = this.ais.get(seat);
      if (ai) return { seat, playerId: null, name: ai.player.name, colour: null, connected: true, ai: { kind: ai.player.kind, thinking: ai.thinking, error: ai.error } };
      return { seat, playerId: o?.playerId ?? null, name: o?.name ?? null, colour: o?.colour ?? null, connected: connected.has(seat), ai: null };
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
    if (!this.session.takeBack(force)) return false;
    this.epoch++;
    // Go back past the AI players' answers too, else they would just play them again.
    const seats = () => this.session.state.prompts.map((p) => p.seat);
    while (seats().length && seats().every((s) => this.ais.has(s)) && this.session.takeBack(force));
    this.changed(true);
    return true;
  }

  private send(peer: Peer, msg: HostMsg): void {
    peer.link.send(msg);
  }

  private sendView(peer: Peer): void {
    const viewer: Viewer = peer.seat ?? TABLE;
    const view = this.session.view(viewer);
    const names = Object.fromEntries([...[...this.owners].map(([seat, o]) => [seat, o.name]), ...[...this.ais].map(([seat, a]) => [seat, a.player.name])]);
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
    if (gameChanged) this.wakePlayers();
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
      case 'note': {
        if (typeof msg.text !== 'string') return;
        if (msg.seat !== undefined) {
          const ok = !!peer.seat && this.editPlayerNotes(msg.seat, msg.text, typeof msg.base === 'string' ? msg.base : undefined);
          return ok ? undefined : this.sendNotes(peer, true);
        }
        const mine = this.ownNote(peer);
        if (!mine) return;
        mine.text = typeof msg.base === 'string' ? clipNote(mergeNote(msg.base, mine.text, msg.text), true) : clipNote(msg.text);
        this.sendNotes(peer, true);
        return this.notesChanged();
      }
      case 'share': {
        const mine = this.ownNote(peer);
        if (!mine) return;
        mine.shared = msg.shared === true && this.notes.mode === 'learning';
        this.sendNotes(peer, true);
        return this.notesChanged();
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
      const free = this.session.state.seats.filter((s) => !this.owners.has(s) && !this.ais.has(s));
      seat = msg.wantSeat && free.includes(msg.wantSeat) ? msg.wantSeat : (free[0] ?? null);
    }
    if (seat) this.owners.set(seat, { playerId: msg.playerId, name: msg.name, colour: msg.colour, ...(msg.ai === true ? { ai: true } : {}) });
    // A player can only be connected once: an older connection for the same player loses the seat.
    for (const [id, other] of this.peers) if (other !== peer && other.playerId === msg.playerId) this.disconnect(id);
    peer.seat = seat;
    const rt = this.session.rt;
    this.send(peer, { t: 'seat', seat, seats: [...this.session.state.seats], game: { pack: rt.graph.id, packVersion: rt.graph.version, packHash: rt.hash } });
    // Everyone gets a fresh view, so the new player's name shows on every device.
    for (const p of this.peers.values()) if (p.playerId) this.sendView(p);
    this.sendNotes(peer, true);
    this.changed(false);
    this.notesChanged();
  }
}
