// Mockup stage: the table and one phone per seat side by side on one page,
// all running for real (a table host and seat clients over in-page links), so
// a person can play every seat, scrub the timeline, and see exactly what each
// device is sent. No network.

import { BOX_COLOURS, Session, type SaveFile } from '@ludidux/core';
import { colourHex } from '@ludidux/library';
import { SeatClient, TableHost, memoryLinkPair } from '@ludidux/shell';
import { packs } from './packs.js';
import { shelfName } from './shelf.js';
import { ChoiceNavigator, gamepadPlugin, keyboardPlugin } from './ui/input.js';
import { forgetGame, keepAwake, loadGame, saveGame } from './ui/persist.js';
import { h, renderView } from './ui/render.js';
import { onPrivateFaces } from './ui/private-faces.js';
import { HandArranger } from './ui/hand.js';
import { registerStandardDecks } from './ui/cards.js';
import { RulesHelper } from './ui/manual.js';

registerStandardDecks(Object.values(packs));

const SAVE_KEY = 'mockup';
const app = document.getElementById('app')!;
const names: Record<string, string> = {};
// Colours picked for the seats on this page (?colours=orange,blue sets them; none: the game's usual ones).
const colours: Record<string, string> = {};
(new URLSearchParams(location.search).get('colours') ?? '').split(',').forEach((c, i) => {
  const known = BOX_COLOURS.find((b) => b === c);
  if (known) colours[`s${i + 1}`] = colourHex(known);
});
function colourPick(seat: string): HTMLElement {
  const sel = h('select', { 'aria-label': `${names[seat]}'s colour` }, h('option', { value: '' }, 'usual colour'), ...BOX_COLOURS.map((c) => h('option', { value: colourHex(c) }, c)));
  sel.value = colours[seat] ?? '';
  sel.onchange = () => {
    if (sel.value) colours[seat] = sel.value;
    else delete colours[seat];
    render();
  };
  return sel;
}
const NAMES = ['Ada', 'Ben', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo'];

let host: TableHost;
let clients: SeatClient[] = [];
let scrub: number | null = null; // history index being viewed, or null for live
let focusSeat = 's1';
// The rules helper answers for the focused phone (click into a phone to switch).
const rules = new RulesHelper({ pack: () => (host ? packs[packSel.value] : undefined), names: () => names, colours: () => colours, onChange: () => render() });

const packSel = h('select', { 'aria-label': 'game' }, ...Object.keys(packs).map((n) => h('option', { value: n }, shelfName(packs[n], n))));
const seatsSel = h('select');
const timeline = h('input', { type: 'range', min: '0', max: '0', value: '0', 'aria-label': 'timeline' }) as HTMLInputElement;
const timeLabel = h('span', { class: 'time' });
const stage = h('div', { class: 'stage' });
const rulesSlot = h('div');
const rulesBtn = h('span');

function fillSeats() {
  const p = packs[packSel.value];
  seatsSel.replaceChildren(...Array.from({ length: p.players.max - p.players.min + 1 }, (_, i) => p.players.min + i).map((n) => h('option', { value: String(n) }, `${n} seats`)));
}

function start(session?: Session) {
  for (const c of clients) c.close();
  for (const k of Object.keys(arrangers)) delete arrangers[k];
  const pack = packs[packSel.value];
  const game = session ?? new Session(pack, `mockup-${Date.now()}`, Number(seatsSel.value));
  host = new TableHost(game, { persist: (f) => void saveGame(SAVE_KEY, f) });
  clients = game.state.seats.map((seat, i) => {
    names[seat] = NAMES[i];
    const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
    host.connect(`phone-${seat}`, hostEnd);
    const c = new SeatClient(clientEnd, { playerId: `mock-${seat}`, name: NAMES[i] }, undefined, seat);
    c.start();
    return c;
  });
  host.onChange(render);
  void saveGame(SAVE_KEY, game.save());
  scrub = null;
  render();
}

function viewsAt(index: number) {
  const file = host.session.save();
  const s = new Session(packs[packSel.value], file.seed, file.seats);
  for (const a of file.answers.slice(0, index)) s.answer(a);
  return s;
}

// Each mock phone arranges its own hand, as a real phone would; other players fold away like on a phone.
const arrangers: Record<string, HandArranger> = {};
const othersOpen: Record<string, boolean> = {};
function arrangerFor(seat: string): HandArranger {
  if (!arrangers[seat]) {
    arrangers[seat] = new HandArranger(null, 'mockup', localStorage);
    arrangers[seat].onChange = render;
  }
  return arrangers[seat];
}

onPrivateFaces(() => render());

function render() {
  if (Object.values(arrangers).some((a) => a.dragging)) return;
  const typing = document.activeElement;
  if (typing instanceof HTMLInputElement && typing.classList.contains('bin-name')) {
    typing.addEventListener('blur', () => setTimeout(render), { once: true });
    return;
  }
  const total = host.session.history.length;
  timeline.max = String(total);
  if (scrub === null) timeline.value = String(total);
  timeLabel.textContent = scrub === null ? `live, move ${total}` : `viewing move ${scrub} of ${total} (read-only)`;
  const past = scrub === null ? null : viewsAt(scrub);
  const tableView = past ? past.view('table') : host.tableView();
  const tableEl = renderView(tableView, { names, colours });
  rules.attach(tableEl, tableView);
  const frames = [h('div', { class: 'frame table-frame' }, h('h2', {}, 'Table'), tableEl)];
  let focusView = tableView;
  for (const c of clients) {
    const seat = c.seat!;
    const v = past ? past.view(seat) : c.view!;
    if (seat === focusSeat) focusView = v;
    const seatEl = renderView(v, {
      names,
      colours,
      onChoose: past ? undefined : (p, choice) => c.answer(p.id, choice),
      arrange: arrangerFor(seat),
      others: { open: othersOpen[seat] ?? false, onToggle: (open) => (othersOpen[seat] = open) },
    });
    rules.attach(seatEl, v);
    const frame = h(
      'div',
      { class: `frame phone-frame${seat === focusSeat ? ' focused' : ''}`, 'data-seat': seat },
      h('h2', {}, `${names[seat]} (${seat}) `, colourPick(seat)),
      c.lastRejection ? h('p', { class: 'rejected', role: 'alert' }, c.lastRejection) : null,
      seatEl,
    );
    frame.addEventListener('focusin', () => {
      if (focusSeat === seat) return;
      focusSeat = seat;
      if (rules.open) render();
    });
    frames.push(frame);
  }
  stage.replaceChildren(...frames);
  rulesSlot.replaceChildren(rules.panel(focusView) ?? '');
  rulesBtn.replaceChildren(rules.button());
}

function randomMove() {
  if (host.session.over || scrub !== null) return;
  const p = host.session.state.prompts[0];
  host.answerAs(p.seat, p.id, p.options[Math.floor(Math.random() * p.options.length)]);
}

const btn = (label: string, fn: () => void) => {
  const b = h('button', {}, label);
  b.onclick = fn;
  return b;
};

timeline.oninput = () => {
  const i = Number(timeline.value);
  scrub = i >= host.session.history.length ? null : i;
  render();
};

packSel.onchange = () => {
  fillSeats();
  start();
};
seatsSel.onchange = () => start();

// Input plug-ins drive the focused phone frame's legal choices.
const dispatch = (a: Parameters<ChoiceNavigator['act']>[0]) => {
  const frame = stage.querySelector<HTMLElement>(`.phone-frame[data-seat="${focusSeat}"]`);
  if (frame) new ChoiceNavigator(frame).act(a);
};
keyboardPlugin.start(dispatch);
gamepadPlugin.start(dispatch);
keepAwake();

fillSeats();
app.replaceChildren(
  h('p', {}, 'Mockup stage: the table and every seat device, running for real on one page. Click a highlighted card or a button to answer; arrow keys or a gamepad move between legal choices on the focused device.'),
  h(
    'div',
    { class: 'controls' },
    packSel,
    seatsSel,
    btn('New game', () => {
      void forgetGame(SAVE_KEY);
      start();
    }),
    btn('Random move', randomMove),
    rulesBtn,
    btn('Take back', () => {
      if (!host.takeBack()) alertLine('Take-back not allowed: hidden information was revealed or a card was drawn since.');
    }),
    btn('Resume from here', () => {
      if (scrub === null) return;
      start(viewsAt(scrub));
    }),
  ),
  h('div', { class: 'controls' }, timeline, timeLabel),
  stage,
  rulesSlot,
);

function alertLine(text: string) {
  timeLabel.textContent = text;
}

// A link may name a pack (?pack=chess, from the learn page): start that one fresh.
const asked = new URLSearchParams(location.search).get('pack');
if (asked && packs[asked]) {
  packSel.value = asked;
  fillSeats();
  // The shelf on the front page also names the number of players (?seats=3).
  const seats = new URLSearchParams(location.search).get('seats');
  if (seats && [...seatsSel.options].some((o) => o.value === seats)) seatsSel.value = seats;
  start();
} else
// Resume the last mockup game after a reload.
loadGame(SAVE_KEY)
  .then((file: SaveFile | null) => {
    if (file && packs[Object.keys(packs).find((k) => packs[k].id === file.pack) ?? '']) {
      const key = Object.keys(packs).find((k) => packs[k].id === file.pack)!;
      packSel.value = key;
      fillSeats();
      seatsSel.value = String(file.seats);
      start(Session.load(packs[key], file));
    } else start();
  })
  .catch(() => start());
