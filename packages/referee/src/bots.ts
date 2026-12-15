// Referee bots. Random-legal finds crashes and dead ends; greedy plays one step
// ahead on a determinized copy (hidden components reshuffled), so it never uses
// information its seat does not have. Smarter search comes later.

import { keyedInt, type Json } from '@ludidux/graph';
import { applyAnswer, determinize, evaluate, legalAnswers, type Answer, type GameState, type Runtime, type SeatId } from '@ludidux/core';

export interface Bot {
  readonly name: string;
  choose(rt: Runtime, s: GameState, seat: SeatId): Answer;
}

/** A tiny deterministic stream for bot choices (bots are outside the game's own randomness). */
class BotRng {
  private n = 0;
  constructor(private readonly seed: string) {}
  int(max: number): number {
    return keyedInt(this.seed, 'bot', this.n++, max);
  }
}

export function randomBot(seed: string): Bot {
  const rng = new BotRng(seed);
  return {
    name: 'random',
    choose(_rt, s, seat) {
      const legal = legalAnswers(s, seat);
      return legal[rng.int(legal.length)];
    },
  };
}

/** Value of a position for a seat: the pack's evaluate expression, else its score counter. */
export function seatValue(rt: Runtime, s: GameState, seat: SeatId): number {
  if (s.result) {
    if (s.result.winners.includes(seat)) return 1_000_000;
    return -1_000_000;
  }
  if (rt.graph.evaluate) return evaluate(rt, s, rt.graph.evaluate, { frames: [{ env: { seat } }] }) as number;
  const sc = rt.graph.scoreCounter;
  const v = sc ? (s.counters[`${sc}@${seat}`] ?? 0) : 0;
  return rt.graph.lowScoreWins ? -v : v;
}

export function greedyBot(seed: string, samples = 2): Bot {
  const rng = new BotRng(seed);
  let call = 0;
  return {
    name: 'greedy',
    choose(rt, s, seat) {
      const legal = legalAnswers(s, seat);
      if (legal.length === 1) return legal[0];
      call++;
      let bestScore = -Infinity;
      let best: Answer[] = [];
      for (const a of legal) {
        let total = 0;
        for (let k = 0; k < samples; k++) {
          const d = determinize(s, seat, `${seed}:${call}:${k}`);
          try {
            applyAnswer(rt, d, a);
          } catch {
            total -= 1_000_000;
            continue;
          }
          const mine = seatValue(rt, d, seat);
          const others = d.seats.filter((x) => x !== seat).map((x) => seatValue(rt, d, x));
          total += mine - (others.length ? Math.max(...others) : 0);
        }
        if (total > bestScore) {
          bestScore = total;
          best = [a];
        } else if (total === bestScore) best.push(a);
      }
      return best[rng.int(best.length)];
    },
  };
}

export type BotKind = 'random' | 'greedy';
export function makeBot(kind: BotKind, seed: string): Bot {
  return kind === 'greedy' ? greedyBot(seed) : randomBot(seed);
}

export type { Json };
