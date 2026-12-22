import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import pack from '../pack.js';

const start = (zones: Record<string, string[]>, seats = 2) => Scenario.given(pack, { seats }).arrange({ 'hand@s1': [], 'hand@s2': [], ...zones });
const comp = (g: Scenario, slot: string, zone: string) => Object.values(g.state.components).find((c) => c.slot === slot && g.state.where[c.id] === zone)!;

describe('leading and following (R2 to R5)', () => {
  it('a crew member gives a go to a player who passed, and played cards go to the pool', () => {
    const g = start({ 'hand@s1': ['k1-w1'], 'hand@s2': ['k2-w1', 'k2-w2', 'k3-w1', 'k3-w2', 'k4-w1'], 'crew@s2': ['k1-w2'], pool: ['k3-w3', 'k4-w3'] });
    g.play('s1', 'play').play('s1', 'k1-w1');
    expect(g.options('s2')).toEqual(['pass']);
    g.play('s2', 'pass').play('s1', 'k3-w3').play('s2', 'k4-w3');
    expect(g.slots('store@s1')).toEqual(['k3-w3']);
    expect(g.slots('store@s2')).toEqual(['k4-w3']);
    expect(g.slots('pool')).toEqual(['k1-w1']);
    expect(g.slots('hand@s2').length).toBe(6); // already five in hand: draws one
  });
  it('three alike name any trade, two once a kind 2 work is finished', () => {
    const three = { 'hand@s1': ['k1-w1', 'k1-w2'], 'hand@s2': [] };
    expect(start(three).options('s1')).toEqual(['play', 'pass']);
    expect(start({ ...three, 'built@s1': ['k2-w1'] }).options('s1')).toEqual(['play', 'set', 'pass']);
  });
  it('wild cards leave the game', () => {
    const g = start({ 'hand@s1': ['wild'] });
    g.play('s1', 'play').play('s1', 'wild').play('s1', 3).play('s2', 'pass');
    expect(g.slots('gone')).toEqual(['wild']);
  });
});

describe('works (T2, T3, W1)', () => {
  it('a work is finished by its last matching card, and a finished kind 1 work then draws a card', () => {
    const g = start({ 'hand@s1': ['k3-w1'], 'store@s1': ['k2-w1', 'k4-w1'], 'works@s1': ['k2-w1'], 'built@s1': ['k1-w1'] });
    g.play('s1', 'play').play('s1', 'k3-w1').play('s2', 'pass').play('s1', 'k2-w1');
    expect(g.slots('built@s1').sort()).toEqual(['k1-w1', 'k2-w1']);
    expect(g.slots(`under@${comp(g, 'k2-w1', 'built@s1').id}`)).toEqual(['k2-w1']);
    expect(g.slots('hand@s1').length).toBe(1);
  });
});

describe('the crew limit (T4)', () => {
  const hire = (extra: Record<string, string[]>) => {
    const g = start({ 'hand@s1': ['k4-w1'], pool: ['k1-w1', 'k2-w1', 'k3-w1', 'k4-w2'], ...extra });
    return g.play('s1', 'play').play('s1', 'k4-w1').play('s2', 'pass').options('s1').map(String).sort();
  };
  it('two spaces and one more for each finished work; kind 4 takes none, kinds 1 and 2 share, no more than two alike', () => {
    expect(hire({ 'crew@s1': ['k3-w2', 'k3-w3'] })).toEqual(['k4-w2']);
    expect(hire({ 'crew@s1': ['k3-w2', 'k1-w2'] })).toEqual(['k2-w1', 'k4-w2']);
    expect(hire({ 'crew@s1': ['k3-w2', 'k3-w3'], 'built@s1': ['k1-w3'] })).toEqual(['k1-w1', 'k2-w1', 'k4-w2']);
  });
});

describe('whole games', () => {
  it('finish with no invariant broken, every rule used', () => {
    const r = simulate(pack, { seats: 3, games: 3, bots: 'random', sealedEvery: 1 });
    expect(r.failures).toBe(0);
    // W1 needs a second work finished, which random play seldom does; it has its own test above.
    expect(r.stats.rulesNeverFired.filter((x) => x !== 'W1')).toEqual([]);
  });
});
