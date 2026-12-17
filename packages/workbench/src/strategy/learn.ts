// Strategy learning: a model plays a game, reads its own game records and writes
// strategy notes in plain English. New notes are kept only if the next batch of
// playouts scores at least as well as the best notes so far (Alex's rule:
// self-written notes stay only if they win more). An exact solver grades every
// move the model makes, but the model never sees the solver's grades: it learns
// from results alone.

import { keyedInt } from '@ludidux/graph';
import { applyAnswer, legalAnswers, newGame, Runtime, type Answer, type GameState, type SeatId } from '@ludidux/core';
import { greedyBot, type Bot } from '@ludidux/referee';
import { costOf, type Ledger, type ModelClient, type ModelReply, type ModelRequest } from '../pipeline/model.js';
import type { LearnGame } from './games.js';
import { Solver } from './solver.js';

export type OpponentKind = 'perfect' | 'random' | 'greedy' | 'careful' | 'league';

export interface MoveRecord {
  seat: SeatId;
  by: 'model' | 'opponent';
  choice: string;
  why?: string;
  /** Model moves: value kept (true) or thrown away (false), judged by the solver. */
  sound?: boolean;
  /** Model moves: the reply could not be read and a random legal move was used. */
  fallback?: boolean;
  /** Model moves: what the game says about the move (e.g. which card of the hand it was). */
  note?: string;
  /** Model moves: the game's running tally for the seat before the move (e.g. penalty so far). */
  tally?: number;
  /** Prompt label (which kind of decision). */
  label?: string;
}

export interface GameRecord {
  side: SeatId;
  opponent: OpponentKind;
  moves: MoveRecord[];
  result: 'win' | 'tie' | 'loss';
  /** 1 win, 0.5 tie, 0 loss; in games of more than two seats, the share of other seats beaten. */
  points: number;
  /** The game's tally for the seat at the end. */
  finalTally?: number;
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
  /** Replay the same deals and opponent seeds every round (default true). */
  sameDeals?: boolean;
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
  const solver = o.game.solvable ? new Solver(rt, o.game.key) : null;
  const seatCount = o.game.seats ?? 2;
  const opponents: OpponentKind[] = o.game.opponents ?? ['perfect', 'random'];
  const sides: SeatId[] = o.game.sides ?? ['s1', 's2'];
  const many = seatCount > 2;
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
    const lab = (c: string) => o.game.label(c, s);
    const choices = legal.map((a) => String(a.choice)).sort((a, b) => lab(a).localeCompare(lab(b), 'en', { numeric: true }));
    const base = [
      'RULES',
      o.game.rules,
      '',
      'YOUR STRATEGY NOTES',
      notes.trim() || '(none yet: play as well as you can)',
      '',
      o.game.render(s, seat),
      `Legal moves: ${choices.map(lab).join(', ')}`,
    ].join('\n');
    let prompt = base;
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await ask({ job: `move.${tag}.${attempt}`, system: MOVE_SYSTEM, prompt, maxTokens: 2000, effort: o.effort ?? 'low' });
      const choice = o.game.parse(reply.text, choices, s);
      if (choice) {
        const why = reply.text.match(/WHY\s*:\s*(.+)/i)?.[1]?.trim();
        return { seat, by: 'model', choice, why };
      }
      prompt = `${base}\n\nYour last reply was not a legal move. Choose one of: ${choices.map(lab).join(', ')}.`;
    }
    const pick = choices[keyedInt(seed, `fallback:${tag}`, 0, choices.length)];
    return { seat, by: 'model', choice: pick, fallback: true };
  }

  function opponentMove(s: GameState, seat: SeatId, kind: OpponentKind, tag: string, n: number, bots: Map<SeatId, Bot>): MoveRecord {
    const legal = legalAnswers(s, seat);
    let pool: Answer[] = legal;
    if (kind === 'careful') {
      if (!o.game.careful) throw new Error(`${o.game.name} has no careful bot`);
      return { seat, by: 'opponent', choice: o.game.careful(s, seat, legal.map((a) => String(a.choice))) };
    }
    if (kind === 'greedy') {
      let bot = bots.get(seat);
      if (!bot) bots.set(seat, (bot = greedyBot(`${seed}:${tag}:${seat}`)));
      return { seat, by: 'opponent', choice: String(bot.choose(rt, s, seat).choice) };
    }
    if (kind === 'perfect') {
      if (!solver) throw new Error(`${o.game.name} has no exact solver: use greedy or random opponents`);
      const g = solver.graded(s);
      const top = Math.max(...g.map((x) => x.value));
      pool = g.filter((x) => x.value === top).map((x) => x.answer);
    }
    const a = pool[keyedInt(seed, `opp:${tag}`, n, pool.length)];
    return { seat, by: 'opponent', choice: String(a.choice) };
  }

  async function playOne(notes: string, side: SeatId, opponent: OpponentKind, tag: string): Promise<GameRecord> {
    const s = newGame(rt, `${seed}:${tag}`, seatCount);
    const moves: MoveRecord[] = [];
    const bots = new Map<SeatId, Bot>();
    let n = 0;
    const over = () => !!s.result || (o.game.outcome ? o.game.outcome(s, side) !== null : false);
    while (!over()) {
      // Simultaneous choices open several prompts at once; answer the model's first, so it never sees others' picks.
      const p = s.prompts.find((x) => x.seat === side) ?? s.prompts[0];
      const seat = p.seat;
      let m: MoveRecord;
      if (seat === side) {
        const graded = solver?.graded(s);
        const tally = o.game.tally?.(s, seat);
        m = await modelMove(s, seat, notes, `${tag}.${n}`);
        m.label = p.label;
        if (o.game.note) m.note = o.game.note(s, seat, p.label, m.choice);
        if (tally !== undefined) m.tally = tally;
        if (graded) {
          const top = Math.max(...graded.map((x) => x.value));
          m.sound = graded.find((x) => String(x.answer.choice) === m.choice)!.value === top;
        }
      } else m = opponentMove(s, seat, opponent, tag, n, bots);
      moves.push(m);
      applyAnswer(rt, s, { seat, prompt: p.id, choice: m.choice });
      n++;
    }
    let points: number;
    if (o.game.outcome) points = o.game.outcome(s, side)!;
    else {
      const w = s.result!.winners;
      points = w.length !== 1 ? 0.5 : w[0] === side ? 1 : 0;
    }
    const result = points === 1 ? 'win' : points === 0 ? 'loss' : 'tie';
    return { side, opponent, moves, result, points, finalTally: o.game.tally?.(s, side), finalBoard: o.game.finalBoard(s, side) };
  }

  async function playRound(notes: string, round: number): Promise<GameRecord[]> {
    const jobs: (() => Promise<GameRecord>)[] = [];
    for (const side of sides)
      for (const opp of opponents)
        // Same deals every round (unless sameDeals is false), so rounds differ by the notes, not by luck.
        for (let i = 0; i < o.gamesPerCell; i++) jobs.push(() => playOne(notes, side, opp, `${o.sameDeals === false ? `r${round}.` : ''}${side}.${opp}.${i}`));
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
      const k = `${o.game.sideName(g.side)} vs ${g.opponent}`;
      table[k] ??= { win: 0, tie: 0, loss: 0 };
      table[k][g.result]++;
      points += g.points;
      for (const m of g.moves) {
        if (m.by !== 'model') continue;
        total++;
        if (m.sound) sound++;
        if (m.fallback) fallbacks++;
      }
    }
    return { round, notes, score: points / games.length, soundMoves: sound, modelMoves: total, fallbacks, table, kept: false, games, usd };
  }

  const oppName = (k: OpponentKind) =>
    k === 'perfect' ? 'a strong opponent' : k === 'greedy' ? 'opponents who look one move ahead' : k === 'careful' ? 'careful opponents' : 'opponents who pick at random';
  const recordText = (g: GameRecord, i: number) => {
    const lines = g.moves
      .filter((m) => !many || m.by === 'model')
      .map((m) =>
        m.by === 'model'
          ? `  you ${m.note ?? o.game.label(m.choice)}${m.why ? ` (your reason: ${m.why})` : ''}`
          : `  them ${o.game.label(m.choice)}`,
      );
    const res = many ? `${g.points === 1 ? 'BEST' : g.points === 0 ? 'WORST' : 'MIDDLE'} at the table` : g.result.toUpperCase();
    return `Game ${i + 1}: you were ${o.game.sideName(g.side)} against ${oppName(g.opponent)}. Result: ${res}.\n${lines.join('\n')}\n  end:\n${g.finalBoard}`;
  };

  /** Results over every game so far, grouped by how the game opened (your first move; as second player, their first move and your reply). */
  function evidenceTable(all: GameRecord[]): string {
    if (o.game.evidence) return o.game.evidence(all);
    const groups = new Map<string, { win: number; tie: number; loss: number }>();
    for (const g of all) {
      const opp = g.opponent === 'perfect' ? 'strong' : g.opponent === 'random' ? 'weak' : g.opponent;
      const n = g.side === 's1' ? 1 : 2;
      const open = g.moves.slice(0, n).map((m) => `${m.by === 'model' ? 'you' : 'them'} ${o.game.label(m.choice)}`).join(', ');
      const k = `${o.game.sideName(g.side)} vs ${opp}: ${open}`;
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
    const tableText = many
      ? `  average share of other players beaten: ${(r.score * 100).toFixed(0)}% (100% = lowest penalty every game)`
      : Object.entries(r.table).map(([k, v]) => `  ${k}: ${v.win} won, ${v.tie} tied, ${v.loss} lost`).join('\n');
    const prompt = [
      'RULES',
      o.game.rules,
      '',
      'THE NOTES YOU PLAYED WITH',
      r.notes.trim() || '(none)',
      '',
      many ? 'RESULTS' : 'RESULTS (the strong opponent plays very well; the weak opponent picks moves at random)',
      tableText,
      '',
      'GAME RECORDS',
      r.games.map(recordText).join('\n\n'),
      '',
      ...(o.evidence === false
        ? []
        : [
            `EVIDENCE: all ${allGames.length} games so far (every round)${o.game.evidence ? '' : ', grouped by opening'}`,
            evidenceTable(allGames),
            '',
          ]),
      bestNotes !== r.notes ? `For reference, your best-scoring notes so far were:\n${bestNotes}\n` : '',
      'Study the games. Work out why you lost or failed to win, and what you did that worked.',
      ...(o.evidence === false
        ? []
        : ['Every claim in your notes about what works or what loses must agree with the evidence table. If the numbers contradict an idea, drop or reverse it. Where the evidence is thin, say so, and you may tell yourself to try something untested in some games to find out.']),
      'Then write improved strategy notes: plain English, at most 10 numbered points in priority order, one or two sentences each,',
      'written so a beginner could follow them and so you can follow them next game.',
      o.game.notesHint ?? 'Say what to do on the first move and how to respond to common openings.',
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
      log(`round ${round}: score ${r.score.toFixed(3)}${solver ? `, sound moves ${r.soundMoves}/${r.modelMoves}` : ''}, ${JSON.stringify(r.table)} ${r.kept ? 'KEPT' : 'rejected (worse than best)'}`);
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
        o.game.explainHint ?? 'Say why it works, and what result you expect between two players who both play perfectly.',
      ].join('\n'),
      maxTokens: 4000,
      effort: o.effort ?? 'low',
    });
    explanation = reply.text.trim();
  }
  return { game: o.game.name, model: o.model.model, runId: o.runId, rounds, bestNotes, bestRound, explanation, usd: spent, stoppedEarly };
}
