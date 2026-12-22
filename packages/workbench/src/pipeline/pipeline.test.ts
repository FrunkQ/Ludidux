import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packs } from '../../../../packs/registry.js';
import { cacheMark, costOf, FakeModel, isConnectionError, Ledger, namedBlocks, retryOnConnection, type ModelRequest } from './model.js';
import { CODE_MAX, codeEffort, componentMatch, componentSheet, isWholePack, minimumTests, sh, sheetNotes, withNotes } from './pipeline.js';

const req = (maxTokens: number): ModelRequest => ({ job: 'x', system: 's', prompt: 'p', maxTokens });

describe('pipeline plumbing', () => {
  it('prices calls and refuses one that could pass the cap', async () => {
    expect(costOf('claude-opus-5-5', { in: 1e6, out: 1e6, cacheRead: 0, cacheWrite: 0 })).toBe(24);
    const ledger = new Ledger(join(mkdtempSync(join(tmpdir(), 'ldx-')), 'ledger.jsonl'), 1);
    ledger.record('r', req(10), { text: '', model: 'claude-opus-5-5', ms: 0, stop: 'end_turn', tokens: { in: 100_000, out: 20_000, cacheRead: 0, cacheWrite: 0 } });
    expect(ledger.spent()).toBeCloseTo(0.8);
    expect(() => ledger.check('claude-opus-5-5', req(20_000))).toThrow(/spending cap/);
    expect(() => ledger.check('claude-haiku-5-5', req(20_000))).not.toThrow();
    expect(() => ledger.check('some-unpriced-model', req(10))).toThrow(/no price/);
  });

  it('prices hour-long cache writes at 2x and asks for them only when told', () => {
    // 1M written for five minutes = 1.25 x $4; for an hour = 2 x $4.
    expect(costOf('claude-opus-5-5', { in: 0, out: 0, cacheRead: 0, cacheWrite: 1e6 })).toBeCloseTo(5);
    expect(costOf('claude-opus-5-5', { in: 0, out: 0, cacheRead: 0, cacheWrite: 1e6, cacheWrite1h: 1e6 })).toBeCloseTo(8);
    expect(cacheMark({})).toEqual({ type: 'ephemeral' });
    expect(cacheMark({ cacheTtl: '1h' })).toEqual({ type: 'ephemeral', ttl: '1h' });
  });

  it('reads named code blocks from a reply', async () => {
    const m = new FakeModel(() => 'Here.\n```ts pack.ts\nexport default 1;\n```\nand\n```ts rules.test.ts\nit();\n```');
    const r = await m.call(req(10));
    expect(namedBlocks(r.text)).toEqual({ 'pack.ts': 'export default 1;\n', 'rules.test.ts': 'it();\n' });
  });

  it('scores a component sheet against the gold one, ignoring names', () => {
    const gold = packs['hundred-four'];
    const sheet = componentSheet(gold) as { components: { slot: string; props: Record<string, number> }[] };
    expect(componentMatch(gold, sheet)).toBe(1);
    const renamed = { components: sheet.components.map((c, i) => ({ ...c, slot: `x${i}`, props: { a: c.props.value, b: c.props.heads } })) };
    expect(componentMatch(gold, renamed)).toBe(1);
    const extra = { components: sheet.components.map((c) => ({ ...c, props: { ...c.props, extra: 99 } })) };
    expect(componentMatch(gold, extra)).toBe(1);
    const missing = { components: sheet.components.slice(0, 52) };
    expect(componentMatch(gold, missing)).toBe(0.5);
  });
});

describe('pipeline checks', () => {
  it('a check stopped by its time limit says so', async () => {
    const r = await sh(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], process.cwd(), 300);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('time limit');
  });
});

describe('model calls', () => {
  it('retry after a dropped connection, but not after other errors', async () => {
    let n = 0;
    const flaky = async () => { if (++n < 3) throw Object.assign(new Error('Connection error.'), { name: 'APIConnectionError' }); return 'ok'; };
    expect(await retryOnConnection(flaky, [1, 1, 1])).toBe('ok');
    expect(n).toBe(3);
    let m = 0;
    const bad = async () => { m++; throw new Error('400 invalid request'); };
    await expect(retryOnConnection(bad, [1, 1])).rejects.toThrow('400');
    expect(m).toBe(1);
    expect(isConnectionError(Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }))).toBe(true);
  });
});

describe('code-writing calls', () => {
  it('get the model maximum output and think one effort step lower', () => {
    expect(CODE_MAX).toBe(128000);
    expect(codeEffort('medium')).toBe('low');
    expect(codeEffort('high')).toBe('medium');
    expect(codeEffort('low')).toBe('low');
    expect(codeEffort(undefined)).toBe('low');
  });
});

describe('private sheet notes', () => {
  it('a note goes on each component that has one; no notes file, no change', () => {
    const sheet = { zones: [], components: [{ slot: 'a', count: 1 }, { slot: 'b', count: 2 }] };
    expect(withNotes(sheet as never, { a: 'Name: does a thing' })).toEqual({ zones: [], components: [{ slot: 'a', count: 1, note: 'Name: does a thing' }, { slot: 'b', count: 2 }] });
    expect(withNotes(sheet as never, {})).toBe(sheet);
    expect(sheetNotes(mkdtempSync(join(tmpdir(), 'ldx-notes-')), 'no-such-game')).toEqual({});
  });
});

describe('referee gate', () => {
  it('needs a third of the spec rules in tests, at least 5 and at most 20', () => {
    expect([minimumTests(6), minimumTests(30), minimumTests(50), minimumTests(105)]).toEqual([5, 10, 17, 20]);
  });
  it('refuses a placeholder pack.ts', () => {
    expect(isWholePack('// Unchanged from the previous round: this repair only adds scenario tests.')).toBe(false);
    expect(isWholePack(`import { definePack } from '@ludidux/kit';\nexport default definePack({ id: 'x' } as never);`)).toBe(true);
  });
});
