import { describe, expect, it } from 'vitest';
import { applyAnswer, legalAnswers, newGame, Runtime } from '@ludidux/core';
import pack from '../../../../packs/seventeen-piles/pack.js';
import { newTracker, opponentReads } from './notepad-player.js';

const rt = new Runtime(pack);

describe('notepad opponent reads', () => {
  it('say what each opponent has gathered since the start, from what the seat can see', () => {
    const s = newGame(rt, 'reads', 2);
    const tr = newTracker();
    const first = opponentReads(rt, s, 's1', undefined, tr);
    expect(first.join(' ')).not.toContain('since the start');
    let read: string[] = first;
    for (let i = 0; i < 120 && !s.result; i++) {
      const seat = s.prompts[0].seat;
      applyAnswer(rt, s, legalAnswers(s, seat).at(-1)!);
      if (s.prompts[0]?.seat === 's1') read = opponentReads(rt, s, 's1', undefined, tr);
    }
    expect(read.length).toBe(1);
    expect(read[0]).toMatch(/^s2: .*since the start gathered /);
  });
});
