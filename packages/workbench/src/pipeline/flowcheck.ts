// Where things come from and go, read from the code (no model, no play).
//
// For each item, the blocks that are its own are found statically: the item's `effect`, and every
// branch of the rules guarded by a test on one of the item's props (`prop(c, 'fx') == 8` for an item
// whose fx is 8). In that code every move of a component and every transfer of a quantity has a
// source and a destination; zones are classed by their definitions (a hidden shared stack is a deck,
// a public shared zone a face-up display, a per-seat hidden zone a hand...). A zone the item fills
// and then empties (an offer passed round the table) is a staging place: what reached it counts as
// coming from where it was filled from.
//
// The places the code takes from are then compared with the places the item's line (or its card
// text) names. Added after a run whose code took quests from a face-up display for a card that
// draws them from the deck.

import type { GamePack } from '@ludidux/core';

type Node = Record<string, unknown>;
export type PlaceClass = 'the deck' | 'a discard pile' | 'a face-up display' | 'the box' | 'a hand' | 'a player area' | 'a card or space';
export type CounterEnd = 'a player' | 'the supply' | 'nowhere' | 'a card or space';

export interface ItemFlows {
  slot: string;
  /** Places components come from, on their way to a player (what the item gives). */
  takesFrom: PlaceClass[];
  /** Every place a component leaves in the item's code. */
  touches: PlaceClass[];
  /** Quantities: counter, from, to (transfers only; a plain adjust has no source). */
  transfers: { counter: string; from: CounterEnd; to: CounterEnd }[];
  /** Each move as from-zones > to-zones (for reading a flag). */
  moves: string[];
  /** True when the item has code of its own that could be found. */
  found: boolean;
}

const isNode = (x: unknown): x is Node => !!x && typeof x === 'object' && !Array.isArray(x);

/** A zone of a component (agents on a space, tokens on a card) rather than a place of the table. */
const ON_COMP = '@component';
/** A guard naming at most this many items marks code as theirs. */
const FEW = 4;

/**
 * Zone names inside an expression, following names bound by prompts and lets: the item's own
 * bindings, and the whole pack's only when useGlobal (names such as "c" are reused all over a pack,
 * so in an item's own code a name it does not bind stays unknown).
 */
function zonesIn(e: unknown, local: Map<string, unknown[]>, global: Map<string, unknown[]>, seen = new Set<string>(), useGlobal = false): Set<string> {
  const out = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!isNode(x)) return;
    if (x.k === 'zone' && typeof x.name === 'string') { out.add(x.of !== undefined ? ON_COMP : x.name); return; }
    // A filtered or sorted list comes from its list; the test (where, key) only reads other places.
    if ((x.k === 'filter' || x.k === 'sortBy' || x.k === 'any') && x.list !== undefined) return walk(x.list);
    if (x.k === 'op' || x.k === 'count' || x.k === 'prop') return;
    if ((x.k === 'get' || x.k === 'var') && typeof x.name === 'string' && !seen.has(x.name)) {
      seen.add(x.name);
      for (const b of local.get(x.name) ?? (useGlobal ? global.get(x.name) : undefined) ?? []) for (const z of zonesIn(b, local, global, seen, useGlobal)) out.add(z);
    }
    for (const v of Object.values(x)) walk(v);
  };
  walk(e);
  return out;
}

/** Every value bound to a name in the pack: prompt binds (their choice) and lets. */
function bindings(root: unknown): Map<string, unknown[]> {
  const m = new Map<string, unknown[]>();
  const add = (n: string, v: unknown) => m.set(n, [...(m.get(n) ?? []), v]);
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!isNode(x)) return;
    if (x.k === 'prompt' && typeof x.bind === 'string') add(x.bind, x.choice);
    if (x.k === 'let' && typeof x.name === 'string') add(x.name, x.value);
    if (x.k === 'forEach' && typeof x.as === 'string') add(x.as, x.list);
    for (const v of Object.values(x)) walk(v);
  };
  walk(root);
  return m;
}

/** A guard of the form prop(c, name) == literal (either way round), or null. */
function propGuard(c: unknown): { name: string; v: unknown; comp: unknown } | null {
  if (!isNode(c) || c.k !== 'op' || c.op !== '==' || !Array.isArray(c.args) || c.args.length !== 2) return null;
  const [a, b] = c.args as Node[];
  const p = isNode(a) && a.k === 'prop' ? a : isNode(b) && b.k === 'prop' ? b : null;
  const l = isNode(a) && a.k === 'lit' ? a : isNode(b) && b.k === 'lit' ? b : null;
  return p && l && typeof p.name === 'string' ? { name: p.name, v: l.v, comp: p.comp } : null;
}

/**
 * The blocks of the rules that are this item's own: branches guarded by one of its props. Only a
 * guard that picks out few items counts (fx == 8 names one card; kind == 1 names a whole family,
 * and the code under it belongs to none of them in particular), and only when the component tested
 * can be this item (`canBe`: a played intrigue card is never a quest, though both carry an fx).
 */
function guardedCode(root: unknown, props: Record<string, unknown>, matching: (name: string, v: unknown) => number, canBe: (comp: unknown) => boolean): unknown[] {
  const out: unknown[] = [];
  const mineHere = (g: ReturnType<typeof propGuard>) => !!g && g.name in props && canBe(g.comp);
  // This item's code with the branches for other items cut out: inside it, a branch guarded on a
  // prop this item does not have, or on another kind of component, is theirs (a copied space action
  // runs every space's code; playing an intrigue card runs every card's).
  const prune = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(prune);
    if (!isNode(x)) return x;
    if (x.k === 'if') {
      const g = propGuard(x.c);
      if (g && matching(g.name, g.v) > 0 && !(mineHere(g) && props[g.name] === g.v)) return x.else === undefined ? null : prune(x.else);
    }
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, prune(v)]));
  };
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!isNode(x)) return;
    if (x.k === 'if') {
      const g = propGuard(x.c);
      if (mineHere(g)) {
        if (props[g!.name] === g!.v && matching(g!.name, g!.v) <= FEW) { out.push(prune(x.then)); return; }
        walk(x.else);
        return;
      }
    }
    for (const v of Object.values(x)) walk(v);
  };
  walk(root);
  return out;
}

/**
 * How a zone definition reads as a place. A face-up display is a public shared zone the pack fills
 * from a deck somewhere (`refilled`); a public shared zone that is never refilled so is the board.
 */
export function classifyZone(z: { name: string; shape?: string; visibility?: string; perSeat?: boolean } | undefined, refilled?: Set<string>): PlaceClass {
  if (!z) return 'a card or space';
  if (/discard|graveyard|dump|spent/i.test(z.name)) return 'a discard pile';
  if (/\bbox\b|removed|outOfGame|exile/i.test(z.name)) return 'the box';
  if (z.perSeat) return z.visibility === 'owner' || z.visibility === 'hidden' ? 'a hand' : 'a player area';
  if (z.visibility === 'hidden') return 'the deck';
  return !refilled || refilled.has(z.name) ? 'a face-up display' : 'a card or space';
}

type ZoneDefLite = { name: string; shape?: string; visibility?: string; perSeat?: boolean };
type Move = { from: Set<string>; to: Set<string>; all: boolean };

/** Every move and moveAll in some code, with its zones. */
function movesIn(code: unknown, local: Map<string, unknown[]>, global: Map<string, unknown[]>, useGlobal = false): { moves: Move[]; transfers: ItemFlows['transfers'] } {
  const moves: Move[] = [];
  const transfers: ItemFlows['transfers'] = [];
  const end = (e: unknown): CounterEnd => (isNode(e) && 'seat' in e ? 'a player' : isNode(e) && 'comp' in e ? 'a card or space' : isNode(e) && e.place === 'supply' ? 'the supply' : 'nowhere');
  const zs = (e: unknown) => zonesIn(e, local, global, new Set(), useGlobal);
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!isNode(x)) return;
    if (x.k === 'move') moves.push({ from: zs(x.comps), to: zs(x.to), all: false });
    if (x.k === 'moveAll') moves.push({ from: zs(x.from), to: zs(x.to), all: true });
    if (x.k === 'transfer') transfers.push({ counter: String(x.counter), from: end(x.from), to: end(x.to) });
    for (const v of Object.values(x)) walk(v);
  };
  walk(code);
  return { moves, transfers };
}

/** A pack's zones, its rules apart from the items, its bindings, and how each zone reads as a place. */
function packParts(pack: GamePack) {
  const p = pack as unknown as Node;
  const zoneDefs = new Map(((p.zones as Node[]) ?? []).map((z) => [z.name as string, z as ZoneDefLite]));
  const rules = Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'components'));
  const comps = ((p.components as Node[]) ?? []);
  const global = bindings([rules, comps.map((c) => c.effect)]);
  // Public shared zones the pack fills from a hidden shared zone (a deck): its displays.
  const all = movesIn([rules, comps.map((c) => c.effect)], new Map(), global).moves;
  const hiddenShared = (z: string) => { const d = zoneDefs.get(z); return !!d && !d.perSeat && d.visibility === 'hidden'; };
  const refilled = new Set(all.filter((m) => !m.all && [...m.from].some(hiddenShared)).flatMap((m) => [...m.to]));
  const cls = (z: string) => classifyZone(zoneDefs.get(z), refilled);
  return { zoneDefs, rules, comps, global, cls };
}

/** Each zone of a pack as a place, for reading the pack's own zone names in words. */
export function zonePlaces(pack: GamePack): { name: string; place: PlaceClass }[] {
  const { zoneDefs, cls } = packParts(pack);
  return [...zoneDefs.keys()].map((name) => ({ name, place: cls(name) }));
}

/** Each item's flows, read from the code. */
export function itemFlows(pack: GamePack): ItemFlows[] {
  const { zoneDefs, rules, comps, global, cls } = packParts(pack);
  // How many items each prop value picks out.
  const counts = new Map<string, number>();
  const pv = (k: string, v: unknown) => `${k}=${JSON.stringify(v)}`;
  for (const c of comps) for (const [k, v] of Object.entries((c.props as Record<string, unknown>) ?? {})) counts.set(pv(k, v), (counts.get(pv(k, v)) ?? 0) + 1);
  const matching = (name: string, v: unknown) => counts.get(pv(name, v)) ?? 0;
  // Where each zone's components can go (every move in the pack, names followed pack-wide), so a
  // guard on a component taken from the hand is not read as a guard on a quest that never gets there.
  const edges = new Map<string, Set<string>>();
  for (const m of movesIn([rules, comps.map((c) => c.effect)], new Map(), global, true).moves) for (const f of m.from) for (const t of m.to) edges.set(f, (edges.get(f) ?? new Set()).add(t));
  const reach = (start: string): Set<string> => {
    const out = new Set([start]);
    for (const z of out) for (const t of edges.get(z) ?? []) out.add(t);
    return out;
  };
  return comps.map((c) => {
    const props = (c.props as Record<string, unknown>) ?? {};
    const mayBeAt = typeof c.zone === 'string' ? reach(c.zone) : undefined;
    const canBe = (comp: unknown) => {
      if (!mayBeAt) return true;
      const zones = zonesIn(comp, new Map(), global, new Set(), true);
      zones.delete(ON_COMP);
      return zones.size === 0 || [...zones].some((z) => mayBeAt.has(z));
    };
    const code = [...(c.effect ? [c.effect] : []), ...guardedCode(rules, props, matching, canBe)];
    const { moves, transfers } = movesIn(code, bindings(code), global);
    // Staging: a zone the item fills first and empties later with a moveAll (an offer passed round the
    // table). A display emptied and then refilled (new quests) is not one.
    const firstFill = new Map<string, number>(), firstEmpty = new Map<string, number>();
    moves.forEach((m, i) => {
      for (const z of m.to) if (!firstFill.has(z)) firstFill.set(z, i);
      if (m.all) for (const z of m.from) if (!firstEmpty.has(z)) firstEmpty.set(z, i);
    });
    const staging = new Set([...firstEmpty].filter(([z, i]) => (firstFill.get(z) ?? Infinity) < i).map(([z]) => z));
    const sourcesOf = (zs: Set<string>, seen = new Set<string>()): Set<string> => {
      const out = new Set<string>();
      for (const z of zs) {
        if (!staging.has(z)) { out.add(z); continue; }
        if (seen.has(z)) continue;
        seen.add(z);
        for (const m of moves) if (m.to.has(z) && !m.all) for (const y of sourcesOf(m.from, seen)) out.add(y);
      }
      return out;
    };
    const toPlayer = (m: (typeof moves)[number]) => [...m.to].some((z) => zoneDefs.get(z)?.perSeat && !staging.has(z));
    const takes = new Set<PlaceClass>(), touches = new Set<PlaceClass>();
    for (const m of moves) {
      const src = [...sourcesOf(m.from)].map(cls).filter((k) => k !== 'a card or space');
      src.forEach((k) => touches.add(k));
      if (toPlayer(m)) src.filter((k) => k !== 'a hand' && k !== 'a player area').forEach((k) => takes.add(k));
    }
    return { slot: String(c.slot), takesFrom: [...takes], touches: [...touches], transfers, moves: moves.map((m) => `${[...m.from].join('|')} > ${[...m.to].join('|')}`), found: code.length > 0 };
  });
}

/** Places named in words (a line's from field, its effect text, or the card text). */
const WORDS: [PlaceClass, RegExp][] = [
  ['the deck', /\bdeck\b|\bdraws?\b|\bdrawn\b/i],
  ['a discard pile', /\bdiscard(ed)? pile\b|\bdiscards\b/i],
  ['a face-up display', /\bface[- ]up\b|\bdisplay\b|\bmarket\b|\brow\b/i],
  ['the box', /\bthe box\b/i],
];
/** Places named in words: the usual words, and the pack's own zone names ("the inn" names the zone inn). */
export function placesNamed(words: string, zones: { name: string; place: PlaceClass }[] = []): PlaceClass[] {
  const out = new Set(WORDS.filter(([, re]) => re.test(words)).map(([k]) => k));
  for (const z of zones) if (z.name.length >= 3 && new RegExp(`\\b${z.name.replace(/[^\w]/g, '')}s?\\b`, 'i').test(words)) out.add(z.place);
  return [...out];
}

export interface FlowMismatch {
  slot: string;
  /** Places the code takes from (to give a player) that the words never name. */
  codeOnly: PlaceClass[];
  /** A deck the words draw from that the code never touches (other places named are often only where a target is). */
  wordsOnly: PlaceClass[];
}

/**
 * Compare the code's places with the words' places for each item. Only places that tell rules apart
 * are compared (deck, discard pile, face-up display, box). The deck is the default source, as the
 * supply is for quantities ("gain an intrigue card" draws one), so code that draws from it needs no
 * word; taking from a display, a discard pile or the box does. An item whose code could not be found
 * is left out.
 */
export function flowMismatches(flows: ItemFlows[], words: Map<string, string>, zones: { name: string; place: PlaceClass }[] = []): FlowMismatch[] {
  const out: FlowMismatch[] = [];
  for (const f of flows) {
    const w = words.get(f.slot);
    if (w === undefined || !f.found) continue;
    const named = placesNamed(w, zones);
    const comparable = (k: PlaceClass) => k !== 'the box' && WORDS.some(([n]) => n === k);
    const codeOnly = f.takesFrom.filter((k) => k !== 'the deck' && k !== 'the box' && WORDS.some(([n]) => n === k) && !named.includes(k));
    const wordsOnly = named.filter((k) => k === 'the deck' && !f.touches.includes(k) && !f.takesFrom.includes(k));
    if (codeOnly.length || wordsOnly.length) out.push({ slot: f.slot, codeOnly, wordsOnly });
  }
  return out;
}
