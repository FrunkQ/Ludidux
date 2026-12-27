// Generic renderers: any rule pack renders from its view with no game code.
// Zones render by shape, components from their catalogue attributes (rule
// packs carry no art), prompts become controls automatically. Every control
// that answers a prompt carries the class "choice", so any input plug-in can
// move between legal choices only.

import type { Json } from '@ludidux/graph';
import { ownerSeat, type BoxColour, type CompView, type HiddenView, type Prompt, type SeatView, type ZoneView } from '@ludidux/core';
import { arrangeable, BIN_COLOURS, enableDrag, type HandArranger } from './hand.js';
import { cardBackSvg, cardFaceSvg, cardName, deckIndex, isStandardCardSlot, isStandardCardType } from './cards.js';
import { boardEl } from './board.js';
import { spreadEl, spreadZones } from './spread.js';
import { bundled, colourHex, faceSvg, inPlayersColours, numberCardArt, numberCardName, pieceArt, seatColours, sideTitle } from '@ludidux/library';
import './own-pieces.js';
import { privateBack, privateFace } from './private-faces.js';

/** The pack being drawn (set by renderView; rendering is synchronous). */
let packId = '';
/** Who is looking (set by renderView). */
let viewerId = '';
/** The viewer's open prompts (set by renderView). */
let viewPrompts: Prompt[] = [];
/** Zones that belong to a component (agents on a space, cards tucked under a card), by host id: drawn inside the host (set by renderView). */
let riders = new Map<string, ZoneView[]>();
/** Every seat's colour at this table, no two alike (set by renderView). */
let inks: Record<string, BoxColour> = {};
let seatOrder: string[] = [];
/** The zone owner of each component on show, for pieces that take their owner's colour (set by renderView). */
let zoneOwners = new Map<string, string | null>();
const standard = (c: CompView | HiddenView) => isStandardCardType(packId, c.type) && ('hidden' in c || (!c.look && isStandardCardSlot(c.slot)));

/** The colours of a table: what the players picked, made different, with the game's usual ones for seats that picked none. */
export const tableColours = (pack: string, seats: string[], picked?: Record<string, string>) => seatColours(seats, picked, bundled(pack)?.sides?.colours);
/** Rules text in this table's colours. */
export const inColours = (pack: string, seats: string[], picked?: Record<string, string>) => {
  const by = tableColours(pack, seats, picked);
  return (text: string) => inPlayersColours(text, bundled(pack)?.sides, seats.map((s) => by[s]));
};
const inkOf = (c: CompView): BoxColour | undefined => {
  const seat = ownerSeat(c, zoneOwners.get(c.id) ?? null, seatOrder);
  return seat ? inks[seat] : undefined;
};
const lookColour = (c: CompView): BoxColour | undefined => (c.look?.colour === 'owner' ? inkOf(c) : c.look?.colour);
/** The standard part a component's look names, drawn. */
function lookSvg(c: CompView): string | undefined {
  if (!c.look) return undefined;
  return c.look.std === 'number-card' ? numberCardArt(c.props) : pieceArt(c.look.std, lookColour(c), c.look.mark);
}
function svgIn(el: HTMLElement, svg: string): HTMLElement {
  el.innerHTML = svg;
  return el;
}

export interface RenderOptions {
  /** Called when the viewer picks a legal answer. */
  onChoose?: (prompt: Prompt, choice: Json) => void;
  /** Display names per seat, e.g. { s1: 'Alice' }. */
  names?: Record<string, string>;
  /** Seat colours chosen by players. */
  colours?: Record<string, string>;
  /** Large-scale layout for big screens or low vision. */
  large?: boolean;
  /** A suggested answer to mark (from a hint bot running on the device). */
  hint?: { prompt: string; choice: Json } | null;
  /** Lets the viewer drag and sort their own hand (display only; the game never sees it). */
  arrange?: HandArranger;
  /** Fold the other players' areas away behind a toggle (a seat screen; the table already shows them). */
  others?: { open: boolean; onToggle: (open: boolean) => void };
}

/** Choice controls carry their answer, so hints and tests can find them. */
function answerAttrs(p: Prompt, choice: Json, o: RenderOptions, cls: string): Record<string, string> {
  const key = `${p.id}|${JSON.stringify(choice)}`;
  const hinted = o.hint && `${o.hint.prompt}|${JSON.stringify(o.hint.choice)}` === key;
  return { class: `${cls}${hinted ? ' hint' : ''}`, 'data-answer': key };
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string | null | undefined)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined) e.append(k);
  return e;
}

const seatName = (seat: string, o: RenderOptions) => o.names?.[seat] ?? seat;

/** Plain words for a component, used for its label and for screen readers. */
export function describeComponent(c: CompView | HiddenView): string {
  if ('hidden' in c) return `face-down ${c.type}`;
  if (standard(c)) return cardName(c.slot);
  const named = bundled(packId)?.name?.(c.props);
  if (named) return inPlayersColours(named, bundled(packId)?.sides, seatOrder.map((s) => inks[s]));
  if (c.look?.std === 'number-card') return numberCardName(c.props) || c.type;
  if (c.look) return [lookColour(c), c.type].filter(Boolean).join(' ');
  const props = Object.entries(c.props).map(([k, v]) => `${k} ${v}`).join(', ');
  return `${c.type} ${c.slot}${props ? `: ${props}` : ''}`;
}

const svgFor = (c: CompView) => faceSvg(packId, c.props, bundled(packId)?.tint ? inkOf(c) : undefined) ?? lookSvg(c);

/** A legal answer reachable by clicking a card. */
interface Pick {
  p: Prompt;
  choice: Json;
}

/** How a component lies, the same for every kind (a tile is a thick card): turned, showing its back, tokens on it. */
function lie(el: HTMLElement, c: CompView | HiddenView): HTMLElement {
  if (c.turn) {
    const step = 'shape' in c && c.shape === 'hex' ? 60 : 'shape' in c && c.shape === 'triangle' ? 120 : 90;
    el.style.transform = `rotate(${c.turn * step}deg)`;
    el.dataset.turn = String(c.turn);
  }
  if ('side' in c && c.side) {
    el.dataset.side = String(c.side);
    el.append(h('span', { class: 'comp-side' }, c.side === 1 && c.shape !== 'die' ? 'back' : `face ${c.side + 1}`));
  }
  if (c.marks) el.append(h('span', { class: 'comp-marks' }, Object.entries(c.marks).map(([k, n]) => `${k} ×${n}`).join(' · ')));
  return el;
}

function componentEl(c: CompView | HiddenView, legal: Map<string, Pick>, o: RenderOptions): HTMLElement {
  if ('hidden' in c) {
    const mineBack = privateBack(packId, c.type);
    if (mineBack) return lie(h('div', { class: `comp ${c.type} back pcard own-art`, role: 'img', 'aria-label': describeComponent(c) }, h('img', { src: mineBack, alt: '' })), c);
    const back = h('div', { class: `comp ${c.type} back`, role: 'img', 'aria-label': describeComponent(c) });
    if (standard(c)) {
      back.classList.add('pcard');
      svgIn(back, cardBackSvg(deckIndex(packId, c.type)));
    }
    return lie(back, c);
  }
  const main = Object.values(c.props)[0];
  // The person's own picture of this card (from /import.html, on this device) comes first.
  const own = privateFace(packId, c.slot);
  const art = own || standard(c) ? undefined : svgFor(c);
  const card = c.look?.std === 'number-card' && !faceSvg(packId, c.props);
  const size = art ? bundled(packId)?.faceSize?.(c.props) : undefined;
  const el = own
    ? h('div', { class: `comp ${c.type} pcard own-art${c.faceUp ? ' face-up' : ''}`, role: 'img', 'aria-label': describeComponent(c), 'data-comp': c.id, title: describeComponent(c) }, h('img', { src: own, alt: '' }))
    : art
    ? svgIn(h('div', { class: `comp ${c.type} ${card ? `pcard${c.faceUp ? ' face-up' : ''}` : 'lib-piece'}`, role: 'img', 'aria-label': describeComponent(c), 'data-comp': c.id, title: describeComponent(c), ...(size ? { style: `width:${size[0]}rem;height:${size[1]}rem` } : {}) }), art)
    : standard(c)
    ? svgIn(h('div', { class: `comp ${c.type} pcard${c.faceUp ? ' face-up' : ''}`, role: 'img', 'aria-label': describeComponent(c), 'data-comp': c.id, title: cardName(c.slot) }), cardFaceSvg(c.slot))
    : h(
    'div',
    { class: `comp ${c.type}${c.faceUp ? ' face-up' : ''}`, role: 'img', 'aria-label': describeComponent(c), 'data-comp': c.id },
    h('span', { class: 'big' }, String(main ?? c.slot)),
    h('span', { class: 'props' }, Object.entries(c.props).slice(1).map(([k, v]) => `${k} ${v}`).join(' · ')),
    h('span', { class: 'slot' }, c.slot),
  );
  lie(el, c);
  const on = (riders.get(c.id) ?? []).filter((z) => z.items?.length);
  if (on.length) el.append(h('div', { class: 'riders' }, ...on.flatMap((z) => z.items!.map((i) => componentEl(i, legal, o)))));
  const hit = legal.get(c.id);
  if (hit) {
    const { p, choice } = hit;
    const btn = h('button', { ...answerAttrs(p, choice, o, 'comp-choice choice'), 'aria-label': `choose ${describeComponent(c)}` });
    btn.append(el);
    btn.onclick = () => o.onChoose?.(p, choice);
    return btn;
  }
  return el;
}

/** Zone id and shape on its element, for the rules helper's click-for-rules and zone outlines. */
const zoneData = (id: string, z: ZoneView): Record<string, string> => ({ 'data-zone': id, 'data-zone-name': z.name, 'data-zone-shape': z.shape });

function zoneEl(id: string, z: ZoneView, legal: Map<string, Pick>, legalZones: Map<string, Prompt>, o: RenderOptions): HTMLElement {
  const title = z.owner ? `${z.name} (${seatName(z.owner, o)})` : z.owners ? `${z.name} (${z.owners.map((x) => seatName(x, o)).join(' and ')})` : z.name;
  const body = h('div', { class: `zone-items shape-${z.shape}` });
  if (bundled(packId)?.quietZones?.includes(id)) {
    // Spare pieces and the box: folded away, one tap to look.
    const fold = h('details', { class: 'zone quiet-zone', ...zoneData(id, z) }, h('summary', {}, `${title} (${z.count})`));
    for (const item of z.items ?? []) fold.append(componentEl(item, legal, o));
    return fold;
  }
  const spec = bundled(packId)?.board;
  if (spec && spec.zone === id && z.items) {
    const art = bundled(packId)!.art;
    const head = h('div', { class: 'zone-head' }, h('span', {}, title), h('span', { class: 'count' }, String(z.count)));
    return h('section', { class: 'zone lib-board-zone', 'aria-label': title, ...zoneData(id, z) }, head, boardEl(z, spec, art, viewPrompts, o, svgFor, viewerId));
  }
  if (!z.items) body.append(h('span', { class: 'count-only' }, `${z.count} (size only)`));
  else if (z.shape === 'stack' && z.items.length > 1 && z.items.every((i) => 'hidden' in i)) {
    const pile = h('div', { class: `comp ${z.items[0].type} back stack`, role: 'img', 'aria-label': `${z.count} face-down` });
    if (standard(z.items[0])) {
      pile.classList.add('pcard');
      svgIn(pile, cardBackSvg(deckIndex(packId, z.items[0].type)));
      pile.append(h('span', { class: 'pile-count' }, String(z.count)));
    } else pile.append(h('span', { class: 'big' }, String(z.count)));
    body.append(pile);
  } else if (z.shape === 'grid' && z.items.length && z.items.every((i) => 'at' in i && i.at)) {
    // Grid zones lay components out by the first two numbers of their position; the rest (a rotation, a feature) shows in the label.
    const placed = z.items as CompView[];
    const minX = Math.min(...placed.map((c) => c.at![0])), minY = Math.min(...placed.map((c) => c.at![1]));
    body.classList.add('grid-board');
    for (const c of placed) {
      const el = componentEl(c, legal, o);
      el.style.gridColumn = String(c.at![0] - minX + 1);
      el.style.gridRow = String(c.at![1] - minY + 1);
      el.title = `${c.slot} at ${c.at!.join(',')}`;
      const extra = c.at!.slice(2);
      if (extra.length) el.querySelector('.slot')?.append(` /${extra.join(',')}`);
      body.append(el);
    }
  } else if (o.arrange && arrangeable(z, viewerId)) return handEl(id, z, title, legal, legalZones, o, o.arrange);
  else for (const item of z.items) body.append(componentEl(item, legal, o));
  const zoneChoice = legalZones.get(id);
  const head = h('div', { class: 'zone-head' }, h('span', {}, title), h('span', { class: 'count' }, String(z.count)));
  const el = h('section', { class: `zone${zoneChoice ? ' legal' : ''}`, 'aria-label': `${title}, ${z.count} items`, ...zoneData(id, z) }, head, body);
  if (zoneChoice) {
    const btn = h('button', answerAttrs(zoneChoice, id, o, 'choice zone-choice'), `choose ${z.name}`);
    btn.onclick = () => o.onChoose?.(zoneChoice, id);
    head.append(btn);
  }
  return el;
}

/** The viewer's own hand, in their own arrangement: bins they can set cards aside in, and a sort button. */
function handEl(id: string, z: ZoneView, title: string, legal: Map<string, Pick>, legalZones: Map<string, Prompt>, o: RenderOptions, arranger: HandArranger): HTMLElement {
  const items = z.items!;
  const lay = arranger.layout(id, items);
  const card = (c: CompView) => h('span', { class: 'hand-card', 'data-comp': c.id }, componentEl(c, legal, o));
  const body = h('div', { class: `zone-items hand shape-${z.shape}`, 'aria-label': `${title}, drag cards to arrange them` });
  body.append(h('div', { class: 'hand-group hand-main', 'data-group': '0' }, ...lay.main.map((run) => h('span', { class: 'hand-run' }, ...run.map(card)))));
  lay.bins.forEach((b, i) => {
    // A small swatch: tap it to pick a colour and, if wanted, type a title.
    const swatch = h('button', { class: 'bin-swatch', style: `background:${b.colour}`, title: 'Colour and title (optional)', 'aria-label': `bin colour${b.name ? `, ${b.name}` : ''}; change colour or title`, 'aria-expanded': 'false' });
    const title = b.name ? h('span', { class: 'bin-title' }, b.name) : null;
    const out = h('button', { class: 'bin-out', title: 'Put these cards back in your hand', 'aria-label': 'put these cards back in your hand' }, '×');
    out.onclick = () => arranger.disband(id, i);
    const edit = h('div', { class: 'bin-edit', hidden: '' });
    for (const c of BIN_COLOURS) {
      const pick = h('button', { class: `bin-pick${c === b.colour ? ' on' : ''}`, style: `background:${c}`, 'aria-label': `colour ${c}`, 'aria-pressed': String(c === b.colour) });
      pick.onclick = () => arranger.recolour(id, i, c);
      edit.append(pick);
    }
    const name = h('input', { class: 'bin-name', type: 'text', placeholder: 'title (optional)', 'aria-label': 'bin title, optional', maxlength: '24' }) as HTMLInputElement;
    name.value = b.name;
    name.onchange = () => {
      arranger.rename(id, i, name.value);
      arranger.onChange();
    };
    name.onkeydown = (e) => e.key === 'Enter' && name.blur();
    edit.append(name);
    swatch.onclick = () => {
      const open = edit.hidden;
      edit.hidden = !open;
      swatch.setAttribute('aria-expanded', String(open));
    };
    body.append(
      h('div', { class: 'hand-group hand-bin', 'data-group': String(i + 1), style: `--bin:${b.colour}` }, h('div', { class: 'bin-head' }, swatch, title, out), edit, h('span', { class: 'hand-run' }, ...b.cards.map(card))),
    );
  });
  const sort = h('button', { class: 'hand-sort', title: `Sorted: ${lay.current}. Press for ${lay.next}.`, 'aria-label': `Sort hand, now ${lay.current}, next ${lay.next}` }, `⇅ ${lay.current}`);
  sort.onclick = () => arranger.cycleSort(id, items);
  const plus = h('span', { class: 'hand-new', title: 'Drag a card here to set it aside in a bin', 'aria-hidden': 'true' }, '+');
  const head = h('div', { class: 'zone-head' }, h('span', {}, title), sort, plus, h('span', { class: 'count' }, String(z.count)));
  const zoneChoice = legalZones.get(id);
  const el = h('section', { class: `zone own-hand${zoneChoice ? ' legal' : ''}`, 'aria-label': `${title}, ${z.count} items`, ...zoneData(id, z) }, head, body);
  if (zoneChoice) {
    const btn = h('button', answerAttrs(zoneChoice, id, o, 'choice zone-choice'), `choose ${z.name}`);
    btn.onclick = () => o.onChoose?.(zoneChoice, id);
    head.append(btn);
  }
  enableDrag(el, id, items, arranger);
  return el;
}

function promptEl(p: Prompt, view: SeatView, o: RenderOptions): HTMLElement {
  const label = (v: Json): string => {
    const compName = (id: string) => {
      for (const z of Object.values(view.zones)) {
        const c = z.items?.find((i) => !('hidden' in i) && i.id === id) as CompView | undefined;
        if (c) return describeComponent(c);
      }
      return id;
    };
    const named = bundled(packId)?.optionLabel?.(v, (s) => seatName(s, o), compName);
    if (named) return named;
    if (typeof v === 'string' && view.seats.includes(v)) return seatName(v, o);
    if (typeof v === 'string') {
      for (const z of Object.values(view.zones)) {
        const c = z.items?.find((i) => !('hidden' in i) && i.id === v) as CompView | undefined;
        if (c) return describeComponent(c);
      }
    }
    if (Array.isArray(v)) return v.length === 0 ? 'done' : v.map(label).join(' + ');
    return typeof v === 'string' ? v : JSON.stringify(v);
  };
  const box = h('div', { class: 'prompt', role: 'group', 'aria-label': `Your choice: ${p.label ?? p.kind}` }, h('strong', {}, `${p.label ?? p.kind}`));
  // Moves on a drawn board are made by tapping the board; the full list stays one tap away (keyboard and switch input still reach it).
  const read = bundled(packId)?.board?.moveSquares;
  const onBoard = !!read && p.options.length > 0 && p.options.every((v) => read(v));
  const into = onBoard ? h('details', { class: 'move-list' }, h('summary', {}, `on the board, or pick from the list (${p.options.length})`)) : box;
  for (const opt of p.options) {
    const b = h('button', answerAttrs(p, opt, o, 'choice'), label(opt));
    b.onclick = () => o.onChoose?.(p, opt);
    into.append(b);
  }
  if (onBoard) box.append(into);
  return box;
}

/** Render one viewer's view: a seat device, a spectator, or the table. */
export function renderView(view: SeatView, o: RenderOptions = {}): HTMLElement {
  packId = view.pack;
  viewerId = view.viewer;
  viewPrompts = view.prompts;
  seatOrder = view.seats;
  inks = tableColours(view.pack, view.seats, o.colours);
  zoneOwners = new Map(Object.values(view.zones).flatMap((z) => (z.items ?? []).flatMap((i) => ('hidden' in i ? [] : [[i.id, z.owner] as const]))));
  // Borders in the colour a player's pieces really have (two players may have picked the same one).
  const colours = Object.fromEntries(Object.keys(o.colours ?? {}).filter((s) => inks[s]).map((s) => [s, colourHex(inks[s])]));
  const legal = new Map<string, Pick>();
  const legalZones = new Map<string, Prompt>();
  for (const p of view.prompts) {
    // A card is clickable when choosing it alone is an answer (a single pick, or a one-card list).
    if (p.kind === 'chooseComponent')
      for (const opt of p.options) {
        if (typeof opt === 'string') legal.set(opt, { p, choice: opt });
        else if (Array.isArray(opt) && opt.length === 1 && typeof opt[0] === 'string') legal.set(opt[0], { p, choice: opt });
      }
    if (p.kind === 'chooseZone') for (const opt of p.options) if (typeof opt === 'string') legalZones.set(opt, p);
  }
  const mine = (z: ZoneView) => z.owner !== null && z.owner === view.viewer;
  // A zone named name@<component id> belongs to that component: draw it inside the component, not as a zone of its own.
  const ids = new Set(Object.values(view.zones).flatMap((z) => (z.items ?? []).flatMap((i) => ('hidden' in i ? [] : [i.id]))));
  riders = new Map();
  for (const [id, z] of Object.entries(view.zones)) {
    const host = id.split('@')[1];
    if (host && ids.has(host)) riders.set(host, [...(riders.get(host) ?? []), z]);
  }
  const riding = new Set([...riders.values()].flat());
  const entries = Object.entries(view.zones).filter(([, z]) => !riding.has(z));
  const hideEmpty = new Set(bundled(packId)?.hideWhenEmpty ?? []);
  const shared = entries.filter(([id, z]) => z.owner === null && (z.count > 0 || (z.shape === 'row' && !hideEmpty.has(id))));
  const own = entries.filter(([, z]) => mine(z));
  const others = view.seats.filter((s) => s !== view.viewer);

  const status = view.result
    ? `Game over. ${view.result.winners.map((w) => seatName(w, o)).join(' and ')} won.`
    : view.waiting.length
      ? `Waiting for ${view.waiting.map((w) => seatName(w, o)).join(', ')}`
      : '';
  const counters = h('div', { class: 'counters' }, ...Object.entries(view.counters).map(([k, v]) => {
    const [name, seat] = k.split('@');
    return h('span', { class: 'counter', 'data-counter': k }, `${seat ? `${seatName(seat, o)} ` : ''}${name} ${v}`);
  }));

  const root = h('div', { class: `view${o.large ? ' large' : ''}`, 'data-viewer': view.viewer, style: colours[view.viewer] ? `--me:${colours[view.viewer]}` : '' });
  root.append(h('div', { class: 'status', role: 'status', 'aria-live': 'polite' }, status), counters);
  const sides = bundled(packId)?.sides;
  const mySide = view.seats.indexOf(view.viewer);
  if (sides?.names[mySide]) root.append(h('div', { class: 'my-side' }, `You are ${sideTitle(sides, mySide, inks[view.viewer])}`));
  if (view.prompts.length) root.append(...view.prompts.map((p) => promptEl(p, view, o)));
  if (own.length) root.append(h('div', { class: 'area own' }, ...own.map(([id, z]) => zoneEl(id, z, legal, legalZones, o))));
  const spread = bundled(packId)?.spread;
  if (spread) {
    const drawn = spreadZones(spread);
    root.append(spreadEl(view, spread, o), h('div', { class: 'area shared' }, ...shared.filter(([id]) => !drawn.has(id)).map(([id, z]) => zoneEl(id, z, legal, legalZones, o))));
  } else root.append(h('div', { class: 'area shared' }, ...shared.map(([id, z]) => zoneEl(id, z, legal, legalZones, o))));
  const seatAreas = others.map((seat) => {
    const zs = entries.filter(([, z]) => z.owner === seat);
    const st = view.status[seat];
    return h(
      'section',
      { class: `seat-area${st === 'out' ? ' out' : ''}`, style: colours[seat] ? `--seat:${colours[seat]}` : '' },
      h('div', { class: 'zone-head' }, h('span', {}, seatName(seat, o)), h('span', { class: 'count' }, st)),
      ...zs.map(([id, z]) => zoneEl(id, z, legal, legalZones, o)),
    );
  });
  const othersArea = h('div', { class: 'area others' }, ...seatAreas);
  if (o.others && others.length && view.viewer !== 'table') {
    // A seat screen: the table shows everyone, so other players fold away unless asked for.
    const fold = h('details', { class: 'others-fold' }, h('summary', {}, `Other players (${others.map((s) => seatName(s, o)).join(', ')})`), othersArea);
    fold.open = o.others.open;
    const toggle = o.others.onToggle;
    fold.addEventListener('toggle', () => toggle(fold.open));
    root.append(fold);
  } else root.append(othersArea);
  return root;
}
