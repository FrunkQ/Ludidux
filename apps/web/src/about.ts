// About page: a short note on who we are and where to find us, then credits for
// everything the site uses. The software list comes from credits.json, which the
// build writes from the bundle itself (see credits-plugin.ts).

import { liveLinks } from './site-links.js';

type Kid = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}
const link = (href: string, text: string) => h('a', { href }, text);

interface Credit { name: string; version: string; license: string; author?: string; homepage?: string; text?: string }

/** Things we use that are not npm packages inside the bundle. */
const OUTSIDE: { name: string; what: string; license: string; by: string; url: string }[] = [
  { name: 'PeerJS server', what: 'the free public server that introduces phones to the table, so they can talk to each other directly', license: 'MIT', by: 'the PeerJS team', url: 'https://peerjs.com' },
  { name: 'Tesseract OCR engine', what: 'reads text from card photos on the import page, loaded only when you use it', license: 'Apache 2.0', by: 'the Tesseract OCR contributors', url: 'https://github.com/tesseract-ocr/tesseract' },
  { name: 'Tesseract English language data', what: 'the trained data the text reader uses, loaded with it', license: 'Apache 2.0', by: 'the Tesseract OCR contributors', url: 'https://github.com/tesseract-ocr/tessdata_fast' },
  { name: 'Vite and TypeScript', what: 'the tools the site is built with; Vite adds a few lines of its own code to every page', license: 'MIT / Apache 2.0', by: 'the Vite team and Microsoft', url: 'https://vite.dev' },
  { name: 'jsDelivr', what: 'the free file service the text reader and its data are fetched from', license: 'service', by: 'jsDelivr', url: 'https://www.jsdelivr.com' },
];

function support(): HTMLElement {
  const links = liveLinks();
  if (!links.length) return h('p', { class: 'support-soon' }, 'Community and support links are on their way.');
  return h(
    'div',
    { class: 'support' },
    ...links.map((l) => h('a', { href: l.url, rel: 'noopener' }, h('strong', {}, l.label), h('span', {}, l.blurb))),
  );
}

function softwareList(list: Credit[]): HTMLElement {
  return h(
    'ul',
    { class: 'credit-list' },
    ...list.map((c) =>
      h(
        'li',
        {},
        c.homepage ? h('a', { href: c.homepage, rel: 'noopener' }, c.name) : h('strong', {}, c.name),
        ` ${c.version}`,
        h('span', { class: 'lic' }, c.license),
        c.author ? h('div', { class: 'by' }, `by ${c.author}`) : null,
        c.text ? h('details', {}, h('summary', {}, 'Licence text'), h('pre', {}, c.text)) : null,
      ),
    ),
  );
}

async function software(): Promise<HTMLElement> {
  const box = h('div', {});
  try {
    const res = await fetch('/credits.json');
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { packages: Credit[] };
    box.append(softwareList(data.packages));
  } catch {
    box.append(h('p', { class: 'support-soon' }, 'The list is made when the site is built, so it is missing on a development copy. Run a build to see it.'));
  }
  return box;
}

function page(): Node[] {
  const nav = h(
    'header',
    { class: 'site-head' },
    h('a', { class: 'wordmark', href: '/' }, 'Ludidux'),
    h('nav', { 'aria-label': 'Main' }, link('/#shelf', 'Game shelf'), link('/learn.html', 'Learn to play'), link('/import.html', 'Bring a game in'), link('/#makers', 'For game designers')),
  );
  const intro = h(
    'section',
    { class: 'about-intro', 'aria-labelledby': 'about-h' },
    h('h1', { id: 'about-h' }, 'About Ludidux'),
    h('p', {}, 'Ludidux gets games off the shelf and on the table. It runs the rules, deals the cards and keeps the score, on a shared screen with everyone’s hand on their own phone. It is made by Sublime Technologies Limited.'),
    support(),
  );
  const ours = h(
    'section',
    { 'aria-labelledby': 'ours-h' },
    h('h2', { id: 'ours-h' }, 'Credits'),
    h('h3', {}, 'Made by us'),
    h('p', {}, 'The rules engine, the rule packs, the playing cards, chess pieces, boards, box art and site icon are our own work. Rule packs hold rules only: no names, text or art from published games.'),
    h('h3', {}, 'Services and data the site uses'),
    h(
      'ul',
      { class: 'credit-list' },
      ...OUTSIDE.map((o) => h('li', {}, h('a', { href: o.url, rel: 'noopener' }, o.name), h('span', { class: 'lic' }, o.license), h('div', { class: 'by' }, `${o.what}; by ${o.by}`))),
    ),
  );
  const soft = h(
    'section',
    { 'aria-labelledby': 'soft-h' },
    h('h3', { id: 'soft-h' }, 'Open source software inside the site'),
    h('p', {}, 'Listed automatically from what the site is built with, with each licence in full. Thank you to everyone who wrote and shares these.'),
  );
  void software().then((list) => soft.append(list));
  const ownLicence = h(
    'section',
    { 'aria-labelledby': 'lic-h' },
    h('h3', { id: 'lic-h' }, 'Ludidux’s own licence'),
    h('p', {}, 'Ludidux’s source is public, but no licence has been granted yet. See ', link('https://github.com/FrunkQ/Ludidux/blob/main/LICENSING.md', 'the licensing note'), '.'),
  );
  const foot = h('footer', { class: 'site-foot' }, h('p', {}, '© Sublime Technologies Limited'));
  return [nav, h('main', { class: 'about' }, intro, ours, soft, ownLicence), foot];
}

document.body.replaceChildren(...page());
