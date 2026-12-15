// Engine behaviour checked through a real pack: determinism, save and resume,
// take-back, answer validation and determinization.

import { describe, expect, it } from 'vitest';
import { canSee, determinize, IllegalAnswer, Session, viewHash } from '@ludidux/core';
import { hashOf } from '@ludidux/graph';
import pack from '../pack.js';
import rowsPack from '../../hundred-four/pack.js';

function playFirst(s: Session, n: number) {
  for (let i = 0; i < n && !s.over; i++) {
    const p = s.state.prompts[0];
    s.answer({ seat: p.seat, prompt: p.id, choice: p.options[p.options.length - 1] });
  }
}

describe('determinism', () => {
  it('the same seed and answers give the same game', () => {
    const a = new Session(pack, 'same', 3);
    const b = new Session(pack, 'same', 3);
    playFirst(a, 40);
    playFirst(b, 40);
    expect(a.hash()).toBe(b.hash());
  });
  it('different seeds deal differently', () => {
    expect(new Session(pack, 'one', 3).hash()).not.toBe(new Session(pack, 'two', 3).hash());
  });
});

describe('save and resume', () => {
  it('a saved game resumes exactly and plays on identically', () => {
    const a = new Session(pack, 'save', 4);
    playFirst(a, 25);
    const file = JSON.parse(JSON.stringify(a.save()));
    const b = Session.load(pack, file);
    expect(b.hash()).toBe(a.hash());
    playFirst(a, 30);
    playFirst(b, 30);
    expect(b.hash()).toBe(a.hash());
  });
  it('refuses a save made with a different pack version', () => {
    const file = new Session(pack, 'save', 2).save();
    expect(() => Session.load(rowsPack, { ...file, seats: 2 })).toThrow();
  });
});

describe('take-back', () => {
  it('is allowed when nothing hidden was revealed and no draw happened', () => {
    const s = new Session(rowsPack, 'undo', 3);
    const before = s.hash();
    const p = s.state.prompts.find((x) => x.seat === 's1')!;
    s.answer({ seat: 's1', prompt: p.id, choice: p.options[0] });
    expect(s.canTakeBack()).toBe(true);
    expect(s.takeBack()).toBe(true);
    expect(s.hash()).toBe(before);
  });
  it('is refused after a draw or reveal unless the table forces it', () => {
    const s = new Session(pack, 'undo', 2);
    const before = s.hash();
    playFirst(s, 1); // s1 plays; then s2 draws a card it had not seen
    expect(s.canTakeBack()).toBe(false);
    expect(s.takeBack()).toBe(false);
    expect(s.takeBack(true)).toBe(true);
    expect(s.hash()).toBe(before);
  });
});

describe('answers are validated', () => {
  it('rejects the wrong seat, a stale prompt and an illegal choice without changing state', () => {
    const s = new Session(pack, 'valid', 3);
    const p = s.state.prompts[0];
    const before = s.hash();
    expect(() => s.answer({ seat: 's2', prompt: p.id, choice: p.options[0] })).toThrow(IllegalAnswer);
    expect(() => s.answer({ seat: p.seat, prompt: 'p999', choice: p.options[0] })).toThrow(IllegalAnswer);
    expect(() => s.answer({ seat: p.seat, prompt: p.id, choice: 'c999' })).toThrow(IllegalAnswer);
    expect(s.hash()).toBe(before);
  });
});

describe('views', () => {
  it('never include the seed, and hash the same for the same state', () => {
    const s = new Session(pack, 'secret-seed-xyz', 3);
    for (const v of ['s1', 's2', 's3', 'table'] as const) {
      expect(JSON.stringify(s.view(v))).not.toContain('secret-seed-xyz');
      expect(viewHash(s.view(v))).toBe(viewHash(s.view(v)));
    }
  });
});

describe('determinization', () => {
  it('keeps everything the seat can see and reshuffles only what it cannot', () => {
    const s = new Session(pack, 'det', 4);
    playFirst(s, 10);
    const d = determinize(s.state, 's2', 'salt');
    for (const [id, zone] of Object.entries(s.state.where)) {
      if (canSee(s.state, 's2', id)) expect(d.where[id]).toBe(zone);
    }
    expect(d.seed).not.toBe(s.state.seed);
    expect(hashOf(s.state.components)).toBe(hashOf(d.components));
  });
});
