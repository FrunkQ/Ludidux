import { describe, expect, it } from 'vitest';
import * as board from './index.js';

// Kinds as integers, as a pack would hold them in props.
const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;

const chessPieces: board.Def['pieces'] = {
  [P]: [
    { step: 'f', capture: 'never' },
    { slide: 'f', min: 2, range: 2, capture: 'never', firstMove: true, passable: true },
    { step: ['fl', 'fr'], capture: 'only', takePassing: true },
  ],
  [N]: [{ leap: board.KNIGHT }],
  [B]: [{ slide: 'diag' }],
  [R]: [{ slide: 'orth' }],
  [Q]: [{ slide: 'all' }],
  [K]: [{ step: 'all' }],
};
const chess = board.rules({
  zone: 'board', geometry: board.square(8, 8), pieces: chessPieces, royal: K,
  castle: { royal: K, partner: R, distance: 2 },
  promote: { kind: P, to: [Q, R, B, N], spares: 'spares', retired: 'promoted' },
});

/** A position from FEN (pieces, side to move, castling, en passant). */
function fen(r: board.Rules, f: string): board.Position {
  const [rows, stm, cast, ep] = f.split(' ');
  const kinds: Record<string, number> = { p: P, n: N, b: B, r: R, q: Q, k: K };
  const layout: Record<string, board.Piece> = {};
  rows.split('/').forEach((row, i) => {
    let x = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) x += Number(ch);
      else {
        layout[`${'abcdefgh'[x]}${8 - i}`] = { kind: kinds[ch.toLowerCase()], side: ch === ch.toUpperCase() ? 1 : 2 };
        x++;
      }
    }
  });
  const p = r.position(layout, stm === 'w' ? 1 : 2);
  // Rights missing from the FEN = those pieces have moved.
  const touched: number[] = [];
  const need: [string, string][] = [['K', 'h1'], ['Q', 'a1'], ['k', 'h8'], ['q', 'a8']];
  for (const [c, sq] of need) if (!cast.includes(c)) touched.push(r.g.cellOf(sq));
  // Every pawn not on its start rank has moved (so it has no two-cell step).
  for (let c = 0; c < 64; c++) {
    const q = p.cells[c];
    if (q?.kind === P && Math.floor(c / 8) !== (q.side === 1 ? 1 : 6)) touched.push(c);
  }
  const passing = ep !== '-' ? [r.g.cellOf(ep) + (stm === 'w' ? -8 : 8), r.g.cellOf(ep)] : [];
  return { ...p, touched, passing };
}

describe('board: chess from patterns alone', () => {
  it('matches the published perft counts', () => {
    const start = fen(chess, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -');
    expect([1, 2, 3].map((d) => board.perft(chess, start, d))).toEqual([20, 400, 8902]);
    const kiwipete = fen(chess, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -');
    expect([1, 2, 3].map((d) => board.perft(chess, kiwipete, d))).toEqual([48, 2039, 97862]);
    const pos3 = fen(chess, '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -');
    expect([1, 2, 3, 4].map((d) => board.perft(chess, pos3, d))).toEqual([14, 191, 2812, 43238]);
    const pos4 = fen(chess, 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -');
    expect([1, 2, 3].map((d) => board.perft(chess, pos4, d))).toEqual([6, 264, 9467]);
  }, 60_000);

  it('names moves in coordinate notation', () => {
    const p = fen(chess, 'r3k2r/8/8/8/8/8/1p6/R3K2R b KQkq -');
    const names = chess.legal(p).map((m) => m.name);
    expect(names).toContain('e8g8');
    expect(names).toContain('e8c8');
    expect(names).toEqual(expect.arrayContaining(['b2a1q', 'b2b1n', 'b2a1r', 'b2b1b']));
  });

  it('captures in passing only straight after the two-cell move', () => {
    let p = fen(chess, '4k3/8/8/8/1p6/8/P7/4K3 w - -');
    p = chess.play(p, chess.legal(p).find((m) => m.name === 'a2a4')!);
    const ep = chess.legal(p).find((m) => m.name === 'b4a3')!;
    expect(ep.take).toEqual([chess.g.cellOf('a4')]);
    const after = chess.play(p, chess.legal(p).find((m) => m.name === 'e8e7')!);
    const later = chess.play(after, chess.legal(after).find((m) => m.name === 'e1e2')!);
    expect(chess.legal(later).map((m) => m.name)).not.toContain('b4a3');
  });
});

describe('board: draughts (jump chains, forced capture, crowning)', () => {
  const MAN = 1, KING = 2;
  const dr = board.rules({
    zone: 'board', geometry: board.square(8, 8),
    pieces: {
      [MAN]: [{ step: ['fl', 'fr'], capture: 'never' }, { jump: ['fl', 'fr'] }],
      [KING]: [{ step: 'diag', capture: 'never' }, { jump: 'diag' }],
    },
    mustCapture: true,
    promote: { kind: MAN, to: [KING], spares: 'spares', retired: 'retired' },
  });
  const man = (side: number) => ({ kind: MAN, side });

  it('must take, and takes the whole chain', () => {
    const p = dr.position({ c3: man(1), d4: man(2), f6: man(2), a3: man(1) });
    const ms = dr.legal(p);
    expect(ms.map((m) => m.name)).toEqual(['c3e5g7']);
    expect(ms[0].take.map((c) => dr.g.name(c)).sort()).toEqual(['d4', 'f6']);
  });

  it('a man crowned mid-chain stops there', () => {
    const p = dr.position({ d6: man(1), e7: man(2), g7: man(2) });
    const ms = dr.legal(p);
    expect(ms.map((m) => m.name)).toEqual(['d6f8']);
    expect(ms[0].promo).toBe(KING);
  });

  it('men only move forwards; the second side faces the other way', () => {
    const p = dr.position({ c3: man(1), f6: man(2) }, 2);
    expect(dr.legal(p).map((m) => m.name).sort()).toEqual(['f6e5', 'f6g5']);
  });
});

describe('board: other boards', () => {
  it('morris: a point-and-line board finds mills', () => {
    // Outer square of a morris board: a7 d7 g7 / g4 / g1 d1 a1 / a4.
    const g = board.graph(['a7', 'd7', 'g7', 'g4', 'g1', 'd1', 'a1', 'a4'], [
      ['a7', 'd7', 'e'], ['d7', 'g7', 'e'], ['g7', 'g4', 's'], ['g4', 'g1', 's'],
      ['d1', 'g1', 'e'], ['a1', 'd1', 'e'], ['a4', 'a1', 's'], ['a7', 'a4', 's'],
    ]);
    const cells: (board.Piece | null)[] = new Array(g.size).fill(null);
    for (const n of ['a7', 'd7', 'g7']) cells[g.cellOf(n)] = { kind: 1, side: 1 };
    cells[g.cellOf('a4')] = { kind: 1, side: 1 };
    expect(board.run(g, cells, g.cellOf('d7'), 'e')).toBe(3);
    expect(board.longestRun(g, cells, g.cellOf('a7'))).toBe(3);
    expect(board.run(g, cells, g.cellOf('a4'), 's')).toBe(2);
    expect(board.neighbours(g, g.cellOf('g4')).map((c) => g.name(c)).sort()).toEqual(['g1', 'g7']);
    // A morris piece moves one step along a line to an empty point.
    const mr = board.rules({ zone: 'board', geometry: g, pieces: { 1: [{ step: 'all', capture: 'never' }] } });
    const p: board.Position = { cells, touched: [], passing: [], toMove: 1 };
    expect(mr.legal(p).map((m) => m.name).sort()).toEqual(['a4a1', 'g7g4']);
  });

  it('Go: groups, liberties and captured groups', () => {
    const g = board.square(5, 5);
    const cells: (board.Piece | null)[] = new Array(25).fill(null);
    const put = (n: string, side: number) => (cells[g.cellOf(n)] = { kind: 1, side });
    put('b2', 2); put('c2', 2);
    for (const n of ['a2', 'b1', 'c1', 'd2', 'b3', 'c3']) put(n, 1);
    const grp = board.group(g, cells, g.cellOf('b2'));
    expect(grp.map((c) => g.name(c))).toEqual(['b2', 'c2']);
    expect(board.liberties(g, cells, grp)).toEqual([]);
    expect(board.deadGroups(g, cells, 2).map((x) => x.map((c) => g.name(c)))).toEqual([['b2', 'c2']]);
    expect(board.deadGroups(g, cells, 1)).toEqual([]);
  });

  it('hex: six neighbours in the middle, three in a corner, lines along axes', () => {
    const g = board.hex(2);
    expect(g.size).toBe(19);
    expect(board.neighbours(g, g.cellOf('0,0'))).toHaveLength(6);
    expect(board.neighbours(g, g.cellOf('2,0'))).toHaveLength(3);
    const cells: (board.Piece | null)[] = new Array(g.size).fill(null);
    for (const n of ['-1,0', '0,0', '1,0', '2,0']) cells[g.cellOf(n)] = { kind: 1, side: 1 };
    expect(board.longestRun(g, cells, g.cellOf('0,0'))).toBe(4);
    const hr = board.rules({ zone: 'board', geometry: g, pieces: { 1: [{ slide: 'all' }] } });
    const p: board.Position = { cells: [...new Array(g.size).fill(null)], touched: [], passing: [], toMove: 1 };
    p.cells[g.cellOf('0,0')] = { kind: 1, side: 1 };
    expect(hr.legal(p)).toHaveLength(12);
  });

  it('four sides facing four ways turn forward and leaps with them', () => {
    const g = board.square(5, 5);
    const r = board.rules({
      zone: 'board', geometry: g, sides: 4, facing: { 1: 'n', 2: 'e', 3: 's', 4: 'w' },
      pieces: { 1: [{ step: 'f', capture: 'never' }, { leap: [[1, 2]] }] },
    });
    const p = r.position({ c3: { kind: 1, side: 2 } }, 2);
    expect(r.legal(p).map((m) => m.name).sort()).toEqual(['c3d3', 'c3e2']);
  });

  it('reach: up to n steps, around pieces, and one-way links', () => {
    const g = board.graph(['1', '2', '3', '4'], [['1', '2', 'e'], ['2', '3', 'e'], ['3', '4', 'e', '']]);
    const cells: (board.Piece | null)[] = new Array(4).fill(null);
    expect([...board.reach(g, cells, g.cellOf('1'), { max: 3 }).keys()].map((c) => g.name(c)).sort()).toEqual(['2', '3', '4']);
    expect([...board.reach(g, cells, g.cellOf('4'), { max: 3 }).keys()]).toEqual([]);
    cells[g.cellOf('2')] = { kind: 1, side: 2 };
    expect([...board.reach(g, cells, g.cellOf('1'), { max: 3 }).keys()]).toEqual([]);
    expect([...board.reach(g, cells, g.cellOf('1'), { max: 3, passThrough: true }).keys()].map((c) => g.name(c)).sort()).toEqual(['3', '4']);
  });

  it('reach: link costs and terrain', () => {
    const g = board.graph(['a', 'b', 'c', 'd'], [['a', 'b', 'e'], ['b', 'c', 'e', undefined, { kind: 'river', cost: 3 }], ['a', 'd', 'n'], ['d', 'c', 'e']]);
    const cells: (board.Piece | null)[] = new Array(4).fill(null);
    const r = board.reach(g, cells, g.cellOf('a'), { max: 3 });
    expect(r.get(g.cellOf('c'))).toBe(2);
    expect(g.link!(g.cellOf('c'), 'w')).toEqual({ kind: 'river', cost: 3 });
    const t = board.withProps(g, { d: { swamp: 1 } });
    const r2 = board.reach(t, cells, t.cellOf('a'), { max: 3, canEnter: (c) => !t.props!(c).swamp });
    expect(r2.get(t.cellOf('c'))).toBeUndefined();
    expect(board.reach(t, cells, t.cellOf('a'), { max: 4, canEnter: (c) => !t.props!(c).swamp }).get(t.cellOf('c'))).toBe(4);
  });
});
