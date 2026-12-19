import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chainKeys, chat, envKeys, joinOvid, keyNameFor, memoryKeys, route, type Household, type Link } from './index.js';
import { fileKeys } from './node.js';

interface Seen { method: string; url: string; headers: IncomingMessage['headers']; body: string }
const seen: Seen[] = [];
let server: Server;
let base = '';
let polls = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const send = (code: number, j: unknown) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(j)));
      if (req.url === '/network/join') return send(202, { waiting: true, id: 'j1', secret: 's1' });
      if (req.url?.startsWith('/network/join/j1')) return ++polls < 2 ? send(200, { state: 'asking' }) : send(200, { token: 'dev-token', device: 'Bench', lent: [{ name: 'provider:openrouter', base: 'https://openrouter.ai/api/v1' }] });
      if (req.url?.endsWith('/chat/completions')) return send(200, { model: 'm', choices: [{ message: { content: 'hello' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 3, cost: 0.0042 } });
      if (req.url?.endsWith('/messages')) return send(200, { content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 2 } });
      send(404, { error: 'no' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const or: Link = { id: 'or-sonnet', title: 'Sonnet via OpenRouter', provider: 'openrouter', model: 'anthropic/claude-sonnet-5.5' };
const claude: Link = { id: 'claude-haiku-5-5', title: 'Haiku', provider: 'anthropic', model: 'claude-haiku-5-5' };

describe('route', () => {
  it('goes straight to the provider with a key kept here', () => {
    const r = route(claude, { keys: memoryKeys({ 'provider:anthropic': 'sk-test' }), browser: true });
    expect(r.via).toBe('direct');
    expect(r.base).toBe('https://api.anthropic.com/v1');
    expect(r.headers['x-api-key']).toBe('sk-test');
    expect(r.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(route(or, { keys: memoryKeys({ 'provider:openrouter': 'k' }) }).headers.authorization).toBe('Bearer k');
  });

  it('prefers a link key over the provider key', () => {
    expect(keyNameFor(or, memoryKeys({ 'provider:openrouter': 'a', 'conn:or-sonnet': 'b' }))).toBe('conn:or-sonnet');
  });

  it('goes through a joined Ovid server when the server lends the key, and never holds it here', () => {
    const h: Household = { via: 'http://ovid.local:8767/', token: 'tok', device: 'Bench', lent: [{ name: 'provider:openrouter', base: '' }] };
    const r = route(or, { keys: memoryKeys(), household: h });
    expect(r).toEqual({ base: 'http://ovid.local:8767/hosted/provider%3Aopenrouter', headers: { 'x-ovid-key': 'tok' }, via: 'ovid-hosted', keyName: 'provider:openrouter' });
    // an own key wins over a lent one
    expect(route(or, { keys: memoryKeys({ 'provider:openrouter': 'own' }), household: h }).via).toBe('direct');
  });

  it('reaches a local program through the Ovid server when joined, directly when not', () => {
    const lm: Link = { id: 'lm', title: 'Local', provider: 'lmstudio', model: 'qwen' };
    expect(route(lm, { keys: memoryKeys() }).base).toBe('http://127.0.0.1:1234/v1');
    const r = route(lm, { keys: memoryKeys(), household: { via: 'http://ovid.local:8767', token: 't', device: 'd' } });
    expect(r.base).toBe('http://ovid.local:8767/local/1234/v1');
    expect(r.via).toBe('ovid-local');
  });

  it('says what is missing when there is no key', () => {
    expect(() => route(or, { keys: memoryKeys() })).toThrow(/no key for Sonnet via OpenRouter/);
  });

  it('reads the usual environment variables', () => {
    const k = chainKeys(memoryKeys(), envKeys({ OPENROUTER_API_KEY: 'from-env' }));
    expect(k.get('provider:openrouter')).toBe('from-env');
    expect(k.whereIs('provider:openrouter')).toBe('environment');
    expect(k.names()).toEqual(['provider:openrouter']);
  });
});

describe('chat over HTTP', () => {
  it('calls an OpenAI-style provider directly with the key and reads the reported cost', async () => {
    seen.length = 0;
    const r = await chat({ ...or, base }, { system: 'sys', prompt: 'hi', maxTokens: 50 }, { keys: memoryKeys({ 'provider:openrouter': 'k1' }) });
    expect(r).toMatchObject({ text: 'hello', usd: 0.0042, stop: 'end_turn', via: 'direct', tokens: { in: 12, out: 3 } });
    expect(seen[0].url).toBe('/chat/completions');
    expect(seen[0].headers.authorization).toBe('Bearer k1');
    expect(JSON.parse(seen[0].body)).toMatchObject({ model: 'anthropic/claude-sonnet-5.5', usage: { include: true } });
  });

  it('makes the same call through an Ovid server, with the device token and no key', async () => {
    seen.length = 0;
    const h: Household = { via: base, token: 'dev', device: 'd', lent: [{ name: 'provider:openrouter', base: '' }] };
    const r = await chat(or, { prompt: 'hi', maxTokens: 50 }, { keys: memoryKeys(), household: h });
    expect(r.via).toBe('ovid-hosted');
    expect(seen[0].url).toBe('/hosted/provider%3Aopenrouter/chat/completions');
    expect(seen[0].headers['x-ovid-key']).toBe('dev');
    expect(seen[0].headers.authorization).toBeUndefined();
  });

  it('speaks the Anthropic shape for Claude links', async () => {
    seen.length = 0;
    const r = await chat({ ...claude, base: `${base}/v1` }, { prompt: 'hi', maxTokens: 20, documents: [{ name: 'r.txt', kind: 'text', data: 'rules' }] }, { keys: memoryKeys({ 'provider:anthropic': 'ak' }) });
    expect(r.text).toBe('hi');
    expect(seen[0].url).toBe('/v1/messages');
    expect(seen[0].headers['x-api-key']).toBe('ak');
    expect(JSON.parse(seen[0].body).messages[0].content[0]).toMatchObject({ type: 'document', title: 'r.txt' });
  });
});

describe('joining an Ovid server', () => {
  it('waits while the server asks its person, then keeps the token and the lent key names', async () => {
    polls = 0;
    let waited = false;
    const hh = await joinOvid({ via: base, code: '1234', deviceName: 'Bench', pollMs: 5, waiting: () => (waited = true) });
    expect(waited).toBe(true);
    expect(hh).toEqual({ via: base, token: 'dev-token', device: 'Bench', lent: [{ name: 'provider:openrouter', base: 'https://openrouter.ai/api/v1' }] });
    expect(JSON.parse(seen.find((s) => s.url === '/network/join')!.body)).toEqual({ code: '1234', device_name: 'Bench' });
  });
});

describe('keys file', () => {
  it('keeps keys in a file only its owner can read', () => {
    const p = join(mkdtempSync(join(tmpdir(), 'ldx-keys-')), 'keys.json');
    const k = fileKeys(p);
    k.set!('provider:openrouter', 'x');
    expect(k.get('provider:openrouter')).toBe('x');
    if (process.platform !== 'win32') expect(statSync(p).mode & 0o077).toBe(0);
    k.set!('provider:openrouter', null);
    expect(k.names()).toEqual([]);
  });
});
