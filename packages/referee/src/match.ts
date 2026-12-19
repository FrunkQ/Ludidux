// One game, move by move, with each player's reasons kept: what the workbench's
// game viewer shows and what an AI player is developed against. Players may
// answer at once (built-in) or later (a model call); bulk playouts use
// simulate.ts, which records games the same way for the first few it plays.

import type { Json } from '@ludidux/graph';
import { applyAnswer, newGame, Runtime, type Answer, type GamePack, type GameResult, type GameState, type LegacyEntry, type SeatId } from '@ludidux/core';
import { describeChoice, makePlayer, type Player, type Thought } from './players.js';

export interface MoveRecord {
  /** Answer index (0 = first answer of the game). */
  n: number;
  seat: SeatId;
  /** Player kind id that answered. */
  player: string;
  /** The prompt's label (or its kind) and rule. */
  prompt: string;
  rule?: string;
  options: number;
  choice: Json;
  /** The choice in plain words. */
  said: string;
  why?: Thought;
  /** Time the player took, in milliseconds. */
  ms: number;
}

export interface GameRecord {
  pack: string;
  packHash: string;
  seed: string;
  seats: number;
  /** Player kind id per seat. */
  players: Record<SeatId, string>;
  answers: Answer[];
  moves: MoveRecord[];
  start?: LegacyEntry[];
  result?: GameResult;
  /** Set when the game stopped on an error or ran too long. */
  error?: string;
}

/** Players for a game's seats: kind ids per seat (cycled when shorter), turned by `turn` places so each kind sits in each seat across games. */
export function seatPlayers(kinds: readonly string[], seats: SeatId[], turn = 0): Record<SeatId, string> {
  return Object.fromEntries(seats.map((seat, i) => [seat, kinds[(i + turn) % kinds.length]]));
}

/** The move record for a decision, made from the state before the answer is applied. */
export function moveRecord(s: GameState, n: number, seat: SeatId, player: string, answer: Answer, why: Thought | undefined, ms: number): MoveRecord {
  const p = s.prompts.find((x) => x.id === answer.prompt);
  const said = describeChoice(s, answer.choice);
  const w = why ? { ...why, ...(why.considered ? { considered: why.considered.map((c) => ({ ...c, said: c.said ?? describeChoice(s, c.choice) })) } : {}) } : undefined;
  return { n, seat, player, prompt: p?.label ?? p?.kind ?? '?', ...(p?.rule ? { rule: p.rule } : {}), options: p?.options.length ?? 0, choice: answer.choice, said, ...(w ? { why: w } : {}), ms };
}

export interface MatchOptions {
  seed: string;
  seats: number;
  /** Player kind ids per seat (cycled), or ready-made players. */
  players: readonly (string | Player)[];
  maxAnswers?: number;
  start?: LegacyEntry[];
  /** Called after each move (for live viewing). */
  onMove?: (m: MoveRecord, s: GameState) => void;
}

/** Plays one game to the end, keeping every move and the reason given for it. */
export async function playMatch(pack: GamePack | Runtime, o: MatchOptions): Promise<GameRecord> {
  const rt = pack instanceof Runtime ? pack : new Runtime(pack);
  const s = newGame(rt, o.seed, o.seats, { start: o.start ?? [] });
  const bySeat: Record<SeatId, Player> = {};
  const names: Record<SeatId, string> = {};
  s.seats.forEach((seat, i) => {
    const k = o.players[i % o.players.length];
    bySeat[seat] = typeof k === 'string' ? makePlayer(k, `${o.seed}:${seat}`) : k;
    names[seat] = typeof k === 'string' ? k : k.name;
  });
  const rec: GameRecord = { pack: rt.graph.id, packHash: rt.hash, seed: o.seed, seats: o.seats, players: names, answers: [], moves: [], ...(o.start?.length ? { start: o.start } : {}) };
  const max = o.maxAnswers ?? 5000;
  try {
    while (!s.result) {
      if (rec.answers.length >= max) {
        rec.error = `no end after ${max} answers`;
        break;
      }
      const seat = s.prompts[0].seat;
      const t0 = Date.now();
      const d = await bySeat[seat].decide(rt, s, seat);
      const m = moveRecord(s, rec.answers.length, seat, names[seat], d.answer, d.why, Date.now() - t0);
      applyAnswer(rt, s, d.answer);
      rec.answers.push(d.answer);
      rec.moves.push(m);
      o.onMove?.(m, s);
    }
  } catch (e) {
    rec.error = (e as Error).message;
  }
  if (s.result) rec.result = s.result;
  return rec;
}

/**
 * A game record rebuilt from its answers alone (a failed playout, a saved game):
 * every move in plain words, no reasons. Stops at the first answer that fails,
 * noting the error, so a broken game can still be watched up to the break.
 */
export function recordFromAnswers(pack: GamePack | Runtime, seed: string, seats: number, answers: readonly Answer[], o: { players?: Record<SeatId, string>; start?: LegacyEntry[]; error?: string } = {}): GameRecord {
  const rt = pack instanceof Runtime ? pack : new Runtime(pack);
  const s = newGame(rt, seed, seats, { start: o.start ?? [] });
  const players = o.players ?? Object.fromEntries(s.seats.map((x) => [x, '?']));
  const rec: GameRecord = { pack: rt.graph.id, packHash: rt.hash, seed, seats, players, answers: [], moves: [], ...(o.start?.length ? { start: o.start } : {}), ...(o.error ? { error: o.error } : {}) };
  for (const a of answers) {
    const m = moveRecord(s, rec.answers.length, a.seat, players[a.seat] ?? '?', a, undefined, 0);
    rec.moves.push(m);
    rec.answers.push(a);
    try {
      applyAnswer(rt, s, a);
    } catch (e) {
      rec.error = `${o.error ? `${o.error}; ` : ''}answer ${m.n + 1} failed: ${(e as Error).message}`;
      break;
    }
  }
  if (s.result) rec.result = s.result;
  return rec;
}
