// Pluggable players. A player is anything that answers a prompt for a seat; it
// may also say why, in plain words, so a person can open any move and read the
// reasoning ("Why did you do that?"). Bulk playouts use the fast built-in
// players (plain code, no model, no tokens); a model-backed or search player
// registers here the same way and may answer asynchronously (see match.ts).

import type { Json } from '@ludidux/graph';
import { keyedInt } from '@ludidux/graph';
import { applyAnswer, determinize, legalAnswers, type Answer, type GameState, type Runtime, type SeatId } from '@ludidux/core';
import { randomBot, seatValue, type Bot } from './bots.js';

/** One option a player weighed, with its score (higher is better for the player). */
export interface Considered {
  choice: Json;
  score: number;
  /** The choice in plain words (filled in when a game is recorded). */
  said?: string;
  /** Optional words on this option. */
  note?: string;
}

/** Why a player made a move. `summary` is one plain sentence; the rest is detail for the curious. */
export interface Thought {
  summary: string;
  considered?: Considered[];
  /** Free text from a player that thinks in words (e.g. a model), shown as is. */
  notes?: string;
  /**
   * The seat's notepad after this move: private notes on its plan, what earlier turns
   * set up and what it expects the others to do. The same notepad a person at that
   * seat can keep; an AI seat writes its own there, so a learner can open it.
   */
  pad?: string;
}

export interface Decision {
  answer: Answer;
  why?: Thought;
}

/** A player that may also explain itself and may answer later (a model call). */
export interface Player {
  readonly name: string;
  decide(rt: Runtime, s: GameState, seat: SeatId): Decision | Promise<Decision>;
  /**
   * The seat's notepad, for players that keep one. Private to the seat: the table
   * shows it to others only when the seat allows it or in a learning game, never in a
   * competition game. In a learning game a person may type over it or add lines; the
   * player reads the edited notepad on its next turn, so a person can suggest strategy.
   */
  notepad?: { get(): string; set(text: string): void };
}

/** What the workbench lists: an id, a label, a line on what it does, and how to make one. */
export interface PlayerKind {
  id: string;
  label: string;
  about: string;
  /** True when it answers at once (usable in bulk playouts); false for players that wait on a model. */
  sync: boolean;
  /** Costs money per move (a paid model). The workbench asks before running one. */
  paid?: boolean;
  make(seed: string): Player;
}

/** Plain words for a choice: component ids become their slot (with copy number when there are copies). */
export function describeChoice(s: GameState, choice: Json): string {
  if (Array.isArray(choice)) return choice.length ? choice.map((c) => describeChoice(s, c)).join(' + ') : 'nothing';
  if (typeof choice === 'string' && s.components[choice]) return s.components[choice].slot;
  if (choice === null) return 'pass';
  if (typeof choice === 'object') return JSON.stringify(choice);
  return String(choice);
}

const signed = (x: number) => (x > 0 ? `+${round(x)}` : round(x));
const round = (x: number) => String(Math.round(x * 100) / 100);

/** Wraps a plain bot (choose only) as a player with no reasons. */
export function fromBot(bot: Bot): Player {
  return { name: bot.name, decide: (rt, s, seat) => ({ answer: bot.choose(rt, s, seat) }) };
}

/** A sync player as a plain bot (its reasons dropped), for code that takes bots. */
export function asBot(p: Player): Bot {
  return {
    name: p.name,
    choose(rt, s, seat) {
      const d = p.decide(rt, s, seat);
      if (d instanceof Promise) throw new Error(`player ${p.name} answers asynchronously; use playMatch`);
      return d.answer;
    },
  };
}

function randomPlayer(seed: string): Player {
  const bot = randomBot(seed);
  return {
    name: 'random',
    decide(rt, s, seat) {
      const n = legalAnswers(s, seat).length;
      const answer = bot.choose(rt, s, seat);
      return { answer, why: { summary: n === 1 ? 'Only one legal move.' : `Picked at random from ${n} legal moves.` } };
    },
  };
}

/**
 * Looks one move ahead: for each legal move, plays it on a few guesses of the
 * hidden components (never the real ones) and scores the result as its own
 * value minus the best other seat's. Says which move won and by how much.
 */
function greedyPlayer(seed: string, samples: number, name: string): Player {
  let call = 0;
  let n = 0;
  return {
    name,
    decide(rt, s, seat) {
      const legal = legalAnswers(s, seat);
      if (legal.length === 1) return { answer: legal[0], why: { summary: 'Only one legal move.' } };
      call++;
      const considered: Considered[] = [];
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
        considered.push({ choice: a.choice, score: total / samples });
      }
      const top = Math.max(...considered.map((c) => c.score));
      const best = considered.map((c, i) => [c, i] as const).filter(([c]) => c.score === top);
      const [pick, at] = best[keyedInt(seed, 'bot', n++, best.length)];
      const ranked = [...considered].sort((a, b) => b.score - a.score);
      const next = ranked.find((c) => c.score < top);
      const what = describeChoice(s, pick.choice);
      const hidden = samples > 1 ? ` (averaged over ${samples} guesses of the hidden components)` : '';
      let summary: string;
      if (Math.abs(top) >= 1_000_000) summary = top > 0 ? `${what} wins the game at once.` : `Every move loses or breaks; took ${what}.`;
      else if (best.length === legal.length) summary = `No move looked better one step ahead${hidden}; picked ${what} at random from ${legal.length}.`;
      else if (best.length > 1) summary = `${best.length} moves tied best at ${signed(top)} against the leading opponent${hidden}; picked ${what} among them.`;
      else summary = `${what} looked best one step ahead: ${signed(top)} against the leading opponent, next best ${next ? `${describeChoice(s, next.choice)} at ${signed(next.score)}` : 'none'}${hidden}.`;
      return { answer: legal[at], why: { summary, considered: ranked } };
    },
  };
}

/** Always the first legal option: a fixed, predictable baseline. */
function firstPlayer(): Player {
  return {
    name: 'first',
    decide(_rt, s, seat) {
      const legal = legalAnswers(s, seat);
      return { answer: legal[0], why: { summary: legal.length === 1 ? 'Only one legal move.' : `Took the first of ${legal.length} legal moves, as always.` } };
    },
  };
}

const kinds = new Map<string, PlayerKind>();

/** Add a player kind (a model-backed player, a search player, a strategy-note player). Replaces one with the same id. */
export function registerPlayer(kind: PlayerKind): void {
  kinds.set(kind.id, kind);
}
export function playerKinds(): PlayerKind[] {
  return [...kinds.values()];
}
export function playerKind(id: string): PlayerKind {
  const k = kinds.get(id);
  if (!k) throw new Error(`no player kind "${id}" (known: ${[...kinds.keys()].join(', ')})`);
  return k;
}
export function makePlayer(id: string, seed: string): Player {
  return playerKind(id).make(seed);
}

registerPlayer({ id: 'random', label: 'Random', about: 'Any legal move, at random. Finds crashes and dead ends fastest.', sync: true, make: randomPlayer });
registerPlayer({ id: 'greedy', label: 'One step ahead', about: 'Tries every legal move one step ahead on two guesses of the hidden components and takes the best for its score against the leader.', sync: true, make: (seed) => greedyPlayer(seed, 2, 'greedy') });
registerPlayer({ id: 'greedy-careful', label: 'One step ahead, careful', about: 'As one step ahead, but averages eight guesses of the hidden components. Slower.', sync: true, make: (seed) => greedyPlayer(seed, 8, 'greedy-careful') });
registerPlayer({ id: 'first', label: 'Always the first option', about: 'Always takes the first legal option. A fixed baseline.', sync: true, make: firstPlayer });
