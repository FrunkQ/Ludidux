// Maps helper: GAME. Binds map tiles, figures, doors and sight to a pack: the
// vars, the script blocks, and blocks for setup, moving, seeing and hunting.
//
//   const M = maps.define({ zone: 'map', figures: ['figures'], layout, ... });
//   vars: [...M.vars], hooks: { ...M.hooks, ...yours }
//   flow: M.setup() places the layout's tiles and starting pieces (for the seat count);
//   M.reveal('room-2') places a group of pieces later (a room revealed when its door opens);
//   M.move(seat, figure, allowance) asks where to move and moves there;
//   M.sees(a, b), M.steps(a, b), M.targets(fig, list, attack), M.focus(fig, list, attack),
//   M.approach(fig, list, attack, allowance), M.doorsNear(fig), M.openDoor(key), M.cellOf(fig).
//
// The layout is what the map layout editor saves (apps/web/maps.html): tiles with
// position, turn and side, and pieces with a space, the player counts they are for
// and an optional group to place later. Scenario layouts of published games belong
// in a private asset pack, not in a rule pack.

import type { Json } from '@ludidux/graph';
import type { ExprHook, HookApi, Stmt, StmtHook, VarDef } from '@ludidux/core';
import { $, chooseOption, lit, prompt, script, scriptValue, seq, v, type Bool, type Comp, type E, type List, type Maybe, type Num, type Seat, type Str } from '../../builders.js';
import { helperHooks } from '../../scripts.js';
import { stitch, tilesIn, type Grid, type MapGraph, type MapOptions } from './layout.js';
import { approach, canAttack, focus, moves, type AttackSpec, type Figure } from './moves.js';
import { sight, steps, type Looker } from './sight.js';

/** A scenario layout, as the map layout editor saves it. */
export interface Layout {
  grid?: Grid;
  /** Tiles by slot, with the position of their origin, turn (steps of the grid) and side (0 front, 1 back). */
  tiles: { slot: string; at: [number, number]; turn?: number; side?: number }[];
  /** Pieces (figures, overlays) by slot on a map space. players: only at these seat counts. group: placed later by reveal(group). zone: which zone (default the first figures zone). */
  pieces?: { slot: string; at: [number, number]; zone?: string; players?: number[]; group?: string }[];
}

export interface MapDef extends MapOptions {
  /** Prefix for the script blocks and vars (default 'map'). */
  name?: string;
  /** Grid zone the tiles are placed in. */
  zone: string;
  /** Where tiles and pieces wait before setup (default 'box'). */
  box?: string;
  /** Zones whose components stand on map spaces (position = the space). */
  figures: string[];
  /** Zones whose components lie on spaces and add their props to the space (traps, obstacles, rubble). */
  overlays?: string[];
  layout?: Layout;
  /** Integer prop naming a figure's team (default 'side'); same side = friends. */
  sideProp?: string;
  /** Space or overlay prop: movement to enter (default 'cost', 1 when absent). */
  costProp?: string;
  /** Space or overlay prop: nobody may enter while it is above 0 (default 'obstacle'). */
  obstacleProp?: string;
  /** Space or overlay prop: blocks sight through the space (default 'blocksSight'). */
  sightProp?: string;
  /** Lines of sight: points used, grazing, and whether figures block them. */
  sight?: { from?: 'centre' | 'corners'; grazing?: 'passes' | 'blocks'; figuresBlock?: boolean };
  /** Figures may walk through their friends (default true). */
  passFriends?: boolean;
}

/** The map as a script block sees it at one moment. */
export interface MapNow {
  map: MapGraph;
  open: Set<string>;
  figures: Figure[];
  /** Printed props of a space plus every overlay on it. */
  props(cell: number): Record<string, number>;
  cellOf(comp: string): number;
  looker: Looker;
  canEnter(cell: number): boolean;
  cost(cell: number): number;
}

export interface MapBound {
  readonly vars: VarDef[];
  readonly hooks: Record<string, StmtHook | ExprHook>;
  /** Read the map as it is now (for your own script blocks). */
  read(api: HookApi): MapNow;
  /** Place the layout's tiles and its starting pieces for this seat count. */
  setup(): Stmt;
  /** Place a group of pieces (for this seat count) from the layout, e.g. when a door opens. */
  reveal(group: string): Stmt;
  /** Ask a seat where to move a figure (up to `allowance`; its own space means staying) and move it. */
  move(seat: E<Seat>, figure: E<Comp>, allowance: E<Num> | number, opts?: { bind?: string; label?: string; over?: boolean }): Stmt;
  /** Cell names a figure can move to with an allowance (its own space first). */
  moves(figure: E<Comp>, allowance: E<Num> | number, opts?: { over?: boolean }): E<List<Str>>;
  /** Put a figure on a space by cell name. */
  placeOn(figure: E<Comp>, cell: E<Str>): Stmt;
  /** Can a's space see b's space? */
  sees(a: E<Comp>, b: E<Comp>): E<Bool>;
  /** Spaces between two figures, round walls and closed doors. */
  steps(a: E<Comp>, b: E<Comp>): E<Num>;
  /** The figures in a list this figure can attack from where it stands. */
  targets(figure: E<Comp>, from: E<List<Comp>>, attack: AttackSpec): E<List<Comp>>;
  /** The figure in a list it goes for (fewest moves to attack it, then nearest, then list order), or null. */
  focus(figure: E<Comp>, from: E<List<Comp>>, attack: AttackSpec): E<Maybe<Comp>>;
  /** Move towards its focus: to the attack spot if the allowance reaches, else as close as it gets. */
  approach(figure: E<Comp>, from: E<List<Comp>>, attack: AttackSpec, allowance: E<Num> | number): Stmt;
  /** Closed doors next to a figure's space (door keys). */
  doorsNear(figure: E<Comp>): E<List<Str>>;
  /** Open a door by key. */
  openDoor(key: E<Str>): Stmt;
  /** The cell name a figure stands on, or null when it is off the map. */
  cellOf(figure: E<Comp>): E<Maybe<Str>>;
  /** Doors open now (var holding a list of door keys). */
  openDoors(): E<List<Str>>;
}

/** Stitched maps by layout, so the many questions asked in one step do not stitch the same tiles again (pure: same tiles, same map). */
function cachedMap(stitched: Map<string, MapGraph>, api: HookApi, zone: string, opts: MapOptions): MapGraph {
  const placed = tilesIn(api, zone);
  const key = `${api.state.pack}|${placed.map((t) => `${t.slot}@${t.at.join(',')}/${t.turn}/${t.side}`).join(';')}`;
  let m = stitched.get(key);
  if (!m) {
    if (stitched.size > 200) stitched.clear();
    m = stitch(placed, opts);
    stitched.set(key, m);
  }
  return m;
}

const L = (x: Json) => ({ k: 'lit', v: x }) as never;
const num = (x: E<Num> | number): E<Num> => (typeof x === 'number' ? lit(x) : x);

/** Bind a map to a pack: vars, script blocks and blocks for setup, moving, seeing and hunting. */
export function define(def: MapDef): MapBound {
  const P = def.name ?? 'map';
  const V = { open: `${P}Open` };
  const sideProp = def.sideProp ?? 'side', costProp = def.costProp ?? 'cost', obstacleProp = def.obstacleProp ?? 'obstacle', sightProp = def.sightProp ?? 'blocksSight';
  const box = def.box ?? 'box';
  const stitched = new Map<string, MapGraph>();

  function read(api: HookApi): MapNow {
    const s = api.state;
    const map = cachedMap(stitched, api, def.zone, def);
    const open = new Set<string>((s.vars[V.open] as string[]) ?? []);
    const zonesNamed = (names: string[]) => Object.values(s.zones).filter((z) => names.includes(z.name));
    const figures: Figure[] = [];
    const where = new Map<string, number>();
    for (const z of zonesNamed(def.figures))
      for (const id of z.items) {
        const p = s.pos[id];
        const cell = p ? map.cellAt(p) : -1;
        if (cell < 0) continue;
        where.set(id, cell);
        figures.push({ id, cell, side: Number(s.components[id].props[sideProp] ?? 0) });
      }
    const extra = new Map<number, Record<string, number>>();
    for (const z of zonesNamed(def.overlays ?? []))
      for (const id of z.items) {
        const p = s.pos[id];
        const cell = p ? map.cellAt(p) : -1;
        if (cell < 0) continue;
        const acc = extra.get(cell) ?? {};
        for (const [k, val] of Object.entries(s.components[id].props)) if (typeof val === 'number') acc[k] = (acc[k] ?? 0) + val;
        extra.set(cell, acc);
      }
    const props = (cell: number) => {
      const out = { ...map.spaces[cell].props };
      for (const [k, val] of Object.entries(extra.get(cell) ?? {})) out[k] = (out[k] ?? 0) + val;
      return out;
    };
    const occupied = new Set(figures.map((f) => f.cell));
    let looker: Looker | undefined;
    return {
      map, open, figures, props,
      get looker() {
        return (looker ??= sight(map, {
          from: def.sight?.from, grazing: def.sight?.grazing, open,
          blocks: (c) => (props(c)[sightProp] ?? 0) > 0 || (!!def.sight?.figuresBlock && occupied.has(c)),
        }));
      },
      cellOf: (id) => where.get(id) ?? -1,
      canEnter: (c) => !((props(c)[obstacleProp] ?? 0) > 0),
      cost: (c) => props(c)[costProp] ?? 1,
    };
  }

  const moveOpts = (m: MapNow, max?: number, over?: boolean) => ({ max, open: m.open, over, passFriends: def.passFriends, canEnter: m.canEnter, cost: m.cost });

  function placeSteps(api: HookApi, pieces: NonNullable<Layout['pieces']>): Stmt[] {
    const out: Stmt[] = [];
    const used = new Set<string>();
    const n = api.state.seats.length;
    for (const p of pieces) {
      if (p.players && !p.players.includes(n)) continue;
      const id = api.zoneItems(box).find((c) => api.state.components[c].slot === p.slot && !used.has(c));
      if (!id) throw new Error(`maps: no ${p.slot} left in ${box} for ${p.at.join(',')}`);
      used.add(id);
      out.push({ k: 'place', comp: L(id), to: L(p.zone ?? def.figures[0]), pos: L(p.at) } as Stmt);
    }
    return out;
  }

  const hooks: Record<string, StmtHook | ExprHook> = {
    [`${P}Setup`]: (api) => {
      const out: Stmt[] = [];
      const used = new Set<string>();
      for (const t of def.layout?.tiles ?? []) {
        const id = api.zoneItems(box).find((c) => api.state.components[c].slot === t.slot && !used.has(c));
        if (!id) throw new Error(`maps: no tile ${t.slot} left in ${box}`);
        used.add(id);
        out.push({ k: 'place', comp: L(id), to: L(def.zone), pos: L(t.at), ...(t.turn ? { turn: L(t.turn) } : {}) } as Stmt);
        if (t.side) out.push({ k: 'flip', comps: L(id), side: L(t.side) } as Stmt);
      }
      return [...out, ...placeSteps(api, (def.layout?.pieces ?? []).filter((p) => !p.group))];
    },
    [`${P}Reveal`]: (api, group) => placeSteps(api, (def.layout?.pieces ?? []).filter((p) => p.group === group)),
    [`${P}Moves`]: (api, fig, max, over) => {
      const m = read(api);
      const from = m.cellOf(String(fig));
      if (from < 0) return [];
      const r = moves(m.map, m.figures, from, moveOpts(m, Number(max), !!over));
      return [from, ...[...r.keys()].filter((c) => c !== from).sort((a, b) => a - b)].map((c) => m.map.spaces[c].name);
    },
    [`${P}Place`]: (api, fig, cell) => {
      const m = read(api);
      const c = m.map.spaces.find((s) => s.name === cell);
      if (!c) throw new Error(`maps: no space ${String(cell)}`);
      return [{ k: 'place', comp: L(fig), to: L(api.state.where[String(fig)]), pos: L(c.pos) } as Stmt];
    },
    [`${P}Sees`]: (api, a, b) => {
      const m = read(api);
      const ca = m.cellOf(String(a)), cb = m.cellOf(String(b));
      return ca >= 0 && cb >= 0 && m.looker.sees(ca, cb);
    },
    [`${P}Steps`]: (api, a, b) => {
      const m = read(api);
      const d = steps(m.map, m.cellOf(String(a)), m.cellOf(String(b)), { open: m.open });
      return Number.isFinite(d) ? d : 9999;
    },
    [`${P}Targets`]: (api, fig, list, spec) => {
      const m = read(api);
      const from = m.cellOf(String(fig));
      if (from < 0) return [];
      return (list as string[]).filter((t) => {
        const c = m.cellOf(t);
        return c >= 0 && canAttack(m.map, m.looker, from, c, spec as AttackSpec, m.open);
      });
    },
    [`${P}Focus`]: (api, fig, list, spec) => {
      const m = read(api);
      const from = m.cellOf(String(fig));
      const ts = list as string[];
      if (from < 0) return null;
      const f = focus(m.map, m.figures, from, ts.map((t) => m.cellOf(t)), spec as AttackSpec, { ...moveOpts(m), looker: m.looker });
      return f ? ts[f.target] : null;
    },
    [`${P}Approach`]: (api, fig, list, spec, max) => {
      const m = read(api);
      const from = m.cellOf(String(fig));
      if (from < 0) return null;
      const ts = list as string[];
      const r = approach(m.map, m.figures, from, ts.map((t) => m.cellOf(t)), spec as AttackSpec, { ...moveOpts(m, Number(max)), max: Number(max), looker: m.looker });
      if (r.cell === from) return null;
      return [{ k: 'place', comp: L(fig), to: L(api.state.where[String(fig)]), pos: L(m.map.spaces[r.cell].pos) } as Stmt];
    },
    [`${P}Doors`]: (api, fig) => {
      const m = read(api);
      const c = m.cellOf(String(fig));
      return m.map.doors.filter((d) => (d.a === c || d.b === c) && !m.open.has(d.key)).map((d) => d.key);
    },
    [`${P}Open`]: (api, key) => {
      const open = new Set<string>((api.state.vars[V.open] as string[]) ?? []);
      open.add(String(key));
      return [{ k: 'setVar', name: V.open, value: L([...open].sort()) } as Stmt];
    },
    [`${P}CellOf`]: (api, fig) => {
      const m = read(api);
      const c = m.cellOf(String(fig));
      return c < 0 ? null : m.map.spaces[c].name;
    },
  };

  return {
    vars: [{ name: V.open, initial: [] }],
    hooks: helperHooks('maps', hooks),
    read,
    setup: () => script(`${P}Setup`),
    reveal: (group) => script(`${P}Reveal`, L(group)),
    move(seat, figure, allowance, opts = {}) {
      const bind = opts.bind ?? 'space';
      return seq(
        prompt(seat, chooseOption(scriptValue<List<Str>>(`${P}Moves`, figure, num(allowance), L(!!opts.over))), bind, { label: opts.label ?? 'move' }),
        script(`${P}Place`, figure, $(bind)),
      );
    },
    moves: (figure, allowance, opts = {}) => scriptValue<List<Str>>(`${P}Moves`, figure, num(allowance), L(!!opts.over)),
    placeOn: (figure, cell) => script(`${P}Place`, figure, cell),
    sees: (a, b) => scriptValue<Bool>(`${P}Sees`, a, b),
    steps: (a, b) => scriptValue<Num>(`${P}Steps`, a, b),
    targets: (figure, from, attack) => scriptValue<List<Comp>>(`${P}Targets`, figure, from, L(attack as Json)),
    focus: (figure, from, attack) => scriptValue<Maybe<Comp>>(`${P}Focus`, figure, from, L(attack as Json)),
    approach: (figure, from, attack, allowance) => script(`${P}Approach`, figure, from, L(attack as Json), num(allowance)),
    doorsNear: (figure) => scriptValue<List<Str>>(`${P}Doors`, figure),
    openDoor: (key) => script(`${P}Open`, key),
    cellOf: (figure) => scriptValue<Maybe<Str>>(`${P}CellOf`, figure),
    openDoors: () => v<List<Str>>(V.open),
  };
}
