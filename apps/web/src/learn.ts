// Learn to play: the public domain games that ship with Ludidux (packages/library).
// For each game: what it is in one paragraph, the rules in plain words, small
// lessons drawn with the game's own pieces, and strategy in three layers (a
// long-term plan, medium-term goals, what to check each turn), then play it.

import { library, type BundledGame, type Lesson } from '@ludidux/library';
import { packs } from './packs.js';
import { h } from './ui/render.js';
import { cardFaceSvg, cardName, registerStandardDecks } from './ui/cards.js';
import { levelsReader } from './ui/levels.js';

registerStandardDecks(Object.values(packs));

const app = document.getElementById('app')!;
const M = 36, SQ = 100;

/** Registry short name for a rule pack id, if the pack is in this build. */
const shortName = (id: string) => Object.keys(packs).find((k) => packs[k].id === id);

/** Card games: labelled rows of cards, the ones the lesson is about lit up. */
function cardRows(lesson: Lesson): HTMLElement {
  const lit = new Set(lesson.lit ?? []);
  return h('div', { class: 'learn-cards' }, ...(lesson.cards ?? []).map((row) =>
    h('div', { class: 'learn-card-row' }, h('span', { class: 'learn-card-label' }, row.label), ...row.slots.map((slot) => {
      const c = h('div', { class: `pcard learn-card${lit.has(slot) ? ' lit' : ''}`, role: 'img', 'aria-label': `${cardName(slot)}${lit.has(slot) ? ' (can be played)' : ''}` });
      c.innerHTML = cardFaceSvg(slot);
      return c;
    }))));
}

function diagram(g: BundledGame, lesson: Lesson): HTMLElement {
  if (!lesson.position || !g.board) return cardRows(lesson);
  const b = g.board;
  const W = b.w * SQ + 2 * M, H = b.h * SQ + 2 * M;
  const box = (sq: string) => {
    const x = sq.charCodeAt(0) - 97, y = Number(sq.slice(1)) - 1;
    return `left:${((M + x * SQ) / W) * 100}%;top:${((M + (b.h - 1 - y) * SQ) / H) * 100}%;width:${(SQ / W) * 100}%;height:${(SQ / H) * 100}%`;
  };
  const root = h('div', { class: 'lib-board learn-board', style: `aspect-ratio:${W} / ${H}`, role: 'img', 'aria-label': `${lesson.title}: ${lesson.position!.map(([k, sq]) => `${k.split('/').pop()!.replace('.svg', '').replace('-1', ' (light)').replace('-2', ' (dark)')} on ${sq}`).join(', ')}` });
  const pic = h('div', { class: 'lib-board-pic' });
  pic.innerHTML = g.art[b.art];
  root.append(pic);
  for (const sq of lesson.marks ?? []) root.append(h('div', { class: 'learn-mark', style: box(sq) }));
  for (const [key, sq] of lesson.position!) {
    const p = h('div', { class: 'lib-sq', style: box(sq) });
    p.innerHTML = g.art[key] ?? '';
    root.append(p);
  }
  return root;
}

function list(items: string[]): HTMLElement {
  return h('ul', {}, ...items.map((t) => h('li', {}, t)));
}

function gamePage(id: string, g: BundledGame) {
  const l = g.learn!;
  const short = shortName(id);
  const play = short
    ? h('p', { class: 'learn-play' }, h('a', { href: `/mockup.html?pack=${short}`, class: 'learn-button' }, `Play ${g.title} now`), ' every seat on one screen, or start a ', h('a', { href: '/table.html' }, 'table'), ' and join from phones.')
    : h('p', { class: 'learn-play' }, 'The rule pack for this game is not in this build yet.');
  const tabs = ['Rules', 'Lessons', 'Strategy'];
  const panes: HTMLElement[] = [
    short && l.levels
      ? h('section', { class: 'learn-pane' }, levelsReader(packs[short], l, { inline: true }))
      : h('section', { class: 'learn-pane' }, ...l.rules.flatMap((s) => [h('h3', {}, s.heading), list(s.lines)])),
    h('section', { class: 'learn-pane' }, ...l.lessons.map((ls) => h('article', { class: `lesson${ls.position ? '' : ' card-lesson'}` }, diagram(g, ls), h('div', {}, h('h3', {}, ls.title), h('p', { class: 'idea' }, ls.idea), h('p', {}, ls.text))))),
    h(
      'section',
      { class: 'learn-pane' },
      h('p', { class: 'source' }, l.strategy.source),
      h('h3', {}, 'Long-term plan'), h('p', { class: 'layer' }, 'What wins games. Changes once or twice a game, if at all.'), list(l.strategy.longTerm),
      h('h3', {}, 'Medium-term goals'), h('p', { class: 'layer' }, 'Two or three at a time; they shift as the game moves on.'), list(l.strategy.mediumTerm),
      h('h3', {}, 'Every turn'), h('p', { class: 'layer' }, 'Checks before each move.'), list(l.strategy.eachTurn),
      h('h3', {}, 'Common mistakes'), list(l.strategy.mistakes),
    ),
  ];
  const bar = h('div', { class: 'learn-tabs', role: 'tablist' });
  const show = (i: number) => {
    panes.forEach((p, j) => (p.hidden = i !== j));
    bar.querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-selected', String(i === j)));
  };
  tabs.forEach((t, i) => {
    const b = h('button', { role: 'tab' }, t);
    b.onclick = () => show(i);
    bar.append(b);
  });
  show(0);
  app.replaceChildren(
    h('p', {}, h('a', { href: '/learn.html' }, 'All games')),
    h('h1', {}, g.title),
    h('p', { class: 'lede' }, l.quick),
    play,
    bar,
    ...panes,
  );
  document.title = `Ludidux: learn ${g.title}`;
}

function index() {
  const games = Object.entries(library).filter(([, g]) => g.learn);
  app.replaceChildren(
    h('h1', {}, 'Learn to play'),
    h('p', { class: 'lede' }, 'Traditional games that come with Ludidux, with our own drawn boards and pieces. Each has the rules in plain words, short lessons and a strategy guide, and you can play straight away.'),
    h('ul', { class: 'learn-index' }, ...games.map(([id, g]) => h('li', {}, h('a', { href: `/learn.html?game=${encodeURIComponent(id.replace(/^ldx\./, ''))}` }, g.title), ` · ${g.learn!.lessons.length} lessons`))),
  );
}

const want = new URLSearchParams(location.search).get('game');
const hit = want ? Object.entries(library).find(([id, g]) => id === `ldx.${want}` && g.learn) : undefined;
if (hit) gamePage(hit[0], hit[1]);
else index();
