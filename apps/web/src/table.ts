// The table app: the single writer. It runs the game, shows the shared board,
// and lets phones join by room code or QR code. Phones on other devices come in
// over PeerJS (WebRTC); other windows of this browser come in over a
// BroadcastChannel. Both give one Link per phone to the same TableHost.

import { Peer } from 'peerjs';
import qrcode from 'qrcode-generator';
import { LocalHost, PeerHost, buildJoinUrl, generateRoomCode, type HostEvents } from 'nuntidux/transport';
import { Session, type SaveFile } from '@ludidux/core';
import { TableHost, type SeatOwner } from '@ludidux/shell';
import { packs } from '../../../packs/registry.js';
import { forgetGame, keepAwake, loadGame, saveGame } from './ui/persist.js';
import { h, renderView } from './ui/render.js';
import { registerStandardDecks } from './ui/cards.js';

registerStandardDecks(Object.values(packs));

const SAVE_KEY = 'table';
const ROOM_KEY = 'ludidux.table.room';
let aliveTimer = 0;
const OWNERS_KEY = 'ludidux.table.owners';
const app = document.getElementById('app')!;

let host: TableHost | null = null;
let transports: { destroy(): void }[] = [];
let netStatus = 'starting';

function randomSeed(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function packKeyFor(file: SaveFile): string | undefined {
  return Object.keys(packs).find((k) => packs[k].id === file.pack);
}

function roomCode(): string {
  let code = localStorage.getItem(ROOM_KEY);
  if (!code) {
    code = generateRoomCode();
    localStorage.setItem(ROOM_KEY, code);
  }
  return code;
}

// ---- setup ------------------------------------------------------------------

async function setup() {
  const saved = await loadGame(SAVE_KEY).catch(() => null);
  const packSel = h('select', { 'aria-label': 'game' }, ...Object.keys(packs).map((n) => h('option', { value: n }, n)));
  const seatsSel = h('select', { 'aria-label': 'players' });
  const fill = () => {
    const p = packs[packSel.value];
    seatsSel.replaceChildren(...Array.from({ length: p.players.max - p.players.min + 1 }, (_, i) => p.players.min + i).map((n) => h('option', { value: String(n) }, `${n} players`)));
    seatsSel.value = String(Math.min(Math.max(3, p.players.min), p.players.max));
  };
  packSel.onchange = fill;
  fill();
  const startBtn = h('button', {}, 'Start a new game');
  startBtn.onclick = () => {
    void forgetGame(SAVE_KEY);
    localStorage.removeItem(OWNERS_KEY);
    open(new Session(packs[packSel.value], randomSeed(), Number(seatsSel.value)), {});
  };
  const kids: HTMLElement[] = [h('h2', {}, 'New game'), h('div', { class: 'controls' }, packSel, seatsSel, startBtn)];
  const key = saved && packKeyFor(saved);
  if (saved && key) {
    const resume = h('button', {}, `Resume ${key}, move ${saved.answers.length}`);
    resume.onclick = () => {
      const owners = JSON.parse(localStorage.getItem(OWNERS_KEY) ?? '{}') as Record<string, SeatOwner>;
      open(Session.load(packs[key], saved), owners);
    };
    kids.unshift(h('h2', {}, 'Game in progress'), h('div', { class: 'controls' }, resume));
  }
  app.replaceChildren(...kids);
}

// ---- running table ------------------------------------------------------------

function open(game: Session, owners: Record<string, SeatOwner>) {
  host = new TableHost(game, {
    owners,
    persist: (f) => void saveGame(SAVE_KEY, f),
  });
  void saveGame(SAVE_KEY, game.save());
  host.onChange(() => {
    localStorage.setItem(OWNERS_KEY, JSON.stringify(host!.exportOwners()));
    render();
  });

  const code = roomCode();
  const events: HostEvents = {
    onReady: () => {
      netStatus = 'ready for phones on other devices';
      render();
    },
    onGuestOpen: (g) => host!.connect(g.id, g.link),
    onGuestClose: (id) => host!.disconnect(id),
    onError: (e) => {
      netStatus = `network trouble (${e instanceof Error ? e.message : String(e)}); phones in this browser still work`;
      render();
    },
  };
  for (const t of transports) t.destroy();
  const peer = new PeerHost({ createPeer: (id, o) => (id ? new Peer(id, o) : new Peer(o)) as never, roomCode: code }, events);
  const local = new LocalHost({ room: code }, events);
  transports = [peer, local];
  local.start();
  // Heartbeat so player tabs in this browser join over the local channel instead of the network.
  clearInterval(aliveTimer);
  const alive = () => localStorage.setItem('ludidux.table.alive', JSON.stringify({ code, t: Date.now() }));
  alive();
  aliveTimer = window.setInterval(alive, 2000);
  // Hidden tabs get slow timers, so also mark the table alive whenever it is shown or hidden.
  document.onvisibilitychange = alive;
  peer.start().catch((e: unknown) => events.onError?.(e));
  keepAwake();
  render();
}

function qrSvg(text: string): string {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function render() {
  if (!host) return;
  const code = roomCode();
  const joinUrl = buildJoinUrl(new URL('/play.html', location.href).toString(), code);
  const names: Record<string, string> = {};
  const colours: Record<string, string> = {};
  for (const s of host.seats()) {
    if (s.name) names[s.seat] = s.name;
    if (s.colour) colours[s.seat] = s.colour;
  }

  const qr = h('div', { class: 'qr', role: 'img', 'aria-label': `QR code for ${joinUrl}` });
  qr.innerHTML = qrSvg(joinUrl);
  const join = h(
    'section',
    { class: 'join' },
    qr,
    h('div', {}, h('p', {}, 'Join on your phone: scan the code, or open'), h('p', {}, h('a', { href: joinUrl, target: '_blank' }, joinUrl)), h('p', { class: 'room' }, code), h('p', { class: 'net' }, netStatus), h('p', {}, h('a', { href: `${new URL('/play.html', location.href).pathname}?local#${encodeURIComponent(code)}`, target: '_blank' }, 'Add a test player in a new tab'))),
  );

  const seatList = h(
    'ul',
    { class: 'seat-list' },
    ...host.seats().map((s) => {
      const free = h('button', {}, 'Free seat');
      free.onclick = () => host!.releaseSeat(s.seat);
      return h('li', {}, h('span', { class: `dot${s.connected ? ' on' : ''}`, 'aria-label': s.connected ? 'connected' : 'not connected' }), `${s.seat}: ${s.name ?? 'waiting for a player'}`, s.playerId ? free : null);
    }),
  );

  const takeBack = h('button', {}, 'Take back');
  takeBack.onclick = () => {
    if (!host!.takeBack()) alert('Take-back is not allowed here: hidden information was revealed or a card was drawn since.');
  };
  const end = h('button', {}, 'Leave this game');
  end.onclick = () => {
    for (const t of transports) t.destroy();
    transports = [];
    host = null;
    void setup();
  };

  app.replaceChildren(
    h('div', { class: 'table-top' }, join, h('section', {}, h('h2', {}, 'Seats'), seatList, h('div', { class: 'controls' }, takeBack, end))),
    h('div', { class: 'frame table-frame' }, renderView(host.tableView(), { names, colours, large: true })),
  );
}

void setup();
