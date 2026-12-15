// Held-back scenarios: written from the rulebook and the answer key, never
// shown to a builder model. They run at the end of a pipeline run only.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

const start = (seats: number, zones: Record<string, string[]>) => Scenario.given(pack, { seats }).arrange(zones);

describe('held back: eight-ranks', () => {
  it('A4: rank 3 with equal ranks puts nobody out', () => {
    const g = start(3, { 'hand@s1': ['rank-3', 'rank-2'], 'hand@s2': ['rank-2'], 'hand@s3': ['rank-1'] });
    g.play('s1', 'rank-3').play('s1', 's2');
    expect([g.status('s1'), g.status('s2')]).toEqual(['active', 'active']);
  });
  it('A3: rank 5 on an empty deck gives the set-aside card', () => {
    const g = start(3, { 'hand@s1': ['rank-5', 'rank-1'], 'hand@s2': ['rank-2'], 'hand@s3': ['rank-3'], aside: ['rank-6'] });
    g.rig((s) => {
      s.zones.box.items.push(...s.zones.deck.items);
      for (const id of s.zones.deck.items) s.where[id] = 'box';
      s.zones.deck.items = [];
    });
    const from = g.state.log.length;
    g.play('s1', 'rank-5').play('s1', 's2');
    // (The empty deck then ends the round, so look at what moved.)
    const moved = g.state.log.slice(from).filter((e) => e.op === 'move' && e.data.to === 'hand@s2').map((e) => e.data.slot);
    expect(moved[0]).toBe('rank-6');
  });
  it('A5: holding rank 7 with rank 6 only rank 7 may be played', () => {
    const g = start(2, { 'hand@s1': ['rank-7', 'rank-6'], 'hand@s2': ['rank-1'] });
    expect(g.options('s1')).toEqual(['rank-7']);
  });
  it('A2: rank 5 may target its own player', () => {
    const g = start(2, { 'hand@s1': ['rank-5', 'rank-2'], 'hand@s2': ['rank-1'] });
    g.play('s1', 'rank-5');
    expect(g.options('s1')).toContain('s1');
  });
});
