// A card spread for bundled patience games (packages/library): piles and fanned
// columns in rows, drawn with the standard card art. Tap a card to pick it up (it
// and the cards on it), then tap where it goes; tap the stock to draw. Every tap
// maps to one of the prompt's legal answers, so the rules stay in the pack. The
// prompt's buttons stay below for keyboard and switch input.

import type { Json } from '@ludidux/graph';
import type { CompView, HiddenView, Prompt, SeatView } from '@ludidux/core';
import type { SpreadSpec } from '@ludidux/library';
import { cardBackSvg, cardFaceSvg, cardName } from './cards.js';
import type { RenderOptions } from './render.js';

function el(tag: string, cls: string, attrs: Record<string, string> = {}): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

const face = (c: CompView | HiddenView) => {
  const d = el('div', 'pcard sp-card', { role: 'img', 'aria-label': 'hidden' in c ? 'face-down card' : cardName(c.slot) });
  d.innerHTML = 'hidden' in c ? cardBackSvg(0) : cardFaceSvg(c.slot);
  return d;
};

/** Zones the spread draws (so the generic renderer leaves them out). */
export const spreadZones = (spec: SpreadSpec): Set<string> =>
  new Set(spec.rows.flat().flatMap((c) => (c.under ? [c.zone, c.under] : [c.zone])));

/** A picked-up card survives re-renders only while the same game state is shown. */
let held: { zone: string; index: number } | null = null;

export function spreadEl(view: SeatView, spec: SpreadSpec, o: RenderOptions): HTMLElement {
  const p: Prompt | undefined = view.prompts[0];
  const legal = new Set((p?.options ?? []).map((x) => JSON.stringify(x)));
  const answer = (code: string | undefined): boolean => {
    if (!p || !code || !legal.has(JSON.stringify(code))) return false;
    held = null;
    o.onChoose?.(p, code as Json);
    return true;
  };
  const root = el('div', 'spread');
  const draw = () => {
    root.replaceChildren();
    for (const row of spec.rows) {
      const r = el('div', 'sp-row');
      for (const cell of row) {
        const z = view.zones[cell.zone];
        const items = z?.items ?? [];
        const box = el('div', `sp-cell sp-${cell.show}`, { 'data-zone': cell.zone });
        if (cell.label) box.append(Object.assign(el('div', 'sp-label'), { textContent: cell.label }));
        const pile = el('div', 'sp-pile');
        if (cell.under) {
          const u = view.zones[cell.under];
          for (let i = 0; i < (u?.count ?? 0); i++) pile.append(face({ hidden: true } as HiddenView));
        }
        if (cell.show === 'top') {
          const t = items.at(-1);
          if (t) pile.append(face(t));
          if (cell.zone === 'stock' && z) pile.append(Object.assign(el('span', 'sp-count'), { textContent: String(z.count) }));
        } else
          items.forEach((c, i) => {
            const f = face(c);
            if (held && held.zone === cell.zone && i >= held.index) f.classList.add('held');
            f.onclick = (e) => {
              e.stopPropagation();
              if (held && held.zone !== cell.zone && answer(spec.tap(held, cell.zone))) return;
              held = held && held.zone === cell.zone && held.index === i ? null : { zone: cell.zone, index: i };
              draw();
            };
            pile.append(f);
          });
        if (!pile.childElementCount) pile.append(el('div', 'sp-empty'));
        // Tapping a pile: the stock draws; elsewhere it is a destination, or picks up the waste's top card.
        box.onclick = () => {
          for (const code of spec.tapOne?.(cell.zone) ?? []) if (answer(code)) return;
          if (held && answer(spec.tap(held, cell.zone))) return;
          if (cell.show === 'top' && items.length && cell.zone === 'waste') {
            held = held?.zone === 'waste' ? null : { zone: 'waste', index: items.length - 1 };
            draw();
          }
        };
        if (cell.show === 'top' && held?.zone === cell.zone) box.classList.add('held');
        box.append(pile);
        r.append(box);
      }
      root.append(r);
    }
  };
  draw();
  return root;
}
