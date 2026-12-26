// Many games of one pack between player kinds, seats rotated, to see what scores
// each kind reaches. Works on any pack, local ones included (packs/local-*).
//
//   npx tsx packages/workbench/src/strategy/table-match.ts --pack seventeen-piles --seats 4 --players rollout,greedy --games 8
//
// --players is cycled over the seats and turned one place each game, so every kind
// sits in every seat. --model-player registers the model player kinds first (see
// model-player.ts). Prints a line per game and a summary (mean final score, wins
// per kind); --out dir writes games.jsonl and summary.json.

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '@ludidux/core';
import { playMatch, scoreOf, seatPlayers } from '@ludidux/referee';
import { allPacks } from '../../../../packs/local.js';

const argv = process.argv.slice(2);
const opt = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const packs = await allPacks();
const name = opt('pack', 'seventeen-piles')!;
const pack = packs[name];
if (!pack) throw new Error(`unknown pack ${name}; known: ${Object.keys(packs).join(', ')}`);
const mp = argv.includes('--model-player') ? await import('./model-player.js') : null;
const seats = Number(opt('seats', '4'));
const kinds = opt('players', 'rollout,greedy')!.split(',');
const games = Number(opt('games', '4'));
const out = opt('out');
const rt = new Runtime(pack);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const dir = out ? resolve(out, `${name}-${seats}p-${kinds.join('-')}-${stamp}`) : '';
if (dir) mkdirSync(dir, { recursive: true });

// Cost per seat per game (model spend from the stream ledger; search players cost nothing) and time per game, kept for cost modelling.
const per: Record<string, { scores: number[]; wins: number; seatsPlayed: number; ms: number; moves: number; usd: number }> = {};
for (const k of kinds) per[k] ??= { scores: [], wins: 0, seatsPlayed: 0, ms: 0, moves: 0, usd: 0 };
for (let g = 0; g < games; g++) {
  const seed = `${opt('seed', 'table')}-${g}`;
  const order = Array.from({ length: seats }, (_, i) => kinds[(i + g) % kinds.length]);
  const rec = await playMatch(rt, { seed, seats, players: order, maxAnswers: Number(opt('max-answers', '20000')) });
  // Final scores, replayed from the answers (playMatch keeps the answers, not the state).
  const { newGame, applyAnswer } = await import('@ludidux/core');
  const s = newGame(rt, seed, seats);
  for (const a of rec.answers) applyAnswer(rt, s, a);
  const line: string[] = [];
  const spent = mp ? mp.spentBy(`${seed}:`) : {};
  const usdBySeat: Record<string, number> = {};
  for (const seat of s.seats) {
    usdBySeat[seat] = Number((spent[`${seed}:${seat}`] ?? 0).toFixed(5));
    per[rec.players[seat]].usd += usdBySeat[seat];
    const k = rec.players[seat];
    const sc = scoreOf(rt, s, seat);
    per[k].scores.push(sc);
    per[k].seatsPlayed++;
    if (s.result?.winners.includes(seat)) per[k].wins++;
    const mv = rec.moves.filter((m) => m.seat === seat);
    per[k].ms += mv.reduce((a, m) => a + m.ms, 0);
    per[k].moves += mv.length;
    line.push(`${seat} ${k} ${sc}${s.result?.winners.includes(seat) ? ' (won)' : ''}`);
  }
  console.log(`game ${g}: ${line.join(', ')}${rec.error ? `  ERROR ${rec.error}` : ''}`);
  if (dir) appendFileSync(join(dir, 'games.jsonl'), JSON.stringify({ game: g, seed, players: rec.players, scores: Object.fromEntries(s.seats.map((x) => [x, scoreOf(rt, s, x)])), winners: s.result?.winners ?? [], usd: usdBySeat, ms: rec.moves.reduce((a, m) => a + m.ms, 0), answers: rec.answers.length, error: rec.error, why: rec.moves.filter((m) => m.why?.notes || (m.why?.summary && m.why.summary !== 'Only one legal move.')).slice(0, Number(opt('keep-why', '200'))).map((m) => ({ n: m.n, seat: m.seat, player: m.player, said: m.said, why: m.why?.summary, ...(m.why?.notes ? { notes: m.why.notes } : {}), ...(m.why?.pad ? { pad: m.why.pad } : {}) })) }) + '\n');
}
const summary = Object.fromEntries(
  Object.entries(per).map(([k, v]) => [k, { seats: v.seatsPlayed, meanScore: Number((v.scores.reduce((a, x) => a + x, 0) / Math.max(1, v.scores.length)).toFixed(2)), best: Math.max(...v.scores), wins: v.wins, msPerMove: v.moves ? Math.round(v.ms / v.moves) : 0, usdPerSeatGame: Number((v.usd / Math.max(1, v.seatsPlayed)).toFixed(4)), secPerSeatGame: Math.round(v.ms / Math.max(1, v.seatsPlayed) / 1000) }]),
);
console.log(JSON.stringify({ pack: name, seats, games, summary }));
if (dir) writeFileSync(join(dir, 'summary.json'), JSON.stringify({ pack: name, seats, games, kinds, summary }, null, 1));
// Player ratings: one line per player kind per match, kept for good in runs/player-ratings.jsonl, so a person choosing
// a model for an AI seat can be told how it is likely to play this game (typical score, win share against whom, cost
// and time a game). Lines are only comparable within the same line-up (the other players change everyone's scores).
if (!argv.includes('--no-ratings')) {
  const ratings = resolve(opt('ratings', 'runs/player-ratings.jsonl')!);
  mkdirSync(resolve(ratings, '..'), { recursive: true });
  const at = new Date().toISOString();
  const lineup = [...kinds].sort().join(',');
  for (const [k, v] of Object.entries(per)) {
    if (!v.seatsPlayed) continue;
    const mean = v.scores.reduce((a, x) => a + x, 0) / v.scores.length;
    const sd = Math.sqrt(v.scores.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, v.scores.length - 1));
    const model = k === 'own-model' ? process.env.LUDIDUX_PLAYER_LINK ?? '' : (mp?.modelOf?.(k) ?? '');
    appendFileSync(ratings, JSON.stringify({ at, pack: name, seats, lineup, player: k, model, jevHint: (k.startsWith('claude') || k === 'own-model') && process.env.LUDIDUX_JEV_HINT === '1' ? 'typesafe/jev-1.14' : undefined, seatGames: v.seatsPlayed, meanScore: Number(mean.toFixed(2)), sd: Number(sd.toFixed(2)), best: Math.max(...v.scores), worst: Math.min(...v.scores), winShare: Number((v.wins / v.seatsPlayed).toFixed(3)), fairShare: Number((1 / seats).toFixed(3)), usdPerGame: Number((v.usd / v.seatsPlayed).toFixed(4)), secPerGame: Math.round(v.ms / v.seatsPlayed / 1000), msPerMove: v.moves ? Math.round(v.ms / v.moves) : 0 }) + '\n');
  }
  console.log(`ratings added to ${ratings}`);
}
void seatPlayers;
