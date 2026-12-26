// The seat app: a phone (or tablet, PC, accessible controller) joins the
// table by room code and shows only the view the table sends it. It keeps a
// stable player id, so after sleep, a dropped connection or a reload it gets
// the same seat back.

import { Peer } from 'peerjs';
import { LocalGuest, PeerGuest, parseJoinUrl } from 'nuntidux/transport';
import type { Json } from '@ludidux/graph';
import { Runtime, unseal } from '@ludidux/core';
import { greedyBot } from '@ludidux/referee';
import { SeatClient } from '@ludidux/shell';
import { packs } from './packs.js';
import { ChoiceNavigator, detectCapabilities, gamepadPlugin, keyboardPlugin, scanPlugin } from './ui/input.js';
import { keepAwake } from './ui/persist.js';
import { h, renderView } from './ui/render.js';
import { onPrivateFaces } from './ui/private-faces.js';
import { registerStandardDecks } from './ui/cards.js';
import { HandArranger } from './ui/hand.js';
import { RulesHelper } from './ui/manual.js';
import { Notepad } from './ui/notepad.js';
import { AskAi } from './ui/ask-ai.js';

registerStandardDecks(Object.values(packs));

const ID_KEY = 'ludidux.player.id';
const NAME_KEY = 'ludidux.player.name';
const LARGE_KEY = 'ludidux.player.large';
const SCAN_KEY = 'ludidux.player.scan';
const COLOUR_KEY = 'ludidux.player.colour';
const OTHERS_KEY = 'ludidux.player.showOthers';
// Players keep their own colour in every game. Names go with colours so no one relies on colour alone.
const COLOURS: [string, string][] = [['red', '#d64545'], ['blue', '#3b6fd8'], ['green', '#2f9e4f'], ['yellow', '#e0b020'], ['purple', '#8a4fd0'], ['orange', '#e07a20'], ['teal', '#1f9e9e'], ['pink', '#d955a0']];
const app = document.getElementById('app')!;
// A table open in another tab of this same browser is joined directly (no network):
// the table page leaves a heartbeat in localStorage, and ?local forces it (mockups and
// tests). Each tab is its own player then, so ids and names live in per-tab storage.
const TABLE_ALIVE_KEY = 'ludidux.table.alive';
function tableInThisBrowser(code: string | undefined): boolean {
  if (!code) return false;
  try {
    const a = JSON.parse(localStorage.getItem(TABLE_ALIVE_KEY) ?? 'null') as { code: string; t: number } | null;
    // Browsers slow timers in hidden tabs (Chrome to once a minute after five
    // minutes), and the table tab is usually hidden while you play in this one.
    return !!a && a.code === code && Date.now() - a.t < 3 * 60_000;
  } catch {
    return false;
  }
}
let LOCAL = new URLSearchParams(location.search).has('local') || tableInThisBrowser(parseJoinUrl(location.href)?.roomCode);
let store = LOCAL ? sessionStorage : localStorage;

function playerId(): string {
  let id = store.getItem(ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    store.setItem(ID_KEY, id);
  }
  return id;
}

function ask() {
  const nameIn = h('input', { type: 'text', 'aria-label': 'your name', placeholder: 'Your name', autocomplete: 'nickname' }) as HTMLInputElement;
  nameIn.value = store.getItem(NAME_KEY) ?? '';
  const codeIn = h('input', { type: 'text', 'aria-label': 'room code', placeholder: 'room code, e.g. amber-otter-lamp' }) as HTMLInputElement;
  codeIn.value = parseJoinUrl(location.href)?.roomCode ?? '';
  const colourSel = h('select', { 'aria-label': 'your colour' }, ...COLOURS.map(([n, hex]) => h('option', { value: hex }, n)));
  colourSel.value = store.getItem(COLOUR_KEY) ?? COLOURS[Math.floor(Math.random() * COLOURS.length)][1];
  const go = h('button', {}, 'Join the table');
  const form = h('form', { class: 'join-form' }, nameIn, colourSel, codeIn, go);
  form.onsubmit = (e) => {
    e.preventDefault();
    const name = nameIn.value.trim() || 'Player';
    const code = codeIn.value.trim().toLowerCase();
    if (!code) return codeIn.focus();
    store.setItem(NAME_KEY, name);
    store.setItem(COLOUR_KEY, colourSel.value);
    if (location.hash.slice(1) !== code) history.replaceState(null, '', `${location.pathname}${location.search}#${encodeURIComponent(code)}`);
    join(code, name);
  };
  app.replaceChildren(h('h2', {}, 'Join a table'), form);
  (nameIn.value ? codeIn.value ? go : codeIn : nameIn).focus();
}

function join(code: string, name: string) {
  if (!LOCAL && tableInThisBrowser(code)) {
    LOCAL = true;
    const colour = store.getItem(COLOUR_KEY);
    store = sessionStorage;
    store.setItem(NAME_KEY, name);
    if (colour) store.setItem(COLOUR_KEY, colour);
  }
  const info = parseJoinUrl(location.href);
  let conn = 'connecting';
  const local = LOCAL;
  const events = {
    onOpen: () => {
      conn = 'connected';
      client.start();
      render();
    },
    onClose: () => {
      conn = 'connection lost, reconnecting';
      render();
    },
    onReconnecting: (n: number, ms: number) => {
      conn = `reconnecting (try ${n}, in ${Math.round(ms / 1000)} s)`;
      render();
    },
    onIceState: (s: 'ice-failed' | null) => {
      if (s) {
        conn = 'cannot reach the table directly on this network (a relay may be needed)';
        render();
      }
    },
  };
  const guest = local
    ? new LocalGuest({ room: code, clientId: playerId() }, events)
    : new PeerGuest({ createPeer: (id, o) => (id ? new Peer(id, o) : new Peer(o)) as never, clientId: playerId(), ice: info?.ice ?? null }, events);
  const client = new SeatClient(guest.link, { playerId: playerId(), name, colour: store.getItem(COLOUR_KEY) ?? undefined }, { ...detectCapabilities(), engine: true });
  client.onUpdate(render);
  if (guest instanceof PeerGuest) {
    guest.watchVisibility(document);
    guest.connect(code);
  } else guest.connect();
  keepAwake();

  let large = localStorage.getItem(LARGE_KEY) === '1';
  let hint: { prompt: string; choice: Json } | null = null;
  let hintNote = '';
  let runtime: Runtime | null = null;
  // The player's own hand arrangement: kept on this device only (per tab, so it survives a reload).
  const arranger = new HandArranger(sessionStorage, 'ludidux.hand', localStorage);
  arranger.onChange = () => render();
  let showOthers = localStorage.getItem(OTHERS_KEY) === '1';
  // The rules helper: what can I do now, and tap anything for its rules.
  const rules = new RulesHelper({
    pack: () => (client.game ? Object.values(packs).find((p) => p.id === client.game!.pack) : undefined),
    names: () => client.names,
    onChange: () => render(),
  });

  // This player's notepad, plus any the table lets this seat read.
  const notes = new Notepad({
    notes: () => client.notes,
    names: () => client.names,
    write: (text) => client.writeNotes(text),
    share: (shared) => client.shareNotes(shared),
    edit: (seat, text, base) => client.editNotes(seat, text, base),
    onToggle: () => {
      if (notes.open) ask.toggle(false);
      // One sheet at a time on a small screen.
      if (notes.open && rules.open && window.innerWidth < 1024) rules.hide();
      render();
    },
  });
  client.onNotes(() => notes.update());

  // Advice from the player's own chat app: copy the question, paste the reply.
  const ask = new AskAi({
    view: () => client.view,
    pack: () => Object.values(packs).find((p) => p.id === client.game?.pack),
    names: () => client.names,
    notes: () => client.notes?.own?.text ?? '',
    play: (prompt, choice) => client.answer(prompt, choice),
    onToggle: () => {
      if (ask.open) notes.toggle(false);
      if (ask.open && rules.open && window.innerWidth < 1024) rules.hide();
      render();
    },
  });

  // The phone runs the same Core as the table, on its sealed state: a filled-in
  // guess at what it cannot see. A quick look-ahead bot suggests a move.
  function suggest() {
    hint = null;
    hintNote = '';
    const g = client.game;
    const pack = g && Object.values(packs).find((p) => p.id === g.pack);
    if (!pack || !client.sealed || !client.seat) hintNote = 'No hint: this phone does not have this game.';
    else {
      runtime = runtime?.graph.id === pack.id ? runtime : new Runtime(pack);
      if (runtime.hash !== g!.packHash) hintNote = 'No hint: the table runs a different version of this game.';
      else {
        const salt = String(Date.now());
        const state = unseal(runtime, client.sealed, salt);
        const a = greedyBot(salt, 8).choose(runtime, state, client.seat);
        hint = { prompt: a.prompt, choice: a.choice };
        hintNote = 'Suggested move is outlined. It only uses what you can see.';
      }
    }
    render();
  }

  const dispatch = (a: Parameters<ChoiceNavigator['act']>[0]) => {
    if (!notes.typing && !ask.typing) new ChoiceNavigator(app).act(a);
  };
  keyboardPlugin.start(dispatch);
  gamepadPlugin.start(dispatch);
  let scanning = localStorage.getItem(SCAN_KEY) === '1';
  let stopScan = scanning ? scanPlugin().start(dispatch) : null;
  onPrivateFaces(() => render());

  function render() {
    // Mid-drag the hand must stay put; the drop redraws with the latest view.
    if (arranger.dragging) return;
    // Don't redraw under someone naming a bin; catch up when they finish.
    const typing = document.activeElement;
    if (typing instanceof HTMLInputElement && typing.classList.contains('bin-name')) {
      typing.addEventListener('blur', () => setTimeout(render), { once: true });
      return;
    }
    const v = client.view;
    if (client.game) arranger.setKey(`ludidux.hand.${code}.${client.game.packHash}`);
    // A hint belongs to one open prompt; drop it once that prompt is gone.
    if (hint && !v?.prompts.some((p) => p.id === hint!.prompt)) {
      hint = null;
      hintNote = '';
    }
    const big = h('button', { 'aria-pressed': String(large) }, large ? 'Normal size' : 'Bigger');
    big.onclick = () => {
      large = !large;
      localStorage.setItem(LARGE_KEY, large ? '1' : '0');
      render();
    };
    const scan = h('button', { 'aria-pressed': String(scanning), title: 'Choices light up in turn; press your switch (Space or Enter) to pick the lit one' }, scanning ? 'Stop switch scanning' : 'Switch scanning');
    scan.onclick = () => {
      scanning = !scanning;
      localStorage.setItem(SCAN_KEY, scanning ? '1' : '0');
      stopScan?.();
      stopScan = scanning ? scanPlugin().start(dispatch) : null;
      render();
    };
    const head = h('div', { class: 'phone-head' }, h('strong', {}, client.seat ? `${name} (${client.seat})` : client.view ? `${name}, watching` : name), h('span', { class: 'net' }, conn), big, scan);
    const hintBtn = v?.prompts.length ? h('button', {}, 'Hint') : null;
    if (hintBtn) hintBtn.onclick = suggest;
    if (hintBtn) head.append(hintBtn);
    if (rules.open && window.innerWidth < 1024) {
      notes.toggle(false);
      ask.toggle(false);
    }
    if (v) head.append(rules.button());
    if (client.seat) head.append(notes.button(), ask.button());
    notes.update();
    const body = v
      ? renderView(v, {
          names: client.names,
          colours: client.colours,
          large,
          hint,
          onChoose: (p, choice) => client.answer(p.id, choice),
          arrange: arranger,
          others: { open: showOthers, onToggle: (open) => localStorage.setItem(OTHERS_KEY, (showOthers = open) ? '1' : '0') },
        })
      : h('p', {}, 'Waiting for the table...');
    // After the view is drawn: components are named by the game on screen.
    ask.update();
    if (v) rules.attach(body, v);
    app.replaceChildren(head, hintNote ? h('p', { class: 'net', role: 'status' }, hintNote) : '', client.lastRejection ? h('p', { class: 'rejected', role: 'alert' }, client.lastRejection) : '', body, rules.panel(v) ?? '');
    // Buzz when it becomes this player's turn.
    if (v?.prompts.length && !wasMyTurn) navigator.vibrate?.(80);
    wasMyTurn = !!v?.prompts.length;
  }
  let wasMyTurn = false;
  render();
}

const saved = store.getItem(NAME_KEY);
const code = parseJoinUrl(location.href)?.roomCode;
if (saved && code) join(code, saved);
else ask();
