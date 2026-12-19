# @ludidux/links: model keys and wiring, with or without Ovid

One small, self-contained block for any app that calls models with the person's
own keys. It has no Ludidux dependencies (only `fetch`; `node.ts` adds files), so
it can move to its own repository and be shared by Ludidux, Ovid, Mappadux and
the rest.

## The contract (same as Ovid's)

- **Link**: one model at one provider: `{ id, title, provider, base?, model, settings? }`.
  **Links**: `{ list, jobs }`, which link each job uses.
- **Providers and their one address** (the address a key is ever sent to; matches
  Ovid's `shared-keys.json` `provider_bases`): anthropic `https://api.anthropic.com/v1`,
  openrouter `https://openrouter.ai/api/v1`, openai-style, lmstudio
  `http://127.0.0.1:1234/v1`, ollama `http://127.0.0.1:11434/v1`.
- **Key names**: `provider:<id>` for a provider, `conn:<link id>` for one link.
  A link's own key wins over its provider's. Keys live only on the machine that
  makes the call (browser storage, `~/.ludidux/keys.json` owner-only, or the
  environment) and are never logged, echoed or shown (panels say only "set").
- **Household** (a joined Ovid server): `{ via, token, device, lent: [{name, base}] }`.
  Holds no keys. Joining: `POST <via>/network/join {code, device_name}`; a 202
  `{id, secret}` means poll `GET <via>/network/join/<id>?secret=` until `{token}`
  (or `state: no | gone`).
- **Route** (`route()`, the one switch):
  - own key here: straight to the provider with it;
  - key lent by the joined Ovid server: `<via>/hosted/<key name>/<path>` with
    header `x-ovid-key: <device token>`; the server adds the key;
  - local program (LM Studio, Ollama) while joined: `<via>/local/<port>/<path>`;
    not joined: direct.
- **Call** (`chat()`): Anthropic Messages shape for anthropic, OpenAI chat shape
  for the rest (OpenRouter's reported cost comes back as `usd`).

## Use

```ts
import { chainKeys, browserKeys, route, chat } from '@ludidux/links';
const keys = chainKeys(browserKeys());
const reply = await chat(link, { prompt, maxTokens: 500 }, { keys, household, browser: true });
```

Node: `import { fileKeys, loadHousehold, saveHousehold, loadLinks } from '@ludidux/links/node'`
(`LUDIDUX_HOME` moves the folder).

Tests: `npx vitest run packages/links` (stub provider and stub Ovid server over real HTTP).
