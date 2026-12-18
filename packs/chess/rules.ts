// Pure move rules for the chess pack (no engine imports): a board of W x H
// squares, pieces as integers. Used by the pack's script blocks and by tests.
// Squares are numbered x + y * W, x = file from 0, y = rank from 0 (white's side).

export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
export type Side = 1 | 2; // 1 = first player (moves up the board), 2 = second

export interface Piece {
  kind: number;
  side: Side;
}

export interface Variant {
  w: number;
  h: number;
  /** Pawns may move two squares from their starting rank. */
  doubleStep: boolean;
  castling: boolean;
  /** Kinds a pawn may promote to. */
  promote: number[];
}

export interface Position {
  v: Variant;
  board: (Piece | null)[];
  toMove: Side;
  /** Castling rights: K = side 1 king side, Q = side 1 queen side, k, q for side 2. */
  castling: string;
  /** Square a pawn may capture onto en passant, or -1. */
  ep: number;
}

export interface Move {
  from: number;
  to: number;
  promo?: number;
  /** Square of a pawn taken en passant. */
  epTake?: number;
  /** Rook move for castling. */
  rook?: { from: number; to: number };
}

const FILES = 'abcdefghijkl';
const PROMO_LETTER: Record<number, string> = { [QUEEN]: 'q', [ROOK]: 'r', [BISHOP]: 'b', [KNIGHT]: 'n' };
const LETTER_PROMO: Record<string, number> = { q: QUEEN, r: ROOK, b: BISHOP, n: KNIGHT };

export const sqName = (v: Variant, s: number) => `${FILES[s % v.w]}${Math.floor(s / v.w) + 1}`;
export const sqOf = (v: Variant, name: string) => FILES.indexOf(name[0]) + (Number(name.slice(1)) - 1) * v.w;
export function moveName(v: Variant, m: Move): string {
  return sqName(v, m.from) + sqName(v, m.to) + (m.promo ? PROMO_LETTER[m.promo] : '');
}
export function parseMove(v: Variant, s: string): { from: number; to: number; promo?: number } {
  const m = s.match(/^([a-l]\d+)([a-l]\d+)([qrbn])?$/)!;
  return { from: sqOf(v, m[1]), to: sqOf(v, m[2]), ...(m[3] ? { promo: LETTER_PROMO[m[3]] } : {}) };
}

const other = (s: Side): Side => (s === 1 ? 2 : 1);
const KNIGHT_D = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KING_D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const ROOK_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_D = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Is square s attacked by any piece of side `by`? */
export function attacked(p: Position, s: number, by: Side): boolean {
  const { w, h } = p.v;
  const x = s % w, y = Math.floor(s / w);
  const at = (dx: number, dy: number) => {
    const nx = x + dx, ny = y + dy;
    return nx >= 0 && nx < w && ny >= 0 && ny < h ? p.board[nx + ny * w] : undefined;
  };
  const dir = by === 1 ? -1 : 1; // a pawn of `by` attacks from one rank behind (from its point of view)
  for (const dx of [-1, 1]) {
    const q = at(dx, dir);
    if (q && q.side === by && q.kind === PAWN) return true;
  }
  for (const [dx, dy] of KNIGHT_D) {
    const q = at(dx, dy);
    if (q && q.side === by && q.kind === KNIGHT) return true;
  }
  for (const [dx, dy] of KING_D) {
    const q = at(dx, dy);
    if (q && q.side === by && q.kind === KING) return true;
  }
  for (const [ds, kinds] of [[ROOK_D, [ROOK, QUEEN]], [BISHOP_D, [BISHOP, QUEEN]]] as [number[][], number[]][]) {
    for (const [dx, dy] of ds) {
      for (let k = 1; ; k++) {
        const q = at(dx * k, dy * k);
        if (q === undefined) break;
        if (q) {
          if (q.side === by && kinds.includes(q.kind)) return true;
          break;
        }
      }
    }
  }
  return false;
}

export const kingSquare = (p: Position, side: Side) => p.board.findIndex((q) => q?.kind === KING && q.side === side);
export const inCheck = (p: Position, side: Side) => {
  const k = kingSquare(p, side);
  return k >= 0 && attacked(p, k, other(side));
};

/** Moves that follow the piece rules, before checking whether the mover's king is left attacked. */
function pseudo(p: Position): Move[] {
  const { w, h } = p.v;
  const out: Move[] = [];
  const side = p.toMove;
  const fwd = side === 1 ? 1 : -1;
  const lastRank = side === 1 ? h - 1 : 0;
  const startRank = side === 1 ? 1 : h - 2;
  const push = (from: number, to: number, extra: Partial<Move> = {}) => {
    if (p.board[from]!.kind === PAWN && Math.floor(to / w) === lastRank) for (const promo of p.v.promote) out.push({ from, to, promo, ...extra });
    else out.push({ from, to, ...extra });
  };
  for (let s = 0; s < w * h; s++) {
    const pc = p.board[s];
    if (!pc || pc.side !== side) continue;
    const x = s % w, y = Math.floor(s / w);
    const sq = (dx: number, dy: number) => {
      const nx = x + dx, ny = y + dy;
      return nx >= 0 && nx < w && ny >= 0 && ny < h ? nx + ny * w : -1;
    };
    if (pc.kind === PAWN) {
      const one = sq(0, fwd);
      if (one >= 0 && !p.board[one]) {
        push(s, one);
        const two = sq(0, 2 * fwd);
        if (p.v.doubleStep && y === startRank && two >= 0 && !p.board[two]) out.push({ from: s, to: two });
      }
      for (const dx of [-1, 1]) {
        const t = sq(dx, fwd);
        if (t < 0) continue;
        const q = p.board[t];
        if (q && q.side !== side) push(s, t);
        else if (!q && t === p.ep) out.push({ from: s, to: t, epTake: t - fwd * w });
      }
      continue;
    }
    const steps = pc.kind === KNIGHT ? KNIGHT_D : pc.kind === KING ? KING_D : pc.kind === ROOK ? ROOK_D : pc.kind === BISHOP ? BISHOP_D : KING_D;
    const slide = pc.kind === BISHOP || pc.kind === ROOK || pc.kind === QUEEN;
    for (const [dx, dy] of steps) {
      for (let k = 1; ; k++) {
        const t = sq(dx * k, dy * k);
        if (t < 0) break;
        const q = p.board[t];
        if (q && q.side === side) break;
        out.push({ from: s, to: t });
        if (q || !slide) break;
      }
    }
    if (pc.kind === KING && p.v.castling) {
      const rank = side === 1 ? 0 : h - 1;
      const [kRight, qRight] = side === 1 ? ['K', 'Q'] : ['k', 'q'];
      const opp = other(side);
      if (s === 4 + rank * w && !attacked(p, s, opp)) {
        // King side: f and g empty and not attacked, rook on h.
        if (p.castling.includes(kRight) && !p.board[s + 1] && !p.board[s + 2] && !attacked(p, s + 1, opp) && !attacked(p, s + 2, opp)) {
          out.push({ from: s, to: s + 2, rook: { from: s + 3, to: s + 1 } });
        }
        // Queen side: b, c, d empty; c and d not attacked; rook on a.
        if (p.castling.includes(qRight) && !p.board[s - 1] && !p.board[s - 2] && !p.board[s - 3] && !attacked(p, s - 1, opp) && !attacked(p, s - 2, opp)) {
          out.push({ from: s, to: s - 2, rook: { from: s - 4, to: s - 1 } });
        }
      }
    }
  }
  return out;
}

export function play(p: Position, m: Move): Position {
  const { w, h } = p.v;
  const board = p.board.slice();
  const pc = board[m.from]!;
  const taken = board[m.to];
  board[m.to] = m.promo ? { kind: m.promo, side: pc.side } : pc;
  board[m.from] = null;
  if (m.epTake !== undefined) board[m.epTake] = null;
  if (m.rook) {
    board[m.rook.to] = board[m.rook.from];
    board[m.rook.from] = null;
  }
  let castling = p.castling;
  const drop = (c: string) => (castling = castling.replace(c, ''));
  if (pc.kind === KING) pc.side === 1 ? (drop('K'), drop('Q')) : (drop('k'), drop('q'));
  for (const s of [m.from, m.to]) {
    if (s === 0) drop('Q');
    if (s === w - 1) drop('K');
    if (s === (h - 1) * w) drop('q');
    if (s === h * w - 1) drop('k');
  }
  void taken;
  const ep = pc.kind === PAWN && Math.abs(m.to - m.from) === 2 * w ? (m.from + m.to) / 2 : -1;
  return { v: p.v, board, toMove: other(p.toMove), castling, ep };
}

export function legal(p: Position): Move[] {
  return pseudo(p).filter((m) => !inCheck(play(p, m), p.toMove));
}

/** Key for repetition: pieces, side to move, castling rights, and en passant only when a capture there is possible. */
export function positionKey(p: Position): string {
  const pieces = p.board.map((q) => (q ? (q.side === 1 ? 'PNBRQK' : 'pnbrqk')[q.kind - 1] : '.')).join('');
  const epUsable = p.ep >= 0 && pseudo(p).some((m) => m.epTake !== undefined);
  return `${pieces} ${p.toMove} ${p.castling || '-'} ${epUsable ? p.ep : '-'}`;
}

/** Neither side can possibly mate: kings only, or kings plus one knight or bishop, or bishops all on one colour. */
export function deadPosition(p: Position): boolean {
  const rest = p.board.map((q, s) => ({ q, s })).filter((x) => x.q && x.q.kind !== KING);
  if (rest.length === 0) return true;
  if (rest.length === 1 && (rest[0].q!.kind === KNIGHT || rest[0].q!.kind === BISHOP)) return true;
  if (rest.every((x) => x.q!.kind === BISHOP)) {
    const colours = new Set(rest.map((x) => ((x.s % p.v.w) + Math.floor(x.s / p.v.w)) % 2));
    return colours.size === 1;
  }
  return false;
}

export function perft(p: Position, depth: number): number {
  if (depth === 0) return 1;
  const ms = legal(p);
  if (depth === 1) return ms.length;
  let n = 0;
  for (const m of ms) n += perft(play(p, m), depth - 1);
  return n;
}

/** Start position from a back-rank string (piece letters, file a first). */
export function startPosition(v: Variant, backRank: string): Position {
  const board: (Piece | null)[] = new Array(v.w * v.h).fill(null);
  const kindOf: Record<string, number> = { r: ROOK, n: KNIGHT, b: BISHOP, q: QUEEN, k: KING };
  for (let x = 0; x < v.w; x++) {
    board[x] = { kind: kindOf[backRank[x]], side: 1 };
    board[x + v.w] = { kind: PAWN, side: 1 };
    board[x + (v.h - 2) * v.w] = { kind: PAWN, side: 2 };
    board[x + (v.h - 1) * v.w] = { kind: kindOf[backRank[x]], side: 2 };
  }
  return { v, board, toMove: 1, castling: v.castling ? 'KQkq' : '', ep: -1 };
}

export const STANDARD: Variant = { w: 8, h: 8, doubleStep: true, castling: true, promote: [QUEEN, ROOK, BISHOP, KNIGHT] };
/** A published 6x6 variant: no bishops, no castling, no two-square pawn step, no en passant. */
export const SMALL: Variant = { w: 6, h: 6, doubleStep: false, castling: false, promote: [QUEEN, ROOK, KNIGHT] };
