// "Model runs live": start, watch and steer model builds from the workbench.
// Works only when the page is served by the local workbench on the person's own
// machine (npm run workbench), which holds the API keys and the rulebooks; on
// the public site it says how to start that.

import type { GamePack } from '@ludidux/core';
import type { Ambiguity, Run } from '@ludidux/workbench';
import { h } from './ui/render.js';
import { VIA, wiringPanel, type LinkView } from './workbench-wiring.js';

interface Info {
  games: { name: string; id: string; players: { min: number; max: number } }[];
  sources: { path: string; name: string; bytes: number; pages?: number }[];
  rulebooksDir: string;
  models: string[];
  links: LinkView[];
  spent: number;
  cap: number;
  key: boolean;
}
interface Summary { id: string; game: string; tier: string; model: string; cost: number | null; stages: { name: string; status: string }[]; live: boolean; waiting: string | null }
interface Estimate { rough: number; history: { runs: number; mean: number; max: number; gameRuns: number; gameMean: number; gameMax: number }; spent: number; cap: number; left: number }
type Ask = { kind: 'sheet' | 'rulings' | 'repair'; data: any; at: string } | null; // eslint-disable-line @typescript-eslint/no-explicit-any

const ROLES = ['rulebook', 'faq', 'errata', 'cards', 'house'] as const;
const ROLE_LABEL: Record<string, string> = { rulebook: 'Rulebook', faq: 'FAQ', errata: 'Errata', cards: 'Card list', house: 'House rules' };
const MODEL_LABEL: Record<string, string> = { fake: 'Dry run (no model, free)', 'claude-haiku-5-5': 'Haiku 5.5', 'claude-sonnet-5-6': 'Sonnet 5.6', 'claude-sonnet-5-5': 'Sonnet 5.5 (older)', 'claude-opus-5-5': 'Opus 5.5', 'claude-fable-5-2': 'Fable 5.2' };
const FORM_KEY = 'ludidux.workbench.live';

let info: Info | null | undefined; // undefined = not asked yet, null = no local workbench here
let runs: Summary[] = [];
let estimate: Estimate | null = null;
let estimateFor = '';
let error = '';
let openId = '';
let stream: EventSource | null = null;
let streamId = '';
const state = { log: [] as string[], run: null as Run | null, ask: null as Ask, done: true };
let fileShown: { name: string; text: string } | null = null;
let render0: () => void = () => {};
let held = false;
/** Redraw, unless the person is typing in a checkpoint answer (then redraw when they leave it). */
const rerender = () => {
  const a = document.activeElement;
  if (a instanceof HTMLElement && a.closest('.ask') && (a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement)) {
    if (!held) {
      held = true;
      a.addEventListener('blur', () => {
        held = false;
        setTimeout(render0);
      }, { once: true });
    }
    return;
  }
  render0();
};
/** What the person has typed or picked at the current checkpoint, kept across redraws. */
let draft: { at: string; picks: Record<string, string>; notes: string; hint: string; sheet: string | null } = { at: '', picks: {}, notes: '', hint: '', sheet: null };
let filesCache: { key: string; files: string[]; packPath: string | null } | null = null;
let openPack: (name: string, pack: GamePack, url: string) => void = () => {};

interface Form {
  game: string;
  model: string;
  effort: string;
  files: Record<string, string>; // path -> role ('' = not used)
  unaided: boolean;
  settle: boolean;
  pause: boolean;
  rounds: number;
  games: number;
  runLimit: number;
}
const form: Form = { game: '', model: 'fake', effort: 'medium', files: {}, unaided: false, settle: false, pause: true, rounds: 4, games: 40, runLimit: 5, ...(JSON.parse(localStorage.getItem(FORM_KEY) ?? '{}') as Partial<Form>) };
const saveForm = () => localStorage.setItem(FORM_KEY, JSON.stringify(form));

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const d = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(d.error ?? r.statusText);
  return d;
}

async function refresh() {
  try {
    info = await call<Info>('/api/info');
    runs = await call<Summary[]>('/api/runs');
    if (!form.game || !info.games.some((g) => g.name === form.game)) form.game = info.games[0]?.name ?? '';
  } catch {
    info = null;
  }
  rerender();
}

function follow(id: string) {
  if (streamId === id && stream) return;
  stream?.close();
  streamId = id;
  openId = id;
  fileShown = null;
  Object.assign(state, { log: [], run: null, ask: null, done: true });
  stream = new EventSource(`/api/runs/${encodeURIComponent(id)}/events`);
  stream.addEventListener('hello', (e) => {
    Object.assign(state, JSON.parse((e as MessageEvent).data));
    rerender();
  });
  stream.addEventListener('log', (e) => {
    state.log.push(JSON.parse((e as MessageEvent).data));
    rerender();
  });
  stream.addEventListener('run', (e) => {
    state.run = JSON.parse((e as MessageEvent).data);
    rerender();
  });
  stream.addEventListener('ask', (e) => {
    state.ask = JSON.parse((e as MessageEvent).data);
    void refresh();
  });
  stream.addEventListener('done', () => {
    state.done = true;
    stream?.close();
    stream = null;
    void refresh();
  });
  stream.onerror = () => {
    stream?.close();
    stream = null;
  };
  rerender();
}

/** The view. `render` redraws the page; `open` puts a pack into the playouts and game viewer. */
export function liveView(render: () => void, open: (name: string, pack: GamePack, url: string) => void): HTMLElement[] {
  render0 = render;
  openPack = open;
  if (info === undefined) {
    void refresh();
    return [h('p', { class: 'muted' }, 'Looking for the local workbench…')];
  }
  if (info === null) {
    return [
      h('section', { class: 'band' },
        h('h3', {}, 'Model runs live works on your own computer'),
        h('p', {}, 'Model runs use your API keys and your rulebooks, so they run on your machine. In the Ludidux folder, run:'),
        h('pre', {}, 'git pull\nnpm ci\nnpm run workbench'),
        h('p', {}, 'Then open ', h('a', { href: 'http://localhost:5199/workbench.html#live' }, 'http://localhost:5199/workbench.html#live'), '. Your rulebooks folder is read from C:\\Development\\rulebooks (or pass --rulebooks <folder>). Nothing is spent until you press Start after seeing the estimate.'),
      ),
    ];
  }
  return [wiringPanel(rerender, () => void refresh()), startForm(info), error ? h('p', { class: 'rejected' }, error) : null, runList(), openId ? runPanel() : null].filter(Boolean) as HTMLElement[];
}

// ---------------------------------------------------------------- start a run

function startForm(i: Info): HTMLElement {
  const sel = (label: string, value: string, options: [string, string][], on: (v: string) => void) => {
    const s = h('select', { 'aria-label': label }, ...options.map(([v, t]) => h('option', { value: v }, t)));
    s.value = value;
    s.onchange = () => {
      on(s.value);
      estimate = null;
      saveForm();
      rerender();
    };
    return h('label', {}, `${label} `, s);
  };
  const check = (label: string, key: 'unaided' | 'settle' | 'pause', title: string) => {
    const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
    c.checked = form[key];
    c.onchange = () => {
      form[key] = c.checked;
      estimate = null;
      saveForm();
      rerender();
    };
    return h('label', { title }, c, ` ${label}`);
  };
  const num = (label: string, key: 'rounds' | 'games' | 'runLimit', min: number, max: number, step = 1) => {
    const n = h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(form[key]), style: 'width:5rem' }) as HTMLInputElement;
    n.onchange = () => {
      form[key] = Math.min(max, Math.max(min, Number(n.value) || min));
      estimate = null;
      saveForm();
      rerender();
    };
    return h('label', {}, `${label} `, n);
  };
  const files = h(
    'table',
    { class: 'stat sources' },
    h('tr', {}, h('th', {}, 'Source file'), h('th', {}, 'Use as')),
    ...i.sources.map((f) => {
      const s = h('select', { 'aria-label': `use ${f.name} as` }, h('option', { value: '' }, 'not used'), ...ROLES.map((r) => h('option', { value: r }, ROLE_LABEL[r])));
      s.value = form.files[f.path] ?? '';
      s.onchange = () => {
        if (s.value) form.files[f.path] = s.value;
        else delete form.files[f.path];
        estimate = null;
        saveForm();
        rerender();
      };
      return h('tr', {}, h('td', {}, f.path, h('span', { class: 'muted' }, f.pages ? ` · ${f.pages} pages` : ` · ${Math.round(f.bytes / 1024)} KB`)), h('td', {}, s));
    }),
  );
  const chosen = Object.entries(form.files).filter(([p]) => i.sources.some((s) => s.path === p)).map(([path, role]) => ({ path, role }));
  const body = () => ({ ...form, files: chosen, effort: form.effort as never });
  const key = JSON.stringify(body());
  const fake = form.model === 'fake';
  const link = i.links.find((l) => l.id === form.model);
  const label = (id: string) => i.links.find((l) => l.id === id)?.title ?? MODEL_LABEL[id] ?? id;

  const est = h('button', {}, 'Estimate the cost');
  est.onclick = async () => {
    error = '';
    try {
      estimate = await call<Estimate>('/api/estimate', { method: 'POST', body: JSON.stringify(body()) });
      estimateFor = key;
    } catch (e) {
      error = (e as Error).message;
    }
    rerender();
  };
  const start = h('button', { class: 'primary' }, fake ? 'Start a dry run (free)' : estimate && estimateFor === key ? `Approve up to $${form.runLimit} and start` : 'Start (estimate first)');
  if (!fake && !(estimate && estimateFor === key)) start.setAttribute('disabled', '');
  if (!fake && !link?.ready.ok) start.setAttribute('disabled', '');
  start.onclick = async () => {
    error = '';
    try {
      const r = await call<{ id: string }>('/api/runs', { method: 'POST', body: JSON.stringify({ ...body(), approved: !fake }) });
      estimate = null;
      await refresh();
      follow(r.id);
    } catch (e) {
      error = (e as Error).message;
      rerender();
    }
  };

  let estText: HTMLElement | null = null;
  if (estimate && estimateFor === key) {
    const hst = estimate.history;
    estText = h(
      'div',
      { class: 'band estimate' },
      h('div', {}, h('strong', {}, `Spent so far $${estimate.spent.toFixed(2)} of your $${estimate.cap} cap, $${estimate.left.toFixed(2)} left.`)),
      h('div', {}, hst.gameRuns ? `Past ${label(form.model)} runs on this game: ${hst.gameRuns}, average $${hst.gameMean.toFixed(2)}, highest $${hst.gameMax.toFixed(2)}.` : 'No past runs of this model on this game.'),
      h('div', {}, hst.runs ? `All past ${label(form.model)} runs: ${hst.runs}, average $${hst.mean.toFixed(2)}, highest $${hst.max.toFixed(2)}.` : ''),
      h('div', {}, `From the source sizes alone: about $${estimate.rough.toFixed(2)} if it needs no repairs. Repairs and web searches add to it.`),
      h('div', {}, `The run stops itself before a call that could take it past $${form.runLimit}.`),
      form.runLimit > estimate.left ? h('div', { class: 'rejected' }, 'The run limit is more than is left under your cap; the cap stops it first.') : null,
    );
  }
  return h(
    'section',
    { class: 'band' },
    h('h3', {}, 'Start a model build'),
    h('p', { class: 'muted' }, `A model reads the sources and builds the rule pack: components, rules and ambiguities, tests, code, then checks and repairs, scored against the reference pack. Sources come from ${i.rulebooksDir}; only their names are shown here.${i.key ? '' : ' No model is ready yet: add a key under Keys and models, or join an Ovid server. Dry runs work without one.'}`),
    h('div', { class: 'controls' },
      sel('Game', form.game, i.games.map((g) => [g.name, g.name]), (v) => (form.game = v)),
      sel('Model', form.model, [['fake', MODEL_LABEL.fake], ...i.links.map((l) => [l.id, `${l.title}${l.ready.ok ? '' : ' (no key)'}`] as [string, string])], (v) => (form.model = v)),
      sel('Effort', form.effort, ['low', 'medium', 'high'].map((e) => [e, e]), (v) => (form.effort = v)),
    ),
    !fake && link ? h('p', { class: 'muted' }, link.ready.ok ? `Calls go ${VIA[link.ready.via ?? ''] ?? ''}.` : `Not ready: ${link.ready.why}`) : null,
    i.sources.length ? files : h('p', { class: 'muted' }, `No files in ${i.rulebooksDir}.`),
    h('div', { class: 'controls' },
      check('Pause for me at the checkpoints', 'pause', 'Wait after the component sheet, after the rules and ambiguities, and before each repair round'),
      check('Rulebook alone', 'unaided', 'Keep the model\'s own component sheet and readings instead of the approved sheet and answer key'),
      check('Settle ambiguities by web search', 'settle', 'Up to 10 searches, $0.01 each plus result reading'),
    ),
    h('div', { class: 'controls' }, num('Repair rounds', 'rounds', 0, 8), num('Referee games', 'games', 10, 500, 10), fake ? null : num('Run limit $', 'runLimit', 0.5, 30, 0.5)),
    h('div', { class: 'controls' }, fake ? null : est, start),
    estText,
  );
}

// ---------------------------------------------------------------- runs

function stagePills(stages: { name: string; status: string }[]) {
  return stages.map((s) => h('span', { class: `pill ${s.status === 'pass' ? 'ok' : s.status === 'fail' ? 'bad' : 'wait'}` }, `${s.name}`));
}

function runList(): HTMLElement {
  const rows = runs.slice(0, 30);
  return h(
    'section',
    { class: 'band' },
    h('h3', {}, 'Runs on this machine'),
    rows.length
      ? h(
          'table',
          { class: 'runs' },
          h('tr', {}, ...['Run', 'Model', 'Stages', 'Cost', ''].map((t) => h('th', {}, t))),
          ...rows.map((r) => {
            const tr = h('tr', { class: openId === r.id ? 'open' : '' }, h('td', {}, r.id), h('td', {}, MODEL_LABEL[r.model] ?? r.model), h('td', {}, ...stagePills(r.stages)), h('td', { class: 'num' }, r.cost === null ? '' : `$${r.cost.toFixed(2)}`), h('td', {}, r.waiting ? pillWait() : r.live ? 'running' : ''));
            tr.onclick = () => follow(r.id);
            return tr;
          }),
        )
      : h('p', { class: 'muted' }, 'No runs yet.'),
  );
}
const pillWait = () => h('span', { class: 'pill bad' }, 'waiting for you');

function runPanel(): HTMLElement {
  const r = state.run;
  const stop = h('button', {}, 'Stop this run');
  stop.onclick = async () => {
    try {
      await call(`/api/runs/${encodeURIComponent(openId)}/stop`, { method: 'POST' });
    } catch (e) {
      error = (e as Error).message;
      rerender();
    }
  };
  const jobs = r ? r.stages.flatMap((s) => s.jobs) : [];
  const cost = jobs.reduce((a, j) => a + (j.costUsd ?? 0), 0);
  const logEl = h('pre', { class: 'run-log' }, state.log.join('\n') || 'No live log for this run (it ran before this page opened, or from the command line).');
  queueMicrotask(() => (logEl.scrollTop = logEl.scrollHeight));
  const files = h('div', { class: 'controls' }, h('span', { class: 'muted' }, 'Files: '));
  const fkey = `${openId}|${state.done}|${r?.stages.map((s) => s.status).join(',')}`;
  const got = filesCache?.key === fkey ? Promise.resolve(filesCache) : call<{ files: string[]; packPath: string | null }>(`/api/runs/${encodeURIComponent(openId)}`).then((d) => (filesCache = { key: fkey, ...d }));
  void got
    .then((d) => {
      for (const f of d.files) {
        const b = h('button', {}, f);
        b.onclick = async () => {
          const t = await fetch(`/api/runs/${encodeURIComponent(openId)}/file?name=${encodeURIComponent(f)}`).then((x) => x.text());
          fileShown = fileShown?.name === f ? null : { name: f, text: t };
          rerender();
        };
        files.append(b);
      }
      if (d.packPath && state.done) {
        const play = h('button', { class: 'primary' }, 'Play this pack in the workbench');
        play.onclick = async () => {
          try {
            const url = `/@fs/${d.packPath!.replace(/^\//, '')}?t=${Date.now()}`;
            const mod = (await import(/* @vite-ignore */ url)) as { default: GamePack };
            openPack(`run:${openId}`, mod.default, url);
          } catch (e) {
            error = `Could not load the pack: ${(e as Error).message}`;
            rerender();
          }
        };
        files.append(' ', play);
      }
    })
    .catch(() => {});
  return h(
    'section',
    { class: 'band run-panel' },
    h('h3', {}, openId, ' ', state.done ? '' : h('span', { class: 'pill wait' }, 'running')),
    r ? h('div', {}, ...stagePills(r.stages), h('span', { class: 'muted' }, ` · ${jobs.length} model calls · $${cost.toFixed(2)}`)) : null,
    state.ask ? askEl(state.ask) : null,
    !state.done ? h('div', { class: 'controls' }, stop) : null,
    logEl,
    r ? gatesEl(r) : null,
    files,
    fileShown ? h('pre', { class: 'run-file' }, fileShown.text) : null,
  );
}

function gatesEl(r: Run): HTMLElement {
  return h(
    'details',
    {},
    h('summary', {}, 'Gates and measures'),
    ...r.stages.flatMap((s) => s.gates.map((g) => h('div', {}, h('span', { class: `pill ${g.pass ? 'ok' : 'bad'}` }, `${s.name}: ${g.gate}`), ' ', Object.entries(g.metrics).map(([k, v]) => `${k} ${v}`).join(', '), g.findings.length ? h('div', { class: 'muted' }, g.findings.join('; ')) : null))),
  );
}

// ---------------------------------------------------------------- checkpoints

async function answer(a: unknown) {
  try {
    await call(`/api/runs/${encodeURIComponent(openId)}/answer`, { method: 'POST', body: JSON.stringify({ answer: a }) });
    state.ask = null;
  } catch (e) {
    error = (e as Error).message;
  }
  rerender();
}

function askEl(ask: NonNullable<Ask>): HTMLElement {
  const box = h('div', { class: 'ask' });
  if (draft.at !== ask.at) draft = { at: ask.at, picks: {}, notes: '', hint: '', sheet: null };
  const btn = (label: string, a: () => unknown, primary = false) => {
    const b = h('button', primary ? { class: 'primary' } : {}, label);
    b.onclick = () => void answer(a());
    return b;
  };
  if (ask.kind === 'sheet') {
    const d = ask.data as { model: unknown; approved?: unknown; match?: number };
    const ta = h('textarea', { rows: '14', class: 'sheet-edit', spellcheck: 'false' }) as HTMLTextAreaElement;
    ta.value = draft.sheet ?? JSON.stringify(d.model, null, 1);
    ta.oninput = () => (draft.sheet = ta.value);
    box.append(
      h('h4', {}, 'Waiting for you: the component sheet'),
      h('p', {}, d.match !== undefined ? `The model's sheet matches ${Math.round(d.match * 100)}% of the reference sheet. ` : '', 'Carry on with the reference sheet, the model\'s own, or the model\'s with your edits below.'),
      ta,
      h('div', { class: 'controls' },
        d.approved ? btn('Use the reference sheet', () => ({ use: 'approved' }), true) : null,
        btn("Use the model's sheet", () => ({ use: 'model' })),
        btn('Use my edited sheet', () => {
          try {
            return { use: 'edited', sheet: JSON.parse(ta.value) };
          } catch {
            error = 'The edited sheet is not valid JSON';
            return null;
          }
        }),
        btn('Let the run decide', () => null),
      ),
    );
  } else if (ask.kind === 'rulings') {
    const d = ask.data as { spec: string; ambiguities: Ambiguity[] };
    const picks = draft.picks;
    const notes = h('textarea', { rows: '4', placeholder: 'Your own rulings or house rules, in plain words (optional)' }) as HTMLTextAreaElement;
    notes.value = draft.notes;
    notes.oninput = () => (draft.notes = notes.value);
    box.append(
      h('h4', {}, 'Waiting for you: rules and ambiguities'),
      h('details', {}, h('summary', {}, 'The rules as the model wrote them'), h('pre', { class: 'run-file' }, d.spec)),
      h('p', {}, d.ambiguities.length ? 'Pick a reading where you know the answer. Leave the rest as they are.' : 'The model listed no ambiguities.'),
      h(
        'ol',
        { class: 'ambiguities' },
        ...d.ambiguities.map((a) => {
          const s = h('select', { 'aria-label': `reading for ${a.id}` }, h('option', { value: '' }, a.decision ? `keep: ${a.readings.find((r) => r.id === a.decision!.choice)?.text ?? a.decision.choice} (${a.decision.by})` : 'leave open'), ...a.readings.map((r) => h('option', { value: r.id }, r.text)));
          s.value = picks[a.id] ?? '';
          s.onchange = () => (picks[a.id] = s.value);
          return h('li', {}, h('strong', {}, `${a.id}. ${a.question}`), h('div', { class: 'muted' }, a.ref), s);
        }),
      ),
      notes,
      h('div', { class: 'controls' }, btn('Carry on with these', () => ({ choices: picks, notes: notes.value }), true), btn('Let the run decide', () => null)),
    );
  } else {
    const d = ask.data as { round: number; failures: string[] };
    const hint = h('textarea', { rows: '4', placeholder: 'A note for the builder, e.g. "the round ends when the deck is empty, not at the next turn" (optional)' }) as HTMLTextAreaElement;
    hint.value = draft.hint;
    hint.oninput = () => (draft.hint = hint.value);
    box.append(
      h('h4', {}, `Waiting for you: repair round ${d.round}`),
      h('p', {}, 'The pack failed these checks. Add a note for the builder, or stop here and keep what passed last.'),
      h('ul', {}, ...d.failures.map((f) => h('li', {}, h('pre', { class: 'failure' }, f.length > 1500 ? `${f.slice(0, 1500)}…` : f)))),
      hint,
      h('div', { class: 'controls' }, btn('Repair', () => ({ action: 'continue', hint: hint.value }), true), btn('Stop here', () => ({ action: 'stop' }))),
    );
  }
  return box;
}
