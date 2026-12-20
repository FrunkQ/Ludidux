// The table app: the single writer. It runs the game, shows the shared board,
// and lets phones join by room code or QR code. Phones on other devices come in
// over PeerJS (WebRTC); other windows of this browser come in over a
// BroadcastChannel. Both give one Link per phone to the same TableHost.

import { Peer } from 'peerjs';
import qrcode from 'qrcode-generator';
import { LocalHost, PeerHost, buildJoinUrl, generateRoomCode, type HostEvents } from 'nuntidux/transport';
import { Runtime, Session, addGame, campaignStart, describeEntry, newCampaign, removeEntry, usesLegacy, type Campaign, type GamePack, type SaveFile } from '@ludidux/core';
import { TableHost, type SeatOwner } from '@ludidux/shell';
import { packs } from './packs.js';
import { shelfName } from './shelf.js';
import { forgetCampaign, forgetGame, keepAwake, loadCampaign, loadGame, saveCampaign, saveGame } from './ui/persist.js';
import { h, renderView } from './ui/render.js';
import { onPrivateFaces } from './ui/private-faces.js';
import { registerStandardDecks } from './ui/cards.js';
import { RulesHelper } from './ui/manual.js';

registerStandardDecks(Object.values(packs));

const SAVE_KEY = 'table';
const ROOM_KEY = 'ludidux.table.room';
let aliveTimer = 0;
const OWNERS_KEY = 'ludidux.table.owners';
const app = document.getElementById('app')!;

let host: TableHost | null = null;
let transports: { destroy(): void }[] = [];
let netStatus = 'starting';
// The rules helper: what can I do now, and click anything for its rules.
const rules = new RulesHelper({
  pack: () => (host ? (host.session.rt.graph as GamePack) : undefined),
  names: () => Object.fromEntries((host?.seats() ?? []).filter((s) => s.name).map((s) => [s.seat, s.name!])),
  onChange: () => render(),
});

function randomSeed(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function packKeyFor(file: SaveFile): string | undefined {
  return Object.keys(packs).find((k) => packs[k].id === file.pack);
}

// ---- legacy campaigns ------------------------------------------------------------

const legacyPack = new Map<string, boolean>();
/** Does this pack keep a permanent log between games? */
function isLegacy(pack: GamePack): boolean {
  if (!legacyPack.has(pack.id)) legacyPack.set(pack.id, usesLegacy(new Runtime(pack)));
  return legacyPack.get(pack.id)!;
}

/** A new game of a pack, laid over its campaign when it is a legacy game (a pack update carries the log over). */
function newSession(pack: GamePack, seats: number): Session {
  if (!isLegacy(pack)) return new Session(pack, randomSeed(), seats);
  const rt = new Runtime(pack);
  const camp = loadCampaign(pack.id) ?? newCampaign(rt);
  return new Session(rt, randomSeed(), seats, {}, campaignStart(rt, camp, { allowOtherVersion: true }));
}

/** When a legacy game ends, keep what it recorded in its campaign (once). */
function keepFinished(game: Session): void {
  if (!game.over || !isLegacy(game.rt.graph as GamePack)) return;
  const file = game.save();
  const camp = loadCampaign(file.pack) ?? newCampaign(game.rt);
  if (camp.games.some((g) => g.seed === file.seed)) return;
  saveCampaign(addGame(game.rt, camp, { seed: file.seed, seats: file.seats, state: game.state as never }));
}

/** The campaign so far: games played and every change in plain words, with a way to take a mistake out. */
function campaignPanel(pack: GamePack, onChange: () => void): HTMLElement | null {
  if (!isLegacy(pack)) return null;
  const camp = loadCampaign(pack.id);
  if (!camp || !camp.games.length) return h('p', { class: 'campaign' }, 'A legacy game: changes last between games. No games played yet in this campaign.');
  const list = h(
    'ol',
    { class: 'campaign-log' },
    ...camp.entries.map((e, i) => {
      const undo = h('button', { 'aria-label': `take out change ${i + 1}` }, 'Take out');
      undo.onclick = () => {
        saveCampaign(removeEntry(loadCampaign(pack.id)!, i));
        onChange();
      };
      return h('li', {}, describeEntry(e), ' ', undo);
    }),
  );
  const fresh = h('button', {}, 'Start a fresh campaign');
  fresh.onclick = () => {
    forgetCampaign(pack.id);
    onChange();
  };
  return h('section', { class: 'campaign' }, h('h3', {}, `Campaign: ${camp.games.length} game${camp.games.length === 1 ? '' : 's'} played, ${camp.entries.length} lasting change${camp.entries.length === 1 ? '' : 's'}`), list, h('div', { class: 'controls' }, fresh));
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
  const packSel = h('select', { 'aria-label': 'game' }, ...Object.keys(packs).map((n) => h('option', { value: n }, shelfName(packs[n], n))));
  const seatsSel = h('select', { 'aria-label': 'players' });
  const fill = () => {
    const p = packs[packSel.value];
    seatsSel.replaceChildren(...Array.from({ length: p.players.max - p.players.min + 1 }, (_, i) => p.players.min + i).map((n) => h('option', { value: String(n) }, `${n} players`)));
    seatsSel.value = String(Math.min(Math.max(3, p.players.min), p.players.max));
  };
  const campaign = h('div', {});
  const showCampaign = () => campaign.replaceChildren(...[campaignPanel(packs[packSel.value], showCampaign)].filter((x): x is HTMLElement => !!x));
  packSel.onchange = () => {
    fill();
    showCampaign();
  };
  // The front page's shelf names a game and players (?pack=chess&seats=2).
  const asked = new URLSearchParams(location.search);
  const askedPack = asked.get('pack');
  if (askedPack && packs[askedPack]) packSel.value = askedPack;
  fill();
  const askedSeats = asked.get('seats');
  if (askedSeats && [...seatsSel.options].some((o) => o.value === askedSeats)) seatsSel.value = askedSeats;
  showCampaign();
  const startBtn = h('button', {}, 'Start a new game');
  startBtn.onclick = () => {
    void forgetGame(SAVE_KEY);
    localStorage.removeItem(OWNERS_KEY);
    open(newSession(packs[packSel.value], Number(seatsSel.value)), {});
  };
  const kids: HTMLElement[] = [h('h2', {}, 'New game'), h('div', { class: 'controls' }, packSel, seatsSel, startBtn), campaign];
  // Picked from the shelf with no game in progress here: start it straight away.
  if (askedPack && packs[askedPack] && !saved) {
    history.replaceState(null, '', location.pathname);
    startBtn.click();
    return;
  }
  const key = saved && packKeyFor(saved);
  if (saved && key) {
    const resume = h('button', {}, `Resume ${shelfName(packs[key], key)}, move ${saved.answers.length}`);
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
    keepFinished(game);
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

onPrivateFaces(() => render());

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

  // A legacy game shows what it has changed for good so far (public changes in full, hidden ones by who saw them).
  const game = host.session;
  let lasting: HTMLElement | null = null;
  if (isLegacy(game.rt.graph as GamePack)) {
    const file = game.save();
    const now = addGame(game.rt, newCampaign(game.rt), { seed: file.seed, seats: file.seats, state: game.state as never }).entries;
    const before = loadCampaign(file.pack)?.games.length ?? 0;
    lasting = h('section', { class: 'campaign' }, h('h3', {}, 'Lasting changes this game'), now.length ? h('ol', {}, ...now.map((e) => h('li', {}, describeEntry({ ...e, game: before + (game.over ? 0 : 1) })))) : h('p', {}, 'None yet.'));
  }

  const tableView = host.tableView();
  const board = renderView(tableView, { names, colours, large: true });
  rules.attach(board, tableView);
  app.replaceChildren(
    h('div', { class: 'table-top' }, join, h('section', {}, h('h2', {}, 'Seats'), seatList, h('div', { class: 'controls' }, rules.button(), takeBack, end), lasting)),
    h('div', { class: 'frame table-frame' }, board),
    rules.panel(tableView) ?? '',
  );
}

void setup();
