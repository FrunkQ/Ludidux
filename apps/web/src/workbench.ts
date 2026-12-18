// Workbench mockups (for review, not the real workbench). Every view reads the
// same records (runs, findings, evidence, ambiguities, decisions) from
// /workbench/data.json, built from the four hand-encoded packs by
// packages/workbench/src/cli.ts. Buttons that would start work are shown but
// do nothing yet.

import type { Ambiguity, Finding, GapReport, Run } from '@ludidux/workbench';
import { h } from './ui/render.js';

interface Data {
  generated: string;
  games: number;
  runs: Run[];
  /** From the spending ledger (all model calls, including failed runs). */
  spend?: { usd: number; cap: number };
  /** Helper gaps: script blocks no helper could replace, counted per helper (packages/workbench/src/gaps.ts). */
  gaps?: GapReport;
}

const app = document.getElementById('app')!;
const BUDGET = 25;
const INTENDED_KEY = 'ludidux.workbench.intended';
const intended = new Set<string>(JSON.parse(localStorage.getItem(INTENDED_KEY) ?? '[]') as string[]);
let data: Data;
let view = location.hash.slice(1) || 'build';
let game = '';
let openRun = '';

const VIEWS: [string, string][] = [
  ['build', 'Build'],
  ['health', 'Game health'],
  ['ambiguities', 'Ambiguity board'],
  ['components', 'Component explorer'],
  ['models', 'Model comparison'],
  ['gaps', 'Helper gaps'],
];
const TIERS = ['hand', 'Fable', 'Opus', 'Sonnet', 'Haiku', 'local (Ovid)'];

const games = () => [...new Set(data.runs.map((r) => r.game!).filter(Boolean))];
const pill = (ok: boolean | null, text: string) => h('span', { class: `pill ${ok === null ? 'wait' : ok ? 'ok' : 'bad'}` }, text);
const spend = () => data.spend?.usd ?? data.runs.flatMap((r) => r.stages.flatMap((s) => s.jobs)).reduce((a, j) => a + (j.costUsd ?? 0), 0);

function nav() {
  return h(
    'nav',
    { class: 'wb-nav' },
    ...VIEWS.map(([id, label]) => {
      const b = h('button', { 'aria-pressed': String(view === id) }, label);
      b.onclick = () => {
        view = id;
        location.hash = id;
        render();
      };
      return b;
    }),
    h('span', { class: 'spend' }, `Model spend: $${spend().toFixed(2)} of $${data.spend?.cap ?? BUDGET}`),
  );
}

function gamePicker() {
  const sel = h('select', { 'aria-label': 'game' }, ...games().map((g) => h('option', { value: g }, g)));
  sel.value = game;
  sel.onchange = () => {
    game = sel.value;
    render();
  };
  return sel;
}

function findingEl(f: Finding) {
  const isIntended = intended.has(f.id) || f.status === 'intended';
  const mark = h('button', {}, isIntended ? 'Unmark intended' : 'Mark intended');
  mark.onclick = () => {
    if (intended.has(f.id)) intended.delete(f.id);
    else intended.add(f.id);
    localStorage.setItem(INTENDED_KEY, JSON.stringify([...intended]));
    render();
  };
  const strength = f.strength.z !== undefined ? `n ${f.strength.n}, z ${f.strength.z}` : `${f.strength.n} cases`;
  return h(
    'li',
    { class: `finding ${f.band}${isIntended ? ' intended' : ''}` },
    h('div', {}, h('strong', {}, f.title)),
    f.detail ? h('div', { class: 'muted' }, f.detail) : null,
    h('div', { class: 'muted' }, `${f.kind} · ${strength}${f.rules.length ? ` · rules ${f.rules.join(', ')}` : ''}`),
    h(
      'ul',
      { class: 'evidence' },
      ...f.evidence.map((e) =>
        h('li', {}, e.kind === 'replay' ? `Replay: seed ${e.seed}, ${e.seats} seats, ${e.answers.length} answers (opens the timeline)` : e.kind === 'stat' ? `${e.label}: ${round(e.value)} over ${e.n}${e.baseline !== undefined ? ` (baseline ${round(e.baseline)})` : ''}` : e.kind === 'rule' ? `Rule ${e.rule}${e.ref ? `: ${e.ref}` : ''}` : e.kind === 'rulebook' ? `Rulebook: ${e.ref}` : `${e.file} › ${e.name}: ${e.passed ? 'passed' : 'failed'}`),
      ),
    ),
    f.band === 'observation' ? mark : null,
  );
}
const round = (x: number) => (x < 1 ? `${Math.round(x * 1000) / 10}%` : String(x));

// ---------------------------------------------------------------- views

function buildView() {
  const rows = data.runs.filter((r) => !game || r.game === game);
  const list = h(
    'table',
    { class: 'runs' },
    h('tr', {}, ...['Run', 'Kind', 'Tier', 'Setup', 'Stages', 'Findings'].map((t) => h('th', {}, t))),
    ...rows.map((r) => {
      const tr = h(
        'tr',
        { class: openRun === r.id ? 'open' : '' },
        h('td', {}, r.id),
        h('td', {}, r.kind),
        h('td', {}, r.tier),
        h('td', {}, Object.entries(r.config).filter(([k]) => k !== 'note').map(([k, v]) => `${k} ${v}`).join(', ')),
        h('td', {}, ...r.stages.map((s) => pill(s.status === 'pending' ? null : s.status === 'pass', `${s.name}: ${s.status}`))),
        h('td', {}, `${r.findings.filter((f) => f.band === 'break').length} breaks, ${r.findings.filter((f) => f.band === 'observation').length} observations`),
      );
      tr.onclick = () => {
        openRun = openRun === r.id ? '' : r.id;
        render();
      };
      return tr;
    }),
  );
  const run = data.runs.find((r) => r.id === openRun);
  const detail = run
    ? h(
        'section',
        { class: 'detail' },
        h('h3', {}, run.id),
        run.config.note ? h('p', { class: 'muted' }, String(run.config.note)) : null,
        h('h4', {}, 'Pipeline stages'),
        h('div', { class: 'stages' }, ...['intake', 'components', 'spec', 'scenarios', 'encode', 'referee', 'runthrough'].map((name) => {
          const s = run.stages.find((x) => x.name === name);
          return pill(s ? s.status === 'pass' : null, `${name}${s ? '' : ' (not part of this run)'}`);
        })),
        ...run.stages.flatMap((s) => s.gates.map((g) => h('p', {}, pill(g.pass, g.gate), ' ', Object.entries(g.metrics).map(([k, v]) => `${k} ${v}`).join(', ')))),
        h('h4', {}, 'Jobs'),
        h('p', { class: 'muted' }, run.stages.flatMap((s) => s.jobs).map((j) => `${j.stage} · ${j.role} · model ${j.model} · round ${j.round}${j.costUsd ? ` · $${j.costUsd.toFixed(2)}` : ''}`).join('; ') || 'No jobs recorded (hand-encoded pack).'),
        h('h4', {}, 'Findings'),
        h('ul', { class: 'findings' }, ...run.findings.map(findingEl)),
        h('div', { class: 'controls' }, h('button', { disabled: '' }, 'Ask for a repair round'), h('button', { disabled: '' }, 'Edit by hand'), h('button', { disabled: '' }, 'Rerun and compare')),
      )
    : h('p', { class: 'muted' }, 'Click a run to see its stages, gates, jobs and findings.');
  return [h('div', { class: 'controls' }, h('label', {}, 'Game '), gamePicker()), list, detail];
}

function healthView() {
  const runs = data.runs.filter((r) => r.game === game);
  const all = new Map<string, Finding>();
  for (const r of runs) for (const f of r.findings) if (!all.has(f.id)) all.set(f.id, f);
  const fs = [...all.values()];
  const amb = runs.flatMap((r) => r.ambiguities);
  const breaks = fs.filter((f) => f.band === 'break');
  const obs = fs.filter((f) => f.band === 'observation' && !intended.has(f.id));
  const hidden = fs.filter((f) => f.band === 'observation' && intended.has(f.id));
  return [
    h('div', { class: 'controls' }, h('label', {}, 'Game '), gamePicker()),
    h('section', { class: 'band' }, h('h3', {}, `Breaks (${breaks.length})`), breaks.length ? h('ul', { class: 'findings' }, ...breaks.map(findingEl)) : h('p', { class: 'muted' }, 'No invariant failures or fidelity differences in these runs.')),
    h('section', { class: 'band' }, h('h3', {}, `Ambiguities (${amb.length}, ${amb.filter((a) => a.decision).length} decided)`), h('p', { class: 'muted' }, 'See the ambiguity board.')),
    h(
      'details',
      { class: 'band' },
      h('summary', {}, `Observations (${obs.length}), strongest evidence first. Neutral statements from bot play; imbalance may be intended.`),
      h('ul', { class: 'findings' }, ...obs.map(findingEl)),
      hidden.length ? h('p', { class: 'muted' }, `${hidden.length} marked intended and hidden from future runs.`) : null,
    ),
  ];
}

function ambiguityView() {
  const amb: Ambiguity[] = data.runs.filter((r) => r.game === game).flatMap((r) => r.ambiguities);
  return [
    h('div', { class: 'controls' }, h('label', {}, 'Game '), gamePicker()),
    h('p', { class: 'muted' }, 'From the draft answer key (written by the build agent to match the hand encoding; Alex to confirm). Stakes come from variant playouts, which are not run yet.'),
    h(
      'ul',
      { class: 'ambiguities' },
      ...amb.map((a) =>
        h(
          'li',
          {},
          h('strong', {}, `${a.id}. ${a.question}`),
          h('div', { class: 'muted' }, a.ref),
          h('ul', {}, ...a.readings.map((r) => h('li', { class: a.decision?.choice === r.id ? 'chosen' : '' }, `${r.text}${a.decision?.choice === r.id ? ' (chosen)' : ''}`, h('span', { class: 'muted' }, ' · stakes: not measured yet')))),
          a.decision ? h('div', {}, `Decided by ${a.decision.by}: ${a.decision.reason}`) : h('div', {}, 'Not decided'),
          a.decision?.sources?.length ? h('div', { class: 'muted' }, 'Sources: ', ...a.decision.sources.flatMap((u, i) => [i ? ' · ' : '', h('a', { href: u, target: '_blank', rel: 'noopener' }, new URL(u).hostname)])) : '',
          // Person route: opens an ordinary search results page in the browser; nothing is fetched by Ludidux.
          a.search
            ? h('div', {}, h('a', { href: `https://duckduckgo.com/?q=${encodeURIComponent(a.search)}`, target: '_blank', rel: 'noopener' }, 'Search the web'), ' · ', h('a', { href: `https://duckduckgo.com/?q=${encodeURIComponent(`site:boardgamegeek.com/thread ${a.search}`)}`, target: '_blank', rel: 'noopener' }, 'Search the BGG rules forums'))
            : '',
        ),
      ),
    ),
  ];
}

function componentView() {
  const runs = data.runs.filter((r) => r.game === game && r.kind === 'referee' && r.stats);
  const sel = h('select', { 'aria-label': 'run' }, ...runs.map((r) => h('option', { value: r.id }, r.id)));
  const pick = runs.find((r) => r.id === openRun) ?? runs[0];
  if (pick) sel.value = pick.id;
  sel.onchange = () => {
    openRun = sel.value;
    render();
  };
  const st = (pick?.stats ?? {}) as { slotWins?: Record<string, { n: number; wins: number }>; baseWinShare?: number; choices?: Record<string, number> };
  const base = st.baseWinShare ?? 0;
  const rows = Object.entries(st.slotWins ?? {}).sort((a, b) => b[1].n - a[1].n);
  const tip = (n: number, w: number) => {
    if (n < 30) return 'too few games to say';
    const z = (w / n - base) / Math.sqrt((base * (1 - base)) / n);
    return z >= 2 ? 'often in winning hands' : z <= -2 ? 'rarely in winning hands' : 'no clear pattern';
  };
  return [
    h('div', { class: 'controls' }, h('label', {}, 'Game '), gamePicker(), h('label', {}, ' Run '), sel),
    h('p', { class: 'muted' }, `Bot play only. "Win share" is how often a seat that chose the component won; the baseline is ${round(base)}. The tip column is what a newcomer's guide would show.`),
    h(
      'table',
      { class: 'runs' },
      h('tr', {}, ...['Component', 'Times chosen', 'Seat-games', 'Win share', 'Tip'].map((t) => h('th', {}, t))),
      ...rows.map(([slot, { n, wins }]) => h('tr', {}, h('td', {}, slot), h('td', { class: 'num' }, String(st.choices?.[slot] ?? 0)), h('td', { class: 'num' }, String(n)), h('td', { class: 'num' }, round(wins / n)), h('td', {}, tip(n, wins)))),
    ),
  ];
}

function modelView() {
  return [
    h('p', { class: 'muted' }, 'Each cell will hold three runs of the pipeline for that tier and game: gate pass rate, fidelity against the hand-encoded game, held-back scenarios, ambiguity recall, repair rounds, cost and person time. Only the hand-encoded column exists so far.'),
    h(
      'table',
      { class: 'runs grid' },
      h('tr', {}, h('th', {}, 'Game'), ...TIERS.map((t) => h('th', {}, t))),
      ...games().map((g) =>
        h(
          'tr',
          {},
          h('td', {}, g),
          ...TIERS.map((t) => {
            if (t !== 'hand') return h('td', { class: 'muted' }, 'not run');
            const rs = data.runs.filter((r) => r.game === g && r.tier === 'hand');
            const ok = rs.every((r) => r.stages.every((s) => s.status === 'pass'));
            return h('td', {}, pill(ok, ok ? 'all gates pass' : 'gate failed'), h('div', { class: 'muted' }, `${rs.length} runs · $0`));
          }),
        ),
      ),
      h('tr', {}, h('td', {}, 'Terraforming Mars'), ...TIERS.map(() => h('td', { class: 'muted' }, 'waiting on answer key'))),
    ),
  ];
}

function gapsView() {
  const r = data.gaps;
  if (!r) return [h('p', { class: 'muted' }, 'No gap report yet: run packages/workbench/src/pipeline/publish.ts.')];
  const t = r.totals;
  return [
    h('p', { class: 'muted' }, `Script blocks that handle components (moving, shuffling, dealing, placing, finding or counting them) and that no helper could replace, grouped by the helper the builder named as closest. A gap that shows up in many games is the next helper to build. ${t.scripts} script blocks: ${t.gameLogic} game logic (counted only), ${t.componentHandling} component handling, ${t.sentBack} sent back to use a helper, ${t.gaps} gaps.`),
    ...r.groups.map((g) =>
      h(
        'section',
        { class: 'band' },
        h('h3', {}, `${({ none: 'No helper fits', unknown: "Don't know which helper", 'no note': 'No note' } as Record<string, string>)[g.helper] ?? g.helper}${g.menu ? ` (${g.menu.group}: ${g.menu.name}${g.menu.built ? '' : ', not built yet'})` : ''}: ${g.count} in ${g.games.length} game${g.games.length === 1 ? '' : 's'}`),
        h(
          'ul',
          { class: 'findings' },
          ...g.entries.map((e) =>
            h('li', {}, h('strong', {}, `${e.game} · ${e.block}`), ` (${e.tier}) `, e.note ? `${e.note.does}. Why no helper: ${e.note.whyNot}.` : 'No note.', e.check ? h('span', { class: 'muted' }, ` Double check: ${e.check.answer === 'unknown' ? "don't know" : e.check.answer}.`) : ''),
          ),
        ),
      ),
    ),
  ];
}

function render() {
  if (!game) game = games()[0];
  const body = view === 'health' ? healthView() : view === 'ambiguities' ? ambiguityView() : view === 'components' ? componentView() : view === 'models' ? modelView() : view === 'gaps' ? gapsView() : buildView();
  app.replaceChildren(nav(), ...body);
}

fetch('/workbench/data.json')
  .then((r) => r.json())
  .then((d: Data) => {
    data = d;
    render();
  })
  .catch((e) => app.replaceChildren(h('p', {}, `Could not load workbench data: ${String(e)}`)));
