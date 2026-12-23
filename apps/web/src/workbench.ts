// The designer's workbench. Playouts, the game viewer, game health and the
// component explorer run live on any pack in this browser (plain code: no
// model, no tokens, nothing sent anywhere). Model runs, model comparison,
// helper gaps and the answer keys' ambiguities read /workbench/data.json,
// written by packages/workbench (cli.ts and pipeline/publish.ts).
//
// Players are pluggable (packages/referee/src/players.ts): every kind
// registered there is offered here, and each move a player makes can carry its
// reasons, shown one click away in the game viewer.

import { applyAnswer, newGame, Runtime, TABLE, view as seatView, type GamePack, type GameState, type Viewer } from '@ludidux/core';
import { playerKinds, recordFromAnswers, type GameRecord, type MoveRecord, type SimReport } from '@ludidux/referee';
import type { Ambiguity, Finding, GapReport, Run } from '@ludidux/workbench';
import { packs } from './packs.js';
import { registerStandardDecks } from './ui/cards.js';
import { h, renderView } from './ui/render.js';
import type { Job } from './workbench.worker.js';
import { liveView } from './workbench-live.js';

registerStandardDecks(Object.values(packs));

interface Data {
  generated: string;
  games: number;
  runs: Run[];
  /** From the spending ledger (all model calls, including failed runs). */
  spend?: { usd: number; cap: number };
  /** Helper gaps: script blocks no helper could replace, counted per helper (packages/workbench/src/gaps.ts). */
  gaps?: GapReport;
}

/** The latest live playouts for a game (kept for this page visit). */
interface Live {
  report: SimReport;
  findings: Finding[];
  players: string[];
  rotate: boolean;
  at: string;
}

const app = document.getElementById('app')!;
const INTENDED_KEY = 'ludidux.workbench.intended';
const SETUP_KEY = 'ludidux.workbench.setup';
const intended = new Set<string>(JSON.parse(localStorage.getItem(INTENDED_KEY) ?? '[]') as string[]);
let data: Data = { generated: '', games: 0, runs: [] };
let view = location.hash.slice(1) || 'playouts';
let game = '';
let openRun = '';
const live = new Map<string, Live>();

// Answer keys in the repo (raw rules: questions, readings and rulings in our own words).
const keys = import.meta.glob<{ default: { ambiguities?: { id: string; question: string; ref?: string; readings: { id: string; text: string }[] }[]; rulings?: { ambiguity: string; reading: string; reason: string; status?: string }[]; status?: string } }>('../../../packs/*/key/answer-key.json', { eager: true });

const VIEWS: [string, string][] = [
  ['playouts', 'Playouts'],
  ['watch', 'Watch a game'],
  ['health', 'Game health'],
  ['components', 'Component explorer'],
  ['ambiguities', 'Ambiguity board'],
  ['build', 'Model runs'],
  ['live', 'Model runs live'],
  ['models', 'Model comparison'],
  ['gaps', 'Helper gaps'],
];

const games = () => [...new Set([...Object.keys(packs), ...data.runs.map((r) => r.game!).filter(Boolean)])].sort();
const pill = (ok: boolean | null, text: string) => h('span', { class: `pill ${ok === null ? 'wait' : ok ? 'ok' : 'bad'}` }, text);
const spend = () => data.spend?.usd ?? data.runs.flatMap((r) => r.stages.flatMap((s) => s.jobs)).reduce((a, j) => a + (j.costUsd ?? 0), 0);
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const round = (x: number) => (x < 1 ? pct(x) : String(x));
// Model players live on the local workbench server (keys stay on that PC); the public page has none.
let serverKinds: { id: string; label: string; about: string }[] = [];
fetch('/api/players')
  .then((r) => (r.ok ? r.json() : []))
  .then((k: typeof serverKinds) => {
    serverKinds = Array.isArray(k) ? k : [];
    if (serverKinds.length) render();
  })
  .catch(() => {});
const anyKind = (id: string) => playerKinds().find((k) => k.id === id) ?? serverKinds.find((k) => k.id === id);
const kindLabel = (id: string) => anyKind(id)?.label ?? id;

function go(v: string) {
  view = v;
  location.hash = v;
  render();
}

function nav() {
  return h(
    'nav',
    { class: 'wb-nav' },
    ...VIEWS.map(([id, label]) => {
      const b = h('button', { 'aria-pressed': String(view === id) }, label);
      b.onclick = () => go(id);
      return b;
    }),
    data.spend || data.runs.length ? h('span', { class: 'spend' }, `Model spend: $${spend().toFixed(2)} of $${data.spend?.cap ?? 25}`) : null,
  );
}

function gamePicker(onlyPacks = false) {
  const list = onlyPacks ? Object.keys(packs).sort() : games();
  const sel = h('select', { 'aria-label': 'game' }, ...list.map((g) => h('option', { value: g }, g)));
  if (!list.includes(game)) game = list[0];
  sel.value = game;
  sel.onchange = () => {
    game = sel.value;
    render();
  };
  return h('label', {}, 'Game ', sel);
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
      ...f.evidence.map((e) => {
        if (e.kind === 'replay') {
          const li = h('li', {}, `Replay: seed ${e.seed}, ${e.seats} seats, ${e.answers.length} answers `);
          if (packs[game] && e.pack === packs[game].id) {
            const b = h('button', {}, 'Watch');
            b.onclick = () => watch(recordFromAnswers(packs[game], e.seed, e.seats, e.answers as never, { error: f.title }));
            li.append(b);
          }
          return li;
        }
        return h('li', {}, e.kind === 'stat' ? `${e.label}: ${round(e.value)} over ${e.n}${e.baseline !== undefined ? ` (baseline ${round(e.baseline)})` : ''}` : e.kind === 'rule' ? `Rule ${e.rule}${e.ref ? `: ${e.ref}` : ''}` : e.kind === 'rulebook' ? `Rulebook: ${e.ref}` : `${e.file} › ${e.name}: ${e.passed ? 'passed' : 'failed'}`);
      }),
    ),
    f.band === 'observation' ? mark : null,
  );
}

// ---------------------------------------------------------------- worker

let worker: Worker | null = null;
let busy: { label: string; done: number; total?: number } | null = null;
let lastError = '';

function runJob(job: Job, label: string, total?: number) {
  worker?.terminate();
  worker = new Worker(new URL('./workbench.worker.ts', import.meta.url), { type: 'module' });
  busy = { label, done: 0, total };
  lastError = '';
  const forGame = game;
  let shown = 0;
  worker.onmessage = (e: MessageEvent<{ type: string; done?: number; report?: SimReport; findings?: Finding[]; rec?: GameRecord; message?: string }>) => {
    const m = e.data;
    if (m.type === 'progress') {
      busy = { label, done: m.done ?? 0, total };
      const now = Date.now();
      if (now - shown > 150) {
        shown = now;
        render();
      }
      return;
    }
    worker?.terminate();
    worker = null;
    busy = null;
    if (m.type === 'playouts' && job.type === 'playouts') live.set(forGame, { report: m.report!, findings: m.findings!, players: job.players, rotate: job.rotate, at: new Date().toLocaleTimeString() });
    else if (m.type === 'match') return watch(m.rec!);
    else if (m.type === 'error') lastError = m.message ?? 'failed';
    render();
  };
  worker.onerror = (e) => {
    lastError = e.message;
    busy = null;
    worker = null;
    render();
  };
  worker.postMessage({ ...job, url: packUrls[job.pack] });
  render();
}

function stopJob() {
  worker?.terminate();
  worker = null;
  busy = null;
  render();
}

function progressEl() {
  if (lastError) return h('p', { class: 'rejected' }, `Stopped: ${lastError}`);
  if (!busy) return null;
  const stop = h('button', {}, 'Stop');
  stop.onclick = stopJob;
  return h(
    'div',
    { class: 'wb-progress' },
    busy.total ? h('progress', { max: String(busy.total), value: String(busy.done) }) : null,
    ` ${busy.label}: ${busy.done}${busy.total ? ` of ${busy.total}` : ' moves'} `,
    stop,
  );
}

// ---------------------------------------------------------------- setup (seats and players)

interface Setup {
  seats: number;
  players: string[];
  games: number;
  rotate: boolean;
  keep: number;
}
const setups: Record<string, Setup> = JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}');
function setupFor(g: string): Setup {
  const p = packs[g];
  const s = (setups[g] ??= { seats: p.players.min, players: [], games: 200, rotate: true, keep: 5 });
  s.seats = Math.min(p.players.max, Math.max(p.players.min, s.seats));
  const sync = new Set([...playerKinds().map((k) => k.id), ...serverKinds.map((k) => k.id)]);
  s.players = Array.from({ length: s.seats }, (_, i) => (sync.has(s.players[i]) ? s.players[i] : 'random'));
  return s;
}
const saveSetups = () => localStorage.setItem(SETUP_KEY, JSON.stringify(setups));

function setupEl(st: Setup, opts: { bulk: boolean }) {
  const p = packs[game];
  const seats = h('select', { 'aria-label': 'seats' }, ...Array.from({ length: p.players.max - p.players.min + 1 }, (_, i) => p.players.min + i).map((n) => h('option', { value: String(n) }, `${n} seats`)));
  seats.value = String(st.seats);
  seats.onchange = () => {
    st.seats = Number(seats.value);
    saveSetups();
    render();
  };
  // Paid (model-backed) players are not offered until the page can ask before spending.
  const kinds: { id: string; label: string; about: string; paid?: boolean }[] = playerKinds().filter((k) => !k.paid && (opts.bulk ? k.sync : true));
  // A single watched game may also seat model players, run by the local workbench server after the person approves.
  if (!opts.bulk) kinds.push(...serverKinds.map((k) => ({ ...k, paid: true })));
  const seatSel = st.players.map((id, i) => {
    const sel = h('select', { 'aria-label': `player in seat ${i + 1}` }, ...kinds.map((k) => h('option', { value: k.id, title: k.about }, k.label + (k.paid ? ' (model, uses your key)' : ''))));
    sel.value = id;
    sel.onchange = () => {
      st.players[i] = sel.value;
      saveSetups();
      render();
    };
    return h('label', { class: 'seat-pick' }, `s${i + 1} `, sel);
  });
  const allSame = h('button', { title: 'Give every seat the player in seat 1' }, 'All like s1');
  allSame.onclick = () => {
    st.players = st.players.map(() => st.players[0]);
    saveSetups();
    render();
  };
  const row: HTMLElement[] = [h('div', { class: 'controls' }, gamePicker(true), ' ', seats), h('div', { class: 'controls seat-row' }, ...seatSel, allSame)];
  if (opts.bulk) {
    const n = h('input', { type: 'number', min: '1', max: '100000', value: String(st.games), 'aria-label': 'games', style: 'width:6rem' }) as HTMLInputElement;
    n.onchange = () => {
      st.games = Math.max(1, Number(n.value) || 1);
      saveSetups();
    };
    const keep = h('input', { type: 'number', min: '0', max: '50', value: String(st.keep), 'aria-label': 'games to keep', style: 'width:4rem' }) as HTMLInputElement;
    keep.onchange = () => {
      st.keep = Math.min(50, Math.max(0, Number(keep.value) || 0));
      saveSetups();
    };
    const rot = h('input', { type: 'checkbox' }) as HTMLInputElement;
    rot.checked = st.rotate;
    rot.onchange = () => {
      st.rotate = rot.checked;
      saveSetups();
    };
    row.push(h('div', { class: 'controls' }, h('label', {}, 'Games ', n), h('label', {}, ' ', rot, ' turn players one seat each game'), h('label', {}, ' Keep ', keep, ' games to watch')));
  }
  const descr = [...new Set(st.players)].map((id) => anyKind(id)).filter(Boolean).map((k) => h('li', {}, h('strong', {}, k!.label), `: ${k!.about}`));
  row.push(h('ul', { class: 'muted player-notes' }, ...descr));
  return row;
}

// ---------------------------------------------------------------- playouts

function playoutsView() {
  const st = setupFor(game);
  const run = h('button', { class: 'primary' }, `Run ${st.games} playouts`);
  run.onclick = () =>
    runJob({ type: 'playouts', pack: game, seats: st.seats, games: st.games, players: [...st.players], rotate: st.rotate, keep: st.keep, seed: `wb-${Date.now()}` }, `Playing ${game}`, st.games);
  if (busy) run.setAttribute('disabled', '');
  const lv = live.get(game);
  return [
    h('p', { class: 'muted' }, 'Bots play the game many times as plain code, every step checked against the referee invariants (conservation, bounds, progress, secrecy, phone copies, determinism, legality, ending). Free: nothing leaves this browser.'),
    ...setupEl(st, { bulk: true }),
    h('div', { class: 'controls' }, run),
    progressEl(),
    lv ? playoutResults(lv) : h('p', { class: 'muted' }, 'No playouts for this game yet in this visit.'),
  ];
}

function bar(share: number, fair: number) {
  return h('span', { class: 'bar' }, h('span', { class: 'fill', style: `width:${Math.min(100, share * 100)}%` }), h('span', { class: 'fair', style: `left:${Math.min(100, fair * 100)}%` }));
}

function playoutResults(lv: Live) {
  const r = lv.report;
  const played = r.games - r.failures;
  const fair = r.stats.baseWinShare;
  const out = h('section', { class: 'band' });
  out.append(
    h('h3', {}, `${r.games} games at ${r.seats} seats · ${lv.at}`),
    h(
      'p',
      {},
      r.failures ? pill(false, `${r.failures} failed`) : pill(true, 'no failures'),
      ` ${played} finished in ${(r.ms / 1000).toFixed(1)} s. Moves per game ${r.stats.answers.mean} (${r.stats.answers.min} to ${r.stats.answers.max}), turns ${r.stats.turns.mean}. Ties ${pct(r.stats.tieRate)}.`,
    ),
  );
  const seats = Object.entries(r.stats.winRateBySeat);
  out.append(
    h('h4', {}, 'Wins by seat'),
    h('table', { class: 'stat' }, ...seats.map(([seat, w]) => h('tr', {}, h('td', {}, seat), h('td', {}, bar(w, fair)), h('td', { class: 'num' }, pct(w))))),
    h('p', { class: 'muted' }, `The mark on each bar is an even share (${pct(fair)}). Seat order effects may be intended.`),
  );
  if (r.stats.byPlayer && Object.keys(r.stats.byPlayer).length > 1) {
    out.append(
      h('h4', {}, 'Wins by player'),
      h(
        'table',
        { class: 'stat' },
        h('tr', {}, h('th', {}, 'Player'), h('th', {}, ''), h('th', {}, 'Win share'), h('th', {}, 'Seat-games'), h('th', {}, 'z')),
        ...Object.entries(r.stats.byPlayer).map(([k, v]) => {
          const share = v.wins / (v.seatGames || 1);
          const z = fair > 0 && fair < 1 && v.seatGames ? (share - fair) / Math.sqrt((fair * (1 - fair)) / v.seatGames) : 0;
          return h('tr', {}, h('td', {}, kindLabel(k)), h('td', {}, bar(share, fair)), h('td', { class: 'num' }, pct(share)), h('td', { class: 'num' }, String(v.seatGames)), h('td', { class: 'num' }, (Math.round(z * 10) / 10).toString()));
        }),
      ),
      h('p', { class: 'muted' }, lv.rotate ? 'Players were turned one seat each game, so seat order evens out.' : 'Players kept their seats every game; seat order may colour these numbers.'),
    );
  }
  if (r.stats.rulesNeverFired.length) out.append(h('p', {}, h('strong', {}, `Rules that never ran (${r.stats.rulesNeverFired.length}): `), r.stats.rulesNeverFired.join(', ')));
  const breaks = lv.findings.filter((f) => f.band === 'break');
  const obs = lv.findings.filter((f) => f.band === 'observation' && !intended.has(f.id));
  const health = h('button', {}, 'Open game health');
  health.onclick = () => go('health');
  out.append(h('p', {}, `${breaks.length} breaks, ${obs.length} observations. `, health));
  if (r.failed.length) {
    out.append(
      h('h4', {}, 'Failed games'),
      h(
        'ul',
        {},
        ...r.failed.map((f) => {
          const b = h('button', {}, 'Watch');
          b.onclick = () => watch(recordFromAnswers(packs[game], f.seed, f.seats, f.replay, { start: f.start, error: f.violations.map((v) => `${v.invariant}: ${v.message}`).join('; ') }));
          return h('li', {}, `${f.seed}: ${f.violations.map((v) => `${v.invariant}: ${v.message}`).join('; ')} after ${f.answers} moves `, b);
        }),
      ),
    );
  }
  if (r.kept?.length) {
    out.append(
      h('h4', {}, 'Games kept to watch (with every move and its reasons)'),
      h(
        'ul',
        {},
        ...r.kept.map((k) => {
          const b = h('button', {}, 'Watch');
          b.onclick = () => watch(k);
          const who = Object.entries(k.players).map(([s, p]) => `${s} ${kindLabel(p)}`).join(', ');
          return h('li', {}, `${k.seed} · ${who} · ${k.moves.length} moves · ${k.result ? `won by ${k.result.winners.join(', ')}` : k.error ?? 'unfinished'} `, b);
        }),
      ),
    );
  }
  const dl = h('button', {}, 'Download report (JSON)');
  dl.onclick = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ game, ...lv }, null, 1)], { type: 'application/json' })), download: `playouts-${game}-${r.seats}p.json` });
    a.click();
  };
  out.append(h('div', { class: 'controls' }, dl));
  return out;
}

// ---------------------------------------------------------------- watch a game

let watching: GameRecord | null = null;
let watchGame = '';
let step = 0;
let viewer: Viewer = TABLE;
let openWhy = new Set<number>();
let rt: Runtime | null = null;
const snaps = new Map<number, GameState>(); // states every 25 answers, for quick scrubbing
const SNAP = 25;

function watch(rec: GameRecord) {
  watching = rec;
  watchGame = packs[game]?.id === rec.pack ? game : (Object.keys(packs).find((k) => packs[k].id === rec.pack) ?? game);
  game = watchGame;
  rt = new Runtime(packs[watchGame]);
  snaps.clear();
  step = 0;
  openWhy = new Set();
  viewer = TABLE;
  go('watch');
}

function stateAt(n: number): GameState {
  const base = Math.floor(n / SNAP) * SNAP;
  let from = base;
  while (from > 0 && !snaps.has(from)) from -= SNAP;
  let s: GameState = from > 0 ? structuredClone(snaps.get(from)!) : newGame(rt!, watching!.seed, watching!.seats, { start: watching!.start ?? [] });
  for (let i = from; i < n; i++) {
    applyAnswer(rt!, s, watching!.answers[i]);
    if ((i + 1) % SNAP === 0 && !snaps.has(i + 1)) snaps.set(i + 1, structuredClone(s));
  }
  return s;
}

function whyEl(m: MoveRecord) {
  if (!m.why) return h('div', { class: 'muted' }, 'This player gives no reasons.');
  const parts: (Node | string)[] = [h('div', {}, m.why.summary)];
  if (m.why.notes) parts.push(h('pre', { class: 'why-notes' }, m.why.notes));
  if (m.why.pad) parts.push(h('div', { class: 'muted' }, `${m.seat}'s notepad after this move:`), h('pre', { class: 'why-notes' }, m.why.pad));
  if (m.why.considered?.length) {
    const rows = m.why.considered.slice(0, 12);
    parts.push(
      h(
        'table',
        { class: 'stat considered' },
        h('tr', {}, h('th', {}, 'Option'), h('th', {}, 'Score')),
        ...rows.map((c) => h('tr', { class: JSON.stringify(c.choice) === JSON.stringify(m.choice) ? 'chosen' : '' }, h('td', {}, c.said ?? JSON.stringify(c.choice)), h('td', { class: 'num' }, String(Math.round(c.score * 100) / 100)))),
      ),
    );
    if (m.why.considered.length > rows.length) parts.push(h('div', { class: 'muted' }, `and ${m.why.considered.length - rows.length} more`));
  }
  return h('div', { class: 'why' }, ...parts);
}

function moveEl(m: MoveRecord) {
  const open = openWhy.has(m.n);
  const btn = h('button', { class: 'why-btn', 'aria-expanded': String(open), title: 'Why did you do that?' }, open ? 'Hide why' : 'Why?');
  btn.onclick = (e) => {
    e.stopPropagation();
    if (open) openWhy.delete(m.n);
    else openWhy.add(m.n);
    render();
  };
  const li = h(
    'li',
    { class: `move${m.n + 1 === step ? ' current' : ''}`, 'data-n': String(m.n) },
    h('div', { class: 'move-line' }, h('span', { class: 'n' }, String(m.n + 1)), h('span', {}, h('strong', {}, m.seat), ` ${m.prompt}: `, h('strong', {}, m.said), m.options > 1 ? h('span', { class: 'muted' }, ` (of ${m.options})`) : ''), btn),
    open ? whyEl(m) : null,
  );
  li.onclick = () => {
    step = m.n + 1;
    render();
  };
  return li;
}

function watchView() {
  const st = setupFor(game);
  const play = h('button', { class: 'primary' }, 'Play a new game to watch');
  play.onclick = () => {
    const models = st.players.filter((id) => serverKinds.some((k) => k.id === id));
    if (!models.length) return runJob({ type: 'match', pack: game, seats: st.seats, players: [...st.players], seed: `watch-${Date.now()}` }, `Playing ${game}`);
    if (!confirm(`This game seats model players (${[...new Set(models)].map(kindLabel).join(', ')}). Each of their moves is a call on your own key: Jev costs a fraction of a cent a move, Claude more. Play it?`)) return;
    busy = { label: `Playing ${game} with model players (this can take a few minutes)`, done: 0 };
    lastError = '';
    render();
    fetch('/api/match', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pack: game, seats: st.seats, players: [...st.players], seed: `watch-${Date.now()}`, approved: true }) })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? 'failed');
        busy = null;
        watch(d as GameRecord);
      })
      .catch((e) => {
        busy = null;
        lastError = (e as Error).message;
        render();
      });
  };
  if (busy) play.setAttribute('disabled', '');
  const top = [...setupEl(st, { bulk: false }), h('div', { class: 'controls' }, play), progressEl()];
  if (!watching || watchGame !== game) return [...top, h('p', { class: 'muted' }, 'Play a new game here, or open one kept from playouts or a failed game ("Watch"). Every move can show why the player made it.')];

  const w = watching;
  step = Math.max(0, Math.min(step, w.moves.length));
  let s: GameState;
  let stateErr = '';
  try {
    s = stateAt(step);
  } catch (e) {
    stateErr = (e as Error).message;
    s = stateAt(0);
  }
  const slider = h('input', { type: 'range', min: '0', max: String(w.moves.length), value: String(step), 'aria-label': 'move' }) as HTMLInputElement;
  slider.oninput = () => {
    step = Number(slider.value);
    render();
  };
  const btn = (label: string, to: () => number) => {
    const b = h('button', {}, label);
    b.onclick = () => {
      step = Math.max(0, Math.min(w.moves.length, to()));
      render();
    };
    return b;
  };
  const vsel = h('select', { 'aria-label': 'view as' }, h('option', { value: TABLE }, 'the table'), ...s.seats.map((x) => h('option', { value: x }, `${x} (${kindLabel(w.players[x] ?? '?')})`)));
  vsel.value = viewer;
  vsel.onchange = () => {
    viewer = vsel.value as Viewer;
    render();
  };
  const names = Object.fromEntries(s.seats.map((x) => [x, `${x} · ${kindLabel(w.players[x] ?? '?')}`]));
  const board = renderView(seatView(rt!, s, viewer), { names });
  const current = w.moves[step - 1];
  const head = h(
    'div',
    { class: 'band' },
    h('strong', {}, `${game}, ${w.seats} seats, seed ${w.seed}. `),
    Object.entries(w.players).map(([x, p]) => `${x} ${kindLabel(p)}`).join(', '),
    '. ',
    w.result ? `Won by ${w.result.winners.join(', ')} (scores ${Object.entries(w.result.scores).map(([x, v]) => `${x} ${v}`).join(', ')}).` : '',
    w.error ? h('div', { class: 'rejected' }, w.error) : null,
    stateErr ? h('div', { class: 'rejected' }, `Could not rebuild move ${step}: ${stateErr}`) : null,
  );
  const list = h('ol', { class: 'moves' }, ...w.moves.map(moveEl));
  queueMicrotask(() => list.querySelector('.current')?.scrollIntoView({ block: 'nearest' }));
  const close = h('button', {}, 'Close this game');
  close.onclick = () => {
    watching = null;
    render();
  };
  return [
    ...top,
    head,
    h('div', { class: 'controls' }, btn('⏮', () => 0), btn('◀', () => step - 1), slider, btn('▶', () => step + 1), btn('⏭', () => w.moves.length), h('span', { class: 'time' }, `move ${step} of ${w.moves.length}`), h('label', {}, ' view as ', vsel), close),
    current ? h('div', { class: 'band last-move' }, h('div', {}, h('strong', {}, `Move ${step}: ${current.seat} `), `${current.prompt}: `, h('strong', {}, current.said)), openWhy.has(current.n) ? whyEl(current) : (() => {
      const b = h('button', { class: 'why-btn' }, 'Why did you do that?');
      b.onclick = () => {
        openWhy.add(current.n);
        render();
      };
      return b;
    })()) : h('div', { class: 'band last-move muted' }, 'Start of the game.'),
    h('div', { class: 'watch' }, h('div', { class: 'watch-board' }, board), h('div', { class: 'watch-moves' }, list)),
  ];
}

// ---------------------------------------------------------------- game health

function healthView() {
  const lv = live.get(game);
  const runs = data.runs.filter((r) => r.game === game);
  const all = new Map<string, Finding>();
  for (const f of lv?.findings ?? []) all.set(f.id, f);
  if (!lv) for (const r of runs) for (const f of r.findings) if (!all.has(f.id)) all.set(f.id, f);
  const fs = [...all.values()];
  const amb = ambiguitiesFor(game);
  const breaks = fs.filter((f) => f.band === 'break');
  const obs = fs.filter((f) => f.band === 'observation' && !intended.has(f.id));
  const hidden = fs.filter((f) => f.band === 'observation' && intended.has(f.id));
  const runBtn = h('button', {}, lv ? 'Run playouts again' : 'Run playouts for this game');
  runBtn.onclick = () => go('playouts');
  const source = lv
    ? `From this visit's playouts: ${lv.report.games} games at ${lv.report.seats} seats, ${lv.at}.`
    : runs.length
      ? `From the saved runs in the workbench data (${data.generated}). Run playouts here for fresh numbers.`
      : 'No playouts for this game yet.';
  return [
    h('div', { class: 'controls' }, gamePicker(), ' ', packs[game] ? runBtn : null),
    h('p', { class: 'muted' }, source),
    h('section', { class: 'band' }, h('h3', {}, `Breaks (${breaks.length})`), breaks.length ? h('ul', { class: 'findings' }, ...breaks.map(findingEl)) : h('p', { class: 'muted' }, 'No invariant failures in these runs.')),
    h('section', { class: 'band' }, h('h3', {}, `Ambiguities (${amb.length}, ${amb.filter((a) => a.decision).length} decided)`), h('p', { class: 'muted' }, 'See the ambiguity board.')),
    h(
      'details',
      { class: 'band', open: '' },
      h('summary', {}, `Observations (${obs.length}), strongest evidence first. Neutral statements from bot play; imbalance may be intended.`),
      h('ul', { class: 'findings' }, ...obs.sort((a, b) => Math.abs(b.strength.z ?? 0) - Math.abs(a.strength.z ?? 0)).map(findingEl)),
      hidden.length ? h('p', { class: 'muted' }, `${hidden.length} marked intended and hidden.`) : null,
    ),
  ];
}

// ---------------------------------------------------------------- ambiguity board

function ambiguitiesFor(g: string): Ambiguity[] {
  const fromRuns = data.runs.filter((r) => r.game === g).flatMap((r) => r.ambiguities);
  if (fromRuns.length) return fromRuns;
  const k = keys[`../../../packs/${g}/key/answer-key.json`]?.default;
  return (k?.ambiguities ?? []).map((a) => {
    const r = k?.rulings?.find((x) => x.ambiguity === a.id);
    return { id: a.id, question: a.question, ref: a.ref ?? '', readings: a.readings, ...(r ? { decision: { choice: r.reading, by: r.status ?? 'answer key', reason: r.reason } } : {}) } as Ambiguity;
  });
}

function ambiguityView() {
  const amb = ambiguitiesFor(game);
  return [
    h('div', { class: 'controls' }, gamePicker()),
    h('p', { class: 'muted' }, amb.length ? "From the game's answer key (rulings drafted to match the hand encoding unless marked confirmed). Stakes come from variant playouts, which are not run yet." : 'No answer key for this game yet.'),
    h(
      'ul',
      { class: 'ambiguities' },
      ...amb.map((a) =>
        h(
          'li',
          {},
          h('strong', {}, `${a.id}. ${a.question}`),
          h('div', { class: 'muted' }, a.ref),
          h('ul', {}, ...a.readings.map((r) => h('li', { class: a.decision?.choice === r.id ? 'chosen' : '' }, `${r.text}${a.decision?.choice === r.id ? ' (chosen)' : ''}`))),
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

// ---------------------------------------------------------------- component explorer

function componentView() {
  const lv = live.get(game);
  type St = { slotWins?: Record<string, { n: number; wins: number }>; baseWinShare?: number; choices?: Record<string, number> };
  let st: St = {};
  let source = '';
  let sel: HTMLElement | null = null;
  if (lv) {
    st = lv.report.stats as St;
    source = `From this visit's playouts (${lv.report.games} games at ${lv.report.seats} seats, players ${[...new Set(lv.players)].map(kindLabel).join(', ')}).`;
  } else {
    const runs = data.runs.filter((r) => r.game === game && r.kind === 'referee' && r.stats);
    const s = h('select', { 'aria-label': 'run' }, ...runs.map((r) => h('option', { value: r.id }, r.id)));
    const pick = runs.find((r) => r.id === openRun) ?? runs[0];
    if (pick) s.value = pick.id;
    s.onchange = () => {
      openRun = s.value;
      render();
    };
    st = (pick?.stats ?? {}) as St;
    source = pick ? 'From a saved run in the workbench data. Run playouts here for this game to use fresh numbers.' : 'No playouts for this game yet: run some first.';
    if (runs.length) sel = h('label', {}, ' Run ', s);
  }
  const base = st.baseWinShare ?? 0;
  const rows = Object.entries(st.slotWins ?? {}).sort((a, b) => b[1].n - a[1].n);
  const tip = (n: number, w: number) => {
    if (n < 30) return 'too few games to say';
    const z = (w / n - base) / Math.sqrt((base * (1 - base)) / n);
    return z >= 2 ? 'often in winning hands' : z <= -2 ? 'rarely in winning hands' : 'no clear pattern';
  };
  return [
    h('div', { class: 'controls' }, gamePicker(), sel ?? ''),
    h('p', { class: 'muted' }, `${source} "Win share" is how often a seat that chose the component won; the baseline is ${round(base)}. The tip column is what a newcomer's guide would show.`),
    h(
      'table',
      { class: 'runs' },
      h('tr', {}, ...['Component', 'Times chosen', 'Seat-games', 'Win share', 'Tip'].map((t) => h('th', {}, t))),
      ...rows.map(([slot, { n, wins }]) => h('tr', {}, h('td', {}, slot), h('td', { class: 'num' }, String(st.choices?.[slot] ?? 0)), h('td', { class: 'num' }, String(n)), h('td', { class: 'num' }, round(wins / n)), h('td', {}, tip(n, wins)))),
    ),
  ];
}

// ---------------------------------------------------------------- model runs (saved data)

function buildView() {
  const rows = data.runs.filter((r) => r.game === game);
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
      )
    : h('p', { class: 'muted' }, rows.length ? 'Click a run to see its stages, gates, jobs and findings.' : 'No saved runs for this game.');
  return [h('div', { class: 'controls' }, gamePicker()), h('p', { class: 'muted' }, 'Pipeline runs (a model reads the rulebook and builds the pack) and saved referee runs. Model runs are started from the command line on the PC and published here.'), list, detail];
}

const FAMILIES = ['hand', 'Opus', 'Sonnet', 'Haiku'];
const familyOf = (r: Run) => (r.tier === 'hand' ? 'hand' : FAMILIES.find((f) => `${r.tier} ${JSON.stringify(r.config)}`.toLowerCase().includes(f.toLowerCase())) ?? 'other');

function modelView() {
  const gs = [...new Set(data.runs.filter((r) => r.kind === 'pipeline' || r.tier === 'hand').map((r) => r.game!))].filter(Boolean).sort();
  const fams = [...FAMILIES, ...(data.runs.some((r) => familyOf(r) === 'other') ? ['other'] : [])];
  return [
    h('p', { class: 'muted' }, 'Pipeline runs per game and model: how many passed every gate, and what they cost. Open "Model runs" for each run.'),
    h(
      'table',
      { class: 'runs grid' },
      h('tr', {}, h('th', {}, 'Game'), ...fams.map((t) => h('th', {}, t))),
      ...gs.map((g) =>
        h(
          'tr',
          {},
          h('td', {}, g),
          ...fams.map((f) => {
            const rs = data.runs.filter((r) => r.game === g && familyOf(r) === f && (f === 'hand' || r.kind === 'pipeline'));
            if (!rs.length) return h('td', { class: 'muted' }, 'not run');
            const ok = rs.filter((r) => r.stages.length && r.stages.every((s) => s.status === 'pass')).length;
            const cost = rs.flatMap((r) => r.stages.flatMap((s) => s.jobs)).reduce((a, j) => a + (j.costUsd ?? 0), 0);
            return h('td', {}, pill(ok === rs.length ? true : ok ? null : false, `${ok} of ${rs.length} pass`), h('div', { class: 'muted' }, `$${cost.toFixed(2)}`));
          }),
        ),
      ),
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

/** A pack from elsewhere (a model run's own pack) put into the playouts and game viewer for this visit. */
const packUrls: Record<string, string> = {};
function openPack(name: string, pack: GamePack, url: string) {
  packs[name] = pack;
  packUrls[name] = url;
  game = name;
  go('playouts');
}

function render() {
  if (!game) game = packs['eight-ranks'] ? 'eight-ranks' : Object.keys(packs)[0];
  if ((view === 'playouts' || view === 'watch') && !packs[game]) game = Object.keys(packs).sort()[0];
  const body =
    view === 'watch' ? watchView()
    : view === 'health' ? healthView()
    : view === 'ambiguities' ? ambiguityView()
    : view === 'components' ? componentView()
    : view === 'models' ? modelView()
    : view === 'gaps' ? gapsView()
    : view === 'build' ? buildView()
    : view === 'live' ? liveView(render, openPack)
    : playoutsView();
  app.replaceChildren(nav(), ...body.filter((x): x is HTMLElement => !!x));
}

window.addEventListener('hashchange', () => {
  const v = location.hash.slice(1);
  if (v && v !== view && VIEWS.some(([id]) => id === v)) {
    view = v;
    render();
  }
});

render();
fetch('/workbench/data.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((d: Data | null) => {
    if (d) data = d;
    render();
  })
  .catch(() => render());
