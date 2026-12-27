// The example player: a scripted piece of a real game on the real table view
// (renderView), with the pieces sliding from where they were to where they are.
// Nothing here knows any game: what moved comes from the engine's log (see
// ../examples.ts). Where the device asks for less motion, each step is a still.

import type { GamePack, SeatView } from '@ludidux/core';
import { bundled, type Example } from '@ludidux/library';
import { runExample, type Beat, type ExampleRun, type StepRun } from '../examples.js';
import { squareStyle } from './board.js';
import { h, inColours, renderView } from './render.js';

const SLIDE = 520, GAP = 180, LOOK = 1100;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Time to read a caption before the next step plays. */
const readFor = (s: string) => Math.max(2200, 900 + s.split(/\s+/).length * 260);

export function exampleEl(pack: GamePack, ex: Example, playNow = false, colours?: Record<string, string>): HTMLElement {
  // At a table the example wears the players' own colours, in the pictures and the words.
  const seats = Array.from({ length: Object.keys(ex.names).length }, (_, i) => `s${i + 1}`);
  const words = inColours(pack.id, seats, colours);
  const names = Object.fromEntries(Object.entries(ex.names).map(([s, n]) => [s, words(n)]));
  let run: ExampleRun | null = null;
  let at = 0;
  let playing = false;
  let token = 0; // a newer action cancels whatever is running
  const stage = h('div', { class: 'ex-stage' });
  const say = h('p', { class: 'ex-say', 'aria-live': 'polite' });
  const count = h('span', { class: 'ex-count' });
  const board = bundled(pack.id)?.board;
  const button = (label: string, title: string, fn: () => void) => {
    const b = h('button', { 'aria-label': title, title }, label);
    b.onclick = fn;
    return b;
  };
  const again = button('↺', 'Start again', () => void go(0, true, playing));
  const back = button('◀', 'Step back', () => void go(at - 1, false, false));
  const play = button('▶ Play', 'Play', () => {
    if (playing) return pause();
    const end = at === ex.steps.length - 1;
    void go(end ? 0 : at === 0 ? 0 : at + 1, true, true);
  });
  const next = button('▶|', 'Step forward', () => void go(at + 1, true, false));
  const root = h('figure', { class: 'example', 'aria-label': `Example: ${ex.title}` },
    h('figcaption', {}, words(ex.title)), stage, say, h('div', { class: 'ex-controls' }, again, back, play, next, count));

  function controls() {
    count.textContent = `${at + 1} of ${ex.steps.length}`;
    back.disabled = at === 0;
    next.disabled = at === ex.steps.length - 1;
    play.textContent = playing ? '❚❚ Pause' : '▶ Play';
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    play.title = playing ? 'Pause' : 'Play';
  }
  function pause() {
    playing = false;
    token++;
    if (run) draw(run.steps[at].rest, run.steps[at], true); // finish the step at once
    controls();
  }

  /** Draw one view; at the end of a step, light up what the caption is about. */
  function draw(v: SeatView, step: StepRun, rest: boolean) {
    const el = renderView({ ...v, prompts: [], waiting: [] }, { names, colours });
    // Places the viewer chooses from: what may not be chosen there is dimmed.
    const from = new Set(Object.entries(v.zones).filter(([, z]) => z.items?.some((i) => !('hidden' in i) && step.can?.includes(i.id))).map(([id]) => id));
    for (const c of el.querySelectorAll<HTMLElement>('[data-comp]')) {
      const id = c.dataset.comp!;
      if (rest && step.can?.includes(id)) c.classList.add('ex-can');
      else if (rest && !board && from.has(c.closest<HTMLElement>('[data-zone]')?.dataset.zone ?? '')) c.classList.add('ex-cannot');
      if (rest && step.lit.includes(id)) c.classList.add('ex-lit');
      const zone = c.closest<HTMLElement>('[data-zone]');
      if (step.by[id] && zone && !zone.dataset.zone!.includes('@')) c.append(h('span', { class: 'ex-by' }, names[step.by[id]] ?? step.by[id]));
    }
    const drawn = board && el.querySelector('.lib-board');
    if (rest && drawn) {
      const under = drawn.querySelector('.lib-sq'); // marks lie under the pieces, targets over them
      for (const sq of step.squares) drawn.insertBefore(h('div', { class: 'ex-square', style: squareStyle(board, sq) }), under);
      for (const sq of step.targets) drawn.append(h('div', { class: 'ex-target', style: squareStyle(board, sq) }));
    }
    stage.replaceChildren(el);
  }

  const boxes = () => {
    const m = new Map<string, DOMRect>();
    for (const c of stage.querySelectorAll<HTMLElement>('[data-comp]')) m.set(c.dataset.comp!, c.getBoundingClientRect());
    for (const z of stage.querySelectorAll<HTMLElement>('[data-zone]')) m.set(`zone ${z.dataset.zone}`, (z.querySelector('.zone-items') ?? z).getBoundingClientRect());
    return m;
  };

  /** Draw the next picture, then slide everything that is not where it was. */
  async function slide(b: Beat, step: StepRun, last: boolean) {
    const was = boxes();
    draw(b.view, step, last);
    const moves: Animation[] = [];
    const from = (el: HTMLElement, r0: DOMRect, own: boolean) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      // Out of a face-down hand a card has no place of its own: start at the middle of the zone.
      const dx = own ? r0.left - r.left : r0.left + r0.width / 2 - r.left - r.width / 2;
      const dy = own ? r0.top - r.top : r0.top + r0.height / 2 - r.top - r.height / 2;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      const scale = own ? r0.width / r.width : 0.5;
      moves.push(el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${scale})`, transformOrigin: own ? '0 0' : '50% 50%', zIndex: 5 }, { transform: 'none', transformOrigin: own ? '0 0' : '50% 50%', zIndex: 5 }], { duration: SLIDE, easing: 'cubic-bezier(.3,.1,.2,1)' }));
    };
    for (const c of stage.querySelectorAll<HTMLElement>('[data-comp]')) {
      const id = c.dataset.comp!;
      const r0 = was.get(id);
      const f = b.flights.find((x) => x.comp === id);
      if (r0?.width) from(c, r0, true);
      else if (f && was.has(`zone ${f.from}`)) from(c, was.get(`zone ${f.from}`)!, false);
    }
    // Face-down arrivals have no id: slide the newest backs in the zone they went to.
    const hidden = b.flights.filter((f) => !f.comp || !stage.querySelector(`[data-comp="${CSS.escape(f.comp)}"]`));
    if (b.to && hidden.length) {
      const backs = [...stage.querySelectorAll<HTMLElement>(`[data-zone="${CSS.escape(b.to)}"] .comp:not([data-comp])`)].slice(-hidden.length);
      backs.forEach((c, i) => {
        const r0 = was.get(hidden[i].comp) ?? was.get(`zone ${hidden[i].from}`);
        if (r0) from(c, r0, false);
      });
    }
    if (b.op === 'counter') for (const c of stage.querySelectorAll<HTMLElement>('.counters')) moves.push(c.animate([{ transform: 'scale(1.25)' }, { transform: 'none' }], { duration: SLIDE }));
    await Promise.all(moves.map((m) => m.finished.catch(() => undefined)));
  }

  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

  /** Go to a step, playing its moves or just showing how it ends, and on through the rest when asked. */
  async function go(to: number, animate: boolean, on: boolean) {
    const mine = ++token;
    run ??= runExample(pack, ex);
    playing = on;
    for (let i = Math.max(0, Math.min(ex.steps.length - 1, to)); ; i++) {
      at = i;
      const step = run.steps[i];
      say.textContent = words(step.say);
      controls();
      if (animate && !still() && step.beats.length) {
        draw(i ? run.steps[i - 1].rest : run.start, step, false);
        for (const [k, b] of step.beats.entries()) {
          await slide(b, step, k === step.beats.length - 1);
          if (mine !== token) return;
          // What just landed is about to be swept away (a finished trick): leave time to see it.
          const next = step.beats[k + 1];
          await wait(next && b.to && next.flights.some((f) => f.from === b.to) ? LOOK : GAP);
          if (mine !== token) return;
        }
      }
      draw(step.rest, step, true);
      if (!playing || i === ex.steps.length - 1) break;
      await wait(readFor(step.say));
      if (mine !== token) return;
    }
    playing = false;
    controls();
  }

  root.addEventListener('example-stop', () => {
    playing = false;
    token++;
  });
  if (playNow) requestAnimationFrame(() => void go(0, true, true));
  else {
    // A page full of examples only runs the ones scrolled into view, resting on their first step.
    controls();
    say.textContent = words(ex.steps[0].say);
    const seen = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      if (!run) void go(0, false, false);
    }, { rootMargin: '300px' });
    seen.observe(root);
  }
  return root;
}
