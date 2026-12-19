import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryKeys, type Link } from '@ludidux/links';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clientFor } from './link-model.js';
import { Ledger, priceOf } from './model.js';

const seen: { url: string; headers: IncomingMessage['headers'] }[] = [];
let server: Server;
let base = '';

const sse = (events: [string, unknown][]) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');

beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      seen.push({ url: req.url!, headers: req.headers });
      if (req.url?.endsWith('/messages')) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        return res.end(
          sse([
            ['message_start', { type: 'message_start', message: { id: 'm1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 1 } } }],
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'pack ok' } }],
            ['content_block_stop', { type: 'content_block_stop', index: 0 }],
            ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20 } }],
            ['message_stop', { type: 'message_stop' }],
          ]),
        );
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.123 } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const req = { job: 'encode', system: 's', prompt: 'p', maxTokens: 100 };

describe('pipeline model client from a link', () => {
  it('runs a Claude link through a joined Ovid server with the SDK: hosted path, device token, no key sent', async () => {
    seen.length = 0;
    const link: Link = { id: 'claude-haiku-5-5', title: 'Haiku', provider: 'anthropic', model: 'claude-haiku-5-5' };
    const m = clientFor(link, { keys: memoryKeys(), household: { via: base, token: 'dev', device: 'd', lent: [{ name: 'provider:anthropic', base: '' }] } });
    const r = await m.call(req);
    expect(r.text).toBe('pack ok');
    expect(r.tokens.out).toBe(20);
    expect(seen[0].url).toBe('/hosted/provider%3Aanthropic/messages');
    expect(seen[0].headers['x-ovid-key']).toBe('dev');
    expect(seen[0].headers['x-api-key']).toBeUndefined();
    expect(seen[0].headers.authorization).toBeUndefined();
  });

  it('runs a Claude link directly with a key kept on this machine', async () => {
    seen.length = 0;
    const m = clientFor({ id: 'h', title: 'Haiku', provider: 'anthropic', model: 'claude-haiku-5-5', base: `${base}/v1` }, { keys: memoryKeys({ 'provider:anthropic': 'own-key' }) });
    await m.call(req);
    expect(seen[0].url).toBe('/v1/messages');
    // The SDK sends the key as x-api-key or as a bearer token, depending on its version.
    expect([seen[0].headers['x-api-key'], seen[0].headers.authorization]).toContain(seen[0].headers['x-api-key'] ? 'own-key' : 'Bearer own-key');
  });

  it('runs an OpenRouter link and the ledger takes the cost OpenRouter reported', async () => {
    const m = clientFor({ id: 'or', title: 'Sonnet (OR)', provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5', base }, { keys: memoryKeys({ 'provider:openrouter': 'k' }) });
    const ledger = new Ledger(join(mkdtempSync(join(tmpdir(), 'ldx-ledger-')), 'l.jsonl'), 10);
    expect(priceOf('anthropic/claude-sonnet-5.5')).toEqual(priceOf('claude-sonnet-5-5'));
    ledger.check(m.model, req);
    const e = ledger.record('run1', req, await m.call(req));
    expect(e.usd).toBe(0.123);
  });

  it('prices a local model at zero', () => {
    clientFor({ id: 'lm', title: 'Local', provider: 'ollama', model: 'llama-local' }, { keys: memoryKeys() });
    expect(priceOf('llama-local')).toEqual({ in: 0, out: 0 });
  });
});
