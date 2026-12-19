import { describe, expect, it } from 'vitest';
import { packs } from '../../../packs/registry.js';
import { hashOf } from '@ludidux/graph';
import { playMatch, playerKinds, registerPlayer, replay, simulate, type Player } from './index.js';
import { legalAnswers, Runtime } from '@ludidux/core';

describe('pluggable players', () => {
  it('lists the built-in kinds', () => {
    expect(playerKinds().map((k) => k.id)).toEqual(expect.arrayContaining(['random', 'greedy', 'greedy-careful', 'first']));
  });

  it('plays a whole game with reasons for every move, and the record replays', async () => {
    const rec = await playMatch(packs['hundred-four'], { seed: 'm1', seats: 3, players: ['greedy', 'random'] });
    expect(rec.error).toBeUndefined();
    expect(rec.result).toBeDefined();
    expect(rec.players).toEqual({ s1: 'greedy', s2: 'random', s3: 'greedy' });
    expect(rec.moves.length).toBe(rec.answers.length);
    expect(rec.moves.every((m) => m.why?.summary)).toBe(true);
    const g = rec.moves.find((m) => m.player === 'greedy' && m.options > 1)!;
    expect(g.why!.considered!.length).toBe(g.options);
    expect(g.why!.considered![0].said).toBeTruthy();
    const rt = new Runtime(packs['hundred-four']);
    expect(replay(rt, 'm1', 3, rec.answers).result).toEqual(rec.result);
  });

  it('takes an asynchronous player (as a model-backed one would be)', async () => {
    const slow: Player = {
      name: 'later',
      decide: async (_rt, s, seat) => {
        await Promise.resolve();
        return { answer: legalAnswers(s, seat)[0], why: { summary: 'first', notes: 'thinking in words' } };
      },
    };
    const rec = await playMatch(packs['nine-cells'], { seed: 'm2', seats: 2, players: [slow, 'random'] });
    expect(rec.result).toBeDefined();
    expect(rec.moves[0].why?.notes).toBe('thinking in words');
  });

  it('runs bulk playouts with mixed players, turned each game, keeping the first games whole', () => {
    const r = simulate(packs['eight-ranks'], { seats: 2, games: 20, players: ['greedy', 'random'], rotate: true, keep: 3, seed: 'mix' });
    expect(r.failures).toBe(0);
    expect(r.kept).toHaveLength(3);
    expect(r.kept![0].players).toEqual({ s1: 'greedy', s2: 'random' });
    expect(r.kept![1].players).toEqual({ s1: 'random', s2: 'greedy' });
    expect(r.stats.byPlayer!.greedy.seatGames).toBe(20);
    expect(r.stats.byPlayer!.random.seatGames).toBe(20);
    // Same options, same games.
    const again = simulate(packs['eight-ranks'], { seats: 2, games: 20, players: ['greedy', 'random'], rotate: true, keep: 3, seed: 'mix' });
    expect(hashOf(again.kept![2].answers)).toBe(hashOf(r.kept![2].answers));
  });

  it('refuses a waiting player in bulk playouts', () => {
    registerPlayer({ id: 'test-async', label: 'test', about: 'test', sync: false, make: () => ({ name: 'x', decide: async () => { throw new Error('no'); } }) });
    expect(() => simulate(packs['nine-cells'], { seats: 2, games: 1, players: ['test-async'] })).toThrow(/answer at once/);
  });
});
