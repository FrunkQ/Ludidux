// Expression (logic block) evaluation. Pure: reads state and bindings only.

import { canonical, type Json } from '@ludidux/graph';
import { EngineError, type Runtime } from './runtime.js';
import type { CompId, Expr, ExprHook, Frame, GameState, HookApi, SeatId, ZoneId } from './types.js';

/** Bindings visible to an expression: frames searched top-down, then the parent chain. */
export interface Chain {
  frames: { env: Record<string, Json> }[];
  parent?: Chain;
}

export function lookup(chain: Chain | undefined, name: string): Json | undefined {
  for (let c = chain; c; c = c.parent) {
    for (let i = c.frames.length - 1; i >= 0; i--) {
      const env = c.frames[i].env;
      if (Object.prototype.hasOwnProperty.call(env, name)) return env[name];
    }
  }
  return undefined;
}

export function withBinding(chain: Chain | undefined, name: string, value: Json): Chain {
  return { frames: [{ env: { [name]: value } }], parent: chain };
}

export function key(name: string, seat?: SeatId | null): string {
  return seat ? `${name}@${seat}` : name;
}

export function zoneId(rt: Runtime, s: GameState, name: string, seat?: Json, of?: Json, seatSet?: Json): ZoneId {
  const def = rt.zoneDefs.get(name);
  if (!def) throw new EngineError(`unknown zone "${name}"`);
  if (def.shared) {
    if (!Array.isArray(seatSet)) throw new EngineError(`zone "${name}" is shared by seats and needs them (zone(name, { seats: [a, b] }))`);
    const set = [...(seatSet as SeatId[])].sort((a, b) => s.seats.indexOf(a) - s.seats.indexOf(b));
    const id = `${name}@${set.join('+')}`;
    if (!s.zones[id]) throw new EngineError(`no zone "${name}" shared by ${set.join(' and ')}`);
    return id;
  }
  if (def.on) {
    if (typeof of !== 'string') throw new EngineError(`zone "${name}" belongs to a component and needs one (zone(name, { of }))`);
    const c = s.components[of];
    if (!c || !def.on.includes(c.type)) throw new EngineError(`zone "${name}" is on ${def.on.join(', ')}, not on ${c ? c.type : `"${of}"`}`);
    return `${name}@${of}`;
  }
  if (def.perSeat) {
    if (typeof seat !== 'string') throw new EngineError(`zone "${name}" is per seat and needs a seat`);
    return `${name}@${seat}`;
  }
  return name;
}

export function truthy(v: Json): boolean {
  return v !== null && v !== false && v !== 0 && !(Array.isArray(v) && v.length === 0);
}

function asNum(v: Json, what: string): number {
  if (typeof v !== 'number') throw new EngineError(`${what}: expected a number, got ${JSON.stringify(v)}`);
  return v;
}
function asList(v: Json, what: string): Json[] {
  if (!Array.isArray(v)) throw new EngineError(`${what}: expected a list, got ${JSON.stringify(v)}`);
  return v;
}
function eq(a: Json, b: Json): boolean {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return a === b;
  return canonical(a) === canonical(b);
}
function cmp(a: Json, b: Json): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (a === null && b === null) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  throw new EngineError(`cannot compare ${JSON.stringify(a)} and ${JSON.stringify(b)}`);
}

export function seatList(s: GameState, from: 'all' | 'active' | 'notOut' = 'all'): SeatId[] {
  if (from === 'all') return [...s.seats];
  if (from === 'active') return s.seats.filter((x) => s.status[x] === 'active');
  return s.seats.filter((x) => s.status[x] !== 'out');
}

export function makeHookApi(rt: Runtime, s: GameState, chain?: Chain): HookApi {
  return {
    state: s,
    pack: rt.graph,
    eval: (e: Expr) => evaluate(rt, s, e, chain),
    zoneItems: (z: ZoneId) => s.zones[z]?.items ?? [],
    prop: (c: CompId, name: string) => s.components[c]?.props[name] ?? null,
  };
}

export function evaluate(rt: Runtime, s: GameState, e: Expr, chain?: Chain): Json {
  const ev = (x: Expr, c: Chain | undefined = chain) => evaluate(rt, s, x, c);
  switch (e.k) {
    case 'lit':
      return e.v;
    case 'get': {
      const v = lookup(chain, e.name);
      if (v === undefined) throw new EngineError(`unbound name "$${e.name}"`, e.id);
      return v;
    }
    case 'var': {
      const seat = e.seat ? ev(e.seat) : null;
      const v = s.vars[key(e.name, seat as SeatId | null)];
      return v === undefined ? null : v;
    }
    case 'counter': {
      const seat = e.seat ? ev(e.seat) : null;
      return s.counters[key(e.name, seat as SeatId | null)] ?? 0;
    }
    case 'zone':
      return zoneId(rt, s, e.name, e.seat ? ev(e.seat) : undefined, e.of ? ev(e.of) : undefined, e.seats ? ev(e.seats) : undefined);
    case 'cards': {
      const z = ev(e.zone);
      if (z === null) return [];
      const zone = s.zones[z as string];
      if (!zone) throw new EngineError(`no zone "${z}"`, e.id);
      return [...zone.items];
    }
    case 'top':
    case 'bottom': {
      const zone = s.zones[ev(e.zone) as string];
      if (!zone) throw new EngineError(`no zone`, e.id);
      if (zone.items.length === 0) return null;
      return e.k === 'top' ? zone.items[zone.items.length - 1] : zone.items[0];
    }
    case 'prop': {
      const c = ev(e.comp);
      if (c === null) return null;
      const comp = s.components[c as string];
      if (!comp) throw new EngineError(`no component "${c}"`, e.id);
      return comp.props[e.name] ?? null;
    }
    case 'posOf': {
      const c = ev(e.comp);
      return c === null ? null : (s.pos[c as string] ?? null);
    }
    case 'at': {
      const z = s.zones[ev(e.zone) as string];
      const coords = ev(e.coords) as number[];
      if (!z) throw new EngineError('at: no such zone', e.id);
      return z.items.find((id) => coords.every((v, i) => s.pos[id]?.[i] === v)) ?? null;
    }
    case 'sideOf':
    case 'turnOf':
    case 'marksOf': {
      const c = ev(e.comp);
      if (c === null) return null;
      const comp = s.components[c as string];
      if (!comp) throw new EngineError(`no component "${c}"`, e.id);
      if (e.k === 'sideOf') return comp.side ?? 0;
      if (e.k === 'turnOf') return comp.turn ?? 0;
      return comp.marks?.[e.name] ?? 0;
    }
    case 'ownersOf': {
      const z = ev(e.zone);
      if (z === null) return [];
      let zone = s.zones[z as string];
      if (!zone) throw new EngineError(`no zone "${z}"`, e.id);
      // A zone on a component belongs to whoever has the component (a card tucked under yours is yours).
      while (rt.zoneDefs.get(zone.name)?.on) zone = s.zones[s.where[zone.id.slice(zone.name.length + 1)]];
      return zone.owners ? [...zone.owners] : zone.owner ? [zone.owner] : [];
    }
    case 'zonesOf': {
      const seat = ev(e.seat) as SeatId;
      return Object.values(s.zones)
        .filter((z) => z.name === e.name && (z.owner === seat || (z.owners?.includes(seat) ?? false)))
        .map((z) => z.id);
    }
    case 'hostOf': {
      const z = ev(e.zone);
      if (z === null) return null;
      const zone = s.zones[z as string];
      if (!zone) throw new EngineError(`no zone "${z}"`, e.id);
      return rt.zoneDefs.get(zone.name)?.on ? (z as string).slice(zone.name.length + 1) : null;
    }
    case 'zoneOf': {
      const c = ev(e.comp);
      return c === null ? null : (s.where[c as string] ?? null);
    }
    case 'seats':
      return seatList(s, e.from);
    case 'seatCount':
      return seatList(s, e.from).length;
    case 'status':
      return s.status[ev(e.seat) as string] ?? null;
    case 'nextSeat': {
      const from = ev(e.seat) as string;
      const dir = e.dir ?? 1;
      const n = s.seats.length;
      let i = s.seats.indexOf(from);
      for (let step = 0; step < n; step++) {
        i = (i + dir + n) % n;
        if (!e.skipOut || s.status[s.seats[i]] !== 'out') return s.seats[i];
      }
      return null;
    }
    case 'op':
      return op(e, ev);
    case 'cond':
      return truthy(ev(e.c)) ? ev(e.a) : ev(e.b);
    case 'list':
      return e.items.map((x) => ev(x));
    case 'range': {
      const a = asNum(ev(e.from), 'range'), b = asNum(ev(e.to), 'range');
      const out: number[] = [];
      for (let i = a; i <= b; i++) out.push(i);
      return out;
    }
    case 'count': {
      const v = ev(e.of);
      return v === null ? 0 : asList(v, 'count').length;
    }
    case 'filter':
      return asList(ev(e.list), 'filter').filter((it) => truthy(ev(e.where, withBinding(chain, e.as, it))));
    case 'any':
      return asList(ev(e.list), 'any').some((it) => truthy(ev(e.where, withBinding(chain, e.as, it))));
    case 'map':
      return asList(ev(e.list), 'map').map((it) => ev(e.to, withBinding(chain, e.as, it)));
    case 'agg': {
      let vals = asList(ev(e.list), 'agg');
      if (e.of) vals = vals.map((it) => ev(e.of!, withBinding(chain, e.as ?? 'it', it)));
      if (e.fn === 'sum') return vals.reduce<number>((a, b) => a + asNum(b, 'sum'), 0);
      if (vals.length === 0) return null;
      return vals.reduce((a, b) => (e.fn === 'max' ? (cmp(b, a) > 0 ? b : a) : cmp(b, a) < 0 ? b : a));
    }
    case 'sortBy': {
      const items = asList(ev(e.list), 'sortBy').map((it, i) => ({ it, i, k: ev(e.key, withBinding(chain, e.as, it)) }));
      items.sort((a, b) => (e.desc ? cmp(b.k, a.k) : cmp(a.k, b.k)) || a.i - b.i);
      return items.map((x) => x.it);
    }
    case 'first': {
      const l = ev(e.list);
      return l === null ? null : (asList(l, 'first')[0] ?? null);
    }
    case 'nth': {
      const l = ev(e.list);
      const i = asNum(ev(e.i), 'nth');
      return l === null ? null : (asList(l, 'nth')[i] ?? null);
    }
    case 'last': {
      const l = ev(e.list);
      if (l === null) return null;
      const arr = asList(l, 'last');
      return arr.length ? arr[arr.length - 1] : null;
    }
    case 'has':
      return asList(ev(e.list), 'has').some((x) => eq(x, ev(e.item)));
    case 'distinct': {
      const seen = new Set<string>();
      return asList(ev(e.list), 'distinct').filter((x) => {
        const k = canonical(x);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    case 'field': {
      const r = ev(e.of);
      if (r === null || typeof r !== 'object' || Array.isArray(r)) return null;
      const v = (r as Record<string, Json>)[e.name];
      return v === undefined ? null : v;
    }
    case 'flat': {
      const l = ev(e.list);
      if (l === null) return [];
      return asList(l, 'flat').flatMap((x) => (x === null ? [] : asList(x, 'flat')));
    }
    case 'typeOf': {
      const id = ev(e.comp);
      if (id === null) return null;
      return s.components[id as string]?.type ?? null;
    }
    case 'scriptValue': {
      const hook = rt.hooks[e.name] as ExprHook | undefined;
      if (!hook) throw new EngineError(`unknown script block "${e.name}"`, e.id);
      return hook(makeHookApi(rt, s, chain), ...(e.args ?? []).map((a) => ev(a)));
    }
  }
}

function op(e: Extract<Expr, { k: 'op' }>, ev: (x: Expr) => Json): Json {
  const a = e.args;
  switch (e.op) {
    case 'and':
      return a.every((x) => truthy(ev(x)));
    case 'or':
      return a.some((x) => truthy(ev(x)));
    case 'not':
      return !truthy(ev(a[0]));
    case 'isNull':
      return ev(a[0]) === null;
    case '==':
      return eq(ev(a[0]), ev(a[1]));
    case '!=':
      return !eq(ev(a[0]), ev(a[1]));
    case '<':
      return cmp(ev(a[0]), ev(a[1])) < 0;
    case '<=':
      return cmp(ev(a[0]), ev(a[1])) <= 0;
    case '>':
      return cmp(ev(a[0]), ev(a[1])) > 0;
    case '>=':
      return cmp(ev(a[0]), ev(a[1])) >= 0;
  }
  const nums = a.map((x) => asNum(ev(x), e.op));
  switch (e.op) {
    case '+':
      return nums.reduce((x, y) => x + y, 0);
    case '-':
      return nums.length === 1 ? -nums[0] : nums.slice(1).reduce((x, y) => x - y, nums[0]);
    case '*':
      return nums.reduce((x, y) => x * y, 1);
    case 'div':
      if (nums[1] === 0) throw new EngineError('division by zero', e.id);
      return Math.trunc(nums[0] / nums[1]);
    case 'mod':
      if (nums[1] === 0) throw new EngineError('modulo by zero', e.id);
      return nums[0] % nums[1];
  }
}

export type { Frame };
