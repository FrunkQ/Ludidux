// One move for a player seated at a real table, from the table's save file. The
// table page asks a worker (built-in players) or the local workbench (model
// players, whose keys stay there), so the page never freezes and never holds a
// key. The notepad travels with each question: the table owns it, and whatever a
// person typed into it is what the player reads.

import { Session, type Answer, type GamePack, type SaveFile, type SeatId } from '@ludidux/core';
import { makePlayer, type Player } from './players.js';

export interface MoveRequest {
  file: SaveFile;
  seat: SeatId;
  /** Player kind id. */
  kind: string;
  notes: string;
}

export interface MoveReply {
  answer: Answer;
  why?: string;
  /** The notepad afterwards, for players that keep one. */
  notes?: string;
}

/** Keeps each seat's player between its moves (some remember small things, such as the order they looked at options). */
export class SeatedPlayers {
  private players = new Map<string, Player>();

  async move(pack: GamePack, q: MoveRequest): Promise<MoveReply> {
    const s = Session.load(pack, q.file);
    const key = `${q.file.pack}:${q.file.seed}:${q.seat}:${q.kind}`;
    let p = this.players.get(key);
    if (!p) {
      if (this.players.size >= 40) this.players.clear();
      this.players.set(key, (p = makePlayer(q.kind, `${q.file.seed}:${q.seat}`)));
    }
    p.notepad?.set(q.notes);
    const d = await p.decide(s.rt, s.state, q.seat);
    return { answer: d.answer, ...(d.why ? { why: d.why.summary } : {}), ...(p.notepad ? { notes: p.notepad.get() } : {}) };
  }
}
