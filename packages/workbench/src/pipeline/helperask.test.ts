import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { contextForRows, helperRequests, suggestRows, type ContextPack } from './context.js';
import { askWithHelpers } from './helperask.js';
import { FakeModel } from './model.js';

const root = resolve(__dirname, '../../../..');
const PACK = '```ts pack.ts\nexport default definePack({});\n```';

describe('helpers on request: the builder asks, the files are served, it is asked again', () => {
  it('reads requests, keeping only menu row ids', () => {
    expect(helperRequests('No helper fits the bidding.\nNEED HELPERS: auction, workers - a bid round and agents on spaces')).toMatchObject({ rows: ['auction', 'workers'], unknown: [] });
    expect(helperRequests('NEED HELPERS: `draft`, magic-thing')).toMatchObject({ rows: ['draft'], unknown: ['magic-thing'] });
    expect(helperRequests(PACK)).toBeNull();
  });
  it('a request widens the context with those rows and the next call sees their files', async () => {
    let context: ContextPack = contextForRows(root, [], [], ['deck-order']);
    const model = new FakeModel((req) => (req.system.includes('<file path="packages/kit/src/modules/workers.ts">') ? PACK : 'NEED HELPERS: workers - agents placed on action spaces'));
    const asked: string[][] = [];
    const { reply, used, requests } = await askWithHelpers({
      prompt: 'Stage 5, encode.',
      call: (prompt) => model.call({ job: 'x', system: context.text, prompt, maxTokens: 10 }),
      used: 0,
      max: 2,
      rows: () => context.rows,
      widen: (rows) => { asked.push(rows); context = contextForRows(root, [], [], rows); },
    });
    expect(model.calls).toHaveLength(2);
    expect(asked).toEqual([['deck-order', 'workers']]);
    expect(requests).toMatchObject([{ rows: ['workers'], added: ['workers'] }]);
    expect(model.calls[1].prompt).toContain('Their Kit files are now in the context above');
    expect(reply.text).toContain('pack.ts');
    expect(used).toBe(1);
  });
  it('at most max rounds per stage, then the reply stands (the next prompt says to write the code)', async () => {
    const model = new FakeModel(() => 'NEED HELPERS: tiles');
    const { used } = await askWithHelpers({ prompt: 'p', call: (prompt) => model.call({ job: 'x', system: '', prompt, maxTokens: 10 }), used: 0, max: 2, rows: () => [] });
    expect(model.calls).toHaveLength(3);
    expect(used).toBe(2);
    expect(model.calls[2].prompt).toContain('no more helper requests');
    const again = await askWithHelpers({ prompt: 'p', call: (prompt) => model.call({ job: 'x', system: '', prompt, maxTokens: 10 }), used: 2, max: 2, rows: () => [] });
    expect(again.requests).toEqual([]);
  });
  it('suggests rows for what a script block does', () => {
    expect(suggestRows('draw one card per player, keep one and pass the rest to the left')).toContain('draft');
  });
});
