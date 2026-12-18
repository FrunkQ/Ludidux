// Move-by-move comparison of a chess rule pack with an independent move generator.
//
//   npx tsx tools/chess/compare-chess.ts [path/to/pack.ts] [--games N] [--seed s] [--json out.json]
//
// The reference is packs/chess/rules.ts (pure move rules, checked against the published
// perft counts for the start position, "Kiwipete" and position 3). Games are played by the
// reference with seeded random players (some prefer captures and promotions, so games reach
// endgames, mates and promotions), and each move is replayed in the pack under test:
// at every step the pack's legal options for the player to move must equal the reference's
// legal moves, and at the end the pack must end the game with the same winners.
//
// Measures (named as in compare-gin.ts):
//   transition accuracy = share of steps where the player to move and the legal set agree
//                         (steps the pack never reached count as disagreements)
//   game agreement      = share of games that agree at every step and at the end
//
// The pack must use the interface in docs/games/chess.md: one prompt per turn whose
// options are moves in coordinate notation (e2e4, e1g1, e7e8q), s1 = White, a tie lists
// both seats as winners.

import type { Json } from '@ludidux/graph';
import { newGame, Runtime, applyAnswer, type GamePack } from '@ludidux/core';
import { inCheck, legal, moveName, play, positionKey, deadPosition, startPosition, STANDARD, PAWN, type Move, type Position } from '../../../packs/chess/rules.js';

export interface ChessComparison {
  pack: string;
  games: number;
  steps: number;
  transitionAccuracy: number;
  stepsAgree: number;
  gamesAgree: number;
  endsAgree: number;
  gameAgreement: number;
  errors: number;
  /** What the reference games covered (so a pass means something). */
  coverage: Record<string, number>;
  /** Mean wall time per move in the pack, ms (an efficiency figure, not a pass mark). */
  msPerMove: number;
  firstDiffs: Json[];
}

/** Small seeded generator for the reference players (tools only, never inside a pack). */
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

type Ending = { winners: string[]; why: string } | null;

function ending(p: Position, history: string[], clock: number): Ending {
  const ms = legal(p);
  if (!ms.length) return inCheck(p, p.toMove) ? { winners: [p.toMove === 1 ? 's2' : 's1'], why: 'mate' } : { winners: ['s1', 's2'], why: 'stalemate' };
  if (deadPosition(p)) return { winners: ['s1', 's2'], why: 'dead' };
  const k = history[history.length - 1];
  if (history.filter((x) => x === k).length >= 5) return { winners: ['s1', 's2'], why: 'repetition' };
  if (clock >= 150) return { winners: ['s1', 's2'], why: 'seventy-five' };
  return null;
}

/** Pick a reference move: uniform, or (style 'greedy') captures and promotions first. */
function pick(p: Position, ms: Move[], r: () => number, greedy: boolean): Move {
  if (greedy) {
    const good = ms.filter((m) => m.promo || p.board[m.to] || m.epTake !== undefined);
    if (good.length && r() < 0.7) return good[Math.floor(r() * good.length)];
  }
  return ms[Math.floor(r() * ms.length)];
}

export function compareChess(pack: GamePack, opts: { games?: number; seed?: string } = {}): ChessComparison {
  const v = STANDARD;
  const n = opts.games ?? 30;
  let steps = 0, agree = 0, gamesAgree = 0, endsAgree = 0, errors = 0, moves = 0, ms = 0;
  const coverage: Record<string, number> = { castling: 0, enPassant: 0, promotion: 0, underpromotion: 0, check: 0, mate: 0, stalemate: 0, dead: 0, repetition: 0, 'seventy-five': 0 };
  const firstDiffs: Json[] = [];
  for (let g = 0; g < n; g++) {
    const r = rng(`${opts.seed ?? 'chess'}-${g}`);
    const greedy = g % 2 === 1;
    // The reference game first.
    let p = startPosition(v, 'rnbqkbnr');
    const history = [positionKey(p)];
    let clock = 0;
    const line: { side: number; legal: string[]; move: string }[] = [];
    let end: Ending = null;
    while (!(end = ending(p, history, clock))) {
      const all = legal(p);
      const m = pick(p, all, r, greedy);
      line.push({ side: p.toMove, legal: all.map((x) => moveName(v, x)).sort(), move: moveName(v, m) });
      if (m.rook) coverage.castling++;
      if (m.epTake !== undefined) coverage.enPassant++;
      if (m.promo) coverage.promotion++;
      if (m.promo && m.promo !== 5) coverage.underpromotion++;
      clock = p.board[m.from]?.kind === PAWN || p.board[m.to] || m.epTake !== undefined ? 0 : clock + 1;
      p = play(p, m);
      if (inCheck(p, p.toMove)) coverage.check++;
      history.push(positionKey(p));
    }
    coverage[end.why]++;
    steps += line.length;
    // Then the same moves through the pack.
    let ok = true;
    try {
      const rt = new Runtime(pack, {});
      const s = newGame(rt, `cmp-${g}`, 2);
      for (const st of line) {
        const seat = st.side === 1 ? 's1' : 's2';
        const pr = s.prompts.find((x) => x.seat === seat);
        const ours = pr ? [...new Set(pr.options.map((o) => (typeof o === 'string' ? o : JSON.stringify(o))))].sort() : [];
        const otherSeatAsked = s.prompts.some((x) => x.seat !== seat);
        if (!otherSeatAsked && JSON.stringify(ours) === JSON.stringify(st.legal)) agree++;
        else {
          if (ok && firstDiffs.length < 20) {
            const extra = ours.filter((x) => !st.legal.includes(x));
            const missing = st.legal.filter((x) => !ours.includes(x));
            firstDiffs.push({ game: g, ply: line.indexOf(st), seat, moves: line.slice(0, line.indexOf(st)).map((x) => x.move).join(' '), extra: extra.slice(0, 10), missing: missing.slice(0, 10), over: !!s.result } as Json);
          }
          ok = false;
        }
        const choice = pr?.options.find((o) => o === st.move);
        if (!pr || choice === undefined) {
          ok = false;
          break;
        }
        const t0 = performance.now();
        applyAnswer(rt, s, { seat, prompt: pr.id, choice });
        ms += performance.now() - t0;
        moves++;
      }
      const theirs = [...end.winners].sort();
      const winners = [...(s.result?.winners ?? [])].sort();
      const endOk = !!s.result && JSON.stringify(winners) === JSON.stringify(theirs);
      if (endOk) endsAgree++;
      else if (ok && firstDiffs.length < 20) firstDiffs.push({ game: g, end: true, why: end.why, ours: s.result ? winners : 'not over', theirs } as Json);
      if (ok && endOk) gamesAgree++;
    } catch (e) {
      errors++;
      if (firstDiffs.length < 20) firstDiffs.push({ game: g, error: String((e as Error).message ?? e).slice(0, 300) });
    }
  }
  return {
    pack: pack.id,
    games: n,
    steps,
    transitionAccuracy: steps ? agree / steps : 0,
    stepsAgree: agree,
    gamesAgree,
    endsAgree,
    gameAgreement: n ? gamesAgree / n : 0,
    errors,
    coverage,
    msPerMove: moves ? Number((ms / moves).toFixed(2)) : 0,
    firstDiffs: firstDiffs.slice(0, 10),
  };
}
