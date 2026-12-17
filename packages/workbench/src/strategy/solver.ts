// Exact solver for small two-seat games with no hidden information or dice,
// run on the real engine (so it judges the encoded rules, not a copy of them).
// Value is from the point of view of the seat to move: 1 win, 0 tie, -1 loss.

import { applyAnswer, legalAnswers, type Answer, type GameState, type Runtime, type SeatId } from '@ludidux/core';

export class Solver {
  private table = new Map<string, number>();
  constructor(private rt: Runtime, private key: (s: GameState) => string) {}

  /** Value of the position for `seat` (1 win, 0 tie, -1 loss) under perfect play by both. */
  value(s: GameState, seat: SeatId): number {
    if (s.result) {
      const w = s.result.winners;
      if (w.length !== 1) return 0;
      return w[0] === seat ? 1 : -1;
    }
    const mover = s.prompts[0].seat;
    const v = this.moverValue(s);
    return mover === seat ? v : -v;
  }

  private moverValue(s: GameState): number {
    const k = this.key(s);
    const hit = this.table.get(k);
    if (hit !== undefined) return hit;
    const mover = s.prompts[0].seat;
    let best = -2;
    for (const a of legalAnswers(s, mover)) {
      const v = this.value(this.after(s, a), mover);
      if (v > best) best = v;
      if (best === 1) break;
    }
    this.table.set(k, best);
    return best;
  }

  after(s: GameState, a: Answer): GameState {
    const d = structuredClone(s);
    applyAnswer(this.rt, d, a);
    return d;
  }

  /** Every legal answer with its value for the mover. */
  graded(s: GameState): { answer: Answer; value: number }[] {
    const mover = s.prompts[0].seat;
    return legalAnswers(s, mover).map((answer) => ({ answer, value: this.value(this.after(s, answer), mover) }));
  }
}
