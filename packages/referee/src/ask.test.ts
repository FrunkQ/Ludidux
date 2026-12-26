import { describe, expect, it } from 'vitest';
import { applyAnswer, legalAnswers, Session, view } from '@ludidux/core';
import { packs } from '../../../packs/registry.js';
import { askCode, askMessage, askOptions, readReply, rulesInWords } from './index.js';

const pack = packs['hundred-four'];
const start = () => new Session(pack, 'ask', 3);

describe('asking an outside AI', () => {
  it('numbers every legal choice, for every pack, and each number reads back to that choice', () => {
    for (const p of Object.values(packs)) {
      const s = new Session(p, 'ask-all', p.players.min);
      for (let n = 0; n < 12 && !s.over; n++) {
        const seat = s.state.prompts[0].seat;
        const v = view(s.rt, s.state, seat);
        const options = askOptions(v);
        const legal = legalAnswers(s.state, seat);
        expect(options.map((o) => ({ seat, prompt: o.prompt, choice: o.choice }))).toEqual(legal);
        const pick = (n * 7) % legal.length;
        const r = readReply(v, `MOVE ${pick + 1} CODE ${askCode(v)}\nBecause.`);
        expect(r.ok && r.option.choice).toEqual(legal[pick].choice);
        applyAnswer(s.rt, s.state, legal[pick]);
      }
    }
  });

  it('says nothing about hidden cards: the same message whatever the others hold', () => {
    const s = start();
    const a = askMessage(view(s.rt, s.state, 's1'), pack, { rules: rulesInWords(pack) });
    const mine = new Set(Object.values(s.state.zones).filter((z) => z.owner === 's1' || z.name.startsWith('row')).flatMap((z) => z.items.map((i) => s.state.components[i].slot)));
    for (const c of Object.values(s.state.components)) if (!mine.has(c.slot)) expect(a).not.toMatch(new RegExp(`${c.slot}\\b`));
    expect(a).not.toContain(s.state.seed + ':');
  });

  it('reads replies as chat apps write them', () => {
    const s = start();
    const v = view(s.rt, s.state, 's1');
    const code = askCode(v);
    const third = askOptions(v)[2];
    for (const t of [`MOVE 3 CODE ${code}`, `**MOVE 3 CODE ${code.toUpperCase()}**\n\nLow risk.`, `Move: 3`, '3', '3.', third.words]) {
      const r = readReply(v, t);
      expect(r.ok && r.option.id, t).toBe('3');
    }
    const r = readReply(v, `**MOVE 3 CODE ${code}**\n\nLow risk.`);
    expect(r.ok && r.why).toBe('Low risk.');
  });

  it('refuses a stale, unclear, impossible or missing move rather than guess', () => {
    const s = start();
    const v = view(s.rt, s.state, 's1');
    const bad = [`MOVE 3 CODE zzzz`, 'MOVE 3 or MOVE 4', 'MOVE 99', 'I would play around the 7 rows, about 3 cards.', '', `MOVE 0 CODE ${askCode(v)}`];
    for (const t of bad) expect(readReply(v, t).ok, t).toBe(false);
    expect(readReply(view(s.rt, s.state, 'table'), 'MOVE 1').ok).toBe(false);
  });

  it('keeps its code while others move at the same time, and changes it on the next decision', () => {
    const s = start();
    const before = askCode(view(s.rt, s.state, 's1'));
    s.answer(legalAnswers(s.state, 's2')[0]);
    expect(askCode(view(s.rt, s.state, 's1'))).toBe(before);
    s.answer(legalAnswers(s.state, 's1')[0]);
    s.answer(legalAnswers(s.state, 's3')[0]);
    while (!s.state.prompts.some((p) => p.seat === 's1')) s.answer(legalAnswers(s.state, s.state.prompts[0].seat)[0]);
    expect(askCode(view(s.rt, s.state, 's1'))).not.toBe(before);
  });
});
