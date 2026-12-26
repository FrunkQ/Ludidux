// Every rules text at every level says every rule, and every animated example
// is a legal piece of a real game that shows what its captions claim.

import { describe, expect, it } from 'vitest';
import { library } from '@ludidux/library';
import { packs } from '../../../packs/registry.js';
import { runExample } from './examples.js';

const packOf = (id: string) => Object.values(packs).find((p) => p.id === id)!;
const has = (text: string, word: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${word}($|[^\\p{L}\\p{N}])`, 'iu').test(text);

for (const [id, game] of Object.entries(library)) {
  const l = game.learn;
  if (!l?.levels) continue;
  const points = l.points!, levels = l.levels;
  describe(`${game.title}: rule levels`, () => {
    it('the checklist covers every rule of the pack, and nothing else', () => {
      const rules = new Set(points.map((p) => p.id.split('.')[0]));
      expect([...rules].sort()).toEqual(packOf(id).rules!.map((r) => r.id).sort());
    });
    for (const [level, sections] of Object.entries(levels)) {
      it(`${level}: every rule is there, with its key facts`, () => {
        const paras = sections.flatMap((s) => s.paras);
        const known = new Set(points.map((p) => p.id));
        for (const p of paras) for (const c of p.covers) expect(known, `${level}: ${c}`).toContain(c);
        for (const pt of points) {
          const said = paras.filter((p) => p.covers.includes(pt.id));
          const byTerm = paras.some((p) => Object.entries(p.terms ?? {}).some(([term, ids]) => p.text.includes(term) && ids.includes(pt.id)));
          expect(said.length > 0 || byTerm, `${level} leaves out ${pt.id}: ${pt.says}`).toBe(true);
          for (const any of pt.must ?? []) for (const p of said) expect(any.some((w) => has(p.text, w)), `${level} ${pt.id} needs one of ${any.join(', ')} in: ${p.text}`).toBe(true);
        }
      });
    }
    it('only the advanced level leans on genre terms, and it is the shortest', () => {
      const words = (k: 'beginner' | 'regular' | 'advanced') => levels[k].flatMap((s) => s.paras).reduce((n, p) => n + p.text.split(/\s+/).length, 0);
      for (const k of ['beginner', 'regular'] as const) expect(levels[k].flatMap((s) => s.paras).some((p) => p.terms)).toBe(false);
      expect(words('advanced')).toBeLessThan(words('regular'));
      expect(words('regular')).toBeLessThan(words('beginner'));
    });
    it('every example a paragraph points to exists and shows one of its rules', () => {
      for (const p of Object.values(levels).flat().flatMap((s) => s.paras)) {
        if (!p.example) continue;
        const ex = l.examples!.find((e) => e.id === p.example);
        expect(ex, p.example).toBeDefined();
        expect(ex!.covers.some((c) => p.covers.includes(c)), `${p.example} in: ${p.text}`).toBe(true);
      }
    });
  });
  describe(`${game.title}: animated examples`, () => {
    for (const ex of l.examples ?? [])
      it(`${ex.id} plays through the engine, picture by picture`, () => {
        const run = runExample(packOf(id), ex);
        expect(run.steps).toHaveLength(ex.steps.length);
        const total = (v: (typeof run)['start']) => Object.values(v.zones).reduce((n, z) => n + z.count, 0);
        for (const [i, s] of run.steps.entries()) {
          // A step with moves has something to see, and no picture loses or doubles a component.
          if (ex.steps[i].play || ex.steps[i].from) expect(s.beats.length, s.say).toBeGreaterThan(0);
          for (const b of s.beats)
            for (const [zid, z] of Object.entries(b.view.zones)) {
              if (z.items) expect(z.items.length, `${zid} in "${s.say}"`).toBe(z.count);
              const ids = (z.items ?? []).flatMap((x) => ('hidden' in x ? [] : [x.id]));
              expect(new Set(ids).size).toBe(ids.length);
            }
          // Nothing appears or vanishes, unless it came from or went to a place left out of the picture.
          if (run.steps.every((x) => x.beats.every((b) => b.flights.every((f) => f.from in run.start.zones && f.to in run.start.zones)))) for (const b of s.beats) expect(total(b.view), s.say).toBe(total(run.start));
          if (s.beats.length) expect(s.beats[s.beats.length - 1].view).toEqual(s.rest);
        }
      });
  });
}

describe('Chess examples show the outcome their captions give', () => {
  const l = library['ldx.chess'].learn!;
  const last = (id: string) => runExample(packOf('ldx.chess'), l.examples!.find((e) => e.id === id)!).steps.at(-1)!.rest;
  it('checkmate: you win; stalemate: a tie, six pieces up', () => {
    expect(last('mate').result?.winners).toEqual(['s1']);
    expect(last('stalemate').result?.winners).toEqual(['s1', 's2']);
    expect(last('stalemate').zones['taken@s2'].count).toBe(0);
    expect(last('stalemate').zones['taken@s1'].count).toBe(6);
  });
  it('castling moves both pieces at once, and a promoted pawn is a queen', () => {
    const run = runExample(packOf('ldx.chess'), l.examples!.find((e) => e.id === 'castling')!);
    expect(run.steps.at(-1)!.beats.map((b) => b.flights.length)).toEqual([2]);
    const g8 = last('promotion').zones.board.items!.find((i) => !('hidden' in i) && i.at![0] === 6 && i.at![1] === 7);
    expect((g8 as { props: object }).props).toMatchObject({ kind: 5, side: 1 });
  });
});

describe('Hearts examples show the outcome their captions give', () => {
  const l = library['ldx.hearts-trick'].learn!;
  const last = (id: string) => runExample(packOf('ldx.hearts-trick'), l.examples!.find((e) => e.id === id)!).steps.at(-1)!.rest;
  it('shooting the moon: 0 for you, 26 for the rest, and you win', () => {
    const v = last('moon');
    expect(v.counters).toMatchObject({ 'points@s1': 0, 'points@s2': 26, 'points@s3': 26, 'points@s4': 26 });
    expect(v.result?.winners).toEqual(['s1']);
  });
  it('who wins: the queen of diamonds takes the trick over the ace of spades', () => {
    const won = last('winning').zones['won@s1'].items!.map((i) => ('hidden' in i ? '' : i.slot));
    expect(won.sort()).toEqual(['8d', 'As', 'Qd', 'Td']);
  });
});
