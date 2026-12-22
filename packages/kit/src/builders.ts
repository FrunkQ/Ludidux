// Kit builders: typed TypeScript functions that produce the rule graph (plain
// JSON blocks). Writing a game with these is writing data: the result can be
// hashed, diffed, drawn as blocks and played by the Core.
//
// Types are phantom: E<Num> and E<Seat> are both plain expression blocks at
// run time, but the compiler refuses to pass a seat where a number belongs.

import type { Json } from '@ludidux/graph';
import type { ChoiceSpec, Expr, Order, SeatStatus, Stmt } from '@ludidux/core';

declare const T: unique symbol;
export type E<V> = Expr & { readonly [T]?: V };

export type Seat = { readonly seat: true };
export type Comp = { readonly comp: true };
export type Zone = { readonly zone: true };
export type Num = number;
export type Bool = boolean;
export type Str = string;
export type List<V> = V[];
export type Maybe<V> = V | null;

type Prim = number | string | boolean | null;
/** An expression of type V, or a plain literal of that type (any literal when V cannot be inferred). */
export type Val<V> = E<V> | (unknown extends V ? Prim : [V] extends [undefined] ? Prim : V extends number ? number : V extends string ? string : V extends boolean ? boolean : V extends null ? null : never);

function x<V>(v: Val<V> | E<V>): Expr {
  if (typeof v === 'object' && v !== null) return v as Expr;
  return { k: 'lit', v: v as Json };
}

// ---------------------------------------------------------------- lambdas

let depth = 0;
/** Run a builder lambda with a fresh, depth-based binding name (it1, it2...). Deterministic for a given source. */
function lambda<A, R>(prefix: string, fn: (a: E<A>) => R): { as: string; body: R } {
  depth++;
  try {
    const as = `${prefix}${depth}`;
    return { as, body: fn({ k: 'get', name: as } as E<A>) };
  } finally {
    depth--;
  }
}

// ---------------------------------------------------------------- values

export const lit = <V extends Json>(v: V): E<V> => ({ k: 'lit', v }) as E<V>;
export const nil: E<null> = { k: 'lit', v: null } as E<null>;
/** A name bound earlier by prompt, let, roll or race. Give the type you expect. */
export const $ = <V>(name: string): E<V> => ({ k: 'get', name }) as E<V>;
/** Inside a component's effect: the component being played. */
export const self: E<Comp> = $<Comp>('self');
/** Inside a trigger: the event's data. */
export const event: E<Record<string, Json>> = $('event');

/**
 * A zone: zone('deck'), a seat's own zone('hand', seat), or a zone belonging to
 * a component (declared with `on`): zone('under', { of: card }).
 */
export const zone = (name: string, seat?: E<Seat> | { of: E<Comp> | E<Maybe<Comp>> } | { seats: E<List<Seat>> }): E<Zone> =>
  (seat && 'of' in seat
    ? { k: 'zone', name, of: seat.of }
    : seat && 'seats' in seat
    ? { k: 'zone', name, seats: seat.seats }
    : { k: 'zone', name, ...(seat ? { seat } : {}) }) as E<Zone>;
/** The seats a zone belongs to: its owner, or every seat sharing it (empty for table zones). A zone on a component belongs to whoever has that component. */
export const ownersOf = (z: E<Zone>): E<List<Seat>> => ({ k: 'ownersOf', zone: z }) as E<List<Seat>>;
/** The zones of this name a seat owns or shares, e.g. both boards a seat shares with its neighbours. */
export const zonesOf = (name: string, seat: E<Seat>): E<List<Zone>> => ({ k: 'zonesOf', name, seat }) as E<List<Zone>>;
/** The component a component-owned zone belongs to (null for other zones). */
export const hostOf = (z: E<Zone>): E<Maybe<Comp>> => ({ k: 'hostOf', zone: z }) as E<Maybe<Comp>>;
/** 0 when a component shows its front, 1 when it shows its back. */
export const sideOf = (c: E<Comp> | E<Maybe<Comp>>): E<Num> => ({ k: 'sideOf', comp: c }) as E<Num>;
/** The face a die (or any component with faces) shows, counting from 0. Its props are that face's. */
export const faceOf = sideOf;
/** Turns from upright, in steps of the shape (quarters for cards and squares, sixths for hexes). A used card turned sideways is 1. */
export const turnOf = (c: E<Comp> | E<Maybe<Comp>>): E<Num> => ({ k: 'turnOf', comp: c }) as E<Num>;
/** How many tokens of a kind sit on a component. */
export const marksOf = (c: E<Comp> | E<Maybe<Comp>>, name: string): E<Num> => ({ k: 'marksOf', comp: c, name }) as E<Num>;
export const cards = (z: E<Zone>): E<List<Comp>> => ({ k: 'cards', zone: z }) as E<List<Comp>>;
export const top = (z: E<Zone>): E<Maybe<Comp>> => ({ k: 'top', zone: z }) as E<Maybe<Comp>>;
export const bottom = (z: E<Zone>): E<Maybe<Comp>> => ({ k: 'bottom', zone: z }) as E<Maybe<Comp>>;
export const prop = (c: E<Comp> | E<Maybe<Comp>>, name: string): E<Num> => ({ k: 'prop', comp: c, name }) as E<Num>;
export const zoneOf = (c: E<Comp>): E<Zone> => ({ k: 'zoneOf', comp: c }) as E<Zone>;
/** Position of a placed component ([x, y] for a tile; its rotation is turnOf), or null. */
export const posOf = (c: E<Comp> | E<Maybe<Comp>>): E<Maybe<List<Num>>> => ({ k: 'posOf', comp: c }) as E<Maybe<List<Num>>>;
/** The component placed in a zone at the given coordinates (a prefix of its position), or null. */
export const at = (z: E<Zone>, coords: E<List<Num>>): E<Maybe<Comp>> => ({ k: 'at', zone: z, coords }) as E<Maybe<Comp>>;
export const counter = (name: string, seat?: E<Seat>): E<Num> => ({ k: 'counter', name, ...(seat ? { seat } : {}) }) as E<Num>;
export const v = <V = Json>(name: string, seat?: E<Seat>): E<V> => ({ k: 'var', name, ...(seat ? { seat } : {}) }) as E<V>;
export const seats = (from: 'all' | 'active' | 'notOut' = 'all'): E<List<Seat>> => ({ k: 'seats', from }) as E<List<Seat>>;
export const seatCount = (from: 'all' | 'active' | 'notOut' = 'all'): E<Num> => ({ k: 'seatCount', from }) as E<Num>;
export const status = (seat: E<Seat>): E<Str> => ({ k: 'status', seat }) as E<Str>;
export const nextSeat = (seat: E<Seat>, opts: { dir?: 1 | -1; skipOut?: boolean } = {}): E<Seat> =>
  ({ k: 'nextSeat', seat, ...opts }) as E<Seat>;

// ---------------------------------------------------------------- logic

const op = <R>(o: Extract<Expr, { k: 'op' }>['op'], ...args: Expr[]): E<R> => ({ k: 'op', op: o, args }) as E<R>;
export const add = (...a: Val<Num>[]) => op<Num>('+', ...a.map(x));
export const neg = (a: Val<Num>) => op<Num>('-', x(a));
export const sub = (a: Val<Num>, b: Val<Num>) => op<Num>('-', x(a), x(b));
export const mul = (...a: Val<Num>[]) => op<Num>('*', ...a.map(x));
export const div = (a: Val<Num>, b: Val<Num>) => op<Num>('div', x(a), x(b));
export const mod = (a: Val<Num>, b: Val<Num>) => op<Num>('mod', x(a), x(b));
export const eq = <V>(a: Val<V>, b: Val<V>) => op<Bool>('==', x(a), x(b));
export const ne = <V>(a: Val<V>, b: Val<V>) => op<Bool>('!=', x(a), x(b));
export const lt = (a: Val<Num>, b: Val<Num>) => op<Bool>('<', x(a), x(b));
export const le = (a: Val<Num>, b: Val<Num>) => op<Bool>('<=', x(a), x(b));
export const gt = (a: Val<Num>, b: Val<Num>) => op<Bool>('>', x(a), x(b));
export const ge = (a: Val<Num>, b: Val<Num>) => op<Bool>('>=', x(a), x(b));
export const and = (...a: E<Bool>[]) => op<Bool>('and', ...a);
export const or = (...a: E<Bool>[]) => op<Bool>('or', ...a);
export const not = (a: E<Bool>) => op<Bool>('not', a);
export const isNull = (a: E<unknown>) => op<Bool>('isNull', a);
export const cond = <V>(c: E<Bool>, a: Val<V>, b: Val<V>): E<V> => ({ k: 'cond', c, a: x(a), b: x(b) }) as E<V>;

export const list = <V>(...items: Val<V>[]): E<List<V>> => ({ k: 'list', items: items.map(x) }) as E<List<V>>;
export const range = (from: Val<Num>, to: Val<Num>): E<List<Num>> => ({ k: 'range', from: x(from), to: x(to) }) as E<List<Num>>;
export const count = (of: E<List<unknown>>): E<Num> => ({ k: 'count', of }) as E<Num>;
export const isEmpty = (of: E<List<unknown>>) => eq(count(of), 0);
export const first = <V>(l: E<List<V>>): E<Maybe<V>> => ({ k: 'first', list: l }) as E<Maybe<V>>;
/** Item i of a list, counting from 0 (null when there is none). */
export const nth = <V>(l: E<List<V>>, i: Val<Num>): E<Maybe<V>> => ({ k: 'nth', list: l, i: x(i) }) as E<Maybe<V>>;
export const last = <V>(l: E<List<V>>): E<Maybe<V>> => ({ k: 'last', list: l }) as E<Maybe<V>>;
export const has = <V>(l: E<List<V>>, item: Val<V>): E<Bool> => ({ k: 'has', list: l, item: x(item) }) as E<Bool>;

export function filter<V>(l: E<List<V>>, where: (it: E<V>) => E<Bool>): E<List<V>> {
  const f = lambda('it', where);
  return { k: 'filter', list: l, as: f.as, where: f.body } as E<List<V>>;
}
export function any<V>(l: E<List<V>>, where: (it: E<V>) => E<Bool>): E<Bool> {
  const f = lambda('it', where);
  return { k: 'any', list: l, as: f.as, where: f.body } as E<Bool>;
}
export function map<V, R>(l: E<List<V>>, to: (it: E<V>) => E<R>): E<List<R>> {
  const f = lambda('it', to);
  return { k: 'map', list: l, as: f.as, to: f.body } as E<List<R>>;
}
export function sum<V>(l: E<List<V>>, of?: (it: E<V>) => E<Num>): E<Num> {
  if (!of) return { k: 'agg', fn: 'sum', list: l } as E<Num>;
  const f = lambda('it', of);
  return { k: 'agg', fn: 'sum', list: l, as: f.as, of: f.body } as E<Num>;
}
export function max<V>(l: E<List<V>>, of?: (it: E<V>) => E<Num>): E<Maybe<Num>> {
  if (!of) return { k: 'agg', fn: 'max', list: l } as E<Maybe<Num>>;
  const f = lambda('it', of);
  return { k: 'agg', fn: 'max', list: l, as: f.as, of: f.body } as E<Maybe<Num>>;
}
export function min<V>(l: E<List<V>>, of?: (it: E<V>) => E<Num>): E<Maybe<Num>> {
  if (!of) return { k: 'agg', fn: 'min', list: l } as E<Maybe<Num>>;
  const f = lambda('it', of);
  return { k: 'agg', fn: 'min', list: l, as: f.as, of: f.body } as E<Maybe<Num>>;
}
export function sortBy<V>(l: E<List<V>>, keyOf: (it: E<V>) => E<Num>, opts: { desc?: boolean } = {}): E<List<V>> {
  const f = lambda('it', keyOf);
  return { k: 'sortBy', list: l, as: f.as, key: f.body, ...(opts.desc ? { desc: true } : {}) } as E<List<V>>;
}
/** Items of the list whose key equals the best (max by default) key. */
export function best<V>(l: E<List<V>>, keyOf: (it: E<V>) => E<Num>, opts: { lowest?: boolean } = {}): E<List<V>> {
  const top = opts.lowest ? min(l, keyOf) : max(l, keyOf);
  return filter(l, (it) => eq(keyOf(it), top as E<Num>));
}
/**
 * The list, or `whole` when it is empty. For a choice list worked out from hidden cards (those of a hand that match):
 * check that something matches first, then prompt with orElse(matching, hand). On the other players' phones the hand is
 * stand-ins that match nothing, and a list that is empty only there would stall them.
 */
export const orElse = <V>(l: E<List<V>>, whole: E<List<V>>): E<List<V>> => cond<List<V>>(eq(count(l), 0), whole, l) as E<List<V>>;
/** The list with repeats taken out (the first of each kept, in order). */
export const distinct = <V>(l: E<List<V>>): E<List<V>> => ({ k: 'distinct', list: l }) as E<List<V>>;
/** A component's type, as declared on its row (e.g. 'card', 'follower', 'die'). */
export const typeOf = (c: E<Comp> | E<Maybe<Comp>>): E<Str> => ({ k: 'typeOf', comp: c }) as E<Str>;
/** One named value of a record: field(event, 'seat') reads the seat out of a trigger's event data. */
export const field = <V = Json>(of: E<unknown>, name: string): E<V> => ({ k: 'field', of, name }) as E<V>;
/** Join a list of lists into one list: flat(map(seats(), s => cards(zone('hand', s)))) is every hand's cards. */
export const flat = <V>(l: E<List<List<V>>>): E<List<V>> => ({ k: 'flat', list: l }) as E<List<V>>;
export const scriptValue = <V>(name: string, ...args: Expr[]): E<V> => ({ k: 'scriptValue', name, args }) as E<V>;

// ---------------------------------------------------------------- choices

export const chooseComponent = (from: E<List<Comp>>, opts: { min?: number; max?: number } = {}): ChoiceSpec => ({ k: 'chooseComponent', from, ...opts });
export const chooseSeat = (from: E<List<Seat>>): ChoiceSpec => ({ k: 'chooseSeat', from });
export const chooseZone = (from: E<List<Zone>>): ChoiceSpec => ({ k: 'chooseZone', from });
export const chooseOption = <V>(from: E<List<V>>): ChoiceSpec => ({ k: 'chooseOption', from });
export const chooseNumber = (lo: Val<Num>, hi: Val<Num>): ChoiceSpec => ({ k: 'chooseNumber', min: x(lo), max: x(hi) });
export const confirm = (): ChoiceSpec => ({ k: 'confirm' });

// ---------------------------------------------------------------- orders

export const clockwise = (from?: E<Seat>): Order => ({ k: 'clockwise', ...(from ? { from } : {}) });
export const counterClockwise = (from?: E<Seat>): Order => ({ k: 'counterClockwise', ...(from ? { from } : {}) });
/** Seats sorted by a key worked out per seat (lowest first unless desc). Seats whose key is null go last. */
export function byKey(keyOf: (seat: E<Seat>) => E<Num> | E<Maybe<Num>>, opts: { desc?: boolean } = {}): Order {
  return { k: 'byKey', key: keyOf($<Seat>('seat')), ...(opts.desc ? { desc: true } : {}) };
}
export const seatOrder = (l: E<List<Seat>>): Order => ({ k: 'list', seats: l });

// ---------------------------------------------------------------- flow

export const seq = (...body: Stmt[]): Stmt => ({ k: 'seq', body });
export function loop(body: Stmt, opts: { label?: string; while?: E<Bool>; until?: E<Bool>; max?: number } = {}): Stmt {
  return { k: 'loop', body, ...opts } as Stmt;
}
export const repeat = (times: number, body: Stmt): Stmt => ({ k: 'loop', body, max: times });
export const brk = (label?: string): Stmt => ({ k: 'break', ...(label ? { label } : {}) });
export const phase = (name: string, body: Stmt): Stmt => ({ k: 'phase', name, body });
export function eachSeat(order: Order, body: (seat: E<Seat>) => Stmt, opts: { skip?: SeatStatus[]; untilAllPassed?: boolean } = {}): Stmt {
  const f = lambda('seat', body);
  return { k: 'eachSeat', order, as: f.as, body: f.body, ...opts } as Stmt;
}
export function allSeats(body: (seat: E<Seat>) => Stmt, opts: { seats?: E<List<Seat>> } = {}): Stmt {
  const f = lambda('seat', body);
  return { k: 'allSeats', as: f.as, body: f.body, ...opts } as Stmt;
}
export function forEach<V>(l: E<List<V>>, body: (it: E<V>) => Stmt): Stmt {
  const f = lambda('it', body);
  return { k: 'forEach', list: l, as: f.as, body: f.body };
}
/** Ask a seat to choose; the answer is bound to `bind` for the blocks after it. */
export function prompt(seat: E<Seat>, choice: ChoiceSpec, bind: string, opts: { ifNone?: 'skip'; label?: string } = {}): Stmt {
  return { k: 'prompt', seat, choice, bind, ...opts };
}
/** First valid answer from any of the seats wins; binds the answer and the winning seat. */
export function race(seatsE: E<List<Seat>>, choice: ChoiceSpec, bind: string, winner: string, opts: { label?: string } = {}): Stmt {
  return { k: 'race', seats: seatsE, choice, bind, winner, ...opts };
}
export const when = (c: E<Bool>, then: Stmt, otherwise?: Stmt): Stmt => ({ k: 'if', c, then, ...(otherwise ? { else: otherwise } : {}) });
export const let_ = <V>(name: string, value: E<V> | Val<V>): Stmt => ({ k: 'let', name, value: x(value as Val<V>) });

// ---------------------------------------------------------------- effects

export const move = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, to: E<Zone>, at: 'top' | 'bottom' = 'top'): Stmt => ({ k: 'move', comps, to, at });
/** Put a component in a zone at a position (a list of integers such as [x, y]), optionally turned. */
export const place = (comp: E<Comp> | E<Maybe<Comp>>, to: E<Zone>, pos: E<List<Num>> | E<Json>, opts: { turn?: Val<Num> } = {}): Stmt =>
  ({ k: 'place', comp, to, pos, ...(opts.turn !== undefined ? { turn: x(opts.turn) } : {}) });
/** Turn two-sided components over: to the other side, or to side 0 (front) or 1 (back). Needs a `back` on the component. */
export const flip = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, side?: Val<Num>): Stmt => ({ k: 'flip', comps, ...(side !== undefined ? { side: x(side) } : {}) });
/** Roll dice (or anything with faces): each shows a random face, and its props become that face's. */
export const rollFace = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>): Stmt => ({ k: 'rollFace', comps });
/** Set a die (or anything with faces) to a face, counting from 0. */
export const setFace = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, face: Val<Num>): Stmt => ({ k: 'flip', comps, side: x(face) });
/** Turn components to a turn (0 = upright; a card sideways = 1). */
export const turnTo = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, to: Val<Num>): Stmt => ({ k: 'turn', comps, to: x(to) });
/** Turn components by some steps (default one step clockwise; negative turns back). */
export const turnBy = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, by: Val<Num> = 1): Stmt => ({ k: 'turn', comps, by: x(by) });
/** Put tokens of a kind on components (a negative number takes them off; never below zero). */
export const mark = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, name: string, by: Val<Num>): Stmt => ({ k: 'mark', comps, name, by: x(by) });
/** Tuck a component under another (into the host's zone declared with `on`), at the bottom of what is already there. */
export const tuck = (comp: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, zoneName: string, host: E<Comp> | E<Maybe<Comp>>): Stmt =>
  move(comp, zone(zoneName, { of: host }), 'bottom');
/** Move components into a zone at a depth counted from the top: 0 = on top, 1 = under the top one, past the bottom = at the bottom. */
export const moveAt = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, to: E<Zone>, depth: Val<Num>): Stmt => ({ k: 'move', comps, to, index: x(depth) });
/** Move components into a zone at a random depth from lo to hi, both counted from the top (0 = on top). Each one is drawn separately. */
export const moveBetween = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, to: E<Zone>, lo: Val<Num>, hi: Val<Num>): Stmt => ({ k: 'move', comps, to, between: [x(lo), x(hi)] });
export const moveAll = (from: E<Zone>, to: E<Zone>, at: 'top' | 'bottom' = 'top'): Stmt => ({ k: 'moveAll', from, to, at });
/** Move every component in every instance of the named zones to one zone (round reset). */
export const gather = (zones: string[], to: E<Zone>): Stmt => ({ k: 'gather', zones, to });
/** Shuffle a whole zone; or only part of it: `top` items, starting `skip` items down from the top. */
export const shuffle = (z: E<Zone>, part: { top?: Val<Num>; skip?: Val<Num> } = {}): Stmt =>
  ({ k: 'shuffle', zone: z, ...(part.top !== undefined ? { top: x(part.top) } : {}), ...(part.skip !== undefined ? { skip: x(part.skip) } : {}) });
/** Move the top n components of one zone to another, one at a time. */
export const draw = (from: E<Zone>, to: E<Zone>, n: number = 1): Stmt => (n === 1 ? move(top(from), to) : repeat(n, move(top(from), to)));
export const reveal = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>): Stmt => ({ k: 'reveal', comps });
export const peek = (comps: E<Comp> | E<Maybe<Comp>> | E<List<Comp>>, seatsE: E<Seat> | E<List<Seat>>): Stmt => ({ k: 'peek', comps, seats: seatsE });
export const adjust = (name: string, seat: E<Seat> | null, by: Val<Num>): Stmt => ({ k: 'adjust', counter: name, ...(seat ? { seat } : {}), by: x(by) });
/** Where a transferred amount comes from or goes: a seat, the counter's supply, tokens on a component ({ on: comp, mark? }), or nowhere (the rule creates or destroys it). */
export type TransferPlace = E<Seat> | 'supply' | 'nowhere' | { on: E<Comp> | E<Maybe<Comp>>; mark?: string };
/**
 * Move an amount of a quantity (points, resources, money, tokens) from one place to another in one step: the only way
 * a quantity counter changes. `short`: when the source has too little, move nothing (skip, the default), what there
 * is (partial), or stop the game (error). Scoring is a transfer from 'nowhere': write it so the rule says so.
 */
export const transfer = (amount: Val<Num>, counter: string, from: TransferPlace, to: TransferPlace, short?: 'skip' | 'partial' | 'error'): Stmt => {
  const end = (p: TransferPlace) => (p === 'supply' || p === 'nowhere' ? { place: p } : typeof p === 'object' && p !== null && 'on' in p ? { comp: p.on as Expr, ...(p.mark ? { mark: p.mark } : {}) } : { seat: p as Expr });
  return { k: 'transfer', counter, amount: x(amount), from: end(from), to: end(to), ...(short ? { short } : {}) } as Stmt;
};
/** Points scored or lost by a seat, when the amount may be either: from nowhere when it is above 0, back to nowhere when below. */
export const scoreChange = (amount: E<Num>, counter: string, seat: E<Seat>): Stmt =>
  seq(when(gt(amount, 0), transfer(amount, counter, 'nowhere', seat)), when(lt(amount, 0), transfer(neg(amount), counter, seat, 'nowhere')));
export const setCounter = (name: string, seat: E<Seat> | null, value: Val<Num>): Stmt => ({ k: 'setCounter', counter: name, ...(seat ? { seat } : {}), value: x(value) });
export const setVar = <V>(name: string, seat: E<Seat> | null, value: E<V> | Val<V>): Stmt => ({ k: 'setVar', name, ...(seat ? { seat } : {}), value: x(value as Val<V>) });
export const setStatus = (seat: E<Seat>, s: SeatStatus): Stmt => ({ k: 'setStatus', seat, status: s });
export const emit = (event: string, data: Record<string, Expr> = {}): Stmt => ({ k: 'emit', event, data });
export const roll = (dice: string, bind: string, stream?: string): Stmt => ({ k: 'roll', dice, bind, ...(stream ? { stream } : {}) });
export const endGame = (winners: E<List<Seat>>): Stmt => ({ k: 'endGame', winners });
export const runEffect = (comp: E<Comp> | E<Maybe<Comp>>): Stmt => ({ k: 'runEffect', comp });
export const script = (name: string, ...args: Expr[]): Stmt => ({ k: 'script', name, args });

/** Tag a block with the rule it implements. */
export function R<B extends Stmt | Expr>(rule: string, block: B): B {
  return { ...block, rule };
}
