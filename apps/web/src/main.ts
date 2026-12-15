// Engine demo: runs the headless Core in the browser with no server.
// "Play" is a bare hot-seat view of one game, seen as any seat or the table;
// "Playouts" runs the referee's bots and invariant checks. This is a developer
// page, not the table app (that is build phase 2).

import { Session, TABLE, type SeatView, type Viewer } from '@ludidux/core';
import { packs } from '../../../packs/registry.js';

const app = document.getElementById('app')!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
}

let session: Session | null = null;
let viewer: Viewer = 's1';

const packSel = el('select', {}, ...Object.keys(packs).map((n) => el('option', { value: n }, n)));
const seatsSel = el('select');
const viewSel = el('select');
const board = el('div', { class: 'board' });
const out = el('pre', { class: 'report' });

function fillSeats() {
  const p = packs[packSel.value];
  seatsSel.replaceChildren(
    ...Array.from({ length: p.players.max - p.players.min + 1 }, (_, i) => p.players.min + i).map((n) => el('option', { value: String(n) }, `${n} seats`)),
  );
}

function newGame() {
  session = new Session(packs[packSel.value], `web-${Date.now()}`, Number(seatsSel.value));
  viewSel.replaceChildren(...[...session.state.seats, TABLE].map((s) => el('option', { value: s }, s === TABLE ? 'table' : `seat ${s}`)));
  viewer = 's1';
  viewSel.value = viewer;
  render();
}

function itemLabel(i: SeatView['zones'][string]['items'] extends (infer T)[] | undefined ? T : never): string {
  if ('hidden' in i) return '▮';
  const props = Object.entries(i.props).map(([k, v]) => `${k} ${v}`).join(', ');
  return `${i.slot}${props ? ` (${props})` : ''}`;
}

function render() {
  if (!session) return;
  const v = session.view(viewer);
  const zones = Object.entries(v.zones).filter(([, z]) => z.count > 0 || z.owner === viewer);
  const zoneRows = zones.map(([id, z]) =>
    el('tr', {}, el('th', {}, id), el('td', { class: 'num' }, String(z.count)), el('td', {}, z.items ? z.items.map(itemLabel).join('  ') : '(size only)')),
  );
  const counters = Object.entries(v.counters).map(([k, n]) => `${k} ${n}`).join(' · ');
  const prompts = v.prompts.map((p) =>
    el(
      'div',
      { class: 'prompt' },
      el('strong', {}, `${p.label ?? p.kind}: `),
      ...p.options.map((o) => {
        const b = el('button', {}, typeof o === 'string' && session!.state.components[o] ? session!.state.components[o].slot : JSON.stringify(o));
        b.onclick = () => {
          session!.answer({ seat: p.seat, prompt: p.id, choice: o });
          render();
        };
        return b;
      }),
    ),
  );
  const log = v.log.slice(-12).map((e) => `${e.i} ${e.op} ${JSON.stringify(e.data)}${e.redacted ? ' (hidden detail)' : ''}`).join('\n');
  board.replaceChildren(
    el('p', {}, v.result ? `Game over. Winners: ${v.result.winners.join(', ')}` : `Waiting on: ${v.waiting.join(', ')}`),
    el('p', { class: 'counters' }, counters),
    el('table', {}, ...zoneRows),
    ...(viewer === TABLE ? [] : prompts.length ? prompts : [el('p', {}, 'No question for this seat right now.')]),
    el('pre', { class: 'log' }, log),
  );
}

function randomMove() {
  if (!session || session.over) return;
  const p = session.state.prompts[0];
  session.answer({ seat: p.seat, prompt: p.id, choice: p.options[Math.floor(Math.random() * p.options.length)] });
  render();
}

let worker: Worker | null = null;
function playouts() {
  worker?.terminate();
  worker = new Worker(new URL('./playouts.worker.ts', import.meta.url), { type: 'module' });
  const games = 200;
  out.textContent = `Running 0 of ${games} games…`;
  worker.onmessage = (e: MessageEvent<{ progress?: number; games?: number; text?: string }>) => {
    if (e.data.text) {
      out.textContent = e.data.text;
      worker?.terminate();
      worker = null;
    } else if (e.data.progress) out.textContent = `Running ${e.data.progress} of ${e.data.games} games…`;
  };
  worker.onerror = (e) => {
    out.textContent = `Playouts failed: ${e.message}`;
  };
  worker.postMessage({ pack: packSel.value, seats: Number(seatsSel.value), games, seed: `web-${Date.now()}` });
}

const newBtn = el('button', {}, 'New game');
newBtn.onclick = newGame;
const randBtn = el('button', {}, 'Random move');
randBtn.onclick = randomMove;
const simBtn = el('button', {}, 'Run 200 playouts');
simBtn.onclick = playouts;
packSel.onchange = () => {
  fillSeats();
  newGame();
};
seatsSel.onchange = newGame;
viewSel.onchange = () => {
  viewer = viewSel.value as Viewer;
  render();
};

fillSeats();
app.replaceChildren(
  el('p', {}, 'Engine demo. Rule packs hold raw rules only, so components show as neutral slots and numbers.'),
  el('div', { class: 'controls' }, packSel, seatsSel, newBtn, el('label', {}, ' view as ', viewSel), randBtn, simBtn),
  out,
  board,
);
newGame();
