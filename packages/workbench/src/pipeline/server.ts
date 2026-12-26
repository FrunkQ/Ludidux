// The local workbench: the workbench page plus model runs you can start, watch
// and steer from it. Runs on the person's own machine (their keys, their
// rulebooks); listens on this machine only (127.0.0.1).
//
//   npm run workbench                      then open http://localhost:5199/workbench.html#live
//   npm run workbench -- --rulebooks D:\games\rules --port 5199 --cap 125
//
// Defaults: rulebooks folder C:\Development\rulebooks if it exists (else ./rulebooks),
// spending cap $125 (Alex, 19 Dec), ledger runs/ledger.jsonl (shared with the CLI).
// Nothing is spent until the person presses Start on the page after seeing the
// estimate. Rulebook files are read here and sent only to the model; the page
// sees their names, never their contents, and nothing is copied into the repo.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '@ludidux/graph';
import { allPacks } from '../../../../packs/local.js';
import type { AnswerKey, Run } from '../formats.js';
import { buildContextPack } from './context.js';
import { ENV_KEYS, PROVIDERS, chainKeys, envKeys, joinOvid, linkReady, type Household, type Link } from '@ludidux/links';
import { SeatedPlayers, type MoveRequest } from '@ludidux/referee';
import { cleanLink, fileKeys, loadHousehold, loadLinks, saveHousehold, saveLinks } from '@ludidux/links/node';
import { clientFor } from './link-model.js';
import { FakeModel, Ledger, PRICES, attachmentTokens, priceOf, registerPrice, pdfPages, type Attachment, type ModelClient, type ModelRequest, type SourceRole } from './model.js';
import { dryRunItems } from './items.js';
import { Relay } from './relay.js';
import { componentSheet, runPipeline, type PersonHooks } from './pipeline.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const argv = process.argv.slice(2);
const opt = (name: string, dflt?: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const port = Number(opt('port', '5199'));
const cap = Number(opt('cap', '125'));
const rulebooksDir = resolve(opt('rulebooks', existsSync('C:\\Development\\rulebooks') ? 'C:\\Development\\rulebooks' : join(root, 'rulebooks'))!);
const ledgerPath = resolve(root, opt('ledger', 'runs/ledger.jsonl')!);

// On Windows the API keys are user environment variables, which processes started
// by some tools do not inherit: read them from the user's environment (never printed).
function loadUserEnv(name: string) {
  if (process.env[name] || process.platform !== 'win32') return;
  try {
    const v = execFileSync('powershell.exe', ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('${name}','User')`], { encoding: 'utf8' }).trim();
    if (v) process.env[name] = v;
  } catch {
    /* not set */
  }
}
loadUserEnv('ANTHROPIC_API_KEY');
loadUserEnv('OPENROUTER_API_KEY');

// ---------------------------------------------------------------- model wiring (packages/links, same shape as Ovid's)
// Keys: ~/.ludidux/keys.json (set from the page, never sent back to it), then the
// environment. Joined Ovid server: ~/.ludidux/ovid.json (device token only).
const keys = chainKeys(fileKeys(), envKeys(process.env));
let household: Household | null = loadHousehold();
let joining: { state: 'waiting' | 'failed'; message?: string } | null = null;

const CLAUDE_NAMES: Record<string, string> = { 'claude-fable-5-2': 'Claude Fable 5.2', 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-6': 'Claude Sonnet 5.6', 'claude-sonnet-5-5': 'Claude Sonnet 5.5 (older)', 'claude-haiku-5-5': 'Claude Haiku 5.5' };
/** Built in: each Claude model straight from Anthropic. The person adds others (OpenRouter, LM Studio, Ollama ...). */
const builtInLinks = (): Link[] => Object.keys(PRICES).filter((m) => m !== 'fake').map((m) => ({ id: m, title: `${CLAUDE_NAMES[m] ?? m} (Anthropic)`, provider: 'anthropic', model: m }));
const allLinks = (): (Link & { builtIn?: boolean })[] => [...builtInLinks().map((l) => ({ ...l, builtIn: true })), ...loadLinks().list.filter((l) => !builtInLinks().some((b) => b.id === l.id))];
function linkById(id: string): Link {
  const l = allLinks().find((x) => x.id === id);
  if (!l) throw new Error(`unknown model link ${id}`);
  if (l.settings?.price) registerPrice(l.model, l.settings.price);
  else if (PROVIDERS[l.provider].local) registerPrice(l.model, { in: 0, out: 0 });
  return l;
}
const wiring = () => ({ keys, household });
function linksView() {
  return allLinks().map((l) => ({ ...l, ready: linkReady(l, keys, household), priced: !!(priceOf(l.model) || l.settings?.price || PROVIDERS[l.provider].local || l.provider === 'openrouter') }));
}
function keysView() {
  const names = [...Object.values(PROVIDERS).filter((p) => p.key === 'needed').map((p) => `provider:${p.id}`), ...loadLinks().list.map((l) => `conn:${l.id}`)];
  return names.map((name) => ({ name, set: !!keys.get(name), where: keys.whereIs(name) ?? null, lent: !!household?.lent?.some((x) => x.name === name) }));
}
const KEY_NAME = /^(provider:(anthropic|openrouter|openai)|conn:[\w.-]{1,64})$/;
const fileStore = fileKeys();

const packs = await allPacks();
const games = () => Object.keys(packs).filter((g) => existsSync(join(root, 'packs', g, 'key', 'answer-key.json'))).sort();

// ---------------------------------------------------------------- sources

interface SourceFile { path: string; name: string; bytes: number; pages?: number }
function sources(): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (dir: string, depth: number) => {
    if (!existsSync(dir)) return;
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, d.name);
      if (d.isDirectory() && depth < 2) walk(p, depth + 1);
      else if (d.isFile() && /\.(pdf|txt|md|csv|json)$/i.test(d.name)) {
        const bytes = statSync(p).size;
        out.push({ path: relative(rulebooksDir, p), name: d.name, bytes, ...(d.name.toLowerCase().endsWith('.pdf') && bytes < 200_000_000 ? { pages: pdfPages(readFileSync(p)) } : {}) });
      }
    }
  };
  walk(rulebooksDir, 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function loadSource(rel: string, role: SourceRole): Attachment {
  const p = resolve(rulebooksDir, rel);
  if (!p.startsWith(rulebooksDir + sep)) throw new Error(`not in the rulebooks folder: ${rel}`);
  return p.toLowerCase().endsWith('.pdf') ? { kind: 'pdf', name: basename(p), data: readFileSync(p).toString('base64'), pages: pdfPages(readFileSync(p)), role } : { kind: 'text', name: basename(p), data: readFileSync(p, 'utf8'), role };
}

// ---------------------------------------------------------------- estimates

/** Spend per run from the ledger: what past runs with this model cost (this game's runs apart). */
function history(model: string, game: string) {
  const byRun = new Map<string, number>();
  for (const e of new Ledger(ledgerPath, cap).entries()) if (e.model === model) byRun.set(e.run, (byRun.get(e.run) ?? 0) + e.usd);
  const all = [...byRun.values()];
  const mine = [...byRun.entries()].filter(([r]) => r.startsWith(`${game}-`)).map(([, v]) => v);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return { runs: all.length, mean: all.length ? sum(all) / all.length : 0, max: all.length ? Math.max(...all) : 0, gameRuns: mine.length, gameMean: mine.length ? sum(mine) / mine.length : 0, gameMax: mine.length ? Math.max(...mine) : 0 };
}

/** A rough figure from sizes alone: about eight calls, the sources and context read once and then from cache, about 90k tokens written in all. */
function roughEstimate(model: string, attachments: Attachment[], contextChars: number): number {
  const p = priceOf(model);
  if (!p) return 0;
  const input = attachments.reduce((a, x) => a + attachmentTokens(x), 0) + contextChars / 3.5;
  return (input * p.in * 1.25 + input * 7 * p.in * 0.1 + 90_000 * p.out) / 1e6;
}

/** The ledger, plus a stop for this one run: a call that could take the run past its own limit is refused before it is sent. */
class RunLedger extends Ledger {
  constructor(path: string, capUsd: number, readonly runId: string, readonly runLimit: number) {
    super(path, capUsd);
  }
  override check(model: string, req: ModelRequest): void {
    super.check(model, req);
    const spent = this.entries().filter((e) => e.run === this.runId).reduce((a, e) => a + e.usd, 0);
    const p = priceOf(model) ?? { in: 0, out: 0 };
    const likely = ((req.maxTokens / 4) * p.out) / 1e6; // a reply rarely uses more than a quarter of its room
    if (spent + likely > this.runLimit) throw new Error(`run limit: this run has spent $${spent.toFixed(2)} of its $${this.runLimit} limit, and the next call could take it past`);
  }
}

// ---------------------------------------------------------------- dry runs (no model, no cost)

function fakeModel(game: string, key: AnswerKey): ModelClient {
  const gold = packs[game];
  const packTs = readFileSync(join(root, 'packs', game, 'pack.ts'), 'utf8');
  const tests = existsSync(join(root, 'packs', game, 'tests', 'rules.test.ts')) ? readFileSync(join(root, 'packs', game, 'tests', 'rules.test.ts'), 'utf8') : '';
  const broken = packTs.replace(/players: \{ min: (\d+)/, 'players: { min: $1 + undefinedVariable');
  let encoded = 0;
  return new FakeModel((req) => {
    const stage = req.job.split('.')[0];
    if (stage === 'intake') return '```json\n' + JSON.stringify({ players: gold.players, sections: gold.rules.map((r) => ({ ref: r.ref, topic: r.id })), examples: [] }) + '\n```';
    if (stage === 'components') return '```json\n' + JSON.stringify(componentSheet(gold)) + '\n```';
    if (req.job.startsWith('spec.settle')) return '```json\n' + JSON.stringify(key.rulings.map((r) => ({ id: r.ambiguity, chosen: r.reading, confidence: 'high', sources: ['https://example.org/dry-run'], reason: 'dry run' }))) + '\n```';
    if (req.job.startsWith('spec.brief')) return '```markdown\nDry run: no brief.\n```';
    if (req.job.startsWith('spec.items')) return dryRunItems(req.prompt);
    if (stage === 'spec') return '```markdown\n' + gold.rules.map((r) => `${r.id} (${r.ref}): see rulebook`).join('\n') + '\n```\n```json\n' + JSON.stringify((key.ambiguities ?? []).map((a) => ({ ...a, ref: '', chosen: a.readings[0].id, reason: 'dry run' }))) + '\n```';
    if (stage === 'scenarios') return '```ts rules.test.ts\n' + tests + '```';
    // The dry run's first pack is broken on purpose, so a repair round (and its checkpoint) happens.
    if (stage === 'encode') return '```ts pack.ts\n' + (encoded++ === 0 ? broken : packTs) + '```';
    if (stage === 'referee') return 'Fixed the typo.\n```ts pack.ts\n' + packTs + '```';
    return '';
  });
}

// ---------------------------------------------------------------- live runs

type Ask = { kind: 'sheet' | 'rulings' | 'repair'; data: Json; at: string };
interface LiveRun {
  id: string;
  game: string;
  log: string[];
  run?: Run;
  ask?: Ask;
  answer?: (a: Json) => void;
  abort: AbortController;
  done: boolean;
  listeners: Set<ServerResponse>;
}
const live = new Map<string, LiveRun>();

function send(lr: LiveRun, event: string, data: unknown) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of lr.listeners) res.write(msg);
}

function personHooks(lr: LiveRun): PersonHooks {
  const wait = <T>(kind: Ask['kind'], data: Json) =>
    new Promise<T | null>((resolveAsk) => {
      lr.ask = { kind, data, at: new Date().toISOString() };
      lr.answer = (a) => {
        lr.ask = undefined;
        lr.answer = undefined;
        send(lr, 'ask', null);
        resolveAsk((a ?? null) as T | null);
      };
      lr.abort.signal.addEventListener('abort', () => lr.answer?.(null), { once: true });
      send(lr, 'ask', lr.ask);
    });
  return {
    sheet: (c) => wait('sheet', c as unknown as Json),
    rulings: (c) => wait('rulings', c as unknown as Json),
    repair: (c) => (lr.abort.signal.aborted ? Promise.resolve({ action: 'stop' as const }) : wait('repair', c as unknown as Json)),
  };
}

interface StartBody {
  game: string;
  model: string;
  effort?: ModelRequest['effort'];
  files: { path: string; role: SourceRole }[];
  unaided?: boolean;
  settle?: boolean;
  rounds?: number;
  games?: number;
  pause?: boolean;
  runLimit: number;
  /** The estimate the person saw and approved. */
  approved: boolean;
  tier?: string;
}

function startRun(b: StartBody): LiveRun {
  if (!games().includes(b.game)) throw new Error(`no answer key for ${b.game}`);
  const fake = b.model === 'fake';
  const link = fake ? null : linkById(b.model);
  if (link && !b.approved) throw new Error('the estimate was not approved');
  if (link) {
    const ready = linkReady(link, keys, household);
    if (!ready.ok) throw new Error(ready.why);
    if (!priceOf(link.model) && link.provider !== 'openrouter') throw new Error(`no price for ${link.model}: give the link a price per million tokens (0 for a free one)`);
  }
  if (!fake && !b.files.some((f) => f.role === 'rulebook') && b.game !== 'gin-rummy' && b.game !== 'chess') throw new Error('pick at least one rulebook');
  const key = JSON.parse(readFileSync(join(root, 'packs', b.game, 'key', 'answer-key.json'), 'utf8')) as AnswerKey;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const tier = (b.tier || (fake ? 'dry-run' : link!.id)).replace(/[^\w.-]/g, '');
  const id = `${b.game}-${tier}-${stamp}`;
  let rulebook: Attachment[] = b.files.map((f) => loadSource(f.path, f.role));
  if (!rulebook.length && !fake) rulebook = [{ kind: 'text', name: `${b.game}.md`, data: readFileSync(join(root, `docs/games/${b.game}.md`), 'utf8') }];
  if (fake) rulebook = [{ kind: 'text', name: 'dry-run.txt', data: 'Dry run: no rulebook.' }];
  const lr: LiveRun = { id, game: b.game, log: [], abort: new AbortController(), done: false, listeners: new Set() };
  live.set(id, lr);
  const context = buildContextPack(root, [b.game], []);
  const ledger = new RunLedger(ledgerPath, cap, id, fake ? 0 : b.runLimit);
  const model = fake ? fakeModel(b.game, key) : clientFor(link!, wiring());
  const log = (l: string) => {
    lr.log.push(l);
    send(lr, 'log', l);
    console.log(`  [${id}] ${l}`);
  };
  log(`started: ${link ? `${link.title}, ${linkReady(link, keys, household).ok ? (linkReady(link, keys, household) as { via: string }).via.replace('direct', 'direct to the provider').replace('ovid-hosted', 'through the Ovid server (its key)').replace('ovid-local', 'through the Ovid server') : ''}` : 'dry run'}${b.effort ? `, effort ${b.effort}` : ''}, sources ${rulebook.map((a) => `${a.name} (${a.role ?? 'rulebook'})`).join(', ')}${fake ? '' : `, run limit $${b.runLimit}`}${b.pause ? ', pausing for the person at the checkpoints' : ''}`);
  void runPipeline({
    root,
    runId: id,
    model,
    ledger,
    context,
    rulebook,
    tier,
    gold: { name: b.game, pack: packs[b.game], key },
    repairRounds: b.rounds ?? 4,
    refereeGames: b.games ?? 40,
    effort: b.effort,
    settle: b.settle ? { maxSearches: 10, blockedDomains: [] } : undefined,
    unaided: !!b.unaided,
    log,
    signal: lr.abort.signal,
    onUpdate: (run) => {
      lr.run = JSON.parse(JSON.stringify(run)) as Run;
      send(lr, 'run', lr.run);
    },
    ...(b.pause ? { person: personHooks(lr) } : {}),
  })
    .then((run) => {
      lr.run = run;
      log(`done: ${run.stages.map((s) => `${s.name} ${s.status}`).join(', ')}; this run $${run.config.costUsd}`);
    })
    .catch((e) => log(`stopped: ${(e as Error).message}`))
    .finally(() => {
      lr.done = true;
      send(lr, 'done', { spent: new Ledger(ledgerPath, cap).spent() });
    });
  return lr;
}

function runSummaries() {
  const dir = join(root, 'runs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'run.json')))
    .map((d) => {
      try {
        const r = JSON.parse(readFileSync(join(dir, d.name, 'run.json'), 'utf8')) as Run;
        const l = live.get(d.name);
        return { id: r.id, game: r.game, tier: r.tier, model: r.config.model, cost: r.config.costUsd ?? null, stages: r.stages.map((s) => ({ name: s.name, status: s.status })), live: !!l && !l.done, waiting: l?.ask?.kind ?? null, at: statSync(join(dir, d.name, 'run.json')).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b!.at - a!.at);
}

/** Files of a run the page may show (the model's own outputs; never the rulebook). */
const RUN_FILES = ['spec.md', 'components.json', 'components.model.json', 'ambiguities.model.json', 'settled.json', 'intake.json', 'candidate/pack.ts', 'candidate/tests/rules.test.ts', 'fidelity.json', 'scripts.json', 'person.json'];

// ---------------------------------------------------------------- http

const seated = new SeatedPlayers();

const body = (req: IncomingMessage) =>
  new Promise<unknown>((ok, bad) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => {
      try {
        ok(s ? JSON.parse(s) : {});
      } catch (e) {
        bad(e);
      }
    });
  });
const json = (res: ServerResponse, code: number, data: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

// AI apps on this computer (packages/seat) join a table page served from here.
const relay = new Relay([`http://localhost:${port}`, `http://127.0.0.1:${port}`]);

async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (!url.pathname.startsWith('/api/')) return false;
  if (await relay.handle(req, res, url)) return true;
  // Only this page may act: a POST must come from this server's own origin (another website cannot start or steer runs).
  if (req.method === 'POST') {
    const origin = req.headers.origin ?? '';
    if (origin !== `http://localhost:${port}` && origin !== `http://127.0.0.1:${port}`) return json(res, 403, { error: 'only the local workbench page may do this' }), true;
  }
  const parts = url.pathname.split('/').filter(Boolean); // api, ...
  try {
    if (parts[1] === 'info' && req.method === 'GET') {
      const ledger = new Ledger(ledgerPath, cap);
      return json(res, 200, { games: games().map((g) => ({ name: g, id: packs[g].id, players: packs[g].players })), sources: sources(), rulebooksDir, models: allLinks().map((l) => l.id), links: linksView(), spent: ledger.spent(), cap, key: linksView().some((l) => l.ready.ok), root }), true;
    }
    // Model players for "Watch a game": listed here and played here (keys stay on this PC).
    if (parts[1] === 'players' && req.method === 'GET') {
      await import('../strategy/model-player.js');
      const { playerKinds } = await import('@ludidux/referee');
      return json(res, 200, playerKinds().filter((k) => k.paid).map((k) => ({ id: k.id, label: k.label, about: k.about, readsNotes: !!k.make('list').notepad }))), true;
    }
    if (parts[1] === 'match' && req.method === 'POST') {
      const b = (await body(req)) as { pack?: string; seats?: number; players?: string[]; seed?: string; approved?: boolean };
      if (!b.pack || !packs[b.pack]) throw new Error('unknown game');
      if (!b.approved) throw new Error('a game with model players needs the person to approve it first');
      // Keys from the keys file reach the players through the environment of this process only.
      for (const [env, name] of Object.entries(ENV_KEYS)) if (!process.env[env]) { const k = fileStore.get(name); if (k) process.env[env] = k; }
      await import('../strategy/model-player.js');
      const { playMatch } = await import('@ludidux/referee');
      const rec = await playMatch(packs[b.pack], { seed: b.seed ?? `watch-${Date.now()}`, seats: Number(b.seats ?? packs[b.pack].players.min), players: b.players ?? ['random'] });
      return json(res, 200, rec), true;
    }
    // One move for a model player seated at a real table (table.html served from here).
    if (parts[1] === 'move' && req.method === 'POST') {
      const b = (await body(req)) as MoveRequest & { pack?: string; approved?: boolean };
      if (!b.pack || !packs[b.pack]) throw new Error('unknown game');
      if (!b.approved) throw new Error('a model player needs the person to approve it first');
      for (const [env, name] of Object.entries(ENV_KEYS)) if (!process.env[env]) { const k = fileStore.get(name); if (k) process.env[env] = k; }
      await import('../strategy/model-player.js');
      return json(res, 200, await seated.move(packs[b.pack], b)), true;
    }
    if (parts[1] === 'wiring' && req.method === 'GET') {
      return json(res, 200, { links: linksView(), keys: keysView(), providers: Object.values(PROVIDERS), ovid: household ? { via: household.via, device: household.device, lent: (household.lent ?? []).map((x) => x.name) } : null, joining }), true;
    }
    if (parts[1] === 'keys' && req.method === 'POST') {
      // A key comes in once and goes into the keys file; it is never sent back, logged or shown.
      const b = (await body(req)) as { name?: string; key?: string };
      if (!b.name || !KEY_NAME.test(b.name)) throw new Error('unknown key name');
      const k = (b.key ?? '').trim();
      if (k && (k.length > 400 || /\s/.test(k))) throw new Error('that does not look like a key');
      fileStore.set!(b.name, k || null);
      return json(res, 200, { keys: keysView(), links: linksView() }), true;
    }
    if (parts[1] === 'links' && req.method === 'POST') {
      const b = (await body(req)) as { link?: Partial<Link>; remove?: string };
      const saved = loadLinks();
      if (b.remove) {
        saved.list = saved.list.filter((l) => l.id !== b.remove);
        fileStore.set!(`conn:${b.remove}`, null);
      } else {
        const l = cleanLink(b.link ?? {});
        if (builtInLinks().some((x) => x.id === l.id)) throw new Error('that id is a built-in link');
        saved.list = [...saved.list.filter((x) => x.id !== l.id), l];
      }
      saveLinks(saved);
      return json(res, 200, { links: linksView(), keys: keysView() }), true;
    }
    if (parts[1] === 'ovid' && parts[2] === 'join' && req.method === 'POST') {
      const b = (await body(req)) as { via?: string; code?: string; device?: string };
      if (!b.via || !/^https?:\/\/[^\s]+$/.test(b.via) || !b.code) throw new Error('give the Ovid server address and the code it shows');
      joining = { state: 'waiting' };
      joinOvid({ via: b.via, code: b.code, deviceName: b.device || 'Ludidux workbench' })
        .then((h) => {
          household = h;
          saveHousehold(h);
          joining = null;
          console.log(`joined the Ovid server at ${h.via} as ${h.device}; it lends ${h.lent?.length ?? 0} key(s)`);
        })
        .catch((e: Error) => (joining = { state: 'failed', message: e.message }));
      return json(res, 200, { joining }), true;
    }
    if (parts[1] === 'ovid' && parts[2] === 'leave' && req.method === 'POST') {
      household = null;
      joining = null;
      saveHousehold(null);
      return json(res, 200, { ok: true }), true;
    }
    if (parts[1] === 'estimate' && req.method === 'POST') {
      const b = (await body(req)) as StartBody;
      const files = (b.files ?? []).map((f) => loadSource(f.path, f.role));
      const context = buildContextPack(root, [b.game], []);
      const ledger = new Ledger(ledgerPath, cap);
      const lm = b.model === 'fake' ? 'fake' : linkById(b.model).model;
      return json(res, 200, { rough: lm === 'fake' ? 0 : roughEstimate(lm, files, context.text.length), history: history(lm, b.game), spent: ledger.spent(), cap, left: cap - ledger.spent() }), true;
    }
    if (parts[1] === 'runs' && parts.length === 2) {
      if (req.method === 'GET') return json(res, 200, runSummaries()), true;
      if (req.method === 'POST') {
        const lr = startRun((await body(req)) as StartBody);
        return json(res, 200, { id: lr.id }), true;
      }
    }
    if (parts[1] === 'runs' && parts[2]) {
      const id = parts[2];
      const dir = join(root, 'runs', id);
      if (!/^[\w.-]+$/.test(id) || !existsSync(dir)) return json(res, 404, { error: 'no such run' }), true;
      const lr = live.get(id);
      if (parts[3] === 'events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        if (lr) {
          lr.listeners.add(res);
          req.on('close', () => lr.listeners.delete(res));
          res.write(`event: hello\ndata: ${JSON.stringify({ log: lr.log, run: lr.run ?? null, ask: lr.ask ?? null, done: lr.done })}\n\n`);
        } else res.end(`event: hello\ndata: ${JSON.stringify({ log: [], run: JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')), ask: null, done: true })}\n\n`);
        return true;
      }
      if (parts[3] === 'answer' && req.method === 'POST') {
        if (!lr?.answer) return json(res, 409, { error: 'the run is not waiting for you' }), true;
        lr.log.push('the person answered');
        lr.answer(((await body(req)) as { answer: Json }).answer);
        return json(res, 200, { ok: true }), true;
      }
      if (parts[3] === 'stop' && req.method === 'POST') {
        if (!lr || lr.done) return json(res, 409, { error: 'the run is not running' }), true;
        lr.abort.abort();
        lr.log.push('stop asked: the run ends before its next model call (a check already running finishes first)');
        send(lr, 'log', lr.log[lr.log.length - 1]);
        return json(res, 200, { ok: true }), true;
      }
      if (parts[3] === 'file') {
        const name = url.searchParams.get('name') ?? '';
        if (!RUN_FILES.includes(name) || !existsSync(join(dir, name))) return json(res, 404, { error: 'no such file' }), true;
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end(readFileSync(join(dir, name)));
        return true;
      }
      if (!parts[3] && req.method === 'GET') return json(res, 200, { run: JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')), files: RUN_FILES.filter((f) => existsSync(join(dir, f))), packPath: existsSync(join(dir, 'candidate', 'pack.ts')) ? join(dir, 'candidate', 'pack.ts').replace(/\\/g, '/') : null }), true;
    }
    return json(res, 404, { error: 'unknown' }), true;
  } catch (e) {
    return json(res, 400, { error: (e as Error).message }), true;
  }
}

// The page itself is served by Vite (so local packs and a run's own pack can be opened too).
const { createServer: createVite } = await import('vite');
const vite = await createVite({ root: join(root, 'apps/web'), configFile: join(root, 'apps/web/vite.config.ts'), server: { middlewareMode: true, fs: { allow: [root] } }, appType: 'mpa' });

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  void api(req, res, url).then((handled) => {
    if (!handled) vite.middlewares(req, res);
  });
}).listen(port, '127.0.0.1', () => {
  const l = new Ledger(ledgerPath, cap);
  console.log(`Ludidux workbench: http://localhost:${port}/workbench.html#live`);
  console.log(`rulebooks folder ${rulebooksDir} (${sources().length} files); spent $${l.spent().toFixed(2)} of $${cap}; models ready: ${linksView().filter((x) => x.ready.ok).map((x) => x.id).join(', ') || 'none (dry runs only; set a key on the page)'}${household ? `; joined Ovid server ${household.via}` : ''}`);
});
