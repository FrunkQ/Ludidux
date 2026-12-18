// Rule pack ldx.chess: the standard two-player game on an 8x8 board (public-domain
// rules, following the international laws by article), and ldx.chess-six, a published
// 6x6 variant (no bishops, no castling, no two-square pawn step, so no en passant).
// Piece moves, check, castling, en passant and promotion are data for the Kit's
// board module; rules.ts is kept only as the independent reference for tests.
// Draws that end the game by themselves are encoded: stalemate,
// dead position, fivefold repetition and 75 moves without a pawn move or capture.
// Draws that a player must claim (threefold, fifty moves) and agreed draws or
// resignation are not, because they are player choices outside the board rules.

import {
  $, R, board, clockwise, definePack, eachSeat, endGame, ge, let_, loop, nextSeat, scriptValue, seats, seq, when,
  type E, type GamePack, type Seat, type Stmt,
} from '@ludidux/kit';
import type { HookApi } from '@ludidux/core';

const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
const KIND: Record<string, number> = { p: PAWN, n: KNIGHT, b: BISHOP, r: ROOK, q: QUEEN, k: KING };
const NAME: Record<number, string> = { [PAWN]: 'pawn', [KNIGHT]: 'knight', [BISHOP]: 'bishop', [ROOK]: 'rook', [QUEEN]: 'queen', [KING]: 'king' };

interface Variant {
  size: number;
  backRank: string;
  doubleStep: boolean;
  castling: boolean;
  promote: number[];
}

function build(id: string, v: Variant): GamePack {
  // How each piece moves (R4, R5) and captures (R3); the module does the board work.
  const pieces: board.Def['pieces'] = {
    [PAWN]: [
      { step: 'f', capture: 'never', rule: 'R5' },
      ...(v.doubleStep ? [{ slide: 'f', min: 2, range: 2, capture: 'never', firstMove: true, passable: true, rule: 'R5' } as const] : []),
      { step: ['fl', 'fr'], capture: 'only', takePassing: v.doubleStep, rule: 'R5' },
    ],
    [KNIGHT]: [{ leap: board.KNIGHT, rule: 'R4' }],
    [BISHOP]: [{ slide: 'diag', rule: 'R4' }],
    [ROOK]: [{ slide: 'orth', rule: 'R4' }],
    [QUEEN]: [{ slide: 'all', rule: 'R4' }],
    [KING]: [{ step: 'all', rule: 'R4' }],
  };
  const pawns = 'p'.repeat(v.size), empty = '.'.repeat(v.size);
  const rows = [v.backRank, pawns, ...Array(v.size - 4).fill(empty), pawns.toUpperCase(), v.backRank.toUpperCase()];
  const legend = Object.fromEntries(Object.entries(KIND).flatMap(([ch, k]) => [[ch, `${NAME[k]}-2`], [ch.toUpperCase(), `${NAME[k]}-1`]]));

  const B = board.define({
    zone: 'board',
    geometry: board.square(v.size, v.size),
    pieces,
    royal: KING, royalRule: 'R13', captureRule: 'R3', passingRule: 'R7',
    ...(v.castling ? { castle: { royal: KING, partner: ROOK, distance: 2, rule: 'R6' } } : {}),
    promote: { kind: PAWN, to: v.promote, spares: 'spares', retired: 'promoted', rule: 'R8' },
    captured: 'taken',
    quietResetKinds: [PAWN],
    values: { [PAWN]: 1, [KNIGHT]: 3, [BISHOP]: 3, [ROOK]: 5, [QUEEN]: 9, [KING]: 0 },
    start: board.fromRows(rows, legend),
  });

  // Pieces: the starting set, plus spares for promotion (as many of each kind as there are pawns).
  const counts: Record<string, number> = {};
  for (const ch of v.backRank) counts[ch] = (counts[ch] ?? 0) + 1;
  const components = [1, 2].flatMap((side) => [
    { slot: `pawn-${side}`, type: 'piece', count: v.size, props: { kind: PAWN, side }, zone: 'box' },
    ...Object.entries(counts).map(([ch, n]) => ({ slot: `${NAME[KIND[ch]]}-${side}`, type: 'piece', count: n, props: { kind: KIND[ch], side }, zone: 'box' })),
    ...v.promote.map((k) => ({ slot: `spare-${NAME[k]}-${side}`, type: 'piece', count: v.size, props: { kind: k, side, spare: 1 }, zone: 'spares' })),
  ]);

  /** R11: neither side can mate: kings only, kings and one knight or bishop, or bishops all on one colour. */
  const dead = (api: HookApi) => {
    const rest = B.read(api).cells.flatMap((q, c) => (q && q.kind !== KING ? [{ kind: q.kind, c }] : []));
    if (rest.length === 0) return true;
    if (rest.length === 1 && (rest[0].kind === KNIGHT || rest[0].kind === BISHOP)) return true;
    return rest.every((x) => x.kind === BISHOP) && new Set(rest.map((x) => ((x.c % v.size) + Math.floor(x.c / v.size)) % 2)).size === 1;
  };

  const me = $<Seat>('player');
  const next = $<Seat>('next');
  const flow: Stmt = seq(
    R('R1', B.setup()),
    loop(
      eachSeat(clockwise(), (s) =>
        seq(
          let_('player', s),
          R('R2', B.turn(me)),
          let_('next', nextSeat(me)),
          // Mate (R9) or stalemate (R10), else a dead position (R11), fivefold repetition or 75 quiet moves (R12).
          when(
            B.stuck(next),
            B.endWhenStuck(next, me, { winRule: 'R9', drawRule: 'R10' }),
            when(scriptValue('dead'), R('R11', endGame(seats())),
              when(ge(B.repeats(), 5), R('R12', endGame(seats())),
                when(ge(B.quiet(), 150), R('R12', endGame(seats())))))),
        ),
      ),
      { label: 'game' },
    ),
  );

  return definePack({
    id,
    version: '0.1.0',
    players: { min: 2, max: 2 },
    rules: [
      { id: 'R1', ref: 'Art. 2 (initial position)' },
      { id: 'R2', ref: 'Art. 1 and 3.1 (players move alternately; first player starts)' },
      { id: 'R3', ref: 'Art. 3.1 (capture by moving to an occupied square)' },
      { id: 'R4', ref: 'Art. 3.2-3.6 (bishop, rook, queen, knight, king moves)' },
      { id: 'R5', ref: 'Art. 3.7 (pawn moves)' },
      { id: 'R6', ref: 'Art. 3.8.2 (castling)' },
      { id: 'R7', ref: 'Art. 3.7.4 (en passant)' },
      { id: 'R8', ref: 'Art. 3.7.5 (promotion)' },
      { id: 'R9', ref: 'Art. 5.1 (checkmate)' },
      { id: 'R10', ref: 'Art. 5.2.1 (stalemate)' },
      { id: 'R11', ref: 'Art. 5.2.2 (dead position)' },
      { id: 'R12', ref: 'Art. 9.6 (fivefold repetition, 75 moves)' },
      { id: 'R13', ref: 'Art. 3.9 (check: a move may not leave or place the own king under attack)' },
    ],
    zones: [
      { name: 'box', shape: 'set', visibility: 'public' },
      { name: 'spares', shape: 'set', visibility: 'public' },
      { name: 'promoted', shape: 'set', visibility: 'public' },
      { name: 'board', shape: 'grid', visibility: 'public' },
      { name: 'taken', shape: 'row', visibility: 'public', perSeat: true },
    ],
    components,
    vars: B.vars,
    flow,
    evaluate: B.material($<Seat>('seat')) as E<number>,
    hooks: { ...B.hooks, dead },
    scriptNotes: {
      dead: { rule: 'R11', kind: 'game logic', does: 'dead position: no mate possible with the material left', closest: 'board.game', whyNot: 'the board helper has no insufficient-material test' },
    },
  });
}

export const chess = build('ldx.chess', { size: 8, backRank: 'rnbqkbnr', doubleStep: true, castling: true, promote: [QUEEN, ROOK, BISHOP, KNIGHT] });
/** A published 6x6 variant: no bishops, no castling, no two-square pawn step, no en passant. */
export const chessSix = build('ldx.chess-six', { size: 6, backRank: 'rnqknr', doubleStep: false, castling: false, promote: [QUEEN, ROOK, KNIGHT] });
export default chess;
