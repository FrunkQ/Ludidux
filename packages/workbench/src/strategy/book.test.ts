import { describe, expect, it } from 'vitest';
import { applyAnswer, legalAnswers, newGame, Runtime } from '@ludidux/core';
import { rolloutPlayer } from '@ludidux/referee';
import pack from '../../../../packs/seventeen-piles/pack.js';
import { bookNudge, emptyBook, moveFacts, noteText, stageOf, type StrategyNote } from './book.js';

const rt = new Runtime(pack);

describe('strategy book', () => {
  it('reads facts off any move: counters, zone sizes, components taken', () => {
    const s = newGame(rt, 'facts', 2);
    let seen = 0;
    for (let i = 0; i < 60 && !s.result; i++) {
      const seat = s.prompts[0].seat;
      const a = legalAnswers(s, seat).at(-1)!;
      const before = { counters: { ...s.counters }, where: { ...s.where }, v: s.v };
      applyAnswer(rt, s, a);
      const f = moveFacts(before, s, seat);
      for (const k of Object.keys(f)) expect(k).toMatch(/^(c|z|in|out|p|match|goal|put|own):/);
      if (Object.keys(f).some((k) => k.startsWith('in:'))) seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('stages are thirds of a typical game', () => {
    expect([stageOf(0, 90), stageOf(40, 90), stageOf(80, 90)]).toEqual(['early', 'mid', 'late']);
  });

  it('kept notes nudge the search player and show in Why?', () => {
    const s = newGame(rt, 'nudge', 2);
    // Find a decision with a choice that takes a component in.
    let fact = '';
    for (let i = 0; i < 200 && !fact; i++) {
      const seat = s.prompts[0].seat;
      for (const a of legalAnswers(s, seat)) {
        const d = structuredClone(s);
        const before = { counters: { ...d.counters }, where: { ...d.where }, v: d.v };
        applyAnswer(rt, d, a);
        const k = Object.keys(moveFacts(before, d, seat)).find((x) => x.startsWith('in:') && !x.endsWith('.'));
        if (k && legalAnswers(s, seat).length > 2) fact = k;
      }
      if (!fact) applyAnswer(rt, s, legalAnswers(s, seat)[0]);
    }
    expect(fact).not.toBe('');
    const note: StrategyNote = { id: 'n1', text: noteText(fact, 'any', 1000), fact, stage: 'any', weight: 1000, source: 'person', status: 'kept' };
    const book = { ...emptyBook(pack.id, 2), meanAnswers: 90, notes: [note] };
    const seat = s.prompts[0].seat;
    const d = rolloutPlayer('t', { samples: 1, depth: 2, nudge: bookNudge(book) }, 'book').decide(rt, s, seat);
    if (d instanceof Promise) throw new Error('sync expected');
    const after = structuredClone(s);
    const before = { counters: { ...after.counters }, where: { ...after.where }, v: after.v };
    applyAnswer(rt, after, d.answer);
    expect(moveFacts(before, after, seat)[fact]).toBeGreaterThan(0);
    expect(d.why?.summary).toContain('Strategy notes:');
  });
});
