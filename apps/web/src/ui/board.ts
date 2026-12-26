// A drawn square board for bundled games (packages/library): the board picture,
// the pieces on their squares, and click-to-move. Tap a piece that can move, its
// targets light up, tap a target to answer the prompt. A move with an extra choice
// (a pawn's promotion) asks which piece. The prompt's own buttons stay below, so
// keyboard, gamepad and switch input still reach every legal move.

import type { Json } from '@ludidux/graph';
import type { CompView, Prompt, ZoneView } from '@ludidux/core';
import type { BoardSpec } from '@ludidux/library';
import type { RenderOptions } from './render.js';

const M = 36, SQ = 100;

function el(tag: string, cls: string, attrs: Record<string, string> = {}): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

const sqName = ([x, y]: [number, number]) => `${String.fromCharCode(97 + x)}${y + 1}`;

interface Move { p: Prompt; choice: Json; to: [number, number]; extra?: string }

/** Where a square sits on the drawn board, as CSS percentages (a1 bottom left). */
export function squareStyle(spec: BoardSpec, sq: string): string {
  const W = spec.w * SQ + 2 * M, H = spec.h * SQ + 2 * M;
  const x = sq.charCodeAt(0) - 97, y = Number(sq.slice(1)) - 1;
  return `left:${((M + x * SQ) / W) * 100}%;top:${((M + (spec.h - 1 - y) * SQ) / H) * 100}%;width:${(SQ / W) * 100}%;height:${(SQ / H) * 100}%`;
}

export function boardEl(z: ZoneView, spec: BoardSpec, art: Record<string, string>, prompts: Prompt[], o: RenderOptions, svgFor: (c: CompView) => string | undefined, viewer = ''): HTMLElement {
  // The second player sees the board turned round, their own pieces nearest them.
  const flip = !!spec.flipFor?.includes(viewer) && !!spec.artFlipped;
  const W = spec.w * SQ + 2 * M, H = spec.h * SQ + 2 * M;
  // Percent box of a square, a1 at the bottom left.
  const place = (e: HTMLElement, [x0, y0]: [number, number]) => {
    const x = flip ? spec.w - 1 - x0 : x0, y = flip ? spec.h - 1 - y0 : y0;
    e.style.left = `${((M + x * SQ) / W) * 100}%`;
    e.style.top = `${((M + (spec.h - 1 - y) * SQ) / H) * 100}%`;
    e.style.width = `${(SQ / W) * 100}%`;
    e.style.height = `${(SQ / H) * 100}%`;
  };
  const root = el('div', 'lib-board', { style: `aspect-ratio:${W} / ${H}` });
  const pic = el('div', 'lib-board-pic', { 'aria-hidden': 'true' });
  pic.innerHTML = art[flip ? spec.artFlipped! : spec.art] ?? '';
  root.append(pic);

  // Moves by starting square.
  const moves = new Map<string, Move[]>();
  if (spec.moveSquares)
    for (const p of prompts)
      for (const choice of p.options) {
        const m = spec.moveSquares(choice);
        if (!m) continue;
        const k = sqName(m.from);
        moves.set(k, [...(moves.get(k) ?? []), { p, choice, to: m.to, extra: m.extra }]);
      }

  const marks: HTMLElement[] = [];
  const clear = () => {
    for (const m of marks.splice(0)) m.remove();
    root.querySelectorAll('.lib-sq.picked').forEach((e) => e.classList.remove('picked'));
  };
  const choose = (list: Move[]) => {
    if (list.length === 1) return o.onChoose?.(list[0].p, list[0].choice);
    // Several answers end on one square: ask which (e.g. promote to which piece).
    const ask = el('div', 'lib-extra', { role: 'group', 'aria-label': 'choose one' });
    place(ask, list[0].to);
    for (const m of list) {
      const b = el('button', 'lib-extra-opt choice', { 'aria-label': spec.extraName?.(m.extra ?? '') ?? String(m.extra) });
      b.textContent = spec.extraName?.(m.extra ?? '') ?? String(m.extra ?? '');
      b.onclick = () => o.onChoose?.(m.p, m.choice);
      ask.append(b);
    }
    marks.push(ask);
    root.append(ask);
  };
  const pick = (from: string, sq: HTMLElement) => {
    const wasPicked = sq.classList.contains('picked');
    clear();
    if (wasPicked) return;
    sq.classList.add('picked');
    const byTarget = new Map<string, Move[]>();
    for (const m of moves.get(from) ?? []) byTarget.set(sqName(m.to), [...(byTarget.get(sqName(m.to)) ?? []), m]);
    for (const [to, list] of byTarget) {
      const t = el('button', 'lib-target choice', { 'aria-label': `move ${from} to ${to}` });
      place(t, list[0].to);
      t.onclick = () => choose(list);
      marks.push(t);
      root.append(t);
    }
  };

  for (const item of z.items ?? []) {
    if ('hidden' in item || !item.at) continue;
    const c = item as CompView;
    const at: [number, number] = [c.at![0], c.at![1]];
    const from = sqName(at);
    const svg = svgFor(c);
    const can = moves.has(from);
    const hinted = can && !!o.hint && (moves.get(from) ?? []).some((m) => m.p.id === o.hint!.prompt && JSON.stringify(m.choice) === JSON.stringify(o.hint!.choice));
    const sq = el(can ? 'button' : 'div', `lib-sq${can ? ' movable choice' : ''}${hinted ? ' hint' : ''}`, { 'data-comp': c.id, 'aria-label': `${from}${can ? ', can move' : ''}` });
    place(sq, at);
    sq.innerHTML = svg ?? `<span class="big">${c.slot}</span>`;
    if (can) sq.onclick = () => pick(from, sq);
    root.append(sq);
  }
  return root;
}
