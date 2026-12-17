import { describe, expect, it } from 'vitest';
import { newGame, Runtime } from '@ludidux/core';
import { FakeModel, Ledger } from '../pipeline/model.js';
import { learnGames } from './games.js';
import { learnStrategy } from './learn.js';
import { Solver } from './solver.js';

describe('exact solver on the 3x3 line games', () => {
  for (const name of ['nine-cells', 'nine-cells-misere']) {
    it(`${name}: perfect play from the empty grid is a tie`, () => {
      const g = learnGames[name];
      const rt = new Runtime(g.pack, {});
      const solver = new Solver(rt, g.key);
      expect(solver.value(newGame(rt, 'x', 2), 's1')).toBe(0);
    });
  }
  it('standard: every first move keeps the tie; in line-loses only the centre does', () => {
    const value = (name: string) => {
      const g = learnGames[name];
      const rt = new Runtime(g.pack, {});
      const solver = new Solver(rt, g.key);
      return Object.fromEntries(solver.graded(newGame(rt, 'x', 2)).map((x) => [x.answer.choice, x.value]));
    };
    expect(Object.values(value('nine-cells')).every((v) => v === 0)).toBe(true);
    const m = value('nine-cells-misere');
    expect(m.c5).toBe(0);
    expect(Object.entries(m).filter(([c]) => c !== 'c5').every(([, v]) => v === -1)).toBe(true);
  });
});

describe('learning loop (dry run)', () => {
  it('plays, reflects, keeps or rejects notes and explains, with no cost', async () => {
    const model = new FakeModel((req) => (req.job.startsWith('move') ? `MOVE: ${req.prompt.match(/Legal moves: (?:row )?(\d+)/)![1]}\nWHY: first` : '```notes\n1. Take the first free cell.\n```'));
    const r = await learnStrategy({
      game: learnGames['nine-cells'], model, ledger: new Ledger('/dev/null', 1), runId: 't', rounds: 2, gamesPerCell: 1, budgetUsd: 0.1, seed: 's',
    });
    expect(r.rounds).toHaveLength(2);
    expect(r.rounds[0].games).toHaveLength(4);
    expect(r.rounds[0].table['X, first vs perfect'].win).toBe(0);
    expect(r.explanation.length).toBeGreaterThan(0);
  });
});

describe('learning loop on a multi-seat hidden-choice game (dry run)', () => {
  it('plays one measured hand at a table of four and builds the evidence table', async () => {
    const model = new FakeModel((req) => (req.job.startsWith('move') ? `MOVE: ${req.prompt.match(/Legal moves: (?:row )?(\d+)/)![1]}\nWHY: lowest` : '```notes\n1. Play low.\n```'));
    const r = await learnStrategy({
      game: learnGames['hundred-four'], model, ledger: new Ledger('/dev/null', 1), runId: 't', rounds: 2, gamesPerCell: 1, budgetUsd: 0.1, seed: 's', concurrency: 2,
    });
    expect(r.rounds[0].games).toHaveLength(2);
    const g = r.rounds[0].games[0];
    expect(g.moves.filter((m) => m.by === 'model' && m.label === 'choose')).toHaveLength(10);
    expect(r.rounds[0].fallbacks).toBe(0);
    expect(g.points).toBeGreaterThanOrEqual(0);
    const reflect = model.calls.find((c) => c.job.startsWith('reflect'))!.prompt;
    expect(reflect).toMatch(/points per card/);
  });
});
