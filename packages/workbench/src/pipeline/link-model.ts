// The pipeline's model client made from a Link (packages/links): the one place
// a run decides how its calls travel. Claude links use the Anthropic SDK (PDFs,
// caching, web search), with the key from this machine or through a joined Ovid
// server; every other provider (OpenRouter, LM Studio, Ollama, an OpenAI-style
// server) goes through the shared chat() call.

import { PROVIDERS, chat, route, type Household, type KeyStore, type Link } from '@ludidux/links';
import { AnthropicModel, registerPrice, retryOnConnection, type ModelClient, type ModelReply, type ModelRequest } from './model.js';

export interface Wiring {
  keys: KeyStore;
  household?: Household | null;
}

export function clientFor(link: Link, w: Wiring): ModelClient {
  const p = PROVIDERS[link.provider];
  if (link.settings?.price) registerPrice(link.model, link.settings.price);
  else if (p.local) registerPrice(link.model, { in: 0, out: 0 });
  const r = route(link, { keys: w.keys, household: w.household });
  if (p.api === 'anthropic') {
    if (r.via === 'direct') {
      return new AnthropicModel(link.model, { apiKey: w.keys.get(r.keyName!)!, baseURL: r.base.replace(/\/v1$/, '') });
    }
    // Through the Ovid server: it adds the key. The SDK puts /v1 in front of every path, which the server's own address for the provider already has.
    const hosted = r.base;
    const f: typeof fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input).replace(`${hosted}/v1/`, `${hosted}/`);
      const headers = new Headers(init?.headers);
      headers.delete('x-api-key');
      headers.delete('authorization');
      return fetch(url, { ...init, headers });
    };
    return new AnthropicModel(link.model, { apiKey: 'held-by-ovid', baseURL: hosted, headers: r.headers, fetch: f });
  }
  return new LinkModel(link, w);
}

/** Any OpenAI-style provider. Web search and effort are Claude-only; they are left out here. */
export class LinkModel implements ModelClient {
  readonly model: string;
  constructor(readonly link: Link, private w: Wiring) {
    this.model = link.model;
  }

  call(req: ModelRequest): Promise<ModelReply> {
    return retryOnConnection(() => this.once(req), undefined, (m) => console.log(`  ${req.job}: ${m}`));
  }

  private async once(req: ModelRequest): Promise<ModelReply> {
    const t0 = Date.now();
    if ((req.attachments ?? []).some((a) => a.kind === 'image')) throw new Error('images go through the Anthropic client, not a link');
    const docs = (req.attachments ?? []).flatMap((a) => (a.kind === 'image' ? [] : [{ name: a.name, kind: a.kind, data: a.data }]));
    const r = await chat(
      this.link,
      { system: req.system, prompt: req.prompt, maxTokens: req.maxTokens, documents: docs },
      { keys: this.w.keys, household: this.w.household },
    );
    return { text: r.text, model: this.model, tokens: r.tokens, stop: r.stop, ms: Date.now() - t0, ...(r.usd !== undefined ? { usd: r.usd } : {}) };
  }
}
