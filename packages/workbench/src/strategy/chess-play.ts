// Chess players for the background strategy stream: a model chooses among the legal
// moves the rule pack lists, seeing the game only as the pack and its rules text present
// it (pieces by square from the pack's state, the move list, the rules in plain words).
// Opponents are small free bots built on the reference move rules (random, one-move
// greedy, two-move search on material). Not part of any gate.
//
//   npx tsx packages/workbench/src/strategy/chess-play.ts --player model --model typesafe/jev-1.14 --opponent greedy --games 10 [--notes] [--dry]
//
// Options: --player model|random|greedy|search2 (model = --model: a typesafe/jev-* id, cheap and quick,
// or a claude-* id, the bigger brain; --effort for Claude, default low), --opponent random|greedy|search2,
// --games N (colours alternate), --notes (add our general strategy notes), --max-plies N
// (default 200; unfinished games are scored by material), --model id (default
// typesafe/jev-1.14), --stream-cap USD (default 10 a calendar month, ledger
// runs/stream-ledger.jsonl; Jev is free of it by Alex 18 Dec, so it applies to Claude players only), --search K (model ranks moves,
// a two-ply search checks its top K plus captures), --out dir, --seed s, --dry (Jev replaced by a free stand-in).

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyAnswer, newGame, Runtime, type GameState } from '@ludidux/core';
import chess from '../../../../packs/chess/pack.js';
import { inCheck, legal, moveName, play, startPosition, STANDARD, KING, type Move, type Position } from '../../../../packs/chess/rules.js';
import { chessLearn } from '../../../library/src/chess/learn.js';
import { AnthropicModel, costOf } from '../pipeline/model.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const v = STANDARD;
const VALUE = [0, 1, 3, 3, 5, 9, 0];
const NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const sq = (s: number) => `${'abcdefgh'[s % 8]}${Math.floor(s / 8) + 1}`;

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Material from the side to move's point of view. */
const material = (p: Position) => p.board.reduce((a, q) => a + (q ? (q.side === p.toMove ? 1 : -1) * VALUE[q.kind] : 0), 0);

/** Negamax on material, with mates; depth in plies. */
function search(p: Position, depth: number): number {
  const ms = legal(p);
  if (!ms.length) return inCheck(p, p.toMove) ? -1000 : 0;
  if (depth === 0) return material(p);
  let best = -Infinity;
  for (const m of ms) best = Math.max(best, -search(play(p, m), depth - 1));
  return best;
}

/** Value of each legal move for the mover (higher is better), looking `depth` plies. */
const scoreMoves = (p: Position, depth: number) => legal(p).map((m) => ({ m, v: -search(play(p, m), depth - 1) }));

type Bot = (p: Position, r: () => number) => Move;
const bestOf = (depth: number): Bot => (p, r) => {
  const sc = scoreMoves(p, depth);
  const top = Math.max(...sc.map((x) => x.v));
  const best = sc.filter((x) => x.v === top);
  return best[Math.floor(r() * best.length)].m;
};
const BOTS: Record<string, Bot> = {
  random: (p, r) => {
    const ms = legal(p);
    return ms[Math.floor(r() * ms.length)];
  },
  greedy: bestOf(1),
  search2: bestOf(2),
};

/** What the model sees: the pack's own state, written out square by square. */
function describe(s: GameState, side: 1 | 2, history: string[]): string {
  const lines: Record<number, string[]> = { 1: [], 2: [] };
  for (const id of s.zones.board?.items ?? []) {
    const c = s.components[id];
    const [x, y] = s.pos[id] ?? [];
    lines[Number(c.props.side)].push(`${NAME[Number(c.props.kind)]} ${sq(x + y * 8)}`);
  }
  return [
    `You play ${side === 1 ? 'White (seat s1, moving up the board from rank 1)' : 'Black (seat s2, moving down the board from rank 8)'}.`,
    `White pieces: ${lines[1].sort().join(', ')}.`,
    `Black pieces: ${lines[2].sort().join(', ')}.`,
    `Moves so far (${history.length}): ${history.join(' ') || 'none'}.`,
  ].join('\n');
}

/** Plain meaning of a move, from the board only (no analysis of checks or threats). */
function meaning(p: Position, m: Move): string {
  const pc = p.board[m.from]!;
  let t = `${NAME[pc.kind]} from ${sq(m.from)} to ${sq(m.to)}`;
  const taken = m.epTake !== undefined ? p.board[m.epTake] : p.board[m.to];
  if (taken) t += `, takes ${NAME[taken.kind]}${m.epTake !== undefined ? ' en passant' : ''}`;
  if (m.rook) t += ', castles';
  if (m.promo) t += `, becomes ${NAME[m.promo]}`;
  return t;
}

const notesText = () => {
  const st = chessLearn.strategy!;
  return ['Strategy notes (general, for guidance):', ...[...st.longTerm, ...st.mediumTerm, ...st.eachTurn].map((x) => `- ${x}`), 'Common mistakes:', ...st.mistakes.map((x) => `- ${x}`)].join('\n');
};

interface Pick { move: string; probs?: Record<string, number>; prob?: number; confidence?: number; usd: number; ms: number; inTokens: number }

class StreamLedger {
  constructor(readonly path: string, readonly capUsd: number) {}
  monthSpent(): number {
    if (!existsSync(this.path)) return 0;
    const month = new Date().toISOString().slice(0, 7);
    return readFileSync(this.path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => String(e.at).startsWith(month)).reduce((a, e) => a + e.usd, 0);
  }
  check(): void {
    const s = this.monthSpent();
    if (s >= this.capUsd) throw new Error(`stream allowance reached: $${s.toFixed(4)} of $${this.capUsd} this month`);
  }
  record(e: object): void {
    mkdirSync(dirname(this.path), { recursive: true });
    appendFileSync(this.path, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n');
  }
}

/** Jev (TypeSafe System One on OpenRouter): one Choice question per position. */
async function jevPick(o: { model: string; state: string; ask: string; options: Record<string, string>; ledger: StreamLedger; run: string; dry: boolean; r: () => number }): Promise<Pick> {
  const ids = Object.keys(o.options);
  if (o.dry) return { move: ids[Math.floor(o.r() * ids.length)], probs: Object.fromEntries(ids.map((id) => [id, o.r()])), usd: 0, ms: 0, inTokens: 0 };
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('OPENROUTER_API_KEY is not set');
  const body = { model: o.model, state: o.state, questions: { q0: { type: 'choice', instructions: o.ask, criteria: o.options } }, provider: { data_collection: 'deny' } };
  const t0 = Date.now();
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://openrouter.ai/api/v1/systemone', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if ((res.status === 429 || res.status === 529) && attempt < 2) {
      await new Promise((ok) => setTimeout(ok, Math.min(30, Number(res.headers.get('retry-after') ?? 2)) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const j = (await res.json()) as { model?: string; answers?: { q0?: { choice?: string; probabilities?: Record<string, number>; confidence?: number } }; usage?: { cost?: number; total_cost?: number; input_tokens?: number; prompt_tokens?: number } };
    const a = j.answers?.q0;
    const usd = j.usage?.cost ?? j.usage?.total_cost ?? 0;
    const inTokens = j.usage?.input_tokens ?? j.usage?.prompt_tokens ?? 0;
    o.ledger.record({ run: o.run, job: 'stream.chess.jev', model: j.model ?? o.model, tokens: { in: inTokens, out: 0, cacheRead: 0, cacheWrite: 0 }, usd });
    const move = a?.choice && ids.includes(a.choice) ? a.choice : '';
    return { move, probs: a?.probabilities, prob: move ? a?.probabilities?.[move] : undefined, confidence: a?.confidence, usd, ms: Date.now() - t0, inTokens };
  }
}

/** A Claude model as the player ("big brain"): same view and options, answers with a move id. */
async function claudePick(o: { model: string; rules: string; state: string; ask: string; options: Record<string, string>; ledger: StreamLedger; run: string; effort: string }): Promise<Pick> {
  o.ledger.check();
  const ids = Object.keys(o.options);
  const prompt = `${o.state}\n\n${o.ask}\nLegal moves (id: meaning):\n${ids.map((id) => `${id}: ${o.options[id]}`).join('\n')}\n\nAnswer with one move id from the list on the last line, alone.`;
  const t0 = Date.now();
  const reply = await new AnthropicModel(o.model).call({ job: 'stream.chess.claude', system: o.rules, prompt, maxTokens: 4000, effort: o.effort as never });
  const usd = costOf(reply.model, reply.tokens);
  o.ledger.record({ run: o.run, job: 'stream.chess.claude', model: reply.model, tokens: reply.tokens, usd });
  const last = reply.text.trim().split(/\s+/).reverse().find((w) => ids.includes(w.replace(/[^a-h1-8qrbn]/g, '')));
  return { move: last ? last.replace(/[^a-h1-8qrbn]/g, '') : '', usd, ms: Date.now() - t0, inTokens: reply.tokens.in };
}

export interface GameRecord { game: number; modelSide: 1 | 2; result: 'win' | 'loss' | 'draw'; how: string; plies: number; modelMoves: number; blunders: number; invalid: number; usd: number; meanMs: number; moves: string }

async function playGame(g: number, o: { searchTop: number; effort: string; player: string; opponent: string; notes: boolean; maxPlies: number; model: string; ledger: StreamLedger; run: string; dry: boolean; seed: string }): Promise<GameRecord> {
  const r = rng(`${o.seed}-${g}`);
  const modelSide: 1 | 2 = g % 2 === 0 ? 1 : 2;
  const rt = new Runtime(chess, {});
  const s = newGame(rt, `play-${g}`, 2);
  let p = startPosition(v, 'rnbqkbnr');
  const history: string[] = [];
  const rules = readFileSync(join(root, 'docs/games/chess.md'), 'utf8').split('## For the encoding')[0].trim();
  let blunders = 0, invalid = 0, usd = 0, ms = 0, modelMoves = 0;
  while (!s.result && history.length < o.maxPlies) {
    const seat = p.toMove === 1 ? 's1' : 's2';
    const prompt = s.prompts.find((x) => x.seat === seat)!;
    const ms_ = legal(p);
    let m: Move;
    if (p.toMove === modelSide && !BOTS[o.player]) {
      // Options in a fresh random order each time: Jev leans toward the first option.
      const order = [...ms_].sort(() => r() - 0.5);
      const options = Object.fromEntries(order.map((x) => [moveName(v, x), meaning(p, x)]));
      const ask = `Choose the best move for ${modelSide === 1 ? 'White' : 'Black'} in this position. The aim is to win the game.`;
      const pick = o.model.startsWith('claude-') && !o.dry
        ? await claudePick({ model: o.model, rules: [rules, o.notes ? notesText() : ''].filter(Boolean).join('\n\n'), state: describe(s, modelSide, history), ask, options, ledger: o.ledger, run: o.run, effort: o.effort })
        : await jevPick({ model: o.model, state: [rules, describe(s, modelSide, history), o.notes ? notesText() : ''].filter(Boolean).join('\n\n'), ask, options, ledger: o.ledger, run: o.run, dry: o.dry, r });
      usd += pick.usd;
      ms += pick.ms;
      modelMoves++;
      const found = ms_.find((x) => moveName(v, x) === pick.move);
      if (!found) invalid++;
      m = found ?? ms_[Math.floor(r() * ms_.length)];
      // --search K: the model ranks, a two-ply material search checks its top K (plus every capture) and keeps the safest.
      if (o.searchTop > 0 && pick.probs) {
        const prob = (x: Move) => pick.probs![moveName(v, x)] ?? 0;
        const ranked = [...ms_].sort((a, b) => prob(b) - prob(a));
        const shortlist = new Set([...ranked.slice(0, o.searchTop), ...ms_.filter((x) => p.board[x.to] || x.epTake !== undefined || x.promo)]);
        const scored = [...shortlist].map((x) => ({ x, v: -search(play(p, x), 1), pr: prob(x) }));
        const top = Math.max(...scored.map((y) => y.v));
        m = scored.filter((y) => y.v === top).sort((a, b) => b.pr - a.pr)[0].x;
      }
      // A blunder: the move loses 3 or more points of material against the best reply, compared with the best move (two plies).
      const sc = scoreMoves(p, 2);
      const best = Math.max(...sc.map((x) => x.v));
      const mine = sc.find((x) => moveName(v, x.m) === moveName(v, m))?.v ?? best;
      if (best - mine >= 3) blunders++;
    } else {
      m = (BOTS[p.toMove === modelSide ? o.player : o.opponent])(p, r);
    }
    const name = moveName(v, m);
    applyAnswer(rt, s, { seat, prompt: prompt.id, choice: prompt.options.find((x) => x === name)! });
    p = play(p, m);
    history.push(name);
  }
  const mine = modelSide === 1 ? 's1' : 's2';
  let result: GameRecord['result'], how: string;
  if (s.result) {
    const w = s.result.winners;
    result = w.length === 2 ? 'draw' : w.includes(mine) ? 'win' : 'loss';
    how = w.length === 2 ? 'draw by rule' : 'mate';
  } else {
    // Unfinished: scored on material from the model's side (5 or more ahead counts as a win).
    const mat = p.board.reduce((a, q) => a + (q && q.kind !== KING ? (q.side === modelSide ? 1 : -1) * VALUE[q.kind] : 0), 0);
    result = mat >= 5 ? 'win' : mat <= -5 ? 'loss' : 'draw';
    how = `stopped at ${o.maxPlies} plies, material ${mat >= 0 ? '+' : ''}${mat}`;
  }
  return { game: g, modelSide, result, how, plies: history.length, modelMoves, blunders, invalid, usd: Number(usd.toFixed(6)), meanMs: modelMoves ? Math.round(ms / modelMoves) : 0, moves: history.join(' ') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const player = opt('player', 'jev')!;
  const opponent = opt('opponent', 'greedy')!;
  const games = Number(opt('games', '10'));
  const notes = argv.includes('--notes');
  const dry = argv.includes('--dry');
  const model = opt('model', 'typesafe/jev-1.14')!;
  const ledger = new StreamLedger(resolve(root, opt('ledger', 'runs/stream-ledger.jsonl')!), Number(opt('stream-cap', '10')));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const run = `chess-${player}${notes ? '-notes' : ''}${opt('search') ? `-search${opt('search')}` : ''}-vs-${opponent}-${stamp}`;
  const out = resolve(root, opt('out', 'runs/stream')!, run);
  mkdirSync(out, { recursive: true });
  console.log(`${run}: ${games} games, stream spend this month $${ledger.monthSpent().toFixed(4)} of $${ledger.capUsd}${dry ? ' (dry: no model)' : ''}`);
  const recs: GameRecord[] = [];
  for (let g = 0; g < games; g++) {
    try {
      const rec = await playGame(g, { searchTop: Number(opt('search', '0')), effort: opt('effort', 'low')!, player, opponent, notes, maxPlies: Number(opt('max-plies', '200')), model, ledger, run, dry, seed: opt('seed', 'stream')! });
      recs.push(rec);
      appendFileSync(join(out, 'games.jsonl'), JSON.stringify(rec) + '\n');
      console.log(`  game ${g} as ${rec.modelSide === 1 ? 'White' : 'Black'}: ${rec.result} (${rec.how}), ${rec.plies} plies, blunders ${rec.blunders}/${rec.modelMoves}, invalid ${rec.invalid}, $${rec.usd}, ${rec.meanMs} ms/move`);
    } catch (e) {
      console.log(`  stopped: ${(e as Error).message}`);
      break;
    }
  }
  const n = recs.length;
  const summary = {
    run, player, opponent, notes, model: BOTS[player] ? player : model, games: n,
    wins: recs.filter((x) => x.result === 'win').length,
    draws: recs.filter((x) => x.result === 'draw').length,
    losses: recs.filter((x) => x.result === 'loss').length,
    score: n ? (recs.filter((x) => x.result === 'win').length + 0.5 * recs.filter((x) => x.result === 'draw').length) / n : 0,
    blunderRate: recs.reduce((a, x) => a + x.blunders, 0) / Math.max(1, recs.reduce((a, x) => a + x.modelMoves, 0)),
    invalid: recs.reduce((a, x) => a + x.invalid, 0),
    usd: Number(recs.reduce((a, x) => a + x.usd, 0).toFixed(6)),
    meanMs: n ? Math.round(recs.reduce((a, x) => a + x.meanMs, 0) / n) : 0,
  };
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary));
}
