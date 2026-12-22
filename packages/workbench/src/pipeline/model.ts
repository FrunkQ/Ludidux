// Model access for the creation pipeline: one small interface, a real client
// (Anthropic API, key from the environment) and a fake one for dry runs, plus
// the spending ledger that every call goes through.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Attachment {
  /** A rulebook or other source document. Rulebooks are never copied into the repo. */
  kind: 'pdf' | 'text' | 'image';
  name: string;
  data: string; // base64 for pdf and image, plain text for text
  /** For an image: image/jpeg, image/png or image/webp. */
  mediaType?: string;
  /** Pages, for a PDF (the API counts PDFs by page, not by file size). */
  pages?: number;
  /** What the source is (default rulebook). FAQ, errata and house rules override the rulebook where they differ. */
  role?: SourceRole;
}

export type SourceRole = 'rulebook' | 'faq' | 'errata' | 'cards' | 'house';
export const SOURCE_LABEL: Record<SourceRole, string> = { rulebook: 'Rulebook', faq: 'FAQ', errata: 'Errata', cards: 'Card list', house: 'House rules' };

/** Rough input tokens for an attachment: about 2,500 a PDF page (text plus page image), 1 per 3.5 characters of text. */
export const attachmentTokens = (a: Attachment) => (a.kind === 'pdf' ? (a.pages ?? 30) * 2500 : a.kind === 'image' ? 1600 : a.data.length / 3.5);

/** Page count of a PDF from its bytes (counts page objects). */
export function pdfPages(bytes: Buffer): number {
  const m = bytes.toString('latin1').match(/\/Type\s*\/Page(?!s)/g);
  return m ? m.length : 30;
}

export interface ModelRequest {
  /** Job id, for the ledger and the build log. */
  job: string;
  system: string;
  prompt: string;
  attachments?: Attachment[];
  maxTokens: number;
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Let the model run a general web search (Anthropic's server-side tool). */
  webSearch?: { maxUses: number; blockedDomains?: string[] };
  /**
   * Keep the cached system text (and attachments) for an hour instead of five minutes. For the context
   * a stage re-sends after long gaps: b9 lost every repair's cache read because each referee round
   * (a long encode, playouts, line checks) outlasted five minutes. An hour's write costs 2x base, not 1.25x.
   */
  cacheTtl?: '1h';
}

export interface ModelReply {
  text: string;
  model: string;
  /** cacheWrite counts every cache write; cacheWrite1h says how many of them were hour-long writes (priced 2x, not 1.25x). */
  tokens: { in: number; out: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number; searches?: number };
  /** Pages the web search returned (links only). */
  sources?: string[];
  stop: string;
  ms: number;
  /** Cost the provider reported (OpenRouter does); used as it is instead of the price table. */
  usd?: number;
}

export interface ModelClient {
  readonly model: string;
  call(req: ModelRequest): Promise<ModelReply>;
}

/** US dollars per web search (list price $10 per 1,000). */
export const SEARCH_PRICE = 0.01;

/** US dollars per million tokens (input, output), first-party API list prices. */
export const PRICES: Record<string, { in: number; out: number }> = {
  'claude-fable-5-2': { in: 8, out: 40 },
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-6': { in: 2, out: 10 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  fake: { in: 0, out: 0 },
};

/** The current Sonnet; `--model sonnet` means this one. The older id stays selectable by name. */
export const SONNET = 'claude-sonnet-5-6';
/** Short names for the command line and the workbench. */
export const MODEL_ALIASES: Record<string, string> = { sonnet: SONNET, opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' };
export const resolveModel = (id: string): string => MODEL_ALIASES[id] ?? id;
/** Written into run.json: results from models that changed under a name are not like for like. */
export const MODEL_NOTES: Record<string, string> = {
  'claude-sonnet-5-6': 'Sonnet 5.6 from 22 Dec 2026; Sonnet runs before then (b1 to b9) used claude-sonnet-5-5, so they are not like for like.',
  'claude-sonnet-5-5': 'Sonnet 5.5, the Sonnet of runs b1 to b9 (to 22 Dec 2026); claude-sonnet-5-6 replaced it as the default.',
};

/** Prices for models named by a link (OpenRouter, a local server ...), added when the link is used. */
const LINK_PRICES = new Map<string, { in: number; out: number }>();
export function registerPrice(model: string, price: { in: number; out: number }): void {
  LINK_PRICES.set(model, price);
}

/** Price of a model: the table, a link's price, or the table's Claude entry for a provider-prefixed id (anthropic/claude-sonnet-5.5). */
export function priceOf(model: string): { in: number; out: number } | undefined {
  return PRICES[model] ?? LINK_PRICES.get(model) ?? PRICES[model.replace(/^[\w-]+\//, '').replace(/\./g, '-')];
}

export function costOf(model: string, t: ModelReply['tokens']): number {
  const p = priceOf(model);
  if (!p) throw new Error(`no price for model ${model}: add it to PRICES before spending`);
  const hour = Math.min(t.cacheWrite1h ?? 0, t.cacheWrite);
  return (t.in * p.in + (t.cacheWrite - hour) * p.in * 1.25 + hour * p.in * 2 + t.cacheRead * p.in * 0.1 + t.out * p.out) / 1e6 + (t.searches ?? 0) * SEARCH_PRICE;
}

export interface LedgerEntry {
  at: string;
  run: string;
  job: string;
  model: string;
  tokens: ModelReply['tokens'];
  usd: number;
}

/**
 * Every model call is written here (JSON lines) and counted against the cap.
 * A call is refused before it is sent if its worst case (all of max_tokens used)
 * could take the total past the cap.
 */
export class Ledger {
  constructor(readonly path: string, readonly capUsd: number) {}

  entries(): LedgerEntry[] {
    if (!existsSync(this.path)) return [];
    return readFileSync(this.path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as LedgerEntry);
  }

  spent(): number {
    return this.entries().reduce((a, e) => a + e.usd, 0);
  }

  /** Throws when the call could break the cap. Input is estimated from its length. */
  check(model: string, req: ModelRequest): void {
    const p = priceOf(model);
    if (!p) throw new Error(`no price for model ${model}`);
    const inTokens = (req.system.length + req.prompt.length) / 3 + (req.attachments ?? []).reduce((a, x) => a + attachmentTokens(x), 0);
    // Search results come back as input tokens: allow about 20k tokens per search.
    const searches = req.webSearch?.maxUses ?? 0;
    const worst = ((inTokens + searches * 20_000) * p.in + req.maxTokens * p.out) / 1e6 + searches * SEARCH_PRICE;
    const spent = this.spent();
    if (spent + worst > this.capUsd) {
      throw new Error(`spending cap: $${spent.toFixed(2)} spent, this call could cost up to $${worst.toFixed(2)}, cap $${this.capUsd}`);
    }
  }

  /** A call priced by its provider (Jev on OpenRouter reports its own cost): written as it is. */
  charge(run: string, job: string, model: string, usd: number, inTokens = 0): LedgerEntry {
    const e: LedgerEntry = { at: new Date().toISOString(), run, job, model, tokens: { in: inTokens, out: 0, cacheRead: 0, cacheWrite: 0 }, usd };
    mkdirSync(dirname(this.path), { recursive: true });
    appendFileSync(this.path, JSON.stringify(e) + '\n');
    return e;
  }

  record(run: string, req: ModelRequest, reply: ModelReply): LedgerEntry {
    const e: LedgerEntry = { at: new Date().toISOString(), run, job: req.job, model: reply.model, tokens: reply.tokens, usd: reply.usd ?? costOf(reply.model, reply.tokens) };
    mkdirSync(dirname(this.path), { recursive: true });
    appendFileSync(this.path, JSON.stringify(e) + '\n');
    return e;
  }
}

/** A dropped or failed connection (DNS, reset, a stream cut off), not an answer from the API. */
export function isConnectionError(e: unknown): boolean {
  const s = `${(e as { name?: string })?.name ?? ''} ${(e as { message?: string })?.message ?? ''} ${(e as { cause?: { code?: string } })?.cause?.code ?? ''}`;
  return /APIConnection|Connection error|fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|terminated|premature close/i.test(s);
}

/** Run fn again after a wait when it fails on a connection error (a run once died on a 20-second network drop). Other errors pass straight through. */
export async function retryOnConnection<T>(fn: () => Promise<T>, waitsMs: number[] = [15_000, 60_000, 120_000], log: (m: string) => void = () => {}): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= waitsMs.length || !isConnectionError(e)) throw e;
      log(`connection failed (${(e as Error).message}); trying again in ${Math.round(waitsMs[i] / 1000)} s`);
      await new Promise((r) => setTimeout(r, waitsMs[i]));
    }
  }
}

/** The cache breakpoint a request asks for: five minutes by default, an hour with cacheTtl. */
export const cacheMark = (req: Pick<ModelRequest, 'cacheTtl'>): { type: 'ephemeral'; ttl?: '1h' } => (req.cacheTtl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' });

/** How to reach Anthropic when not from the environment: a key, or an address and headers (a joined Ovid server). */
export interface AnthropicAccess {
  apiKey?: string;
  baseURL?: string;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
}

/** The real thing. The key comes from ANTHROPIC_API_KEY (or an `ant auth login` profile) unless access says otherwise. */
export class AnthropicModel implements ModelClient {
  readonly model: string;
  /** model: an id, or a short name (sonnet = the current Sonnet, see MODEL_ALIASES). */
  constructor(model: string, private access?: AnthropicAccess) {
    this.model = resolveModel(model);
  }

  call(req: ModelRequest): Promise<ModelReply> {
    return retryOnConnection(() => this.once(req), undefined, (m) => console.log(`  ${req.job}: ${m}`));
  }

  private async once(req: ModelRequest): Promise<ModelReply> {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const a = this.access;
    const client = new Anthropic({ maxRetries: 4, ...(a?.apiKey ? { apiKey: a.apiKey } : {}), ...(a?.baseURL ? { baseURL: a.baseURL } : {}), ...(a?.headers ? { defaultHeaders: a.headers } : {}), ...(a?.fetch ? { fetch: a.fetch } : {}) } as never);
    const content: unknown[] = [];
    // One cache breakpoint after the last attachment caches them all (the API allows only 4 per request).
    const atts = req.attachments ?? [];
    const mark = cacheMark(req);
    atts.forEach((a, i) => {
      const title = `${SOURCE_LABEL[a.role ?? 'rulebook']}: ${a.name}`;
      const cache = i === atts.length - 1 ? { cache_control: mark } : {};
      content.push(
        a.kind === 'image'
          ? { type: 'image', source: { type: 'base64', media_type: a.mediaType ?? 'image/jpeg', data: a.data }, ...cache }
          : a.kind === 'pdf'
          ? { type: 'document', title, source: { type: 'base64', media_type: 'application/pdf', data: a.data }, ...cache }
          : { type: 'document', title, source: { type: 'text', media_type: 'text/plain', data: a.data }, ...cache },
      );
    });
    content.push({ type: 'text', text: req.prompt });
    const t0 = Date.now();
    const tools = req.webSearch
      ? [{ type: 'web_search_20260318', name: 'web_search', max_uses: req.webSearch.maxUses, ...(req.webSearch.blockedDomains?.length ? { blocked_domains: req.webSearch.blockedDomains } : {}) }]
      : undefined;
    const messages: unknown[] = [{ role: 'user', content }];
    const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, searches: 0 };
    const sources: string[] = [];
    let text = '';
    let stop = '';
    let container: string | undefined;
    // A turn that uses server tools can pause; resend it unchanged to resume (capped).
    for (let i = 0; i < 5; i++) {
      const stream = client.messages.stream({
        model: this.model,
        max_tokens: req.maxTokens,
        system: [{ type: 'text', text: req.system, cache_control: mark }],
        output_config: { effort: req.effort ?? 'medium' },
        messages,
        ...(tools ? { tools } : {}),
        ...(container ? { container } : {}),
      } as never);
      const msg = (await stream.finalMessage()) as unknown as {
        content: { type: string; text?: string; content?: unknown }[];
        stop_reason: string;
        usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; cache_creation?: { ephemeral_1h_input_tokens?: number }; server_tool_use?: { web_search_requests?: number } };
        container?: { id: string } | null;
      };
      const u = msg.usage;
      tokens.in += u.input_tokens;
      tokens.out += u.output_tokens;
      tokens.cacheRead += u.cache_read_input_tokens ?? 0;
      tokens.cacheWrite += u.cache_creation_input_tokens ?? 0;
      // Hour-long writes: as reported, or all writes of an hour-cached request when the breakdown is missing.
      tokens.cacheWrite1h += u.cache_creation?.ephemeral_1h_input_tokens ?? (req.cacheTtl === '1h' ? u.cache_creation_input_tokens ?? 0 : 0);
      tokens.searches += u.server_tool_use?.web_search_requests ?? 0;
      if (msg.container?.id) container = msg.container.id;
      for (const b of msg.content) {
        if (b.type === 'text') text += b.text ?? '';
        if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
          for (const r of b.content as { url?: string }[]) if (r.url && !sources.includes(r.url)) sources.push(r.url);
        }
      }
      stop = msg.stop_reason;
      if (stop !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: msg.content });
    }
    if (stop === 'refusal') throw new Error(`model declined the request (${req.job})`);
    return { text, model: this.model, stop, ms: Date.now() - t0, tokens, sources };
  }
}

/** Dry runs: answers come from a function of the job id (usually canned files). No network, no cost. */
export class FakeModel implements ModelClient {
  readonly model = 'fake';
  readonly calls: ModelRequest[] = [];
  constructor(private answer: (req: ModelRequest) => string) {}

  async call(req: ModelRequest): Promise<ModelReply> {
    this.calls.push(req);
    const text = this.answer(req);
    return { text, model: 'fake', stop: 'end_turn', ms: 0, tokens: { in: Math.ceil((req.system.length + req.prompt.length) / 4), out: Math.ceil(text.length / 4), cacheRead: 0, cacheWrite: 0 } };
  }
}

/**
 * Resume a run from an earlier one: each job whose reply the earlier run saved (runs/<id>/replies/<job>.txt)
 * is answered from that file at no cost, until the job `stopAt` (or the first job with no saved reply);
 * from then on every call goes to the live model. The pipeline itself is deterministic, so replaying the
 * replies rebuilds the same stages and pack, and the live model takes over where the earlier run went wrong.
 */
export class ReplayModel implements ModelClient {
  readonly replayed: string[] = [];
  private live = false;
  constructor(private inner: ModelClient, private repliesDir: string, private stopAt?: string, private log: (m: string) => void = () => {}) {}

  get model(): string {
    return this.inner.model;
  }

  async call(req: ModelRequest): Promise<ModelReply> {
    const file = `${this.repliesDir}/${req.job}.txt`;
    if (!this.live && req.job !== this.stopAt && existsSync(file)) {
      this.replayed.push(req.job);
      const text = readFileSync(file, 'utf8');
      return { text, model: this.inner.model, stop: 'end_turn', ms: 0, usd: 0, tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 } };
    }
    if (!this.live) this.log(`replay: ${this.replayed.length} saved replies used; ${req.job} and every later call go to ${this.inner.model}`);
    this.live = true;
    return this.inner.call(req);
  }
}

/** Named fenced blocks (```ts pack.ts) of a reply, by name. */
export function namedBlocks(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /```[a-zA-Z]*[ \t]+([\w./-]+)[^\n]*\n([\s\S]*?)```/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out[m[1]] = m[2];
  return out;
}

/** The fenced blocks of a reply, by language tag (```ts, ```json ...). */
export function fenced(text: string, lang?: string): string[] {
  const out: string[] = [];
  const re = /```([a-zA-Z]*)[^\n]*\n([\s\S]*?)```/g;
  for (let m = re.exec(text); m; m = re.exec(text)) if (!lang || m[1] === lang || (lang === 'ts' && m[1] === 'typescript')) out.push(m[2]);
  return out;
}
