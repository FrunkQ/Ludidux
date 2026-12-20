// Model wiring shared by every part of Ludidux that talks to a model: the local
// workbench (model runs), and later stand-in AI players in a visitor's browser.
//
// It follows Ovid's model layer on purpose, so the same settings work with or
// without an Ovid server:
//   - a Link names one model at one provider (Ovid's Link shape);
//   - jobs point at links (build, play, rules ...);
//   - keys are stored per provider ("provider:openrouter") or per link
//     ("conn:<link id>") on the machine that makes the call, never in a file
//     that is shared, never logged, never shown (only "set");
//   - with no Ovid server, a call goes straight to the provider with the local key;
//   - with an Ovid server joined (a "household"), the same call goes through it:
//     /hosted/<key name>/... for a key the server lends (the key stays there),
//     /local/<port>/... for a program on the server's computer, with the
//     device token in x-ovid-key.
//
// Browser and Node safe: fetch only, no node: imports (see node.ts for files).

export type ProviderId = 'anthropic' | 'openrouter' | 'openai' | 'lmstudio' | 'ollama';
export type JobId = 'build' | 'play' | 'rules' | 'judge' | (string & {});

export interface Link {
  id: string;
  title: string;
  provider: ProviderId;
  /** API address; empty = the provider's usual one. */
  base?: string;
  model: string;
  /** Chat style is the only style Ludidux uses so far (Ovid also has draw, speak ...). */
  style?: 'chat';
  /** Free per-link settings. `price` = US dollars per million tokens, for links whose provider does not report cost. */
  settings?: { price?: { in: number; out: number }; [k: string]: unknown };
}

export interface Links {
  list: Link[];
  /** Which link each job uses. */
  jobs: Partial<Record<JobId, string>>;
}

/** An Ovid server this machine has joined. Holds no keys: only the device token and the names of the keys the server lends. */
export interface Household {
  via: string;
  token: string;
  device: string;
  lent?: { name: string; base: string }[];
}

export interface Provider {
  id: ProviderId;
  title: string;
  base: string;
  key: 'needed' | 'none';
  local: boolean;
  /** Which request shape it speaks. */
  api: 'anthropic' | 'openai';
  keyUrl?: string;
}

/** Same addresses as Ovid's provider table (Ovid reaches Claude through OpenRouter; Ludidux also calls Anthropic directly). */
export const PROVIDERS: Record<ProviderId, Provider> = {
  anthropic: { id: 'anthropic', title: 'Anthropic', base: 'https://api.anthropic.com/v1', key: 'needed', local: false, api: 'anthropic', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openrouter: { id: 'openrouter', title: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: 'needed', local: false, api: 'openai', keyUrl: 'https://openrouter.ai/keys' },
  openai: { id: 'openai', title: 'OpenAI-style server', base: 'https://api.openai.com/v1', key: 'needed', local: false, api: 'openai' },
  lmstudio: { id: 'lmstudio', title: 'LM Studio', base: 'http://127.0.0.1:1234/v1', key: 'none', local: true, api: 'openai' },
  ollama: { id: 'ollama', title: 'Ollama', base: 'http://127.0.0.1:11434/v1', key: 'none', local: true, api: 'openai' },
};

export const isProvider = (p: unknown): p is ProviderId => typeof p === 'string' && p in PROVIDERS;
export const baseOf = (l: Pick<Link, 'provider' | 'base'>) => (l.base || PROVIDERS[l.provider].base).replace(/\/+$/, '');

// ---- keys

/** Where keys live. Values never leave the store except into a request header. */
export interface KeyStore {
  /** Where the store keeps keys, for the panel ("this browser", "keys file", "environment"). */
  readonly where: string;
  get(name: string): string | undefined;
  set?(name: string, key: string | null): void;
  names(): string[];
}

export const keyNames = { provider: (p: ProviderId) => `provider:${p}`, link: (id: string) => `conn:${id}` };

export function memoryKeys(init: Record<string, string> = {}): KeyStore {
  const m = new Map(Object.entries(init));
  return { where: 'memory', get: (n) => m.get(n), set: (n, k) => void (k ? m.set(n, k) : m.delete(n)), names: () => [...m.keys()] };
}

/** This browser (localStorage, prefix ludidux.key.). Same names as Ovid's ovid.key.* entries. */
export function browserKeys(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'> = globalThis.localStorage, prefix = 'ludidux.key.'): KeyStore {
  return {
    where: 'this browser',
    get: (n) => storage.getItem(prefix + n) ?? undefined,
    set: (n, k) => (k ? storage.setItem(prefix + n, k) : storage.removeItem(prefix + n)),
    names: () => {
      const out: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k?.startsWith(prefix)) out.push(k.slice(prefix.length));
      }
      return out;
    },
  };
}

/** The usual environment variables, read only. */
export const ENV_KEYS: Record<string, string> = { ANTHROPIC_API_KEY: 'provider:anthropic', OPENROUTER_API_KEY: 'provider:openrouter', OPENAI_API_KEY: 'provider:openai' };
export function envKeys(env: Record<string, string | undefined>): KeyStore {
  const byName = Object.fromEntries(Object.entries(ENV_KEYS).map(([v, n]) => [n, v]));
  return { where: 'environment', get: (n) => (byName[n] ? env[byName[n]] || undefined : undefined), names: () => Object.entries(ENV_KEYS).filter(([v]) => env[v]).map(([, n]) => n) };
}

/** First store that has the key wins; set goes to the first store that can be written. */
export function chainKeys(...stores: KeyStore[]): KeyStore & { whereIs(name: string): string | undefined } {
  return {
    where: stores.map((s) => s.where).join(' + '),
    get: (n) => stores.map((s) => s.get(n)).find(Boolean),
    set: (n, k) => stores.find((s) => s.set)?.set?.(n, k),
    names: () => [...new Set(stores.flatMap((s) => s.names()))],
    whereIs: (n) => stores.find((s) => s.get(n))?.where,
  };
}

// ---- routing

/** The name of the key a link's calls use: its own, else its provider's, else one the Ovid server lends. Undefined when it has none. */
export function keyNameFor(l: Link, keys: KeyStore, household?: Household | null): string | undefined {
  for (const n of [keyNames.link(l.id), keyNames.provider(l.provider)]) if (keys.get(n)) return n;
  for (const n of [keyNames.link(l.id), keyNames.provider(l.provider)]) if (household?.lent?.some((x) => x.name === n)) return n;
  return undefined;
}

const LOOPBACK = /^(127\.\d+\.\d+\.\d+|localhost|\[::1\])$/;

export interface Route {
  /** Address to put the API path after (no trailing slash). */
  base: string;
  headers: Record<string, string>;
  /** How the call travels, for the panel. */
  via: 'direct' | 'ovid-hosted' | 'ovid-local';
  /** The key's name (never the key). */
  keyName?: string;
}

export interface RouteOptions {
  keys: KeyStore;
  household?: Household | null;
  /** Add Anthropic's header that allows a call from a browser page. */
  browser?: boolean;
}

/**
 * How a call to this link travels. The one decision point: everything that
 * calls a model goes through here, so "with or without Ovid" is one switch.
 *   - own key here: direct to the provider with it;
 *   - joined Ovid server lends the key: through /hosted/<name>;
 *   - local program and joined: through /local/<port> on the Ovid server
 *     (direct when not joined).
 */
export function route(l: Link, o: RouteOptions): Route {
  const p = PROVIDERS[l.provider];
  if (!p) throw new Error(`unknown provider ${l.provider}`);
  const base = baseOf(l);
  const h = o.household;
  if (p.local || p.key === 'none') {
    if (h) {
      const u = new URL(base);
      if (u.protocol === 'http:' && LOOPBACK.test(u.hostname)) {
        return { base: `${h.via.replace(/\/+$/, '')}/local/${u.port || '80'}${u.pathname.replace(/\/+$/, '')}`, headers: { 'x-ovid-key': h.token }, via: 'ovid-local' };
      }
    }
    return { base, headers: {}, via: 'direct' };
  }
  const name = keyNameFor(l, o.keys, h);
  if (!name) throw new Error(`no key for ${l.title}: set a ${p.title} key${h ? ', or lend one from the Ovid server' : ''}`);
  const own = o.keys.get(name);
  if (own) return { base, headers: authHeaders(p, own, o.browser), via: 'direct', keyName: name };
  // Lent by the Ovid server: the key stays there; the server adds it (and anthropic-version when missing, so a
  // browser page sends no extra headers its cross-origin check would refuse).
  return { base: `${h!.via.replace(/\/+$/, '')}/hosted/${encodeURIComponent(name)}`, headers: { 'x-ovid-key': h!.token, ...(p.api === 'anthropic' && !o.browser ? { 'anthropic-version': ANTHROPIC_VERSION } : {}) }, via: 'ovid-hosted', keyName: name };
}

export const ANTHROPIC_VERSION = '2023-06-01';

function authHeaders(p: Provider, key: string, browser?: boolean): Record<string, string> {
  if (p.api === 'anthropic') return { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION, ...(browser ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}) };
  return { authorization: `Bearer ${key}` };
}

/** Whether a link can be called now, and if not why (for the panel). */
export function linkReady(l: Link, keys: KeyStore, household?: Household | null): { ok: true; via: Route['via'] } | { ok: false; why: string } {
  try {
    return { ok: true, via: route(l, { keys, household }).via };
  } catch (e) {
    return { ok: false, why: (e as Error).message };
  }
}

export function linkFor(job: JobId, all: Links): Link | undefined {
  const id = all.jobs[job];
  return all.list.find((l) => l.id === id);
}

// ---- one plain chat call (both request shapes)

export interface ChatRequest {
  system?: string;
  prompt: string;
  /** PDFs (base64) and text documents to put before the prompt. */
  documents?: { name: string; kind: 'pdf' | 'text'; data: string }[];
  maxTokens: number;
  signal?: AbortSignal;
}

export interface ChatReply {
  text: string;
  model: string;
  tokens: { in: number; out: number; cacheRead: number; cacheWrite: number };
  /** Cost the provider reported (OpenRouter does), US dollars. */
  usd?: number;
  stop: string;
  via: Route['via'];
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

export async function chat(l: Link, req: ChatRequest, o: RouteOptions & { fetch?: Fetch }): Promise<ChatReply> {
  const r = route(l, o);
  const f: Fetch = o.fetch ?? ((u, i) => fetch(u, i));
  const p = PROVIDERS[l.provider];
  const docs = req.documents ?? [];
  if (p.api === 'anthropic') {
    const content = [
      ...docs.map((d) => ({ type: 'document', title: d.name, source: d.kind === 'pdf' ? { type: 'base64', media_type: 'application/pdf', data: d.data } : { type: 'text', media_type: 'text/plain', data: d.data } })),
      { type: 'text', text: req.prompt },
    ];
    const res = await f(`${r.base}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...r.headers },
      body: JSON.stringify({ model: l.model, max_tokens: req.maxTokens, ...(req.system ? { system: req.system } : {}), messages: [{ role: 'user', content }] }),
      signal: req.signal,
    });
    if (!res.ok) throw new Error(`${l.title}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const j = (await res.json()) as { content: { type: string; text?: string }[]; stop_reason: string; model?: string; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } };
    return {
      text: j.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join(''),
      model: l.model,
      tokens: { in: j.usage.input_tokens, out: j.usage.output_tokens, cacheRead: j.usage.cache_read_input_tokens ?? 0, cacheWrite: j.usage.cache_creation_input_tokens ?? 0 },
      stop: j.stop_reason,
      via: r.via,
    };
  }
  const content = [
    ...docs.map((d) =>
      d.kind === 'pdf' ? { type: 'file', file: { filename: d.name, file_data: `data:application/pdf;base64,${d.data}` } } : { type: 'text', text: `Document: ${d.name}\n\n${d.data}` },
    ),
    { type: 'text', text: req.prompt },
  ];
  const res = await f(`${r.base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...r.headers },
    body: JSON.stringify({
      model: l.model,
      max_tokens: req.maxTokens,
      messages: [...(req.system ? [{ role: 'system', content: req.system }] : []), { role: 'user', content: docs.length ? content : req.prompt }],
      ...(l.provider === 'openrouter' ? { usage: { include: true } } : {}),
    }),
    signal: req.signal,
  });
  if (!res.ok) throw new Error(`${l.title}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  const j = (await res.json()) as {
    model?: string;
    choices: { message: { content: string | null }; finish_reason: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; prompt_tokens_details?: { cached_tokens?: number } };
  };
  const c = j.choices[0];
  const cached = j.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    text: c?.message.content ?? '',
    model: l.model,
    tokens: { in: (j.usage?.prompt_tokens ?? 0) - cached, out: j.usage?.completion_tokens ?? 0, cacheRead: cached, cacheWrite: 0 },
    ...(typeof j.usage?.cost === 'number' ? { usd: j.usage.cost } : {}),
    stop: c?.finish_reason === 'length' ? 'max_tokens' : c?.finish_reason === 'stop' ? 'end_turn' : (c?.finish_reason ?? ''),
    via: r.via,
  };
}

// ---- joining an Ovid server (same handshake as an Ovid phone or browser)

export interface JoinOptions {
  via: string;
  code: string;
  deviceName: string;
  fetch?: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** Called while the server waits for the person to say yes there. */
  waiting?: () => void;
  pollMs?: number;
  /** Give up after this long (default 5 minutes). */
  timeoutMs?: number;
}

/** POST /network/join; a 202 means the Ovid server is asking its person, so poll until yes, no or gone. */
export async function joinOvid(o: JoinOptions): Promise<Household> {
  const f = o.fetch ?? ((u, i) => fetch(u, i));
  const via = o.via.replace(/\/+$/, '');
  const res = await f(`${via}/network/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: o.code, device_name: o.deviceName }) });
  let j = (await res.json().catch(() => ({}))) as { token?: string; device?: string; lent?: Household['lent']; waiting?: boolean; id?: string; secret?: string; state?: string; error?: string };
  if (res.status === 202 && j.id) {
    o.waiting?.();
    const until = Date.now() + (o.timeoutMs ?? 300_000);
    const { id, secret } = j;
    for (;;) {
      if (Date.now() > until) throw new Error('the Ovid server did not answer in time');
      await new Promise((r) => setTimeout(r, o.pollMs ?? 2000));
      const pr = await f(`${via}/network/join/${encodeURIComponent(id)}?secret=${encodeURIComponent(secret ?? '')}`, { method: 'GET' });
      j = (await pr.json().catch(() => ({}))) as typeof j;
      if (j.token) break;
      if (j.state === 'no') throw new Error('the Ovid server said no');
      if (j.state === 'gone' || pr.status === 404) throw new Error('the join request expired');
    }
  } else if (!res.ok || !j.token) {
    throw new Error(`the Ovid server refused: ${j.error ?? `HTTP ${res.status}`}`);
  }
  return { via, token: j.token!, device: j.device ?? o.deviceName, lent: (j.lent ?? []).map((x) => ({ name: String(x.name), base: String(x.base) })) };
}
