// The rules at the reader's level: beginner, regular or advanced. The choice is
// remembered on the device and shared by the Learn pages and the Rules panel.
// Paragraphs with an example carry a player (see example.ts).

import type { GamePack } from '@ludidux/core';
import type { Example, Learn, Level } from '@ludidux/library';
import { exampleEl } from './example.js';
import { h, inColours } from './render.js';
import '../levels.css';

const KEY = 'ludidux.rules.level';
const LEVELS: { id: Level; label: string; who: string }[] = [
  { id: 'beginner', label: 'Beginner', who: 'New to this kind of game: the goal first, one idea at a time.' },
  { id: 'regular', label: 'Regular', who: 'Every rule in order, in plain words.' },
  { id: 'advanced', label: 'Advanced', who: 'A few lines to remind you before you play.' },
];

export function readLevel(): Level {
  const v = localStorage.getItem(KEY);
  return LEVELS.some((l) => l.id === v) ? (v as Level) : 'regular';
}

/** What a rule of the pack says at the reader's level (nothing for games without written levels). */
export function ruleInWords(learn: Learn | undefined, rule: string): string[] {
  if (!learn?.levels || !rule) return [];
  return learn.levels[readLevel()].flatMap((s) => s.paras).filter((p) => p.covers.some((c) => c.split('.')[0] === rule)).map((p) => p.text);
}

export interface ReaderOptions {
  /** Beginner examples stand open on the page (a Learn page); otherwise every example opens on a tap (a narrow panel). */
  inline?: boolean;
  /** The seats at this table and the colours their players picked: words and examples follow them. */
  table?: { seats: string[]; colours?: Record<string, string> };
}

export function levelsReader(pack: GamePack, learn: Learn, o: ReaderOptions): HTMLElement {
  const root = h('div', { class: 'levels' });
  const words = o.table ? inColours(pack.id, o.table.seats, o.table.colours) : (t: string) => t;
  const body = h('div', { class: 'levels-body' });
  const who = h('p', { class: 'levels-who' });
  const bar = h('div', { class: 'levels-bar', role: 'group', 'aria-label': 'How the rules are written' });
  const byId = new Map((learn.examples ?? []).map((e) => [e.id, e]));

  const example = (ex: Example, open: boolean): HTMLElement => {
    if (open) return exampleEl(pack, ex, false, o.table?.colours);
    const slot = h('div', { class: 'ex-slot' });
    const said = words(ex.title);
    const title = `${said.charAt(0).toLowerCase()}${said.slice(1)}`;
    const b = h('button', { class: 'ex-open', 'aria-expanded': 'false' }, `▶ Show me: ${title}`);
    let el: HTMLElement | null = null;
    b.onclick = () => {
      if (el) {
        el.dispatchEvent(new Event('example-stop'));
        el.remove();
        el = null;
      } else slot.append((el = exampleEl(pack, ex, true, o.table?.colours)));
      b.setAttribute('aria-expanded', String(!!el));
      b.textContent = el ? `Hide: ${title}` : `▶ Show me: ${title}`;
    };
    slot.append(b);
    return slot;
  };

  const draw = (level: Level) => {
    body.querySelectorAll('.example').forEach((e) => e.dispatchEvent(new Event('example-stop')));
    for (const b of bar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.level === level));
    who.textContent = LEVELS.find((l) => l.id === level)!.who;
    const sections = learn.levels![level];
    const shown = new Set<string>();
    body.replaceChildren(
      ...sections.map((s) =>
        h('section', {}, h('h3', {}, s.heading), ...s.paras.flatMap((p) => {
          const ex = p.example ? byId.get(p.example) : undefined;
          if (ex) shown.add(ex.id);
          return [h('p', {}, words(p.text)), ex ? example(ex, !!o.inline && level === 'beginner') : null];
        })),
      ),
    );
    const rest = [...byId.values()].filter((e) => !shown.has(e.id));
    if (rest.length) body.append(h('details', { class: 'levels-more' }, h('summary', {}, `Animated examples (${rest.length})`), ...rest.map((e) => example(e, false))));
  };

  for (const l of LEVELS) {
    const b = h('button', { 'data-level': l.id }, l.label);
    b.onclick = () => {
      localStorage.setItem(KEY, l.id);
      draw(l.id);
    };
    bar.append(b);
  }
  root.append(bar, who, body);
  draw(readLevel());
  return root;
}
