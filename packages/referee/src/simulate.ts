// Playouts: bots play many games as plain code (no model, no tokens), every
// step is checked against the invariants, and the results are summarised in a
// report a designer can act on.

import { hashOf } from '@ludidux/graph';
import {
  addGame, applyAnswer, campaignStart, newCampaign, newGame, recordedEntries, Runtime, usesLegacy, type Answer, type Campaign, type GamePack, type GameState, type LegacyEntry,
} from '@ludidux/core';
import { makeBot, type BotKind } from './bots.js';
import { moveRecord, seatPlayers, type GameRecord } from './match.js';
import { makePlayer, playerKind, type Player } from './players.js';
import {
  checkBounds, checkConservation, checkEnding, checkProgress, checkSealed, checkSecrecy, firstDifference, type InvariantName, type Violation,
} from './invariants.js';

export interface SimOptions {
  seats: number;
  games: number;
  bots?: BotKind;
  /**
   * Player kind ids per seat (see players.ts), cycled when shorter; overrides
   * `bots`. Only players that answer at once can play bulk playouts.
   */
  players?: string[];
  /** Turn the players one seat each game, so every kind sits in every seat. */
  rotate?: boolean;
  /** Keep the first N games whole (every move and its reason) for the game viewer. */
  keep?: number;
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
  /**
   * Games per campaign for legacy packs: each game starts from the permanent
   * log the games before it in the same campaign recorded (1 = every game
   * starts fresh). Default 3 when the pack records legacy entries, else 1.
   */
  campaign?: number;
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
  /** The legacy start the game was laid over (from the earlier games of its campaign). */
  start?: LegacyEntry[];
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
  /** Player kinds that played, when `players` was given. */
  players?: string[];
  /** The first `keep` games, move by move, with reasons. */
  kept?: GameRecord[];
  /** For legacy packs: games per campaign, and entries each game recorded. */
  campaign?: { length: number; entries: { mean: number; min: number; max: number } };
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
    /** When `players` was given: games played and won (ties count for each winner) per player kind, over seat-games. */
    byPlayer?: Record<string, { seatGames: number; wins: number }>;
  };
}

function spread(xs: number[]) {
  if (!xs.length) return { mean: 0, min: 0, max: 0 };
  return { mean: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10, min: Math.min(...xs), max: Math.max(...xs) };
}

/** Play one game from a seed with the given answers, for the determinism check and for replays. */
export function replay(rt: Runtime, seed: string, seats: number, answers: Answer[], start: readonly LegacyEntry[] = []): GameState {
  const s = newGame(rt, seed, seats, { start });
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
  const campaignLength = Math.max(1, opts.campaign ?? (usesLegacy(rt) ? 3 : 1));
  let camp: Campaign = newCampaign(rt);
  const entryCounts: number[] = [];

  const failed: FailedGame[] = [];
  const byInvariant: Partial<Record<InvariantName, number>> = {};
  const answerCounts: number[] = [];
  const turnCounts: number[] = [];
  const wins: Record<string, number> = {};
  const ruleFires: Record<string, number> = {};
  const choices: Record<string, number> = {};
  const slotWins: Record<string, { n: number; wins: number }> = {};
  const byPlayer: Record<string, { seatGames: number; wins: number }> = {};
  const kept: GameRecord[] = [];
  if (opts.players) for (const k of opts.players) if (!playerKind(k).sync) throw new Error(`player "${k}" waits on a model; bulk playouts need players that answer at once`);
  let winnerSeats = 0;
  let ties = 0;
  let failures = 0;

  /**
   * Keep a finished game's legacy entries in the campaign, checking the
   * permanent log reads back exactly as recorded (components by slot and back).
   */
  const keepInCampaign = (rt: Runtime, s: GameState, seed: string, seats: number): Violation[] => {
    try {
      const before = camp.entries.length;
      camp = addGame(rt, camp, { seed, seats, state: s });
      const recorded = recordedEntries(s).map(({ vis: _vis, ...e }) => e);
      const back = campaignStart(rt, camp).slice(before);
      entryCounts.push(recorded.length);
      if (JSON.stringify(back) !== JSON.stringify(recorded)) return [{ invariant: 'campaign', message: `the campaign file did not read back what the game recorded. First difference: ${firstDifference(back, recorded)}` }];
      return [];
    } catch (e) {
      return [{ invariant: 'campaign', message: (e as Error).message }];
    }
  };

  for (let g = 0; g < opts.games; g++) {
    const seed = `${seedBase}-${opts.seats}-${g}`;
    const answers: Answer[] = [];
    const chose = new Map<string, Set<string>>(); // seat -> slots chosen this game
    const violations: Violation[] = [];
    const add = (vs: Violation[]) => {
      for (const v of vs) if (violations.length < 10) violations.push(v);
    };
    let s: GameState | null = null;
    if (g % campaignLength === 0) camp = newCampaign(rt);
    let start: LegacyEntry[] = [];
    try {
      start = campaignStart(rt, camp);
      s = newGame(rt, seed, opts.seats, { start });
      const kinds = opts.players ? seatPlayers(opts.players, s.seats, opts.rotate ? g : 0) : null;
      const playersBySeat: Record<string, Player> | null = kinds ? Object.fromEntries(s.seats.map((x) => [x, makePlayer(kinds[x], `${seed}:${x}`)])) : null;
      const botsBySeat = playersBySeat ? null : Object.fromEntries(s.seats.map((x) => [x, makeBot(bots, `${seed}:${x}`)]));
      const keepThis = g < (opts.keep ?? 0);
      const rec: GameRecord | null = keepThis ? { pack: rt.graph.id, packHash: rt.hash, seed, seats: opts.seats, players: kinds ?? Object.fromEntries(s.seats.map((x) => [x, bots])), answers, moves: [], ...(start.length ? { start } : {}) } : null;
      if (rec) kept.push(rec);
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
        let a: Answer;
        if (playersBySeat) {
          const t0 = rec ? Date.now() : 0;
          const d = playersBySeat[seat].decide(rt, s, seat);
          if (d instanceof Promise) throw new Error(`player ${playersBySeat[seat].name} answered asynchronously`);
          a = d.answer;
          if (rec) rec.moves.push(moveRecord(s, answers.length, seat, kinds![seat], a, d.why, Date.now() - t0));
        } else {
          a = botsBySeat![seat].choose(rt, s, seat);
          if (rec) rec.moves.push(moveRecord(s, answers.length, seat, bots, a, undefined, 0));
        }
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
        const again = replay(rt, seed, opts.seats, answers, start);
        if (hashOf(again) !== hashOf(s)) add([{ invariant: 'determinism', message: 'replaying the answers from the seed gave a different final state' }]);
      }
      if (campaignLength > 1 && s.result && violations.length === 0) add(keepInCampaign(rt, s, seed, opts.seats));
      if (kinds && s.result) {
        for (const x of s.seats) {
          const e = (byPlayer[kinds[x]] ??= { seatGames: 0, wins: 0 });
          e.seatGames++;
          if (s.result.winners.includes(x)) e.wins++;
        }
      }
    } catch (e) {
      add([{ invariant: 'engine', message: (e as Error).message }]);
    }
    const rec = kept.find((k) => k.seed === seed);
    if (rec) {
      if (s?.result) rec.result = s.result;
      if (violations.length) rec.error = violations.map((v) => `${v.invariant}: ${v.message}`).join('; ');
    }

    opts.onProgress?.(g + 1);
    if (violations.length) {
      failures++;
      for (const v of violations) byInvariant[v.invariant] = (byInvariant[v.invariant] ?? 0) + 1;
      if (failed.length < maxFailures) failed.push({ seed, seats: opts.seats, answers: answers.length, violations, replay: answers, ...(start.length ? { start } : {}) });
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
    ...(opts.players ? { players: opts.players } : {}),
    ...(kept.length ? { kept } : {}),
    ...(campaignLength > 1 ? { campaign: { length: campaignLength, entries: spread(entryCounts) } } : {}),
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
      ...(opts.players ? { byPlayer } : {}),
    },
  };
}
