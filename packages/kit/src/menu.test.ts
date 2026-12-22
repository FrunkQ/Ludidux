import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GamePack } from '@ludidux/core';
import { HELPER_MENU, menuFiles, menuIds, renderMenu } from './menu.js';
import { checkedKind, helperHooks, noteProblems, scriptSignals } from './scripts.js';
import { endGame, lintPack, scriptValue, seats, seq, setVar } from './index.js';

const root = join(__dirname, '../../..');
const moduleFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? moduleFiles(p) : f.endsWith('.ts') && !f.endsWith('.test.ts') ? [relative(root, p).replace(/\\/g, '/')] : [];
  });

describe('helper menu', () => {
  it('shows every Kit module to builders (the trick-taking helper was once missing)', () => {
    const onMenu = new Set(menuFiles());
    for (const f of moduleFiles(join(root, 'packages/kit/src/modules'))) expect(onMenu, f).toContain(f);
    expect(menuIds()).toContain('tricks');
  });
  it('has unique ids, a use-me-when on every row, and only real files', () => {
    const ids = menuIds();
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of HELPER_MENU) for (const r of g.rows) expect(r.useWhen.length, r.id).toBeGreaterThan(10);
    for (const f of menuFiles()) expect(() => readFileSync(join(root, f))).not.toThrow();
  });
  it('is grouped by rulebook names, with cross-use lines, and offers "none" and "unknown"', () => {
    const groups = HELPER_MENU.map((g) => g.name);
    for (const name of ['Dice', 'Cards and decks', 'Bags and draws', 'Tiles', 'Boards', 'Pieces and workers', 'Counters, tokens and tracks', 'Resources and money', 'Markets and displays']) expect(groups.some((g) => g.startsWith(name)), name).toBe(true);
    const text = renderMenu();
    expect(text).toMatch(/die set to a face used as a counter/);
    expect(text).toMatch(/"unknown" \(I don't know which helper fits\)/);
    expect(text).not.toMatch(/capabilit/i);
  });
  it('gives every row recognition words and the component kinds it works on, kept short for a small model', () => {
    const roles = ['cards', 'tiles', 'tokens', 'dice', 'pieces', 'boards', 'counters'];
    for (const g of HELPER_MENU)
      for (const r of g.rows) {
        // A new row needs synonyms and the phrases rulebooks use, or a model reading a card that never names the mechanism will not find it.
        expect(r.aka?.length ?? 0, `${r.id}: aka needs at least 4 recognition phrases`).toBeGreaterThanOrEqual(4);
        expect(r.aka.length, `${r.id}: aka at most 14 (keep the menu readable)`).toBeLessThanOrEqual(14);
        expect(new Set(r.aka.map((a) => a.toLowerCase())).size, `${r.id}: aka repeats a phrase`).toBe(r.aka.length);
        for (const a of r.aka) expect(a.length, `${r.id}: "${a}" is too long for a recognition phrase`).toBeLessThanOrEqual(60);
        expect(r.worksOn?.length ?? 0, `${r.id}: worksOn names no component kind`).toBeGreaterThan(0);
        for (const k of r.worksOn) expect(roles, `${r.id}: worksOn ${k}`).toContain(k);
      }
    const text = renderMenu();
    expect(text).toMatch(/Match a rule by what it does, not by its words/);
    expect(text).toMatch(/^  Also called: .*draw from the bag/m);
    expect(text).toMatch(/^  Works on: cards, tiles, dice, tokens\.$/m);
  });
  it('drops rows of a hidden module', () => {
    expect(renderMenu({ hidden: (f) => f.endsWith('/rummy.ts') })).not.toMatch(/^- rummy:/m);
    expect(renderMenu()).toMatch(/^- rummy:/m);
  });
});

describe('script notes', () => {
  const pack = (extra: Partial<GamePack>): GamePack => ({
    id: 'ldx.t', version: '0', players: { min: 2, max: 2 }, rules: [{ id: 'R1', ref: 'p1' }], zones: [{ name: 'deck', shape: 'stack', visibility: 'hidden' }], components: [],
    flow: seq(setVar('x', null, scriptValue('f')), endGame(seats())), vars: [{ name: 'x', initial: 0 }], ...extra,
  });
  const errs = (p: GamePack) => lintPack(p).filter((i) => i.code === 'script-note').map((i) => i.message);
  it('refuses a script block with no note, and checks the note', () => {
    expect(errs(pack({ hooks: { f: () => 1 } }))).toEqual(['script block "f" has no script note']);
    const note = { rule: 'R1', kind: 'game logic' as const, does: 'a number', closest: 'none', whyNot: 'scoring formula' };
    expect(errs(pack({ hooks: { f: () => 1 }, scriptNotes: { f: note } }))).toEqual([]);
    expect(errs(pack({ hooks: { f: () => 1 }, scriptNotes: { f: { ...note, closest: 'unknown', rule: 'glue' } } }))).toEqual([]);
    expect(errs(pack({ hooks: { f: () => 1 }, scriptNotes: { f: { ...note, closest: 'magic-helper' } } }))[0]).toMatch(/not on the helper menu/);
    expect(noteProblems({ ...note, rule: 'R9', whyNot: '' }, new Set(['R1']))).toHaveLength(2);
  });
  it("needs no note for a helper's own script blocks", () => {
    expect(errs(pack({ hooks: helperHooks('test', { f: () => 1 }) }))).toEqual([]);
  });
  it('tells component handling from game logic by what the code does', () => {
    expect(checkedKind(scriptSignals(`(api, s) => api.zoneItems('hand@' + s).map((id) => move(lit(id), zone('discard')))`))).toBe('component handling');
    expect(checkedKind(scriptSignals(`(api, s) => api.zoneItems('hand@' + s).length`))).toBe('component handling');
    expect(checkedKind(scriptSignals(`(api, s) => tricks.legal(api, s)`))).toBe('game logic');
    expect(checkedKind(scriptSignals(`(api, a, b) => a * 2 + b`))).toBe('game logic');
  });
});
