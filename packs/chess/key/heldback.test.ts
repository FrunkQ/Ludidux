// Held-back scenarios: written from the rules text (docs/games/chess.md) and the answer key,
// never shown to a builder model. They run at the end of a pipeline run only. They use only
// the interface in the rules text (one prompt per turn, moves in coordinate notation, ties
// list both seats), so they hold for any encoding. Move lists were found by random play
// with the reference move rules (packs/chess/rules.ts).
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

const seatAt = (i: number) => (i % 2 === 0 ? 's1' : 's2');
/** Play a move list from the start; returns the scenario and whose turn is next. */
function line(moves: string[]) {
  const g = Scenario.given(pack, { seats: 2 });
  moves.forEach((m, i) => {
    expect(g.state.result, `game ended before move ${i + 1} (${m})`).toBeFalsy();
    g.play(seatAt(i), m);
  });
  return { g, next: seatAt(moves.length) };
}
const both = ['s1', 's2'];

const THROUGH = 'b2b3 e7e5 b1c3 f8e7 d2d4 e5d4 d1d4 a7a5 d4c5 e7c5 c1b2 b7b6 g1f3 c5f2 e1d1 f2c5 d1e1 g8f6 f3h4 f6g4 h1g1 g4h2 e2e3 h2f1 e1f1 d8g5 c3e4 c5e3 g1h1 b8a6 b2a3'.split(' ');
const QSIDE = 'd2d3 b7b5 d1d2 g7g5 d2g5 e7e6 g5b5 g8h6 b2b3 f8d6 b1c3 d6h2 c1h6 c8b7 h6g5 h2g1 h1g1 h7h5 b5b7 a7a6 g5d8 e8d8 b7c7 d8e8 g1h1 d7d6 f2f4 h8f8 h1h5 e6e5 f4e5 a6a5 c7b8 e8d7 e5d6 a8b8 h5a5 d7d6 a5a4 b8b3'.split(' ');
const RETURNED = 'g2g3 g8h6 b2b3 b8c6 c2c3 h6f5 h2h4 h8g8 d2d3 c6a5 c1h6 a5b3 e2e3 g7g6 d1e2 d7d5 f2f3 e7e6 b1a3 b7b6 h1h3 b3d4 e2b2 d4b5 b2f2 c8a6 f3f4 d8b8 e1d2 g8h8 f2e1 f5e7 e1e2 f8h6 f1g2'.split(' ');
const EP = 'd2d4 c7c5 b2b3 g8f6 e2e4 e7e6 h2h3 f8e7 b1a3 h8f8 d1d2 f6h5 e4e5 c5d4 c2c4 h5f6'.split(' ');
const STALE = 'b1a3 h7h5 e2e3 b7b5 g2g3 f7f6 d1h5 h8h5 f2f4 h5h2 f1b5 c7c5 h1h2 b8c6 b5c6 d7c6 g1e2 c8f5 h2h7 f5h7 e3e4 h7e4 a3b1 e4c2 e1f2 c2b1 f2e3 d8b8 a1b1 g7g5 e3f3 g5f4 e2f4 b8b2 b1b2 e8d7 f4e6 d7e6 b2b8 a8b8 f3f4 f8h6 f4g4 h6d2 c1d2 b8b5 d2c3 e6d5 g4h4 b5b3 h4g4 b3c3 a2a4 d5d6 g4f4 c3g3 f4f5 g3h3 f5e4 h3c3 a4a5 c3g3 a5a6 g3b3 e4f5 g8h6 f5f4 d6d5'.split(' ');
const MATE = 'e2e3 a7a6 g1e2 b7b6 c2c3 b6b5 a2a3 e7e6 b2b4 d7d5 d1a4 e8d7 e3e4 d7c6 a4c2 f8b4 g2g4 d5e4 e1d1 g7g6 a3a4 d8d7 d1e1 d7d8 c2d1 d8h4 a4b5 a6b5 a1a7 f7f5 d1c2 g6g5 e2g3 c6b6 a7c7 a8a7 g3h5 b8a6 c7g7 a7b7 h5f4 a6b8 g7d7 b8c6 f1g2 b4f8 d7f7 h4h6 c2e4 b6a7 e4e3 f8c5 e3e6 g8e7 g2c6 h6h5 e6e2 b5b4 e2e6 h5f7 h2h4 g5f4 e6f5 f7f6 f5c8 b4b3 f2f3 f6e6 c6e4 e6g4 c8b7'.split(' ');
const SEVENTYFIVE = 'b2b3 b7b6 c1b2 e7e5 g1f3 f7f5 b2e5 f8e7 e5g7 e7f6 b3b4 f6g7 b4b5 g7a1 f3h4 a1f6 h4f5 f6a1 f5e7 d8e7 g2g3 c8a6 b5a6 e7e2 f1e2 c7c5 c2c4 g8h6 h1f1 b8a6 e2g4 a8d8 h2h3 a1b2 b1c3 d8a8 g4d7 e8d7 g3g4 b2c1 d1c1 h6g4 c3d1 g4f2 d1f2 h7h6 h3h4 a8e8 e1d1 a6c7 c1c2 e8e7 h4h5 c7d5 c4d5 e7e6 c2c1 d7d8 c1c5 b6c5 a2a3 a7a6 f2g4 d8c7 g4h6 e6h6 f1f3 h6h5 f3d3 h5d5 d3d5 c7b6 d5c5 b6c5 d1c2 c5d6 c2c3 h8h6 c3c2 d6e6 c2d1 h6h7 a3a4 h7d7 d1c1 d7a7 c1c2 e6f6 c2c3 a7f7 c3c2 f7g7 c2d3 g7g4 a4a5 g4c4 d3c4 f6g5 d2d3 g5f5 d3d4 f5f4 c4c5 f4f5 c5d5 f5f6 d5c5 f6g7 c5b4 g7h7 b4b3 h7h8 b3c4 h8g7 c4b3 g7h7 b3c2 h7h6 c2d1 h6h5 d1c1 h5h4 c1d2 h4g3 d2d1 g3f3 d4d5 f3e4 d1d2 e4d5 d2c1 d5c4 c1b2 c4d4 b2b1 d4c5 b1a2 c5d6 a2b3 d6d7 b3c2 d7e6 c2c3 e6d7 c3b3 d7d6 b3a3 d6e6 a3b3 e6f5 b3c2 f5e4 c2c1 e4f5 c1b1 f5g6 b1b2 g6f6 b2b3 f6g7 b3b4 g7f6 b4a3 f6e6 a3b3 e6f7 b3a4 f7g8 a4b4 g8f8 b4c3 f8g7 c3d3 g7h6 d3e4 h6g7 e4d4 g7f6 d4d5 f6g6 d5e5 g6h7 e5f5 h7g8 f5e4 g8f7 e4d5 f7g7 d5e5 g7f7 e5f5 f7g7 f5g4 g7g8 g4f3 g8h7 f3e4 h7g8 e4e3 g8g7 e3e2 g7g8 e2d1 g8h8 d1e1 h8g7 e1f2 g7g8 f2e3 g8h8 e3f4 h8g7 f4e3 g7f7 e3e4 f7f8 e4d4 f8e8 d4d5 e8f8 d5e4 f8e8 e4f3 e8d8 f3e2 d8d7 e2d2 d7d6 d2d3 d6d7 d3e2 d7e7 e2f2 e7e8 f2f1 e8f7 f1g1 f7g7 g1h1 g7h6 h1h2 h6g6 h2h1 g6h6 h1h2 h6h7 h2h1 h7h8 h1h2 h8g8 h2g3 g8f7 g3h2 f7f8 h2h3 f8e8 h3g3 e8d8 g3g4 d8c8 g4f4 c8d7 f4e3 d7c8 e3d3 c8c7 d3d2 c7d8 d2e1 d8c8 e1f1 c8d8 f1f2 d8d7 f2e3 d7c8 e3f3 c8b8 f3g3 b8a7'.split(' ');
const DEADN = 'c2c3 f7f5 e2e3 d7d6 d2d4 g7g5 a2a4 h7h6 e3e4 b7b6 e4e5 a7a6 e1d2 g5g4 g2g3 f5f4 f2f3 a8a7 d2e2 c8b7 h2h4 e8f7 e2d2 b7a8 g1e2 a8b7 a4a5 b7d5 e2f4 d5e4 h1h3 e4f5 h3h1 e7e6 f4h3 d8g5 h4g5 h6h5 b2b4 a7a8 d1c2 h5h4 c2e4 c7c6 d2e3 b6a5 a1a4 f7e8 b1a3 e8d8 e3f4 d6d5 e4b1 h4g3 h1g1 g8f6 b4a5 b8d7 c1d2 a8a7 f4e3 g4f3 b1b6 d7b6 c3c4 b6a8 f1e2 f3f2 g1a1 a8b6 a1e1 d5c4 e1a1 b6d7 a1f1 h8h6 d2e1 f6h7 a3c2 g3g2 c2b4 d7b8 e3f2 a7d7 e2c4 g2f1r f2f1 d8e7 c4d5 h6h4 h3f4 d7c7 f4g2 f5g4 d5b3 f8h6 e1g3 h7f6 b4d3 f6d5 f1g1 e7f7 a4c4 g4f3 d3b4 f7f8 b3c2 h6g7 g5g6 h4h3 g3f2 d5c3 f2g3 f8e7 g1f2 h3h8 c2b3 h8c8 b4a6 f3d1 c4a4 d1f3 g3f4 c6c5 b3d5 g7e5 d5b3 c3e2 a6b4 c8g8 d4e5 c7d7 f4d2 f3g2 b4d5 d7d5 d2f4 e2f4 f2g1 d5d2 b3c2 g8g6 a4f4 d2d5 c2f5 g6h6 f4f1 e7e8 f5c2 d5d8 f1c1 g2c6 c2h7 b8a6 c1c3 d8b8 h7f5 e8d7 f5h3 d7d8 c3c5 h6h4 c5c6 h4h6 c6c4 b8b3 c4c7 h6h4 c7c4 b3g3 g1h2 g3h3 h2g2 h3g3 g2f2 h4h6 c4g4 h6g6 f2e2 a6c7 g4h4 g3g2 e2d3 d8d7 h4h6 g2e2 h6h1 g6g8 h1f1 g8g7 f1f4 d7e8 d3e2 g7g1 f4f6 g1g8 e2d2 c7a6 f6f4 a6b8 a5a6 b8c6 f4a4 g8g2 d2c1 c6a7 c1d1 g2g6 d1c1 g6g4 c1d1 g4b4 d1e2 b4a4 e2d2 a4f4 d2c3 a7b5 c3b3 e8d8 a6a7 b5c3 b3a3 c3b5 a3a2 d8c8 a7a8r c8c7 a8f8 f4f8 a2b1 f8f2 b1c1 f2b2 c1b2 b5a7 b2c1 c7c8 c1c2 c8d7 c2d3 d7d8 d3c4 d8e7 c4c3 e7e8 c3c2 e8f7 c2b3 a7b5 b3b4 f7g8 b4c4 b5c3 c4d4 c3b1 d4c5 g8f8 c5b4 b1a3 b4c5 f8f7 c5c6 a3b1 c6c7 b1a3 c7b7 f7g6 b7c8 g6h7 c8d8 a3c2 d8c8 h7h8 c8c7 h8g7 c7c8 c2a3 c8d7 g7f7 d7d8 a3c4 d8c8 c4e5 c8c7 e5f3 c7c8 f7f8 c8c7 f3g5 c7d7 g5h3 d7c6 f8g8 c6b7 g8f7 b7a8 f7f6 a8b7 h3f4 b7a7 f6g7 a7b7 g7h6 b7c6 h6g7 c6c5 f4d5 c5d6 g7h8 d6e5 h8g7 e5e6'.split(' ');
const DEADB = 'c2c3 f7f5 a2a3 g7g6 e2e3 b8c6 a3a4 b7b5 e1e2 c8b7 g1f3 d8c8 h1g1 f5f4 e2d3 g8f6 h2h3 c6d8 f3h4 b7a6 a1a3 f4e3 a3a1 e7e6 d1b3 f8d6 b3a3 e6e5 a3a2 h7h6 d2e3 b5b4 a2c4 d8f7 g2g4 f7g5 a1a3 c8b8 a4a5 d6e7 g1g2 g5h3 a3a1 c7c5 g4g5 b8d6 d3e2 b4b3 g2g3 e8d8 h4f3 f6e4 g3g1 d6c6 b1d2 c6f6 c4d3 f6f7 f3h2 h6g5 d3b5 e4f6 b5d3 d8c8 h2f3 e5e4 d3c4 c8d8 d2e4 h3f4 e2d1 f4d3 g1g4 a6c4 e4c5 h8h6 f3d4 d3c1 d4e2 h6h3 c5e4 f7e8 a5a6 c1d3 g4g5 d8c7 e2d4 d3b4 d4b5 c7b8 b5a3 h3h8 f1c4 f6g4 a1c1 g4f6 e4c5 h8h7 d1e1 e8d8 g5h5 b4c2 e1d2 f6d5 c5a4 d5f6 c4d3 h7h8 d3f5 d8b6 a3c4 h8f8 d2e2 b6b5 f5g6 d7d6 h5f5 c2a1 a4b6 b5c6 f2f3 f6e4 c1g1 c6e8 c4d2 b8c7 f3e4 e8f7 e2f2 f7g8 b6d7 f8e8 f5d5 e7h4 g1g3 c7c8 d5d3 h4g3 f2g1 g8e6 d3d5 e6f6 e4e5 e8d8 d2e4 f6g5 d5d4 a1c2 d7f8 g5h6 d4d3 h6h5 f8e6 d8d7 e6g5 a8b8 g5h3 b8b5 g6f5 c8d8 f5h7 g3f4 c3c4 c2a3 d3b3 d6e5 e3f4 d7c7 e4c5 c7d7 b3e3 h5h3 e3e2 d7h7 c4b5 h7d7 c5b7 d7b7 e2e5 h3c8 g1f1 c8c6 f1e2 c6b5 e2f2 b7e7 e5e4 b5b6 f2g3 e7h7 e4e2 a3c4 b2b4 h7h1 e2a2 b6b5 g3f2 c4e5 f2e3 b5a4 a2c2 h1h8 c2c7 a4a1 c7c6 h8h6 e3f2 h6h3 f4e5 a1a3 c6c2 a3a2 c2e2 a2g8 e2c2 g8g4 c2d2 g4d7 f2g2 d7d6 d2d5 h3h2 g2g1 d6d5 g1f1 d5f7 f1e1 h2h7 b4b5 f7g6 e1e2 g6g5 e2f3 g5e7 b5b6 e7g7 f3e3 g7c7 b6b7 c7c6 b7b8b c6d5 e5e6 h7h4 b8f4 d5d4 e3f3 d4a1 f4g3 a1f1 f3e3 h4h5 e3d4 h5d5 d4c3 f1e2 g3e1 e2d3 c3b4 d3d1 b4c4 d5e5 e1h4 d8c8 h4g3 d1f3 g3f4 e5e3 c4d4 f3h5 f4e5 h5h6 e5g7 e3f3 d4e4 h6f6 e4d5 f6f5 d5c6 f3e3 g7b2 f5a5 b2a3 c8b8 a3f8 a5f5 f8c5 e3e6 c6b5 e6d6 b5a4 b8a8 a4b4 d6b6 b4c4 f5h5 c5b4 b6d6 b4c5 d6c6 c4b5 h5h6 c5a3 c6a6 a3c1 a6e6 c1h6 e6b6 b5a5 b6b5 a5b5 a8b8 h6f8 b8c8 b5b4 c8d8 b4c3 d8d7 c3d4 d7d8 f8d6 d8d7 d6g3 a7a6 g3b8 d7e6 d4e4 e6f7 b8g3 f7f8 g3h2 f8g8 h2e5 g8f8 e5h2 a6a5 h2e5 f8f7 e5d6 f7g7 d6g3 g7h7 g3c7 h7h8 c7b8 h8g8 e4e5 g8f7 e5d5 a5a4 b8e5 f7e7 e5c7 a4a3 c7a5 e7d7 d5c5 d7e8 a5c7 e8e7 c7b8 e7d8 b8d6 d8e8 c5c6 a3a2 d6e5 a2a1b'.split(' ');

describe('held back: chess', () => {
  it('castling: not through an attacked square', () => {
    const { g, next } = line(THROUGH);
    expect(next).toBe('s2');
    expect(g.options('s2')).not.toContain('e8g8');
  });
  it('castling queen side: allowed when only the b square is attacked', () => {
    const { g } = line(QSIDE);
    expect(g.options('s1')).toContain('e1c1');
  });
  it('castling: the right is lost once the rook has moved, even if it came back', () => {
    const { g } = line(RETURNED);
    expect(g.options('s2')).not.toContain('e8g8');
  });
  it('en passant: only on the very next move', () => {
    const before = line(EP.slice(0, 15));
    expect(before.g.options('s2')).toContain('d4c3');
    const { g } = line([...EP, 'e1d1']);
    expect(g.options('s2')).not.toContain('d4c3');
  });
  it('checkmate ends the game for the side that gave mate', () => {
    const { g } = line(MATE);
    expect(g.state.result?.winners).toEqual(['s1']);
  });
  it('stalemate is a tie', () => {
    const { g } = line(STALE);
    expect([...(g.state.result?.winners ?? [])].sort()).toEqual(both);
  });
  it('seventy-five moves each with no capture or pawn move is a tie', () => {
    const { g } = line(SEVENTYFIVE);
    expect([...(g.state.result?.winners ?? [])].sort()).toEqual(both);
  });
  it('dead position: king and knight against king is a tie at once', () => {
    const { g } = line(DEADN);
    expect([...(g.state.result?.winners ?? [])].sort()).toEqual(both);
  });
  it('dead position: bishops all on one colour is a tie at once', () => {
    const { g } = line(DEADB);
    expect([...(g.state.result?.winners ?? [])].sort()).toEqual(both);
  });
});
