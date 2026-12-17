import { describe, expect, it } from 'vitest';
import { newGame, Runtime } from '@ludidux/core';
import { FakeModel, Ledger } from '../pipeline/model.js';
import { learnGames } from './games.js';
import { learnStrategy } from './learn.js';
import { Solver } from './solver.js';
import { learnTested } from './tested.js';
import { measure, policyChooser, testPolicy } from './policy.js';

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

describe('tested policies', () => {
  it('centre then mirror never loses as first player in the line-loses form, and each rule shows its effect', () => {
    const g = learnGames['nine-cells-misere'];
    const r = testPolicy(g, g.features!, {
      rules: [
        { note: 1, prefer: 'completes_my_line', want: 'low' },
        { note: 2, if: [{ feature: 'i_am_first', min: 1 }, { feature: 'move_number', max: 1 }], prefer: 'centre', want: 'high' },
        { note: 3, if: [{ feature: 'i_am_first', min: 1 }], prefer: 'opposite_their_last', want: 'high' },
      ],
    }, { gamesPerCell: 20, seed: 't' });
    expect(r.full.table['X, first vs perfect']).toBe(0.5);
    expect(r.rules.every((x) => x.effect > 0)).toBe(true);
  });
  it('the rule of thumb written as a policy matches the rule-of-thumb bot on the row game', () => {
    const g = learnGames['hundred-four'];
    const p = { rules: [
      { note: 1, prefer: 'would_be_sixth', want: 'low' as const }, { note: 2, prefer: 'below_all_rows', want: 'low' as const },
      { note: 3, prefer: 'gap', want: 'low' as const }, { note: 4, prefer: 'row_points', want: 'low' as const },
    ] };
    const a = measure(g, policyChooser(p, g.features!, 't'), { gamesPerCell: 40, seed: 't' });
    const b = measure(g, null, { gamesPerCell: 40, seed: 't' });
    expect(Math.abs(a.score - b.score)).toBeLessThan(0.08);
  });
  it('runs the tested loop with a fake model at no cost', async () => {
    const model = new FakeModel(() => '```notes\n1. Avoid your own line.\n```\n```json\n{"rules":[{"note":1,"prefer":"completes_my_line","want":"low"}]}\n```');
    const r = await learnTested({ game: learnGames['nine-cells-misere'], model, ledger: new Ledger('/dev/null', 1), runId: 't', rounds: 2, gamesPerCell: 5, budgetUsd: 0.1 });
    expect(r.rounds[0].test).toBeTruthy();
    expect(r.rounds[1].test).toBeNull(); // the fake repeats itself, and repeats are refused
    expect(r.rounds[1].problems.join()).toMatch(/already tested/);
    expect(r.bars['perfect play'].score).toBeGreaterThan(r.bars['random play'].score);
    expect(model.calls.find((c) => c.job === 'tested.write.1.0')!.prompt).toMatch(/TEST RESULTS/);
  });
});

describe('self-play league', () => {
  it('measures a policy against a field of other policies and keeps rounds against the same field', async () => {
    let n = 0;
    const answers = [
      '{"rules":[{"note":1,"prefer":"completes_my_line","want":"low"}]}',
      '{"rules":[{"note":1,"prefer":"completes_my_line","want":"low"},{"note":2,"prefer":"centre","want":"high"}]}',
      '{"rules":[{"note":1,"prefer":"completes_my_line","want":"high"}]}',
    ];
    const model = new FakeModel((req) => (req.job === 'tested.explain' ? 'ok' : '```notes\n1. x\n```\n```json\n' + answers[Math.min(n++, 2)] + '\n```'));
    const r = await learnTested({ game: learnGames['nine-cells-misere'], model, ledger: new Ledger('/dev/null', 1), runId: 't', rounds: 3, gamesPerCell: 10, budgetUsd: 0.1, league: true });
    expect(r.rounds[0].field).toEqual([]);
    expect(r.rounds[0].kept).toBe(true);
    expect(r.rounds[1].field).toEqual([0]);
    expect(r.rounds[1].bestVsField).toBeDefined();
    expect(r.rounds[2].kept).toBe(false); // completing your own line on purpose loses to the field
    expect(r.fresh?.['your best policy vs your final self-play field']).toBeDefined();
  });
});

describe('blind search control', () => {
  it('evolves policies by self-play with no model', async () => {
    const { evolve } = await import('./evolve.js');
    const r = evolve(learnGames['nine-cells-misere'], { generations: 4, gamesPerCell: 5, seed: 't' });
    expect(r.kept.length).toBeGreaterThan(0);
    expect(r.fresh['best evolved policy'].score).toBeGreaterThanOrEqual(0);
  });
});
