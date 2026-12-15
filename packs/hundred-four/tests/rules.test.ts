import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import pack from '../pack.js';

const c = (n: number) => `card-${n}`;
const rows = (g: Scenario) => ['row1', 'row2', 'row3', 'row4'].map((r) => g.slots(r));

/** Two seats with chosen hands and rows. */
function table(s1: number[], s2: number[], rowStarts: number[][]) {
  return Scenario.given(pack, { seats: 2 }).arrange({
    'hand@s1': s1.map(c),
    'hand@s2': s2.map(c),
    row1: rowStarts[0].map(c),
    row2: rowStarts[1].map(c),
    row3: rowStarts[2].map(c),
    row4: rowStarts[3].map(c),
  });
}

describe('setup (R1)', () => {
  it('deals ten cards to each seat and starts four rows', () => {
    const g = Scenario.given(pack, { seats: 4 });
    for (const s of ['s1', 's2', 's3', 's4']) expect(g.slots(`hand@${s}`)).toHaveLength(10);
    expect(rows(g).map((r) => r.length)).toEqual([1, 1, 1, 1]);
    expect(g.slots('deck')).toHaveLength(104 - 40 - 4);
  });
  it('has the right penalty values on the cards', () => {
    const g = Scenario.given(pack, { seats: 2 });
    const heads = (n: number) => Object.values(g.state.components).find((x) => x.slot === c(n))!.props.heads;
    expect([heads(55), heads(11), heads(10), heads(5), heads(1), heads(100)]).toEqual([7, 5, 3, 2, 1, 3]);
    const total = Object.values(g.state.components).reduce((a, x) => a + (x.props.heads as number), 0);
    expect(total).toBe(171);
  });
});

describe('choosing at once (R2, R3)', () => {
  it('asks every seat at the same time and hides choices until all are in', () => {
    const g = table([20, 30], [40, 50], [[10], [15], [60], [70]]);
    expect(g.prompt('s1')).toBeDefined();
    expect(g.prompt('s2')).toBeDefined();
    g.play('s1', c(20));
    expect(g.view('s2').waiting).toEqual(['s2']);
    expect(g.visibleSlots('s2', 'pending@s1')).toEqual([null]);
    expect(g.visibleSlots('s1', 'pending@s1')).toEqual([c(20)]);
    expect(g.visibleSlots('table', 'pending@s1')).toEqual([null]);
  });
  it('places the lowest revealed card first', () => {
    const g = table([17, 30], [16, 50], [[10], [15], [60], [70]]);
    g.play('s1', c(17)).play('s2', c(16));
    // 16 goes first, onto 15; then 17 goes onto 16 (closest below), not onto 10.
    expect(g.slots('row2')).toEqual([c(15), c(16), c(17)]);
  });
});

describe('placing cards (R4, R5)', () => {
  it('a card goes on the row whose last card is the highest below it', () => {
    const g = table([33, 1], [90, 2], [[10], [30], [32], [80]]);
    g.play('s1', c(33)).play('s2', c(90));
    expect(rows(g)).toEqual([[c(10)], [c(30)], [c(32), c(33)], [c(80), c(90)]]);
  });
  it('a sixth card takes the five and starts the row', () => {
    const g = table([40, 1], [99, 2], [[10, 11, 12, 13, 14], [20], [60], [70]]);
    g.play('s1', c(40)).play('s2', c(99));
    // 40 fits row2 (20), not row1. 99 fits row4 (70). Nothing taken yet.
    expect(g.slots('pile@s1')).toEqual([]);
    const h = table([15, 1], [99, 2], [[10, 11, 12, 13, 14], [20], [60], [70]]);
    h.play('s1', c(15)).play('s2', c(99));
    expect(h.slots('row1')).toEqual([c(15)]);
    expect(h.slots('pile@s1')).toEqual([10, 11, 12, 13, 14].map(c));
    expect(h.visibleSlots('s2', 'pile@s1')).toBeUndefined(); // others see only the size
    expect(h.view('s2').zones['pile@s1'].count).toBe(5);
  });
});

describe('a card too low (R6)', () => {
  it('the seat chooses a row to take and its card starts that row', () => {
    const g = table([5, 50], [90, 2], [[10], [20, 21, 22], [60], [70]]);
    g.play('s1', c(5)).play('s2', c(90));
    expect(g.options('s1')).toEqual(['row1', 'row2', 'row3', 'row4']);
    g.play('s1', 'row2');
    expect(g.slots('row2')).toEqual([c(5)]);
    expect(g.slots('pile@s1')).toEqual([20, 21, 22].map(c));
    expect(g.slots('row4')).toEqual([c(70), c(90)]);
  });
});

describe('scoring and the end (R7, R8)', () => {
  it('ends when a seat reaches 66, and the lowest total wins', () => {
    for (const seats of [2, 5, 10]) {
      const r = simulate(pack, { seats, games: 10, seed: 'end' });
      expect(r.failures).toBe(0);
    }
    const g = Scenario.given(pack, { seats: 3, seed: 'end-check' });
    while (!g.session.over) {
      const p = g.state.prompts[0];
      g.session.answer({ seat: p.seat, prompt: p.id, choice: p.options[0] });
    }
    const { winners, scores } = g.state.result!;
    expect(Math.max(...Object.values(scores))).toBeGreaterThanOrEqual(66);
    const low = Math.min(...Object.values(scores));
    expect(winners.every((w) => scores[w] === low)).toBe(true);
  });
  it('every rule fires over a batch of games', () => {
    const r = simulate(pack, { seats: 4, games: 30, seed: 'cover' });
    expect(r.stats.rulesNeverFired).toEqual([]);
  });
});
