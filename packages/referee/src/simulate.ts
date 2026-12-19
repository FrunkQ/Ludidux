// Playouts: bots play many games as plain code (no model, no tokens), every
// step is checked against the invariants, and the results are summarised in a
// report a designer can act on.

import { hashOf } from '@ludidux/graph';
import { applyAnswer, newGame, Runtime, type Answer, type GamePack, type GameState } from '@ludidux/core';
import { makeBot, type BotKind } from './bots.js';
import {
  checkBounds, checkConservation, checkEnding, checkProgress, checkSealed, checkSecrecy, type InvariantName, type Violation,
} from './invariants.js';

export interface SimOptions {
  seats: number;
  games: number;
  bots?: BotKind;
  /** Seed prefix; game i uses `${seed}-${i}`. */
  seed?: string;
  /** Check secrecy every N steps (1 = every step). Other invariants run every step. */
  secrecyEvery?: number;
  /** Check phones' sealed state every N steps (0 = never). Default: every 25th secrecy check (it is the slowest check). */
  sealedEvery?: number;
  /** Answers per game before it is reported as not terminating. */
  maxAnswers?: number;
  /** Stop collecting after this many failing games. */
  maxFailures?: number;
  /** Called after each game with the number of games played so far. */
  onProgress?: (gamesDone: number) => void;
}

export interface FailedGame {
  seed: string;
  seats: number;
  answers: number;
  violations: Violation[];
  /** Enough to replay the failure exactly. */
  replay: Answer[];
}

export interface SimReport {
  pack: string;
  packVersion: string;
  packHash: string;
  seats: number;
  games: number;
  bots: BotKind;
  ms: number;
  failures: number;
  byInvariant: Partial<Record<InvariantName, number>>;
  failed: FailedGame[];
  stats: {
    answers: { mean: number; min: number; max: number };
    turns: { mean: number; min: number; max: number };
    /** Share of games each seat position won (ties count for each winner). */
    winRateBySeat: Record<string, number>;
    tieRate: number;
    /** Times blocks tagged with each rule ran, over all games. */
    ruleFires: Record<string, number>;
    rulesNeverFired: string[];
    /** Times each component slot was chosen in a prompt. */
    choices: Record<string, number>;
    /** For each slot: how many (game, seat) pairs chose it at least once, and how many of those seats won. */
    slotWins: Record<string, { n: number; wins: number }>;
    /** Mean share of seats that win a game (1 / seats without ties): the baseline for slotWins. */
    baseWinShare: number;
  };
}

function spread(xs: number[]) {
  if (!xs.length) return { mean: 0, min: 0, max: 0 };
  return { mean: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10, min: Math.min(...xs), max: Math.max(...xs) };
}

/** Play one game from a seed with the given answers, for the determinism check and for replays. */
export function replay(rt: Runtime, seed: string, seats: number, answers: Answer[]): GameState {
  const s = newGame(rt, seed, seats);
  for (const a of answers) applyAnswer(rt, s, a);
  return s;
}

export function simulate(pack: GamePack, opts: SimOptions): SimReport {
  const rt = new Runtime(pack, { checkHookPurity: true });
  const bots = opts.bots ?? 'random';
  const seedBase = opts.seed ?? 'ref';
  const secrecyEvery = opts.secrecyEvery ?? 1;
  const sealedEvery = opts.sealedEvery ?? secrecyEvery * 25;
  const maxAnswers = opts.maxAnswers ?? 5000;
  const maxFailures = opts.maxFailures ?? 20;
  const started = Date.now();

  const failed: FailedGame[] = [];
  const byInvariant: Partial<Record<InvariantName, number>> = {};
  const answerCounts: number[] = [];
  const turnCounts: number[] = [];
  const wins: Record<string, number> = {};
  const ruleFires: Record<string, number> = {};
  const choices: Record<string, number> = {};
  const slotWins: Record<string, { n: number; wins: number }> = {};
  let winnerSeats = 0;
  let ties = 0;
  let failures = 0;

  for (let g = 0; g < opts.games; g++) {
    const seed = `${seedBase}-${opts.seats}-${g}`;
    const answers: Answer[] = [];
    const chose = new Map<string, Set<string>>(); // seat -> slots chosen this game
    const violations: Violation[] = [];
    const add = (vs: Violation[]) => {
      for (const v of vs) if (violations.length < 10) violations.push(v);
    };
    let s: GameState | null = null;
    try {
      s = newGame(rt, seed, opts.seats);
      const botsBySeat = Object.fromEntries(s.seats.map((x) => [x, makeBot(bots, `${seed}:${x}`)]));
      let logChecked = 0;
      let step = 0;
      const check = () => {
        add(checkConservation(rt, s!));
        add(checkBounds(rt, s!));
        add(checkProgress(s!));
        if (step % secrecyEvery === 0 || s!.result) {
          add(checkSecrecy(rt, s!, logChecked));
          logChecked = s!.log.length;
          if (sealedEvery && step % sealedEvery === 0) add(checkSealed(rt, s!, `${seed}:${step}`));
        }
      };
      check();
      while (!s.result && violations.length === 0) {
        if (answers.length >= maxAnswers) {
          add([{ invariant: 'termination', message: `no end after ${maxAnswers} answers` }]);
          break;
        }
        const seat = s.prompts[0].seat;
        const a = botsBySeat[seat].choose(rt, s, seat);
        const p = s.prompts.find((x) => x.id === a.prompt);
        const legal = !!p && p.seat === seat && p.options.some((o) => hashOf(o) === hashOf(a.choice));
        if (!legal) {
          add([{ invariant: 'legality', message: `bot answer ${JSON.stringify(a)} is not in the legal set` }]);
          break;
        }
        for (const id of Array.isArray(a.choice) ? a.choice : [a.choice]) {
          if (typeof id !== 'string' || !s.components[id]) continue;
          const slot = s.components[id].slot;
          choices[slot] = (choices[slot] ?? 0) + 1;
          if (!chose.has(seat)) chose.set(seat, new Set());
          chose.get(seat)!.add(slot);
        }
        applyAnswer(rt, s, a);
        answers.push(a);
        step++;
        check();
      }
      add(checkEnding(s, !!pack.cooperative));
      if (s.result && violations.length === 0) {
        const again = replay(rt, seed, opts.seats, answers);
        if (hashOf(again) !== hashOf(s)) add([{ invariant: 'determinism', message: 'replaying the answers from the seed gave a different final state' }]);
      }
    } catch (e) {
      add([{ invariant: 'engine', message: (e as Error).message }]);
    }

    opts.onProgress?.(g + 1);
    if (violations.length) {
      failures++;
      for (const v of violations) byInvariant[v.invariant] = (byInvariant[v.invariant] ?? 0) + 1;
      if (failed.length < maxFailures) failed.push({ seed, seats: opts.seats, answers: answers.length, violations, replay: answers });
      continue;
    }
    const st = s!;
    answerCounts.push(answers.length);
    turnCounts.push(st.log.filter((e) => e.op === 'event' && e.data.event === 'turn').length);
    for (const w of st.result!.winners) wins[w] = (wins[w] ?? 0) + 1;
    winnerSeats += st.result!.winners.length;
    for (const [seat, slots] of chose)
      for (const slot of slots) {
        const e = (slotWins[slot] ??= { n: 0, wins: 0 });
        e.n++;
        if (st.result!.winners.includes(seat)) e.wins++;
      }
    if (st.result!.winners.length > 1) ties++;
    for (const [rule, n] of Object.entries(st.fired)) ruleFires[rule] = (ruleFires[rule] ?? 0) + n;
  }

  const played = answerCounts.length || 1;
  const winRateBySeat = Object.fromEntries(
    Array.from({ length: opts.seats }, (_, i) => `s${i + 1}`).map((x) => [x, Math.round(((wins[x] ?? 0) / played) * 1000) / 1000]),
  );
  return {
    pack: rt.graph.id,
    packVersion: rt.graph.version,
    packHash: rt.hash,
    seats: opts.seats,
    games: opts.games,
    bots,
    ms: Date.now() - started,
    failures,
    byInvariant,
    failed,
    stats: {
      answers: spread(answerCounts),
      turns: spread(turnCounts),
      winRateBySeat,
      tieRate: Math.round((ties / played) * 1000) / 1000,
      ruleFires,
      rulesNeverFired: rt.graph.rules.map((r) => r.id).filter((id) => !ruleFires[id]),
      choices,
      slotWins,
      baseWinShare: Math.round((winnerSeats / played / opts.seats) * 1000) / 1000,
    },
  };
}
