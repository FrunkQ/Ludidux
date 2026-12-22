import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeModel, ReplayModel, type ModelRequest } from './model.js';

const req = (job: string): ModelRequest => ({ job, system: 's', prompt: 'p', maxTokens: 10 });

describe('ReplayModel', () => {
  const dir = mkdtempSync(join(tmpdir(), 'replay-'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'a.0.txt'), 'saved a');
  writeFileSync(join(dir, 'b.0.txt'), 'saved b');
  writeFileSync(join(dir, 'c.0.txt'), 'saved c');

  it('answers saved jobs for free until the stop job, then stays live', async () => {
    const live = new FakeModel((r) => `live ${r.job}`);
    const m = new ReplayModel(live, dir, 'b.0');
    const a = await m.call(req('a.0'));
    expect(a.text).toBe('saved a');
    expect(a.usd).toBe(0);
    expect((await m.call(req('b.0'))).text).toBe('live b.0');
    // c was saved, but once live every later call is live.
    expect((await m.call(req('c.0'))).text).toBe('live c.0');
    expect(m.replayed).toEqual(['a.0']);
    expect(live.calls.map((c) => c.job)).toEqual(['b.0', 'c.0']);
  });

  it('goes live at the first job with no saved reply', async () => {
    const m = new ReplayModel(new FakeModel(() => 'live'), dir);
    expect((await m.call(req('a.0'))).text).toBe('saved a');
    expect((await m.call(req('z.0'))).text).toBe('live');
    expect((await m.call(req('c.0'))).text).toBe('live');
  });
});
