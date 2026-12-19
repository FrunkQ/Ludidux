// A host-side session: the authoritative game, its answer history, take-back
// and save/resume. The table app (Shell) and tests drive games through this.

import { canonical, hashOf, type Json } from '@ludidux/graph';
import { applyAnswer, legalAnswers, newGame, reopenPrompts } from './interpreter.js';
import { Runtime, type RuntimeOptions } from './runtime.js';
import type { Answer, GamePack, GameState, LegacyEntry, SeatId, Viewer } from './types.js';
import { view, type SeatView } from './view.js';

export interface SaveFile {
  format: 'ludidux.save';
  formatVersion: 1;
  pack: string;
  packVersion: string;
  packHash: string;
  seats: number;
  seed: string;
  answers: Answer[];
  state: GameState;
  /** The legacy start the game was laid over (a campaign's permanent log), if any. */
  start?: LegacyEntry[];
}

export class Session {
  readonly rt: Runtime;
  private _state: GameState;
  private readonly seed: string;
  private readonly seatCount: number;
  private readonly start: LegacyEntry[];
  private answers: Answer[] = [];
  private snapshots: string[] = [];

  /** `start`: a legacy campaign's permanent log, laid over the pack before the game begins. */
  constructor(pack: GamePack | Runtime, seed: string, seats: number, options?: RuntimeOptions, start: readonly LegacyEntry[] = []) {
    this.rt = pack instanceof Runtime ? pack : new Runtime(pack, options);
    this.seed = seed;
    this.seatCount = seats;
    this.start = structuredClone([...start]);
    this._state = newGame(this.rt, seed, seats, { start: this.start });
  }

  get state(): Readonly<GameState> {
    return this._state;
  }
  get over(): boolean {
    return this._state.result !== null;
  }
  get history(): readonly Answer[] {
    return this.answers;
  }

  legal(seat: SeatId): Answer[] {
    return legalAnswers(this._state, seat);
  }

  view(viewer: Viewer): SeatView {
    return view(this.rt, this._state, viewer);
  }

  answer(a: Answer): void {
    const before = JSON.stringify(this._state);
    applyAnswer(this.rt, this._state, a); // throws before mutating if illegal
    this.snapshots.push(before);
    this.answers.push(a);
  }

  /**
   * Take back the last answer, allowed only when nothing hidden was revealed and
   * no randomness was used since it. Otherwise it needs a table vote (force).
   */
  canTakeBack(): boolean {
    return this.answers.length > 0 && this._state.irreversibleAtV < this._state.v;
  }

  takeBack(force = false): boolean {
    if (!this.answers.length || (!force && !this.canTakeBack())) return false;
    this._state = JSON.parse(this.snapshots.pop()!) as GameState;
    this.answers.pop();
    return true;
  }

  /** Re-ask open prompts after the state was changed outside the rules (test rigging only). */
  reopenPrompts(): void {
    reopenPrompts(this.rt, this._state);
  }

  /** Direct access for test rigging. Changing it bypasses the rules and the log. */
  get mutableStateForTests(): GameState {
    return this._state;
  }

  hash(): string {
    return hashOf(this._state);
  }

  save(): SaveFile {
    return {
      format: 'ludidux.save',
      formatVersion: 1,
      pack: this.rt.graph.id,
      packVersion: this.rt.graph.version,
      packHash: this.rt.hash,
      seats: this.seatCount,
      seed: this.seed,
      answers: [...this.answers],
      state: JSON.parse(canonical(this._state)) as GameState,
      ...(this.start.length ? { start: structuredClone(this.start) } : {}),
    };
  }

  /** Resume from a save. The answer list is replayed from the seed and must reproduce the saved state exactly. */
  static load(pack: GamePack | Runtime, file: SaveFile, options?: RuntimeOptions): Session {
    const s = new Session(pack, file.seed, file.seats, options, file.start ?? []);
    if (s.rt.hash !== file.packHash) throw new Error(`save was made with a different version of pack ${file.pack}`);
    for (const a of file.answers) s.answer(a);
    if (hashOf(s._state) !== hashOf(file.state as unknown as Json)) throw new Error('replaying the save did not reproduce its state');
    return s;
  }
}
