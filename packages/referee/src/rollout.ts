// Rollout players: for each legal move, play it on several guesses of the hidden
// components (never the real ones), carry on with quick random moves for a while
// (or to the end), and keep the move whose results score best for this seat
// against the leading opponent. No model, no tokens; a plain search baseline for
// any pack, used to see how big a score plain search reaches.

import { keyedInt } from '@ludidux/graph';
import { applyAnswer, determinize, evaluate, legalAnswers, type GameState, type Runtime, type SeatId } from '@ludidux/core';
import { describeChoice, registerPlayer, type Considered, type Player } from './players.js';

/** A seat's score: the pack's score counter if it has one (even after the end), else its evaluate expression. */
export function scoreOf(rt: Runtime, s: GameState, seat: SeatId): number {
  const sc = rt.graph.scoreCounter;
  if (sc) {
    const v = s.counters[`${sc}@${seat}`] ?? 0;
    return rt.graph.lowScoreWins ? -v : v;
  }
  if (rt.graph.evaluate) return evaluate(rt, s, rt.graph.evaluate, { frames: [{ env: { seat } }] }) as number;
  return 0;
}

/** Score against the best other seat, plus a bonus for a finished game won. */
function standing(rt: Runtime, s: GameState, seat: SeatId): number {
  // Mid-game the pack's evaluate expression (its own idea of a good position) if it has one; at the end, the score.
  const val = (x: SeatId) => (!s.result && rt.graph.evaluate ? (evaluate(rt, s, rt.graph.evaluate, { frames: [{ env: { seat: x } }] }) as number) : scoreOf(rt, s, x));
  const mine = val(seat);
  const others = s.seats.filter((x) => x !== seat).map(val);
  const lead = mine - (others.length ? Math.max(...others) : 0);
  if (!s.result) return lead;
  return lead + (s.result.winners.includes(seat) ? (s.result.winners.length === s.seats.length ? 0 : 50) : -50);
}

export interface RolloutOptions {
  /** Guesses of the hidden components per move. */
  samples: number;
  /** Random answers played after the move (Infinity = to the end of the game). */
  depth: number;
  /**
   * Optional strategy nudge: a bonus for a move, judged from the state just before
   * and just after it (on one guess of the hidden components), added to the playout
   * score. This is how kept strategy notes steer the search: long-term value that
   * a few random moves cannot see. Reasons are shown in "Why?".
   */
  nudge?: Nudge;
}

/** Bonus for a move from the states before and after it, with the notes that gave it. */
/** What a nudge compares against: counters, where things are, the answer count, and tokens on components (owner marks). */
export type Before = Pick<GameState, 'counters' | 'where' | 'v'> & { marks?: Record<string, Record<string, number>> };
/** A light copy of the parts of a state a nudge compares. */
export function beforeOf(s: GameState): Before {
  const marks: Record<string, Record<string, number>> = {};
  for (const [id, c] of Object.entries(s.components)) if (c.marks) marks[id] = { ...c.marks };
  return { counters: { ...s.counters }, where: { ...s.where }, v: s.v, marks };
}
export type Nudge = (rt: Runtime, before: Before, after: GameState, seat: SeatId) => { value: number; reasons?: string[] };

export function rolloutPlayer(seed: string, o: RolloutOptions, name: string): Player {
  let call = 0;
  return {
    name,
    decide(rt, s, seat) {
      const legal = legalAnswers(s, seat);
      if (legal.length === 1) return { answer: legal[0], why: { summary: 'Only one legal move.' } };
      call++;
      const considered: Considered[] = [];
      const nudged: { value: number; reasons?: string[] }[] = [];
      legal.forEach((a) => {
        let total = 0;
        let bonus: { value: number; reasons?: string[] } = { value: 0 };
        for (let k = 0; k < o.samples; k++) {
          // The same guesses and the same random moves for every option (common random numbers),
          // so options are compared on equal footing rather than on luck.
          const key = `${seed}:${call}:${k}`;
          const d = determinize(s, seat, key);
          try {
            // The nudge compares the same guess before and after the move, so guessed hidden cards cancel out.
            const pre: Before | null = k === 0 && o.nudge ? beforeOf(d) : null;
            applyAnswer(rt, d, a);
            if (pre && o.nudge) bonus = o.nudge(rt, pre, d, seat);
            for (let step = 0; step < o.depth && !d.result; step++) {
              const who = d.prompts[0].seat;
              const opts = legalAnswers(d, who);
              applyAnswer(rt, d, opts[keyedInt(key, 'roll', step, opts.length)]);
            }
            total += standing(rt, d, seat);
          } catch {
            total -= 1_000;
          }
        }
        nudged.push(bonus);
        considered.push({ choice: a.choice, score: total / o.samples + bonus.value, ...(bonus.reasons?.length ? { note: bonus.reasons.join('; ') } : {}) });
      });
      const top = Math.max(...considered.map((c) => c.score));
      const best = considered.map((c, i) => [c, i] as const).filter(([c]) => c.score === top);
      const [pick, at] = best[keyedInt(seed, 'pick', call, best.length)];
      const ranked = [...considered].sort((a, b) => b.score - a.score);
      const next = ranked.find((c) => c.score < top);
      const how = o.depth === Infinity ? 'to the end' : `${o.depth} random moves on`;
      const why = nudged[at].reasons?.length ? ` Strategy notes: ${nudged[at].reasons!.join('; ')} (${nudged[at].value >= 0 ? '+' : ''}${nudged[at].value.toFixed(1)}).` : '';
      return {
        answer: legal[at],
        why: {
          summary: `${describeChoice(s, pick.choice)} did best over ${o.samples} quick playouts (${how}): ${top.toFixed(1)} against the leader${next ? `, next ${describeChoice(s, next.choice)} at ${next.score.toFixed(1)}` : ''}.${why}`,
          considered: ranked,
        },
      };
    },
  };
}

registerPlayer({ id: 'rollout', label: 'Quick playouts', about: 'Tries each legal move on 6 guesses of the hidden components, plays 10 random moves on, and keeps the move that scored best against the leader. Slow; no model.', sync: true, make: (seed) => rolloutPlayer(seed, { samples: 6, depth: 10 }, 'rollout') });
registerPlayer({ id: 'rollout-end', label: 'Playouts to the end', about: 'Tries each legal move on 8 guesses of the hidden components and plays random moves to the end of the game; keeps the move that finished best against the leader. Very slow; no model.', sync: true, make: (seed) => rolloutPlayer(seed, { samples: 8, depth: Infinity }, 'rollout-end') });
