import { describe, expect, it } from 'vitest';
import { applyAnswer, legalAnswers, newGame, Runtime, type GameState } from '@ludidux/core';
import { Scenario, simulate } from '@ludidux/referee';
import pack, { chessSix } from '../pack.js';
import { perft, startPosition, STANDARD } from '../rules.js';

const playAll = (g: Scenario, moves: string[]) => {
  moves.forEach((m, i) => g.play(i % 2 === 0 ? 's1' : 's2', m));
  return g;
};

/** Count move sequences of a given length through the real engine (perft on the pack itself). */
function enginePerft(rt: Runtime, s: GameState, depth: number): number {
  if (depth === 0 || s.result) return 1;
  const seat = s.prompts[0].seat;
  let n = 0;
  for (const a of legalAnswers(s, seat)) {
    const d = structuredClone(s);
    applyAnswer(rt, d, a);
    n += enginePerft(rt, d, depth - 1);
  }
  return n;
}

describe('move rules (R2-R8, R13)', () => {
  it('match the published move counts from the start position', () => {
    expect([1, 2, 3, 4].map((d) => perft(startPosition(STANDARD, 'rnbqkbnr'), d))).toEqual([20, 400, 8902, 197281]);
  });
  it('the pack itself gives 20 then 400 move sequences', () => {
    const rt = new Runtime(pack, {});
    const s = newGame(rt, 'p', 2);
    expect(enginePerft(rt, s, 1)).toBe(20);
    expect(enginePerft(rt, s, 2)).toBe(400);
  });
  it('castles king side and moves the rook', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6']);
    expect(g.options('s1')).toContain('e1g1');
    g.play('s1', 'e1g1');
    const at = (x: number, y: number) => Object.entries(g.state.pos).find(([, p]) => p[0] === x && p[1] === y)?.[0];
    expect(g.state.components[at(6, 0)!].slot).toBe('king-1');
    expect(g.state.components[at(5, 0)!].slot).toBe('rook-1');
  });
  it('takes en passant', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    expect(g.options('s1')).toContain('e5d6');
    g.play('s1', 'e5d6');
    expect(g.slots('taken@s1')).toEqual(['pawn-2']);
  });
  it('promotes a pawn to the chosen piece', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), ['h2h4', 'g7g5', 'h4g5', 'f8g7', 'g5g6', 'a7a6', 'g6h7', 'a6a5']);
    expect(g.options('s1')).toEqual(expect.arrayContaining(['h7g8q', 'h7g8r', 'h7g8b', 'h7g8n']));
    g.play('s1', 'h7g8n');
    expect(g.slots('promoted')).toEqual(['pawn-1']);
  });
});

describe('endings (R9-R12)', () => {
  it('checkmate ends the game for the mating side', () => {
    const g = playAll(Scenario.given(pack, { seats: 2 }), ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(g.state.result?.winners).toEqual(['s2']);
  });
  it('fivefold repetition is a draw', () => {
    const g = Scenario.given(pack, { seats: 2 });
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    let n = 0;
    for (; n < 24 && !g.state.result; n++) g.play(n % 2 === 0 ? 's1' : 's2', cycle[n % 4]);
    expect(n).toBe(16); // the start position comes back for the fifth time after four cycles
    expect(g.state.result?.winners.sort()).toEqual(['s1', 's2']);
  });
});

describe('referee', () => {
  it('plays random games of both boards cleanly', () => {
    expect(simulate(pack, { games: 1, seats: 2, seed: 'chess', sealedEvery: 0 }).failed).toEqual([]);
    expect(simulate(chessSix, { games: 3, seats: 2, seed: 'six', sealedEvery: 0 }).failed).toEqual([]);
  }, 120_000);
});
