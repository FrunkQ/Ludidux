// Rule pack ldx.chess: the standard two-player game on an 8x8 board (public-domain
// rules, following the international laws by article), and ldx.chess-six, a published
// 6x6 variant (no bishops, no castling, no two-square pawn step, so no en passant).
// The move rules live in rules.ts (script blocks): piece moves, check, castling,
// en passant, promotion. Draws that end the game by themselves are encoded: stalemate,
// dead position, fivefold repetition and 75 moves without a pawn move or capture.
// Draws that a player must claim (threefold, fifty moves) and agreed draws or
// resignation are not, because they are player choices outside the board rules.

import {
  $, R, chooseOption, clockwise, definePack, eachSeat, endGame, eq, let_, list, loop, nextSeat, prompt, script, scriptValue,
  seats, seq, when,
  type E, type GamePack, type List, type Seat, type Stmt,
} from '@ludidux/kit';
import type { HookApi } from '@ludidux/core';
import type { Json } from '@ludidux/graph';
import {
  BISHOP, deadPosition, inCheck, KING, KNIGHT, legal, moveName, PAWN, play, positionKey, QUEEN, ROOK, SMALL, STANDARD, startPosition,
  type Piece, type Position, type Side, type Variant,
} from './rules.js';

const KIND_NAME: Record<number, string> = { [PAWN]: 'pawn', [KNIGHT]: 'knight', [BISHOP]: 'bishop', [ROOK]: 'rook', [QUEEN]: 'queen', [KING]: 'king' };
const lit_ = (v: Json) => ({ k: 'lit', v }) as never;
const sideOf = (seat: string): Side => (seat === 's1' ? 1 : 2);
const seatOfSide = (side: Side) => (side === 1 ? 's1' : 's2');

/** The position as the rules see it, read from the board zone and the game's vars. */
export function readPosition(api: { state: HookApi['state'] }, v: Variant, toMove: Side): Position {
  const s = api.state;
  const board: (Piece | null)[] = new Array(v.w * v.h).fill(null);
  for (const id of s.zones['board'].items) {
    const [x, y] = s.pos[id];
    const c = s.components[id];
    board[x + y * v.w] = { kind: c.props.kind as number, side: c.props.side as Side };
  }
  return { v, board, toMove, castling: (s.vars['castling'] as string) ?? '', ep: (s.vars['ep'] as number) ?? -1 };
}

const pieceAt = (api: HookApi, v: Variant, sq: number) =>
  api.state.zones['board'].items.find((id: string) => {
    const [x, y] = api.state.pos[id];
    return x + y * v.w === sq;
  });

function build(id: string, v: Variant, backRank: string): GamePack {
  const counts: Record<string, number> = {};
  for (const ch of backRank) counts[ch] = (counts[ch] ?? 0) + 1;
  const letterKind: Record<string, number> = { r: ROOK, n: KNIGHT, b: BISHOP, q: QUEEN, k: KING };
  // Spares for promotion: as many of each promotable kind as there are pawns.
  const components = ([1, 2] as Side[]).flatMap((side) => [
    { slot: `pawn-${side}`, type: 'piece', count: v.w, props: { kind: PAWN, side }, zone: 'box' },
    ...Object.entries(counts).map(([ch, n]) => ({ slot: `${KIND_NAME[letterKind[ch]]}-${side}`, type: 'piece', count: n, props: { kind: letterKind[ch], side }, zone: 'box' })),
    ...v.promote.map((k) => ({ slot: `spare-${KIND_NAME[k]}-${side}`, type: 'piece', count: v.w, props: { kind: k, side, spare: 1 }, zone: `spares` })),
  ]);

  const hooks = {
    /** Put every piece on its starting square. */
    setup: (api: HookApi) => {
      const out: Stmt[] = [];
      const used = new Set<string>();
      const take = (slot: string) => {
        const pick = api.zoneItems('box').find((c: string) => api.state.components[c].slot === slot && !used.has(c))!;
        used.add(pick);
        return pick;
      };
      for (let x = 0; x < v.w; x++) {
        const k = KIND_NAME[letterKind[backRank[x]]];
        out.push({ k: 'place', comp: lit_(take(`${k}-1`)), to: lit_('board'), pos: lit_([x, 0]) } as Stmt);
        out.push({ k: 'place', comp: lit_(take('pawn-1')), to: lit_('board'), pos: lit_([x, 1]) } as Stmt);
        out.push({ k: 'place', comp: lit_(take('pawn-2')), to: lit_('board'), pos: lit_([x, v.h - 2]) } as Stmt);
        out.push({ k: 'place', comp: lit_(take(`${k}-2`)), to: lit_('board'), pos: lit_([x, v.h - 1]) } as Stmt);
      }
      out.push({ k: 'setVar', name: 'castling', value: lit_(v.castling ? 'KQkq' : '') } as Stmt);
      // The start position counts towards repetition too.
      out.push({ k: 'setVar', name: 'history', value: lit_([positionKey(startPosition(v, backRank))]) } as Stmt);
      return out;
    },

    /** Every legal move for the seat, as from-square, to-square and promotion letter (e2e4, e7e8q). */
    moves: (api: HookApi, seat: Json) => legal(readPosition(api, v, sideOf(seat as string))).map((m) => moveName(v, m)),

    /** Carry out a move: captures go to the capturer's taken pile, a promoted pawn is swapped for a spare. */
    applyMove: (api: HookApi, seat: Json, name: Json) => {
      const side = sideOf(seat as string);
      const p = readPosition(api, v, side);
      const m = legal(p).find((x) => moveName(v, x) === name)!;
      const out: Stmt[] = [];
      const mover = pieceAt(api, v, m.from)!;
      const victimSq = m.epTake ?? m.to;
      const victim = pieceAt(api, v, victimSq);
      if (victim) out.push({ k: 'move', comps: lit_(victim), to: lit_(`taken@${seat}`), at: 'top', rule: m.epTake !== undefined ? 'R7' : 'R3' } as Stmt);
      const xy = (sq: number) => lit_([sq % v.w, Math.floor(sq / v.w)]);
      if (m.promo) {
        const spare = api.zoneItems('spares').find((c: string) => api.prop(c, 'kind') === m.promo && api.prop(c, 'side') === side)!;
        out.push({ k: 'move', comps: lit_(mover), to: lit_('promoted'), at: 'top', rule: 'R8' } as Stmt);
        out.push({ k: 'place', comp: lit_(spare), to: lit_('board'), pos: xy(m.to), rule: 'R8' } as Stmt);
      } else out.push({ k: 'place', comp: lit_(mover), to: lit_('board'), pos: xy(m.to) } as Stmt);
      if (m.rook) out.push({ k: 'place', comp: lit_(pieceAt(api, v, m.rook.from)!), to: lit_('board'), pos: xy(m.rook.to), rule: 'R6' } as Stmt);
      const next = play(p, m);
      const pawnOrCapture = api.prop(mover, 'kind') === PAWN || !!victim;
      const clock = pawnOrCapture ? 0 : ((api.state.vars['clock'] as number) ?? 0) + 1;
      const history = pawnOrCapture ? [] : [...((api.state.vars['history'] as string[]) ?? [])];
      history.push(positionKey(next));
      out.push(
        { k: 'setVar', name: 'castling', value: lit_(next.castling) } as Stmt,
        { k: 'setVar', name: 'ep', value: lit_(next.ep) } as Stmt,
        { k: 'setVar', name: 'clock', value: lit_(clock) } as Stmt,
        { k: 'setVar', name: 'history', value: lit_(history) } as Stmt,
      );
      return out;
    },

    /** How the game stands for the seat about to move: play, mate, stalemate, dead, repetition or seventy-five. */
    outcome: (api: HookApi, seat: Json) => {
      const p = readPosition(api, v, sideOf(seat as string));
      if (legal(p).length === 0) return inCheck(p, p.toMove) ? 'mate' : 'stalemate';
      if (deadPosition(p)) return 'dead';
      const h = (api.state.vars['history'] as string[]) ?? [];
      const key = positionKey(p);
      if (h.filter((x) => x === key).length >= 5) return 'repetition';
      if (((api.state.vars['clock'] as number) ?? 0) >= 150) return 'seventy-five';
      return 'play';
    },

    /** Material for a seat (pawn 1, knight 3, bishop 3, rook 5, queen 9), for the greedy bot. */
    material: (api: HookApi, seat: Json) => {
      const val: Record<number, number> = { [PAWN]: 1, [KNIGHT]: 3, [BISHOP]: 3, [ROOK]: 5, [QUEEN]: 9, [KING]: 0 };
      let n = 0;
      for (const c of api.zoneItems('board')) {
        const k = api.prop(c, 'kind') as number;
        n += (api.prop(c, 'side') === sideOf(seat as string) ? 1 : -1) * val[k];
      }
      return n;
    },
  };

  const me = $<Seat>('player');
  const state = $<string>('state');
  const flow: Stmt = seq(
    R('R1', script('setup')),
    loop(
      eachSeat(clockwise(), (s) =>
        seq(
          let_('player', s),
          R('R2', prompt(me, chooseOption(scriptValue<List<Json>>('moves', me)), 'move', { label: 'move' })),
          R('R2', script('applyMove', me, $('move'))),
          let_('state', scriptValue<string>('outcome', nextSeat(me))),
          R('R9', when(eq(state, 'mate'), endGame(list<Seat>(me)))),
          R('R10', when(eq(state, 'stalemate'), endGame(seats()))),
          R('R11', when(eq(state, 'dead'), endGame(seats()))),
          R('R12', when(eq(state, 'repetition'), endGame(seats()))),
          R('R12', when(eq(state, 'seventy-five'), endGame(seats()))),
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
    vars: [
      { name: 'castling', initial: '' },
      { name: 'ep', initial: -1 },
      { name: 'clock', initial: 0 },
      { name: 'history', initial: [] },
    ],
    flow,
    evaluate: scriptValue<number>('material', $<Seat>('seat')) as E<number>,
    hooks,
  });
}

export const chess = build('ldx.chess', STANDARD, 'rnbqkbnr');
export const chessSix = build('ldx.chess-six', SMALL, 'rnqknr');
export default chess;
export { seatOfSide };
