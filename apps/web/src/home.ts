// Front page: "Get that game off the shelf and on the table." The reasons a game
// stays on the shelf, how a game night works, and the game shelf itself: every
// rule pack we have, ready to pick and play at a table or on one screen.

import type { GamePack } from '@ludidux/core';
import { library } from '@ludidux/library';
import { packs } from './packs.js';
import { KIND_NAMES, SHELF, playersText, shelfEntry, shelfName, type ShelfKind } from './shelf.js';
import { boxArt } from './ui/boxart.js';

type Kid = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}

/** Inline SVG markup we wrote ourselves (box art), wrapped in a span. */
function art(markup: string, cls: string): HTMLElement {
  const s = h('span', { class: cls, 'aria-hidden': 'true' });
  s.innerHTML = markup;
  return s;
}

// ---- the shelf data ------------------------------------------------------------

interface Box {
  key: string;
  pack: GamePack;
  name: string;
  kind: ShelfKind;
  line: string;
  coop: boolean;
  original: boolean;
  learn: boolean;
  local: boolean;
}

const boxes: Box[] = Object.entries(packs)
  .map(([key, pack]) => {
    const e = shelfEntry(pack);
    const lib = library[pack.id];
    return {
      key,
      pack,
      name: shelfName(pack, key),
      kind: e.kind,
      line: e.line,
      coop: !!e.coop,
      original: !!e.original,
      learn: !!lib?.learn,
      local: key.startsWith('local-'),
    };
  })
  .sort((a, b) => Number(a.local) - Number(b.local) || Number(SHELF[a.pack.id]?.test ?? false) - Number(SHELF[b.pack.id]?.test ?? false) || a.name.localeCompare(b.name));

// ---- page sections -------------------------------------------------------------

type Status = 'now' | 'part' | 'soon';
const STATUS_TEXT: Record<Status, string> = { now: 'Here now', part: 'Here now, more coming', soon: 'Being built' };

const reasons: { q: string; a: string; status: Status; icon: string }[] = [
  {
    q: 'Short of players?',
    a: 'A stand-in player takes the empty seat, at your level. Ask it why it made a move and it will tell you in plain words.',
    status: 'soon',
    icon: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5"/><path d="M18 4l1.5 1.5M20 9h2" />',
  },
  {
    q: 'Don’t want to learn the rules first?',
    a: 'Ludidux knows the rules, so it only ever offers you moves you are allowed to make. Traditional games come with the rules in plain words and short lessons. A manual you can click anywhere on the table is on its way.',
    status: 'part',
    icon: '<path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5Z"/><path d="M12 6v13.5"/>',
  },
  {
    q: 'Haven’t played it in a while?',
    a: 'Relearn it in minutes by playing it. Games save as you go, so you can stop, come back and take back a move while you find your feet.',
    status: 'now',
    icon: '<path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4h4"/><path d="M12 8v4l3 2"/>',
  },
  {
    q: 'Can everyone at the table play?',
    a: 'Every move is a choice from a list, so a keyboard, a gamepad or a single switch can play any game, and each player uses their own device. Screen reader support and colour-blind safe icons are coming.',
    status: 'part',
    icon: '<circle cx="12" cy="4.5" r="2"/><path d="M5 8.5l7 1.5 7-1.5M12 10v4.5l-3.5 6M12 14.5l3.5 6"/>',
  },
  {
    q: 'Game not in your language?',
    a: 'Each player’s phone shows the game in their own language: the rules, the prompts and the log.',
    status: 'soon',
    icon: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5Z"/>',
  },
];

function reasonCard(r: (typeof reasons)[number]): HTMLElement {
  const icon = art(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${r.icon}</svg>`, 'reason-icon');
  return h('li', { class: 'reason' }, icon, h('h3', {}, r.q), h('p', {}, r.a), h('span', { class: `status status-${r.status}` }, STATUS_TEXT[r.status]));
}

const steps: [string, string][] = [
  ['Pick a game', 'Choose from the shelf below. Every game here is ready to play now.'],
  ['Put the table on a big screen', 'A television, laptop or tablet in the middle shows the shared board and the score.'],
  ['Everyone joins on their phone', 'Scan the code. Your hand stays on your phone, so nobody sees your cards. Short of phones? Play the whole game on one screen.'],
];

// ---- the shelf -------------------------------------------------------------------

let wantPlayers = 0; // 0 = any
let wantKind: ShelfKind | '' = '';
let wantText = '';

const grid = h('ul', { class: 'shelf-grid', 'aria-live': 'polite' });
const shelfCount = h('p', { class: 'shelf-count' });

function fits(b: Box): boolean {
  const { min, max } = b.pack.players;
  if (wantPlayers && (wantPlayers === 6 ? max < 6 : wantPlayers < min || wantPlayers > max)) return false;
  if (wantKind && b.kind !== wantKind) return false;
  if (wantText) {
    const t = wantText.toLowerCase();
    if (!`${b.name} ${b.line} ${KIND_NAMES[b.kind]}`.toLowerCase().includes(t)) return false;
  }
  return true;
}

function boxTile(b: Box): HTMLElement {
  const btn = h(
    'button',
    { class: 'box', type: 'button', 'aria-haspopup': 'dialog' },
    art(boxArt(b.pack.id, b.kind), 'box-art'),
    h('span', { class: 'box-name' }, b.name),
    h('span', { class: 'box-meta' }, `${playersText(b.pack)} · ${KIND_NAMES[b.kind]}`),
    h(
      'span',
      { class: 'box-tags' },
      b.coop && h('span', { class: 'tag' }, 'Co-op'),
      b.original && h('span', { class: 'tag' }, 'Our own'),
      b.learn && h('span', { class: 'tag tag-learn' }, 'Lessons'),
      b.local && h('span', { class: 'tag tag-local' }, 'Only on this computer'),
    ),
  );
  btn.addEventListener('click', () => openBox(b));
  return h('li', {}, btn);
}

function renderShelf() {
  const shown = boxes.filter(fits);
  grid.replaceChildren(...shown.map(boxTile));
  if (!shown.length) grid.append(h('li', { class: 'shelf-empty' }, 'Nothing on the shelf fits that yet. Try another number of players or kind of game.'));
  shelfCount.textContent = shown.length === boxes.length ? `${boxes.length} games` : `${shown.length} of ${boxes.length} games`;
}

function chips<T extends string | number>(label: string, options: [T, string][], get: () => T, set: (v: T) => void): HTMLElement {
  const group = h('div', { class: 'chips', role: 'group', 'aria-label': label });
  const draw = () => {
    group.replaceChildren(
      ...options.map(([v, text]) => {
        const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(get() === v) }, text);
        b.addEventListener('click', () => {
          set(v);
          draw();
          renderShelf();
        });
        return b;
      }),
    );
  };
  draw();
  return group;
}

function shelfSection(): HTMLElement {
  const kinds = [...new Set(boxes.map((b) => b.kind))].sort((a, b) => KIND_NAMES[a].localeCompare(KIND_NAMES[b]));
  const search = h('input', { type: 'search', placeholder: 'Find a game', 'aria-label': 'Find a game', class: 'shelf-search' }) as HTMLInputElement;
  search.addEventListener('input', () => {
    wantText = search.value.trim();
    renderShelf();
  });
  renderShelf();
  return h(
    'section',
    { id: 'shelf', class: 'shelf', 'aria-labelledby': 'shelf-h' },
    h('div', { class: 'shelf-head' }, h('h2', { id: 'shelf-h' }, 'The game shelf'), shelfCount),
    h('p', { class: 'section-lede' }, 'Pick a box to play. Traditional games come with our own drawn cards and boards. Other games show their pieces as plain numbers and labels until you bring in your own copy’s cards.'),
    h(
      'div',
      { class: 'filters' },
      h('div', { class: 'filter' }, h('span', { class: 'filter-label' }, 'How many of you?'), chips<number>('Number of players', [[0, 'Any'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6+']], () => wantPlayers, (v) => (wantPlayers = v))),
      h('div', { class: 'filter' }, h('span', { class: 'filter-label' }, 'Kind of game'), chips<ShelfKind | ''>('Kind of game', [['', 'All'], ...kinds.map((k) => [k, KIND_NAMES[k]] as [ShelfKind, string])], () => wantKind, (v) => (wantKind = v))),
      search,
    ),
    grid,
  );
}

// ---- a box, opened -----------------------------------------------------------------

const dialog = h('dialog', { class: 'box-dialog', 'aria-labelledby': 'box-dialog-h' }) as HTMLDialogElement;
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close();
});
dialog.addEventListener('close', () => {
  if (new URLSearchParams(location.search).has('game')) history.replaceState(null, '', location.pathname + location.hash);
});

function openBox(b: Box) {
  const { min, max } = b.pack.players;
  const seats = h('select', { id: 'box-seats' }, ...Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => h('option', { value: String(n) }, `${n} player${n === 1 ? '' : 's'}`))) as HTMLSelectElement;
  seats.value = String(wantPlayers && wantPlayers >= min && wantPlayers <= max ? wantPlayers : Math.min(Math.max(min, wantPlayers === 6 ? max : 3), max));
  const go = (page: string) => `/${page}?pack=${encodeURIComponent(b.key)}&seats=${seats.value}`;
  const tableLink = h('a', { class: 'btn btn-primary', href: go('table.html') }, 'Start a table');
  const screenLink = h('a', { class: 'btn', href: go('mockup.html') }, 'Play on this screen');
  seats.addEventListener('change', () => {
    tableLink.setAttribute('href', go('table.html'));
    screenLink.setAttribute('href', go('mockup.html'));
  });
  const close = h('button', { type: 'button', class: 'dialog-close', 'aria-label': 'Close' }, '×');
  close.addEventListener('click', () => dialog.close());
  const learnId = b.pack.id.replace(/^ldx\./, '');
  dialog.replaceChildren(
    close,
    h(
      'div',
      { class: 'box-dialog-body' },
      art(boxArt(b.pack.id, b.kind), 'box-art box-art-big'),
      h(
        'div',
        {},
        h('h2', { id: 'box-dialog-h' }, b.name),
        h('p', { class: 'box-meta' }, `${playersText(b.pack)} · ${KIND_NAMES[b.kind]}${b.coop ? ' · co-operative' : ''}`),
        h('p', {}, b.line),
        h('div', { class: 'box-play' }, h('label', { for: 'box-seats' }, 'Players'), seats),
        h('div', { class: 'box-actions' }, tableLink, screenLink, b.learn && h('a', { class: 'btn', href: `/learn.html?game=${encodeURIComponent(learnId)}` }, 'Learn to play')),
        h(
          'p',
          { class: 'box-note' },
          'Start a table puts the board on this screen and shows a code for phones to join. Play on this screen shows the table and every player’s hand on one page, handy for trying a game alone.',
        ),
        !library[b.pack.id] &&
          !SHELF[b.pack.id]?.drawn &&
          !b.local &&
          h('p', { class: 'box-note' }, 'Rule packs carry the rules only, so this game’s pieces show as plain numbers and labels. If you own a copy, ', h('a', { href: '/import.html' }, 'bring its cards in'), ' to play with them.'),
      ),
    ),
  );
  history.replaceState(null, '', `${location.pathname}?game=${encodeURIComponent(b.key)}${location.hash}`);
  if (!dialog.open) dialog.showModal();
  tableLink.focus();
}

// ---- the page ---------------------------------------------------------------------

function page(): HTMLElement[] {
  const nav = h(
    'header',
    { class: 'site-head' },
    h('a', { class: 'wordmark', href: '/' }, 'Ludidux'),
    h('nav', { 'aria-label': 'Main' }, h('a', { href: '#shelf' }, 'Game shelf'), h('a', { href: '/learn.html' }, 'Learn to play'), h('a', { href: '/import.html' }, 'Bring a game in'), h('a', { href: '#makers' }, 'For game designers')),
  );
  const hero = h(
    'section',
    { class: 'hero' },
    h('h1', {}, 'Get that game off the shelf and on the table.'),
    h('p', { class: 'hero-lede' }, 'Ludidux runs the rules, deals the cards and keeps the score, on a shared screen with everyone’s hand on their own phone. You just play.'),
    h('div', { class: 'hero-actions' }, h('a', { class: 'btn btn-primary btn-big', href: '#shelf' }, 'Pick a game'), h('a', { class: 'btn btn-big', href: '/table.html' }, 'Start a table')),
  );
  const why = h(
    'section',
    { class: 'reasons', 'aria-labelledby': 'why-h' },
    h('h2', { id: 'why-h' }, 'Why games stay on the shelf, and what Ludidux does about it'),
    h('ul', { class: 'reason-list' }, ...reasons.map(reasonCard)),
  );
  const how = h(
    'section',
    { class: 'how', 'aria-labelledby': 'how-h' },
    h('h2', { id: 'how-h' }, 'How a game night works'),
    h('ol', { class: 'steps' }, ...steps.map(([t, d]) => h('li', {}, h('h3', {}, t), h('p', {}, d)))),
  );
  const makers = h(
    'section',
    { id: 'makers', class: 'makers', 'aria-labelledby': 'makers-h' },
    h('h2', { id: 'makers-h' }, 'For game designers and the curious'),
    h('p', { class: 'section-lede' }, 'The same engine is a designer’s workbench: write the rules once, play thousands of games in seconds, and see where the rules are unclear or unbalanced.'),
    h(
      'ul',
      { class: 'maker-links' },
      h('li', {}, h('a', { href: '/workbench.html' }, 'Workbench'), ' build a game, check its health, settle unclear rules'),
      h('li', {}, h('a', { href: '/box.html' }, 'Designer’s Delight Box'), ' cards, pieces and meeples in ten colours to make a new game from'),
      h('li', {}, h('a', { href: '/maps.html' }, 'Map layout editor'), ' lay out map tiles for a scenario'),
      h('li', {}, h('a', { href: '/import.html' }, 'Bring a game in'), ' photograph or type in the cards and tiles of a game you own'),
      h('li', {}, h('a', { href: '/engine.html' }, 'Engine room'), ' the bare engine: any game seen from any seat, and mass playouts'),
      h('li', {}, h('a', { href: 'https://github.com/FrunkQ/Ludidux' }, 'Source on GitHub')),
    ),
  );
  const foot = h(
    'footer',
    { class: 'site-foot' },
    h('p', {}, 'Rule packs hold the rules only: no names, text or art from published games. Traditional games come with our own drawn cards and boards.'),
    h('p', {}, h('a', { href: '/about.html' }, 'About and credits'), ' · © Sublime Technologies Limited'),
  );
  return [nav, h('main', { class: 'home' }, hero, why, shelfSection(), how, makers), foot, dialog];
}

document.body.replaceChildren(...page());

// A link may open a box straight away (?game=chess).
const asked = new URLSearchParams(location.search).get('game');
const hit = asked && boxes.find((b) => b.key === asked || b.pack.id === asked || b.pack.id === `ldx.${asked}`);
if (hit) openBox(hit);
