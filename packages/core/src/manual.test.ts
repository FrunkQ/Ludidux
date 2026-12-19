import { describe, expect, it } from 'vitest';
import { packs } from '../../../packs/registry.js';
import { Runtime, aboutComponent, aboutZone, buildManual, newGame, searchManual, view, whatNow } from './index.js';

describe('interactive manual', () => {
  it('ties zones, props and choices to the rules that use them', () => {
    const m = buildManual(packs['hundred-four']);
    const r6 = m.rules.find((r) => r.id === 'R6')!;
    expect(r6.ref).toContain('too low');
    expect(r6.chooses).toEqual(['row1', 'row2', 'row3', 'row4']);
    expect(r6.does[0]).toBe('Asks a player to choose one of row 1, row 2, row 3, row 4');
    expect(aboutZone(m, 'row2')!.chosenIn).toEqual(['R6']);
    expect(aboutZone(m, 'hand@s3')!.belongs).toBe('each player');
    expect(aboutZone(m, 'deck')!.starts).toEqual([{ type: 'card', count: 104 }]);
    expect(m.types.card.rules).toEqual(expect.arrayContaining(['R4', 'R7']));
    expect(m.counters.penalty.rules).toEqual(['R7', 'R8']);
  });

  it('answers "what can I do now?" from the viewer\'s own prompts', () => {
    const pack = packs['hundred-four'];
    const rt = new Runtime(pack);
    const s = newGame(rt, 'manual', 3);
    const m = buildManual(pack);
    const mine = whatNow(m, view(rt, s, 's1'));
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0].rule?.id).toBe('R2');
    expect(mine.items[0].zones).toEqual(['hand@s1']);
    expect(mine.items[0].how).toBe('Pick one of 10 choices from hand.');
    const table = whatNow(m, view(rt, s, 'table'), (x) => x.toUpperCase());
    expect(table.items).toEqual([]);
    expect(table.summary).toBe('Nothing for the table to do right now. Waiting for S1, S2, S3.');
  });

  it('explains a component, hidden ones by type only', () => {
    const pack = packs['hundred-four'];
    const m = buildManual(pack);
    const seen = aboutComponent(m, pack, { type: 'card', slot: 'card-55', props: { value: 55, heads: 7 } }, 'row1');
    expect(seen.what).toBe('card-55: value 55, heads 7');
    expect(seen.rules.map((r) => r.id)).toEqual(expect.arrayContaining(['R4', 'R7', 'R6']));
    expect(aboutComponent(m, pack, { type: 'card' }).what).toMatch(/face-down card/);
  });

  it('reads each card effect in plain words', () => {
    const m = buildManual(packs['eight-ranks']);
    const withEffect = packs['eight-ranks'].components.filter((c) => c.effect);
    expect(withEffect.length).toBeGreaterThan(0);
    for (const c of withEffect) expect(m.effects[c.slot]).toBeDefined();
    for (const c of withEffect) expect(m.rules.some((r) => r.effects.includes(c.slot)), c.slot).toBe(true);
    expect(m.rules.find((r) => r.id === 'R6')!.effects.length).toBeGreaterThan(5);
  });

  it('searches rule references, zones and counters', () => {
    const m = buildManual(packs['hundred-four']);
    expect(searchManual(m, 'sixth').rules.map((r) => r.id)).toEqual(['R5']);
    expect(searchManual(m, 'row 3').zones.map((z) => z.name)).toEqual(['row3']);
    expect(searchManual(m, 'nothing like this').rules).toEqual([]);
  });

  it('builds for every pack, and every open choice points at a listed rule', () => {
    for (const [key, pack] of Object.entries(packs)) {
      const m = buildManual(pack);
      for (const r of pack.rules) expect(m.rules.some((x) => x.id === r.id), `${key} ${r.id}`).toBe(true);
      for (const z of pack.zones) expect(m.zones[z.name], `${key} ${z.name}`).toBeDefined();
      const rt = new Runtime(pack);
      const s = newGame(rt, 'manual', pack.players.min);
      for (const seat of s.seats) {
        const now = whatNow(m, view(rt, s, seat));
        for (const it of now.items) if (it.rule) expect(pack.rules.some((r) => r.id === it.rule!.id) || it.rule.id === '', `${key} prompt rule ${it.rule.id}`).toBe(true);
      }
    }
  });
});
