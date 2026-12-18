import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import pack from '../pack.js';

describe('whist: trumps (R2) and tricks (R3)', () => {
  it('the dealer\'s last card is shown to everyone and sets trumps', () => {
    const g = Scenario.given(pack, { seats: 4 });
    const last = g.slots('hand@s4').at(-1)!;
    expect(g.visibleSlots('s1', 'hand@s4')).toContain(last);
    expect(g.state.vars.trump).toBe('scdh'.indexOf(last[1]));
  });
  it('follow suit if able; a trump beats the suit led; the winner leads next', () => {
    const g = Scenario.given(pack, { seats: 4 })
      .arrange({ 'hand@s1': ['Ad', '2c'], 'hand@s2': ['3h', '4c'], 'hand@s3': ['Kd', '5c'], 'hand@s4': ['Qd', '6c'] }, 'stock')
      .rig((s) => { s.vars.trump = 3; });
    g.play('s1', 'Ad');
    // s2 has no diamonds: anything goes, and the trump wins.
    expect(new Set(g.options('s2'))).toEqual(new Set(['3h', '4c']));
    g.play('s2', '3h');
    expect(g.options('s3')).toEqual(['Kd']);
    g.play('s3', 'Kd').play('s4', 'Qd');
    expect(g.counter('tricks', 's2')).toBe(1);
    expect(g.prompt('s2')).toBeDefined();
  });
  it('a whole hand: the side with seven or more tricks wins, scoring tricks over six', () => {
    for (const seed of ['a', 'b', 'c']) {
      const g = Scenario.given(pack, { seats: 4, seed });
      let n = 0;
      while (!g.state.result && n++ < 60) {
        const seat = g.state.seats.find((x) => g.prompt(x))!;
        g.play(seat, g.options(seat)[0]);
      }
      const ab = g.counter('tricks', 's1') + g.counter('tricks', 's3');
      const w = g.state.result!.winners;
      expect(w).toEqual(ab > 6 ? ['s1', 's3'] : ['s2', 's4']);
      expect(g.counter('points', w[0])).toBe(Math.max(ab, 13 - ab) - 6);
    }
  });
});
