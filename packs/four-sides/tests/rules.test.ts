import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import pack from '../pack.js';

const comp = (g: Scenario, slot: string, zone?: string) => Object.values(g.state.components).find((c) => c.slot === slot && (!zone || g.state.where[c.id] === zone))!;
const start = (s1: string[], extra: Record<string, string[]> = {}) => Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': s1, 'hand@s2': [], ...extra });

describe('attaching a split guest (R4, R5)', () => {
  it('asks which half, puts it on that side, pays, and the other half counts for nothing', () => {
    const g = start(['tb-1a', 'host-2', 'host-3'], { 'area@s1': ['host-1'] });
    g.play('s1', 'guest').play('s1', 'tb-1a');
    expect(g.options('s1')).toEqual([1, 2]);
    g.play('s1', 1);
    const host = comp(g, 'host-1', 'area@s1');
    const left = g.options('s1');
    expect(left).toEqual([`top@${host.id}`]);
    g.play('s1', left[0]).play('s1', 'host-3');
    const card = comp(g, 'tb-1a', `top@${host.id}`);
    expect(card.props).toEqual({ use: 1, side: 1, guest: 1, cost: 1, likes: 1 });
    expect(g.slots('pool')).toEqual(['host-3']);
  });
  it('offers only halves with a free side: guest 2 shares its side, others do not', () => {
    const g = start(['tb-1a', 'host-2', 'host-3'], { 'area@s1': ['host-1'] });
    g.play('s1', 'guest').play('s1', 'tb-1a').play('s1', 2).play('s1', `bottom@${comp(g, 'host-1', 'area@s1').id}`);
    g.arrange({ 'hand@s2': [], 'hand@s1': ['tb-2a', 'tb-3b'] });
    g.play('s2', 'draw').play('s2', 'deck').play('s2', 'deck');
    g.play('s1', 'guest').play('s1', 'tb-2a');
    expect(g.options('s1')).toEqual([1, 2]); // top is free, and guest 2 may join guest 2
    const h = Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': ['tb-1b', 'tb-3b', 'host-2', 'host-3', 'host-4'], 'area@s1': ['host-1'] });
    h.play('s1', 'guest').play('s1', 'tb-1b').play('s1', 2).play('s1', `bottom@${comp(h, 'host-1', 'area@s1').id}`).play('s1', 'host-2').play('s1', 'host-3');
    h.arrange({ 'hand@s1': ['tb-3b', 'host-2', 'host-3', 'host-4'] });
    h.play('s2', 'draw').play('s2', 'deck').play('s2', 'deck');
    h.play('s1', 'guest').play('s1', 'tb-3b');
    expect(h.options('s1').every((o) => String(o).startsWith('top@'))).toBe(true); // guest 5 cannot share, so only the top half is left and it is not asked
  });
});

describe('a guest attached to a host carries its ability (G3)', () => {
  it('guest 3 draws when its owner fills a top side, on a blank host too', () => {
    const g = start(['lr-a', 'tb-1a', 'host-2', 'host-3', 'host-4']);
    g.play('s1', 'blank').play('s1', 'host-4');
    const blank = comp(g, 'host-4', 'blanks@s1');
    g.play('s2', 'draw').play('s2', 'deck').play('s2', 'deck');
    g.play('s1', 'guest').play('s1', 'lr-a').play('s1', 1).play('s1', `left@${blank.id}`).play('s1', 'host-2');
    g.play('s2', 'draw').play('s2', 'deck').play('s2', 'deck');
    const before = g.slots('deck').length;
    g.play('s1', 'guest').play('s1', 'tb-1a').play('s1', 1).play('s1', `top@${blank.id}`).play('s1', 'host-3');
    expect(g.slots('deck').length).toBe(before - 1);
    // The other player sees the guests but not what the blank host is.
    const v = JSON.stringify({ ...g.view('s2'), log: [] });
    expect(v).not.toContain(`@${blank.id}`);
    expect(v).toContain('left@x');
  });
});

describe('whole games', () => {
  it('finish with no invariant broken, every rule used', () => {
    const r = simulate(pack, { seats: 3, games: 2, bots: 'random', sealedEvery: 1 });
    expect(r.failures).toBe(0);
    expect(r.stats.rulesNeverFired).toEqual([]);
  });
});
