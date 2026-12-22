import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { buildContextPack, narrowContextPack, rowsNamed } from './context.js';

const root = resolve(__dirname, '../../../..');
const brief = `## 4. Kit helpers that fit
- **workers** (\`workers.define\`, capacity 1)
- **draft** \`passAround\` for the shared card
- **end.rounds** (\`ending.rounds\`, 8 rounds)`;

describe('context pack narrowed to the helpers a brief names', () => {
  it('finds rows by id or by the helper namespace the brief writes, not by rulebook words', () => {
    const rows = rowsNamed(brief);
    expect(rows).toEqual(expect.arrayContaining(['workers', 'draft', 'end.rounds']));
    expect(rows).not.toContain('tricks');
    expect(rowsNamed('Players take turns; the winner of each trick leads.')).not.toContain('tricks');
  });
  it('keeps the whole menu and the always-files, drops other helper files and most example packs', () => {
    const whole = buildContextPack(root, []);
    const narrow = narrowContextPack(root, [], [], brief);
    expect(narrow.text.length).toBeLessThan(whole.text.length);
    expect(narrow.files).toEqual(expect.arrayContaining(['docs/ENCODING.md', 'packages/kit/src/builders.ts', 'packages/kit/src/modules/workers.ts']));
    expect(narrow.files).not.toContain('packages/kit/src/modules/tricks.ts');
    expect(narrow.text).toContain('# Helper menu');
    expect(narrow.rows).toEqual(expect.arrayContaining(['workers']));
  });
});
