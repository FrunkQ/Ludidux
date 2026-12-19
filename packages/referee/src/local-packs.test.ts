import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allPacks, localPackNames } from '../../../packs/local.js';
import { packs } from '../../../packs/registry.js';

describe('local packs for the node tools', () => {
  it('lists packs/local-* folders that hold a pack.ts, and nothing else', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ldx-local-'));
    for (const name of ['local-b', 'local-a', 'local-empty', 'gin-rummy']) mkdirSync(join(dir, name));
    for (const name of ['local-b', 'local-a', 'gin-rummy']) writeFileSync(join(dir, name, 'pack.ts'), 'export default {};\n');
    expect(localPackNames(dir)).toEqual(['local-a', 'local-b']);
  });
  it('always includes every registered pack', async () => {
    const all = await allPacks();
    for (const [name, pack] of Object.entries(packs)) expect(all[name]).toBe(pack);
  });
});
