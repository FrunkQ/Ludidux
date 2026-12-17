// A player's own hand, arranged on their own screen. Dragging a card moves it
// within the hand, or onto the small "+" by the sort button to set it aside in
// a coloured bin; a bin can take an optional title and be disbanded back into the hand.
// The sort button steps through orders of the hand and, pressed enough times,
// returns to the player's own order, which sorting never overwrites. All of this is display only:
// it changes nothing in the game and tells no one else anything. A rule pack
// turns it off for a zone whose order the rules fix (ZoneDef.fixedOrder).

import type { CompView, HiddenView, ZoneView } from '@ludidux/core';

type Item = CompView | HiddenView;

interface Order {
  label: string;
  /** Group key per card: cards with equal keys sit in one group. */
  group: (c: CompView) => number | string;
  compare: (a: CompView, b: CompView) => number;
}

interface Bin {
  /** Optional title: the player's own label, or a coach explaining a plan. */
  name: string;
  /** Swatch colour; the colour is the category in the player's head. */
  colour: string;
  ids: string[];
}

/** Bin colours: distinct, readable on light and dark, not relying on hue alone (titles are there too). */
export const BIN_COLOURS = ['#3b6fd8', '#d64545', '#2f9e4f', '#e0b020', '#8a4fd0', '#e07a20', '#1f9e9e', '#777'];

interface ZoneArrangement {
  /** The hand itself, in the player's own order. */
  hand: string[];
  /** Bins the player set aside inside their hand ("play later", "play soon"). */
  bins: Bin[];
  /** The sort order shown, by label; '' = the player's own order. */
  sort: string;
}

/** Remembered on the device from game to game. */
interface Prefs {
  sort: string;
  /** Colour picked for the first, second, ... bin, offered again next game. */
  binColours: string[];
}

const num = (c: CompView, k: string) => (typeof c.props[k] === 'number' ? (c.props[k] as number) : 0);
const bySlot = (a: CompView, b: CompView) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0);

/** Sort orders that make sense for these cards, from their numeric props (no game knowledge needed). */
export function ordersFor(items: CompView[]): Order[] {
  const keys: string[] = [];
  for (const c of items) for (const [k, v] of Object.entries(c.props)) if (typeof v === 'number' && !keys.includes(k)) keys.push(k);
  const orders: Order[] = [];
  // Standard playing cards (rank and suit) read best grouped by suit, then by rank.
  const playing = keys.includes('rank') && keys.includes('suit');
  const useful = keys.filter((k) => new Set(items.map((c) => num(c, k))).size > 1);
  const sorted = playing ? ['suit', 'rank', ...useful.filter((k) => k !== 'suit' && k !== 'rank')].filter((k) => useful.includes(k)) : useful;
  for (const k of sorted) {
    const rest = keys.filter((x) => x !== k);
    const compare = (a: CompView, b: CompView) => {
      for (const x of [k, ...rest]) if (num(a, x) !== num(b, x)) return num(a, x) - num(b, x);
      return bySlot(a, b);
    };
    orders.push({ label: `by ${k}`, group: (c) => num(c, k), compare });
  }
  const types = new Set(items.map((c) => c.type));
  if (types.size > 1) orders.push({ label: 'by type', group: (c) => c.type, compare: (a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : bySlot(a, b)) });
  return orders;
}

/** Can this viewer arrange this zone on their own screen? */
export function arrangeable(z: ZoneView, viewer: string): boolean {
  return (
    z.owner === viewer &&
    !z.fixedOrder &&
    (z.shape === 'set' || z.shape === 'row') &&
    !!z.items &&
    z.items.length > 1 &&
    z.items.every((i) => !('hidden' in i))
  );
}

export interface HandLayout {
  /** The hand, in runs to show with a small gap between (suits when sorted by suit). */
  main: CompView[][];
  bins: { name: string; colour: string; cards: CompView[] }[];
  /** What the sort button shows now, e.g. "your order", "by suit". */
  current: string;
  /** What pressing it gives next. */
  next: string;
}

const OWN = 'your order';
const PREFS_KEY = 'ludidux.hand.prefs';

export class HandArranger {
  private zones: Record<string, ZoneArrangement> = {};
  private prefs: Prefs = { sort: '', binColours: [] };
  /** True while a card is being dragged: hold re-renders until it lands. */
  dragging = false;
  onChange: () => void = () => {};

  /**
   * storage keeps this game's arrangement through a reload (per tab); key names the game.
   * prefsStorage keeps the player's habits (sort order, bin names) from game to game on this device.
   */
  constructor(private readonly storage: Storage | null = null, private key = 'ludidux.hand', private readonly prefsStorage: Storage | null = null) {
    this.load();
    try {
      this.prefs = { ...this.prefs, ...JSON.parse(prefsStorage?.getItem(PREFS_KEY) ?? '{}') };
    } catch {
      /* keep defaults */
    }
  }

  /** Start fresh for another game (different pack or table). */
  setKey(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.zones = {};
    this.load();
  }

  private load() {
    try {
      const z = JSON.parse(this.storage?.getItem(this.key) ?? '{}') ?? {};
      // Keep only arrangements in the current shape.
      this.zones = Object.fromEntries(Object.entries(z).filter(([, a]) => Array.isArray((a as ZoneArrangement).hand))) as Record<string, ZoneArrangement>;
    } catch {
      this.zones = {};
    }
  }

  private save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.zones));
      this.prefsStorage?.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      /* storage full or blocked: arrangement just won't survive a reload */
    }
  }

  /** Bring the saved arrangement up to date with the cards now in the zone. */
  private reconcile(zoneId: string, items: CompView[]): ZoneArrangement {
    const ids = items.map((c) => c.id);
    const here = new Set(ids);
    let a = this.zones[zoneId];
    const kept = (l: string[]) => l.filter((id) => here.has(id));
    // No arrangement yet, or a fresh hand sharing no card with the old one: start from the dealt order.
    if (!a || ![a.hand, ...a.bins.map((b) => b.ids)].some((l) => kept(l).length)) a = { hand: ids, bins: [], sort: a?.sort ?? this.prefs.sort };
    const bins = a.bins.map((b) => ({ name: b.name ?? '', colour: b.colour ?? BIN_COLOURS[0], ids: kept(b.ids) })).filter((b) => b.ids.length);
    const hand = kept(a.hand);
    const placed = new Set([...hand, ...bins.flatMap((b) => b.ids)]);
    // New cards join the hand, at the end.
    hand.push(...ids.filter((id) => !placed.has(id)));
    a = { hand, bins, sort: a.sort };
    this.zones[zoneId] = a;
    return a;
  }

  layout(zoneId: string, items: Item[]): HandLayout {
    const cards = items as CompView[];
    const byId = new Map(cards.map((c) => [c.id, c]));
    const a = this.reconcile(zoneId, cards);
    const orders = ordersFor(a.hand.map((id) => byId.get(id)!));
    const names = [OWN, ...orders.map((o) => o.label)];
    const at = Math.max(0, names.indexOf(a.sort || OWN));
    const current = names[at];
    const next = names[(at + 1) % names.length];
    const bins = a.bins.map((b) => ({ name: b.name, colour: b.colour, cards: b.ids.map((id) => byId.get(id)!) }));
    const hand = a.hand.map((id) => byId.get(id)!);
    if (at === 0) return { main: hand.length ? [hand] : [], bins, current, next };
    const o = orders[at - 1];
    const sorted = [...hand].sort(o.compare);
    const runs: CompView[][] = [];
    for (const c of sorted) {
      const last = runs[runs.length - 1];
      if (last && o.group(last[0]) === o.group(c)) last.push(c);
      else runs.push([c]);
    }
    // Cards sharing a value sit together (a suit, a set of one rank); lone cards next to each other share a run.
    const main: CompView[][] = [];
    let singles: CompView[] | null = null;
    for (const r of runs) {
      if (r.length > 1) {
        main.push(r);
        singles = null;
      } else if (singles) singles.push(r[0]);
      else main.push((singles = [r[0]]));
    }
    return { main, bins, current, next };
  }

  /** Step to the next sort order of the hand; after the last one, back to the player's own order. Bins stay as they are. */
  cycleSort(zoneId: string, items: Item[]): void {
    const l = this.layout(zoneId, items);
    const a = this.zones[zoneId];
    a.sort = l.next === OWN ? '' : l.next;
    this.prefs.sort = a.sort;
    this.save();
    this.onChange();
  }

  /**
   * Move a card to position `index` of group `group`: 0 is the hand, 1.. the
   * bins, and one past the last bin starts a new bin. Reordering the hand while
   * it is sorted keeps what the player sees: the sorted order becomes their own.
   */
  move(zoneId: string, items: Item[], compId: string, group: number, index: number): void {
    const l = this.layout(zoneId, items);
    const a = this.zones[zoneId];
    const lists = [a.hand, ...a.bins.map((b) => b.ids)];
    const from = lists.findIndex((x) => x.includes(compId));
    if (from < 0) return;
    if (from === 0 && group === 0 && a.sort) {
      a.hand = l.main.flat().map((c) => c.id);
      a.sort = '';
      lists[0] = a.hand;
    }
    const src = lists[from];
    const fromAt = src.indexOf(compId);
    src.splice(fromAt, 1);
    // Positions were measured with the card still in place.
    if (group === from && index > fromAt) index--;
    if (group >= lists.length) {
      // A new bin takes the colour this player gave that bin last time, else the first colour not in use.
      const used = new Set(a.bins.map((b) => b.colour));
      const colour = this.prefs.binColours[a.bins.length] ?? BIN_COLOURS.find((c) => !used.has(c)) ?? BIN_COLOURS[0];
      a.bins.push({ name: '', colour, ids: [compId] });
    }
    else if (group === 0 && a.sort) a.hand.push(compId); // a sorted hand places it anyway
    else lists[group].splice(Math.max(0, Math.min(index, lists[group].length)), 0, compId);
    a.bins = a.bins.filter((b) => b.ids.length);
    this.save();
    this.onChange();
  }

  /** Put a bin's cards back in the hand. */
  disband(zoneId: string, bin: number): void {
    const a = this.zones[zoneId];
    const b = a?.bins[bin];
    if (!b) return;
    a.hand.push(...b.ids);
    a.bins.splice(bin, 1);
    this.save();
    this.onChange();
  }

  /** Title a bin (optional; empty clears it). A coach or AI player can use this to explain its plan. */
  rename(zoneId: string, bin: number, name: string): void {
    const b = this.zones[zoneId]?.bins[bin];
    if (!b) return;
    b.name = name.trim();
    this.save();
  }

  /** Recolour a bin; the colour is offered again for that bin in later games. */
  recolour(zoneId: string, bin: number, colour: string): void {
    const b = this.zones[zoneId]?.bins[bin];
    if (!b) return;
    b.colour = colour;
    this.prefs.binColours[bin] = colour;
    this.save();
    this.onChange();
  }
}

/**
 * Pointer dragging for an arranged hand (mouse, touch and pen alike). A press
 * that moves a few pixels becomes a drag; a press that doesn't stays a click,
 * so a card that answers a prompt still answers it with a tap.
 */
export function enableDrag(hand: HTMLElement, zoneId: string, items: Item[], arranger: HandArranger): void {
  let press: { id: string; card: HTMLElement; x: number; y: number; pointer: number } | null = null;
  let ghost: HTMLElement | null = null;
  let target: { group: number; index: number } | null = null;
  // A drag ends in a click on whatever is under the finger: swallow that one click.
  let swallowUntil = 0;
  hand.addEventListener('click', (e) => {
    if (performance.now() < swallowUntil) {
      swallowUntil = 0;
      e.stopPropagation();
      e.preventDefault();
    }
  }, { capture: true });

  const clearMarks = () => hand.querySelectorAll('.drop-before, .drop-end, .drop-new').forEach((e) => e.classList.remove('drop-before', 'drop-end', 'drop-new'));

  const findTarget = (x: number, y: number): { group: number; index: number } | null => {
    const under = document.elementFromPoint(x, y);
    const newGroup = under?.closest('.hand-new');
    if (newGroup && hand.contains(newGroup)) return { group: hand.querySelectorAll('.hand-group').length, index: 0 };
    // The group under the finger, or failing that the nearest one.
    let g = under?.closest<HTMLElement>('.hand-group');
    if (!g || !hand.contains(g)) {
      let best = Infinity;
      for (const el of hand.querySelectorAll<HTMLElement>('.hand-group')) {
        const r = el.getBoundingClientRect();
        const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
        if (d < best) [best, g] = [d, el];
      }
      if (!g || best > 60) return null;
    }
    const cards = [...g.querySelectorAll<HTMLElement>('.hand-card')];
    let index = cards.length;
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      // Cards wrap onto rows: a card on a lower row, or left of the pointer on this row, comes before it.
      if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) {
        index = i;
        break;
      }
    }
    return { group: Number(g.dataset.group), index };
  };

  const end = (drop: boolean) => {
    if (!press) return;
    const p = press;
    press = null;
    if (!ghost) return;
    ghost.remove();
    ghost = null;
    p.card.classList.remove('lifted');
    hand.classList.remove('dragging');
    clearMarks();
    arranger.dragging = false;
    // The press ended a drag, not a tap: swallow the click that follows.
    swallowUntil = performance.now() + 400;
    if (drop && target) arranger.move(zoneId, items, p.id, target.group, target.index);
    else arranger.onChange();
  };

  hand.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || press) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('.hand-card');
    if (!card || !hand.contains(card)) return;
    press = { id: card.dataset.comp!, card, x: e.clientX, y: e.clientY, pointer: e.pointerId };
  });
  hand.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.pointer) return;
    if (!ghost) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) return;
      arranger.dragging = true;
      hand.setPointerCapture(e.pointerId);
      hand.classList.add('dragging');
      const r = press.card.getBoundingClientRect();
      ghost = press.card.cloneNode(true) as HTMLElement;
      ghost.classList.add('hand-ghost');
      Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px` });
      document.body.append(ghost);
      press.card.classList.add('lifted');
    }
    e.preventDefault();
    ghost.style.transform = `translate(${e.clientX - ghost.offsetWidth / 2}px, ${e.clientY - ghost.offsetHeight / 2}px) rotate(4deg)`;
    clearMarks();
    target = findTarget(e.clientX, e.clientY);
    if (!target) return;
    const groups = hand.querySelectorAll<HTMLElement>('.hand-group');
    if (target.group >= groups.length) hand.querySelector('.hand-new')?.classList.add('drop-new');
    else {
      const cards = groups[target.group].querySelectorAll<HTMLElement>('.hand-card');
      if (target.index < cards.length) cards[target.index].classList.add('drop-before');
      else groups[target.group].classList.add('drop-end');
    }
  });
  hand.addEventListener('pointerup', (e) => press && e.pointerId === press.pointer && end(true));
  hand.addEventListener('pointercancel', (e) => press && e.pointerId === press.pointer && end(false));
}
