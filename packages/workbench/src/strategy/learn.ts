// Strategy learning: a model plays a game, reads its own game records and writes
// strategy notes in plain English. New notes are kept only if the next batch of
// playouts scores at least as well as the best notes so far (Alex's rule:
// self-written notes stay only if they win more). An exact solver grades every
// move the model makes, but the model never sees the solver's grades: it learns
// from results alone.

import { keyedInt } from '@ludidux/graph';
import { legalAnswers, newGame, Runtime, type Answer, type GameState, type SeatId } from '@ludidux/core';
import { costOf, type Ledger, type ModelClient, type ModelReply, type ModelRequest } from '../pipeline/model.js';
import type { LearnGame } from './games.js';
import { Solver } from './solver.js';

export type OpponentKind = 'perfect' | 'random';

export interface MoveRecord {
  seat: SeatId;
  by: 'model' | 'opponent';
  choice: string;
  why?: string;
  /** Model moves: value kept (true) or thrown away (false), judged by the solver. */
  sound?: boolean;
  /** Model moves: the reply could not be read and a random legal move was used. */
  fallback?: boolean;
}

export interface GameRecord {
  side: SeatId;
  opponent: OpponentKind;
  moves: MoveRecord[];
  result: 'win' | 'tie' | 'loss';
  finalBoard: string;
}

export interface RoundReport {
  round: number;
  notes: string;
  /** Points per game: win 1, tie 0.5, loss 0. */
  score: number;
  soundMoves: number;
  modelMoves: number;
  fallbacks: number;
  table: Record<string, { win: number; tie: number; loss: number }>;
  kept: boolean;
  games: GameRecord[];
  usd: number;
}

export interface LearnOptions {
  game: LearnGame;
  model: ModelClient;
  ledger: Ledger;
  runId: string;
  rounds: number;
  /** Games per (side x opponent) cell each round. */
  gamesPerCell: number;
  /** Stop before any call that could take this run past this many dollars. */
  budgetUsd: number;
  effort?: ModelRequest['effort'];
  seed?: string;
  concurrency?: number;
  /** Show the model a table of results by opening over every game so far (default true). */
  evidence?: boolean;
  log?: (line: string) => void;
}

export interface LearnReport {
  game: string;
  model: string;
  runId: string;
  rounds: RoundReport[];
  bestNotes: string;
  bestRound: number;
  explanation: string;
  usd: number;
  stoppedEarly?: string;
}

const MOVE_SYSTEM = [
  'You are playing a two-player board game.',
  'If you have strategy notes, follow them. Think briefly.',
  'Reply with exactly two lines and nothing else:',
  'MOVE: <cell number>',
  'WHY: <one short plain-English reason>',
].join('\n');

const LEARN_SYSTEM = [
  'You are learning to play a board game well by playing it and studying your results.',
  'You write strategy notes for yourself. They must be plain English that a beginner could follow: no jargon, no code, no notation beyond cell numbers.',
].join('\n');

class BudgetStop extends Error {}

export async function learnStrategy(o: LearnOptions): Promise<LearnReport> {
  const rt = new Runtime(o.game.pack, {});
  const solver = new Solver(rt, o.game.key);
  const seed = o.seed ?? 'learn';
  const log = o.log ?? (() => {});
  let spent = 0;

  async function ask(req: ModelRequest): Promise<ModelReply> {
    o.ledger.check(o.model.model, req);
    if (spent > o.budgetUsd) throw new BudgetStop(`run budget $${o.budgetUsd} reached ($${spent.toFixed(4)})`);
    const reply = await o.model.call(req);
    o.ledger.record(o.runId, req, reply);
    spent += o.model.model === 'fake' ? 0 : costOf(reply.model, reply.tokens);
    return reply;
  }

  async function modelMove(s: GameState, seat: SeatId, notes: string, tag: string): Promise<MoveRecord> {
    const legal = legalAnswers(s, seat);
    const choices = legal.map((a) => String(a.choice));
    const base = [
      'RULES',
      o.game.rules,
      '',
      'YOUR STRATEGY NOTES',
      notes.trim() || '(none yet: play as well as you can)',
      '',
      o.game.render(s, seat),
      `Legal moves: ${choices.map(o.game.label).join(', ')}`,
    ].join('\n');
    let prompt = base;
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await ask({ job: `move.${tag}.${attempt}`, system: MOVE_SYSTEM, prompt, maxTokens: 2000, effort: o.effort ?? 'low' });
      const choice = o.game.parse(reply.text, choices);
      if (choice) {
        const why = reply.text.match(/WHY\s*:\s*(.+)/i)?.[1]?.trim();
        return { seat, by: 'model', choice, why };
      }
      prompt = `${base}\n\nYour last reply was not a legal move. Choose one of: ${choices.map(o.game.label).join(', ')}.`;
    }
    const pick = choices[keyedInt(seed, `fallback:${tag}`, 0, choices.length)];
    return { seat, by: 'model', choice: pick, fallback: true };
  }

  function opponentMove(s: GameState, seat: SeatId, kind: OpponentKind, tag: string, n: number): MoveRecord {
    const legal = legalAnswers(s, seat);
    let pool: Answer[] = legal;
    if (kind === 'perfect') {
      const g = solver.graded(s);
      const top = Math.max(...g.map((x) => x.value));
      pool = g.filter((x) => x.value === top).map((x) => x.answer);
    }
    const a = pool[keyedInt(seed, `opp:${tag}`, n, pool.length)];
    return { seat, by: 'opponent', choice: String(a.choice) };
  }

  async function playOne(notes: string, side: SeatId, opponent: OpponentKind, tag: string): Promise<GameRecord> {
    let s = newGame(rt, `${seed}:${tag}`, 2);
    const moves: MoveRecord[] = [];
    let n = 0;
    while (!s.result) {
      const seat = s.prompts[0].seat;
      let m: MoveRecord;
      if (seat === side) {
        const graded = solver.graded(s);
        const top = Math.max(...graded.map((x) => x.value));
        m = await modelMove(s, seat, notes, `${tag}.${n}`);
        m.sound = graded.find((x) => String(x.answer.choice) === m.choice)!.value === top;
      } else m = opponentMove(s, seat, opponent, tag, n);
      moves.push(m);
      s = solver.after(s, { seat, prompt: s.prompts[0].id, choice: m.choice });
      n++;
    }
    const w = s.result.winners;
    const result = w.length !== 1 ? 'tie' : w[0] === side ? 'win' : 'loss';
    return { side, opponent, moves, result, finalBoard: o.game.render(s, side).split('\n').slice(1).join('\n') };
  }

  async function playRound(notes: string, round: number): Promise<GameRecord[]> {
    const jobs: (() => Promise<GameRecord>)[] = [];
    for (const side of ['s1', 's2'] as SeatId[])
      for (const opp of ['perfect', 'random'] as OpponentKind[])
        for (let i = 0; i < o.gamesPerCell; i++) jobs.push(() => playOne(notes, side, opp, `r${round}.${side}.${opp}.${i}`));
    const out: GameRecord[] = new Array(jobs.length);
    let next = 0;
    const workers = Array.from({ length: o.concurrency ?? 4 }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await jobs[i]();
      }
    });
    await Promise.all(workers);
    return out;
  }

  function summarise(round: number, notes: string, games: GameRecord[], usd: number): RoundReport {
    const table: RoundReport['table'] = {};
    let points = 0;
    let sound = 0;
    let total = 0;
    let fallbacks = 0;
    for (const g of games) {
      const k = `${g.side === 's1' ? 'first' : 'second'} vs ${g.opponent}`;
      table[k] ??= { win: 0, tie: 0, loss: 0 };
      table[k][g.result]++;
      points += g.result === 'win' ? 1 : g.result === 'tie' ? 0.5 : 0;
      for (const m of g.moves) {
        if (m.by !== 'model') continue;
        total++;
        if (m.sound) sound++;
        if (m.fallback) fallbacks++;
      }
    }
    return { round, notes, score: points / games.length, soundMoves: sound, modelMoves: total, fallbacks, table, kept: false, games, usd };
  }

  const recordText = (g: GameRecord, i: number) => {
    const opp = g.opponent === 'perfect' ? 'strong opponent' : 'weak opponent';
    const you = g.side === 's1' ? 'X, first' : 'O, second';
    const lines = g.moves.map((m) =>
      m.by === 'model' ? `  you ${o.game.label(m.choice)}${m.why ? ` (your reason: ${m.why})` : ''}` : `  them ${o.game.label(m.choice)}`,
    );
    return `Game ${i + 1}: you were ${you} against a ${opp}. Result: ${g.result.toUpperCase()}.\n${lines.join('\n')}\n  final board:\n${g.finalBoard}`;
  };

  /** Results over every game so far, grouped by how the game opened (your first move; as second player, their first move and your reply). */
  function evidenceTable(all: GameRecord[]): string {
    const groups = new Map<string, { win: number; tie: number; loss: number }>();
    for (const g of all) {
      const opp = g.opponent === 'perfect' ? 'strong' : 'weak';
      const n = g.side === 's1' ? 1 : 2;
      const open = g.moves.slice(0, n).map((m) => `${m.by === 'model' ? 'you' : 'them'} ${o.game.label(m.choice)}`).join(', ');
      const k = `${g.side === 's1' ? 'first' : 'second'} vs ${opp}: ${open}`;
      const e = groups.get(k) ?? { win: 0, tie: 0, loss: 0 };
      e[g.result]++;
      groups.set(k, e);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .map(([k, v]) => `  ${k} -> ${v.win} won, ${v.tie} tied, ${v.loss} lost`)
      .join('\n');
  }

  async function reflect(r: RoundReport, bestNotes: string, round: number): Promise<string> {
    const tableText = Object.entries(r.table).map(([k, v]) => `  ${k}: ${v.win} won, ${v.tie} tied, ${v.loss} lost`).join('\n');
    const prompt = [
      'RULES',
      o.game.rules,
      '',
      'THE NOTES YOU PLAYED WITH',
      r.notes.trim() || '(none)',
      '',
      'RESULTS (the strong opponent plays very well; the weak opponent picks moves at random)',
      tableText,
      '',
      'GAME RECORDS',
      r.games.map(recordText).join('\n\n'),
      '',
      ...(o.evidence === false
        ? []
        : [
            `EVIDENCE: results of all ${allGames.length} games so far (every round), grouped by opening`,
            evidenceTable(allGames),
            '',
          ]),
      bestNotes !== r.notes ? `For reference, your best-scoring notes so far were:\n${bestNotes}\n` : '',
      'Study the games. Work out why you lost or failed to win, and what you did that worked.',
      ...(o.evidence === false
        ? []
        : ['Every claim in your notes about what works or what loses must agree with the evidence table. If the numbers contradict an idea, drop or reverse it. Where the evidence is thin, say so, and you may tell yourself to try an untested opening in some games to find out.']),
      'Then write improved strategy notes: plain English, at most 10 numbered points in priority order, one or two sentences each,',
      'written so a beginner could follow them and so you can follow them next game. Say what to do on the first move and how to respond to common openings.',
      'Put the notes, and nothing else, inside a fenced block that starts with ```notes',
    ].join('\n');
    const reply = await ask({ job: `reflect.${round}`, system: LEARN_SYSTEM, prompt, maxTokens: 6000, effort: o.effort ?? 'low' });
    const m = reply.text.match(/```notes\s*\n([\s\S]*?)```/);
    return (m ? m[1] : reply.text).trim();
  }

  const rounds: RoundReport[] = [];
  const allGames: GameRecord[] = [];
  let notes = '';
  let bestNotes = '';
  let bestScore = -1;
  let bestRound = 0;
  let stoppedEarly: string | undefined;
  try {
    for (let round = 0; round < o.rounds; round++) {
      const before = spent;
      const games = await playRound(notes, round);
      allGames.push(...games);
      const r = summarise(round, notes, games, 0);
      if (r.score >= bestScore) {
        bestScore = r.score;
        bestNotes = notes;
        bestRound = round;
        r.kept = true;
      }
      log(`round ${round}: score ${r.score.toFixed(3)}, sound moves ${r.soundMoves}/${r.modelMoves}, ${JSON.stringify(r.table)} ${r.kept ? 'KEPT' : 'rejected (worse than best)'}`);
      rounds.push(r);
      if (round < o.rounds - 1) notes = await reflect(r, bestNotes, round);
      // A rejected candidate is dropped: the next reflection starts again from the best notes' games.
      if (!r.kept && round < o.rounds - 1) log(`  notes from round ${round} rejected; new candidate written with the best notes for reference`);
      r.usd = spent - before;
    }
  } catch (e) {
    if (!(e instanceof BudgetStop)) throw e;
    stoppedEarly = e.message;
    log(`stopped: ${e.message}`);
  }

  let explanation = '';
  if (!stoppedEarly) {
    const reply = await ask({
      job: 'explain',
      system: LEARN_SYSTEM,
      prompt: [
        'RULES',
        o.game.rules,
        '',
        'YOUR BEST STRATEGY NOTES',
        bestNotes || '(none)',
        '',
        'Explain your strategy for this game in plain English to someone who has never played it, in under 200 words.',
        'Say why it works, and what result you expect between two players who both play perfectly.',
      ].join('\n'),
      maxTokens: 4000,
      effort: o.effort ?? 'low',
    });
    explanation = reply.text.trim();
  }
  return { game: o.game.name, model: o.model.model, runId: o.runId, rounds, bestNotes, bestRound, explanation, usd: spent, stoppedEarly };
}
