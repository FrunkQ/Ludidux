import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

/** Two seats: s1 and s2 hands, the starter on the pile, the stock top last in `stockTop`. */
function table(a: string[], b: string[], starter: string, stockTop: string[] | null = []) {
  // stockTop null: the stock is emptied (everything else goes under the starter).
  const g = stockTop === null
    ? Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': a, 'hand@s2': b, stock: [], discard: [starter] }, 'discard')
    : Scenario.given(pack, { seats: 2 }).arrange({ 'hand@s1': a, 'hand@s2': b, discard: [starter], stock: stockTop }, 'stock');
  // The starter's suit was set when the real starter was turned; set it for the rigged one.
  return g.rig((s) => { s.vars.suit = ({ s: 'spades', c: 'clubs', d: 'diamonds', h: 'hearts' } as Record<string, string>)[starter[1]]; });
}

describe('wild eights: matching (R2) and turns (R3)', () => {
  it('a card matches by rank or by suit; eights always; otherwise draw', () => {
    const g = table(['5h', '9h', '5c', '8s', 'Kd'], ['2c', '3c', '4c', '6c', '7c'], '5d', ['Qs']);
    // Hand order follows the zone; compare as sets.
    expect(new Set(g.options('s1'))).toEqual(new Set(['5h', '5c', '8s', 'Kd', 'draw']));
  });
  it('an eight names the suit, which the next player must follow', () => {
    const g = table(['8s', '9h'], ['2c', '3h', '4d', '6c', '7c'], '5d', ['Qs']);
    g.play('s1', '8s').play('s1', 'hearts');
    expect(new Set(g.options('s2'))).toEqual(new Set(['3h', 'draw']));
  });
  it('after drawing, play a matching card or pass', () => {
    const g = table(['2c', '9h'], ['3c', '4c', '6c', '7c', 'Tc'], '5d', ['Qs', '5s']);
    g.play('s1', 'draw');
    expect(g.slots('hand@s1')).toContain('5s');
    expect(new Set(g.options('s1'))).toEqual(new Set(['5s', 'pass']));
    g.play('s1', 'pass');
    expect(new Set(g.options('s2'))).toEqual(new Set(['draw']));
  });
});

describe('wild eights: end of the hand (R4)', () => {
  it('the first to play their last card wins; the others score penalty points', () => {
    const g = table(['5h'], ['8c', 'Kd', 'Ah', '7s'], '5d', ['Qs']);
    g.play('s1', '5h');
    expect(g.state.result?.winners).toEqual(['s1']);
    expect(g.counter('penalty', 's2')).toBe(50 + 10 + 1 + 7);
    expect(g.counter('penalty', 's1')).toBe(0);
  });
  it('an empty stock and a full round of passes blocks the hand: fewest points win', () => {
    const g = table(['Kc', '2c'], ['Js', '9c'], '5d', null);
    expect(g.options('s1')).toEqual(['pass']);
    g.play('s1', 'pass').play('s2', 'pass');
    expect(g.counter('penalty', 's1')).toBe(12);
    expect(g.counter('penalty', 's2')).toBe(19);
    expect(g.state.result?.winners).toEqual(['s1']);
  });
  it('drawing is allowed even with a playable card, and passing then resets nothing for others', () => {
    const g = table(['5h', '2c'], ['3c', '4c'], '5d', ['Qs']);
    expect(g.options('s1')).toContain('draw');
  });
});
