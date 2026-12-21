// The flow engine. The game is a tree of blocks walked with an explicit,
// serializable stack of frames, so a game can be saved mid-effect and resumed.
// Every point where a person must act is a prompt; the engine runs until every
// branch is waiting on a prompt or the game has ended.

import { canonical, hashOf, type Json } from '@ludidux/graph';
import { evaluate, key, lookup, makeHookApi, seatList, truthy, zoneId, type Chain } from './evaluate.js';
import * as ops from './ops.js';
import { sideProps } from './component.js';
import { EngineError, Runtime, StuckError } from './runtime.js';
import { applyLegacyStart, runLegacy } from './legacy.js';
import type {
  Answer, ChoiceSpec, CompId, Frame, GameState, LegacyEntry, NodeRef, Order, Prompt, SeatId, Stmt, StmtHook, ZoneId,
} from './types.js';

// ---------------------------------------------------------------- setup

export interface NewGameOptions {
  /**
   * The permanent log of a legacy campaign, laid over the pack before the flow
   * runs (see legacy.ts). Empty or absent for an ordinary game.
   */
  start?: readonly LegacyEntry[];
}

export function newGame(rt: Runtime, seed: string, seatCount: number, opts: NewGameOptions = {}): GameState {
  const { min, max } = rt.graph.players;
  if (seatCount < min || seatCount > max) throw new EngineError(`${rt.graph.id} plays ${min} to ${max}, not ${seatCount}`);
  const seats = Array.from({ length: seatCount }, (_, i) => `s${i + 1}`);
  const s: GameState = {
    pack: rt.graph.id,
    packVersion: rt.graph.version,
    v: 0,
    seed,
    draws: {},
    seats,
    status: Object.fromEntries(seats.map((x) => [x, 'active'])),
    components: {},
    zones: {},
    where: {},
    pos: {},
    counters: {},
    vars: {},
    stack: [{ node: 'flow', pc: 0, env: {} }],
    prompts: [],
    nextPromptId: 1,
    log: [],
    lastIrreversible: -1,
    irreversibleAtV: 0,
    steps: 0,
    fired: {},
    result: null,
  };
  for (const def of rt.zoneDefs.values()) {
    if (def.on) continue;
    if (def.shared) {
      // One zone per set of seats sharing it, named by the seats in table order.
      for (const set of sharedSets(seats, def.shared)) {
        const id = `${def.name}@${set.join('+')}`;
        s.zones[id] = { id, name: def.name, shape: def.shape, visibility: def.visibility, owner: null, owners: set, items: [] };
      }
      continue;
    }
    const owners = def.perSeat ? seats : [null];
    for (const owner of owners) {
      const id = owner ? `${def.name}@${owner}` : def.name;
      s.zones[id] = { id, name: def.name, shape: def.shape, visibility: def.visibility, owner, items: [] };
    }
  }
  let n = 0;
  for (const def of rt.graph.components) {
    const zone = def.zone ?? 'box';
    if (!s.zones[zone]) throw new EngineError(`component ${def.slot} starts in unknown, per-seat or per-component zone "${zone}"`);
    for (let i = 0; i < def.count; i++) {
      const id = `c${++n}`;
      s.components[id] = { id, slot: def.slot, type: def.type, props: sideProps(def, 0), known: [] };
      s.zones[zone].items.push(id);
      s.where[id] = zone;
    }
  }
  // Zones that belong to components (tucked cards, tokens on a card, riders on a tile).
  for (const def of rt.zoneDefs.values()) {
    if (!def.on) continue;
    for (const c of Object.values(s.components)) {
      if (!def.on.includes(c.type)) continue;
      const id = `${def.name}@${c.id}`;
      s.zones[id] = { id, name: def.name, shape: def.shape, visibility: def.visibility, owner: null, items: [] };
    }
  }
  for (const c of rt.counterDefs.values()) {
    for (const owner of c.perSeat ? seats : [null]) s.counters[key(c.name, owner)] = c.initial ?? 0;
  }
  for (const v of rt.varDefs.values()) {
    for (const owner of v.perSeat ? seats : [null]) s.vars[key(v.name, owner)] = v.initial ?? null;
  }
  if (opts.start?.length) applyLegacyStart(rt, s, opts.start);
  run(rt, s);
  return s;
}

/** The seat sets of a shared zone: each pair sitting side by side (one with two seats), or every pair. */
export function sharedSets(seats: SeatId[], kind: 'neighbours' | 'pairs'): SeatId[][] {
  const n = seats.length;
  if (kind === 'pairs') {
    const out: SeatId[][] = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push([seats[i], seats[j]]);
    return out;
  }
  if (n < 2) return [];
  if (n === 2) return [[seats[0], seats[1]]];
  return seats.map((x, i) => (i + 1 < n ? [x, seats[i + 1]] : [seats[0], x]));
}

// ---------------------------------------------------------------- running

interface Ctx {
  rt: Runtime;
  s: GameState;
  budget: number;
}

function resolve(rt: Runtime, ref: NodeRef): Stmt {
  return typeof ref === 'string' ? rt.block(ref) : ref.inline;
}

function childRef(rt: Runtime, parent: NodeRef, child: Stmt): NodeRef {
  if (typeof parent === 'string' && child.id && rt.index.get(child.id) === (child as unknown)) return child.id;
  return { inline: child };
}

function cause(n: Stmt, f: Frame) {
  return { block: n.id ?? (typeof f.node === 'string' ? f.node : undefined), rule: n.rule ?? f.rule };
}

/** Run until every branch waits on a prompt, or the game ends. */
export function run(rt: Runtime, s: GameState): void {
  const ctx: Ctx = { rt, s, budget: rt.options.maxStepsPerAnswer };
  while (!s.result) {
    if (s.stack.length === 0) throw new EngineError('the flow ended without an endGame block');
    const top = s.stack[s.stack.length - 1];
    const n = resolve(rt, top.node);
    if (n.k === 'allSeats' && top.pc === 1) {
      if (!stepBranches(ctx, top)) return;
      continue;
    }
    if (stepStack(ctx, s.stack, { frames: s.stack }, null) === 'wait') return;
  }
}

/** Advance every branch of an allSeats block. Returns true when the block finished. */
function stepBranches(ctx: Ctx, f: Frame): boolean {
  const branches = (f.data!.branches as unknown) as Record<SeatId, Frame[]>;
  const order = f.data!.order as SeatId[];
  const below: Chain = { frames: ctx.s.stack };
  for (const seat of order) {
    const stack = branches[seat];
    while (stack.length > 0 && !ctx.s.result) {
      if (stepStack(ctx, stack, { frames: stack, parent: below }, seat) === 'wait') break;
    }
  }
  if (ctx.s.result) return true;
  if (order.every((seat) => branches[seat].length === 0)) {
    ctx.s.stack.pop();
    return true;
  }
  return false;
}

function push(stack: Frame[], node: NodeRef, env: Record<string, Json> = {}, inherited?: string): void {
  const parentRule = inherited ?? stack[stack.length - 1]?.rule;
  const f: Frame = { node, pc: 0, env };
  if (parentRule) f.rule = parentRule;
  stack.push(f);
}

/** Bind a name into the frame that is now on top (the parent of a finished let or prompt). */
function bindTop(stack: Frame[], chainParent: Chain | undefined, name: string, value: Json): void {
  if (stack.length > 0) stack[stack.length - 1].env[name] = value;
  else if (chainParent && chainParent.frames.length) chainParent.frames[chainParent.frames.length - 1].env[name] = value;
}

function stepStack(ctx: Ctx, stack: Frame[], chain: Chain, branch: SeatId | null): 'ok' | 'wait' {
  // (chain is rebuilt below so that the running block's own bindings stay visible after it pops)
  const { rt, s } = ctx;
  if (--ctx.budget < 0) throw new EngineError(`more than ${rt.options.maxStepsPerAnswer} blocks ran without a prompt: likely an endless loop`);
  s.steps++;
  const f = stack[stack.length - 1];
  const n = resolve(rt, f.node);
  if (n.rule && f.rule !== n.rule) f.rule = n.rule;
  if (n.rule && f.pc === 0 && !f.data?.entered) {
    s.fired[n.rule] = (s.fired[n.rule] ?? 0) + 1;
    (f.data ??= {}).entered = true;
  }
  // Bindings for this block: its own frame first (kept even after it pops), then the stack below.
  const outer = chain.parent;
  chain = { frames: [f], parent: { frames: stack, parent: outer } };
  const ev = (e: Parameters<typeof evaluate>[2]) => evaluate(rt, s, e, chain);
  const c = cause(n, f);
  f.data ??= {};
  const d = f.data;

  switch (n.k) {
    case 'seq':
      if (f.pc < n.body.length) push(stack, childRef(rt, f.node, n.body[f.pc++]));
      else stack.pop();
      return 'ok';

    case 'loop':
      if (f.pc === 0) {
        if (n.while && !truthy(ev(n.while))) {
          stack.pop();
          return 'ok';
        }
        f.pc = 1;
        push(stack, childRef(rt, f.node, n.body));
        return 'ok';
      }
      d.passes = ((d.passes as number) ?? 0) + 1;
      if ((n.until && truthy(ev(n.until))) || (n.max !== undefined && (d.passes as number) >= n.max)) stack.pop();
      else f.pc = 0;
      return 'ok';

    case 'break': {
      for (let i = stack.length - 1; i >= 0; i--) {
        const b = resolve(rt, stack[i].node);
        if (b.k === 'loop' && (!n.label || b.label === n.label)) {
          stack.length = i;
          return 'ok';
        }
      }
      throw new EngineError(`break${n.label ? ` "${n.label}"` : ''} outside a matching loop`, c.block);
    }

    case 'phase':
      if (f.pc === 0) {
        f.pc = 1;
        ops.emitEvent(rt, s, 'phase', { name: n.name }, c);
        push(stack, childRef(rt, f.node, n.body));
      } else stack.pop();
      return 'ok';

    case 'eachSeat': {
      if (f.pc === 0) {
        d.order = orderSeats(ctx, n.order, chain);
        d.i = 0;
        f.pc = 1;
      }
      const order = d.order as SeatId[];
      const skip = n.skip ?? ['out'];
      while ((d.i as number) < order.length) {
        const seat = order[d.i as number];
        d.i = (d.i as number) + 1;
        if (skip.includes(s.status[seat])) continue;
        ops.emitEvent(rt, s, 'turn', { seat }, c);
        push(stack, childRef(rt, f.node, n.body), { [n.as ?? 'seat']: seat });
        return 'ok';
      }
      if (n.untilAllPassed && order.some((x) => s.status[x] === 'active')) d.i = 0;
      else stack.pop();
      return 'ok';
    }

    case 'allSeats': {
      if (branch !== null) throw new EngineError('allSeats cannot be nested inside another allSeats', c.block);
      const seats = (n.seats ? ev(n.seats) : seatList(s, 'notOut')) as SeatId[];
      const branches: Record<string, Frame[]> = {};
      for (const seat of seats) {
        const bf: Frame = { node: childRef(rt, f.node, n.body), pc: 0, env: { [n.as ?? 'seat']: seat } };
        if (f.rule) bf.rule = f.rule;
        branches[seat] = [bf];
      }
      f.data = { order: seats, branches: branches as unknown as Json };
      f.pc = 1;
      return 'ok';
    }

    case 'prompt':
    case 'race': {
      if (d.asked) return 'wait';
      const options = enumerate(ctx, n.choice, chain, c.block);
      if (options.length === 0) {
        if (n.k === 'prompt' && n.ifNone === 'skip') {
          stack.pop();
          bindTop(stack, outer, n.bind, null);
          return 'ok';
        }
        throw new StuckError(`prompt has no legal choice and no "ifNone: skip" path`, c.block);
      }
      const seats = n.k === 'prompt' ? [ev(n.seat) as SeatId] : (ev(n.seats) as SeatId[]);
      const ids: string[] = [];
      for (const seat of seats) {
        const p: Prompt = {
          id: `p${s.nextPromptId++}`,
          seat,
          branch,
          kind: n.choice.k,
          options,
          block: c.block!,
        };
        if (n.label) p.label = n.label;
        if (c.rule) p.rule = c.rule;
        if (n.k === 'race') p.race = true;
        s.prompts.push(p);
        ids.push(p.id);
      }
      d.asked = ids;
      return 'wait';
    }

    case 'if': {
      stack.pop();
      const branchNode = truthy(ev(n.c)) ? n.then : n.else;
      // The if frame is gone, so its own bindings (for example a seat bound by
      // eachSeat when the body is a bare if) move down to the branch.
      if (branchNode) push(stack, childRef(rt, f.node, branchNode), { ...f.env }, f.rule);
      return 'ok';
    }

    case 'let': {
      const v = ev(n.value);
      stack.pop();
      bindTop(stack, outer, n.name, v);
      return 'ok';
    }

    case 'forEach': {
      if (f.pc === 0) {
        const items = ev(n.list);
        if (!Array.isArray(items)) throw new EngineError('forEach needs a list', c.block);
        d.items = items;
        d.i = 0;
        f.pc = 1;
      }
      const items = d.items as Json[];
      if ((d.i as number) >= items.length) stack.pop();
      else {
        const item = items[d.i as number];
        d.i = (d.i as number) + 1;
        push(stack, childRef(rt, f.node, n.body), { [n.as]: item });
      }
      return 'ok';
    }

    case 'runEffect': {
      stack.pop();
      const comp = ev(n.comp);
      if (comp === null) return 'ok';
      const fx = rt.effectBlockId(s.components[comp as string].slot);
      if (fx) push(stack, fx, { ...f.env, self: comp }, f.rule);
      return 'ok';
    }

    case 'script': {
      stack.pop();
      const hook = rt.hooks[n.name] as StmtHook | undefined;
      if (!hook) throw new EngineError(`unknown script block "${n.name}"`, c.block);
      const args = (n.args ?? []).map((a) => ev(a));
      // Plain string compare (no hash) of the state with the log counted, not spelled out: this runs
      // around every script block in referee runs, and the log grows all game.
      const purity = () => canonical({ ...s, log: s.log.length });
      const before = rt.options.checkHookPurity ? purity() : '';
      const out = hook(makeHookApi(rt, s, chain), ...args);
      if (rt.options.checkHookPurity && purity() !== before) throw new EngineError(`script block "${n.name}" changed state directly`, c.block);
      if (out) push(stack, { inline: Array.isArray(out) ? { k: 'seq', body: out } : out }, { ...f.env }, f.rule);
      return 'ok';
    }

    case 'endGame': {
      const winners = ev(n.winners) as SeatId[];
      const sc = rt.graph.scoreCounter;
      const scores = Object.fromEntries(s.seats.map((x) => [x, sc ? (s.counters[key(sc, x)] ?? 0) : 0]));
      ops.emitEvent(rt, s, 'gameOver', { winners, scores }, c);
      s.result = { winners: [...winners], scores };
      s.prompts = [];
      return 'ok';
    }

    default:
      stack.pop();
      applyEffect(ctx, n, chain, c, stack);
      return 'ok';
  }
}

function asComps(v: Json): CompId[] {
  if (v === null) return [];
  return (Array.isArray(v) ? v : [v]) as CompId[];
}

function applyEffect(ctx: Ctx, n: Stmt, chain: Chain, c: ops.Cause, stack: Frame[]): void {
  const { rt, s } = ctx;
  const ev = (e: Parameters<typeof evaluate>[2]) => evaluate(rt, s, e, chain);
  switch (n.k) {
    case 'move': {
      const to = ev(n.to) as ZoneId;
      if (n.between) {
        const [lo, hi] = n.between.map((e) => ev(e) as number);
        for (const comp of asComps(ev(n.comps))) {
          // The depth is drawn after the component leaves its zone, so "anywhere" counts the zone without it.
          const size = s.zones[to]?.items.filter((x) => x !== comp).length ?? 0;
          const depth = ops.randomDepth(rt, s, to, Math.min(lo, size), Math.min(hi, size), c);
          ops.moveComponent(rt, s, comp, to, depth, c);
        }
        return;
      }
      const at = n.index ? (ev(n.index) as number) : (n.at ?? 'top');
      for (const comp of asComps(ev(n.comps))) ops.moveComponent(rt, s, comp, to, at, c);
      return;
    }
    case 'place': {
      const to = ev(n.to) as ZoneId;
      const pos = ev(n.pos);
      if (!Array.isArray(pos) || !pos.every((x) => Number.isSafeInteger(x))) throw new EngineError('place: position must be a list of integers', c.block);
      const turn = n.turn ? ev(n.turn) : null;
      for (const comp of asComps(ev(n.comp))) {
        ops.moveComponent(rt, s, comp, to, 'top', c, pos as number[]);
        if (turn !== null) ops.turnComponent(rt, s, comp, turn as number, c);
      }
      return;
    }
    case 'flip': {
      const side = n.side ? (ev(n.side) as number) : null;
      for (const comp of asComps(ev(n.comps))) ops.flip(rt, s, comp, side, c);
      return;
    }
    case 'rollFace':
      for (const comp of asComps(ev(n.comps))) ops.rollFace(rt, s, comp, c);
      return;
    case 'turn': {
      const to = n.to ? (ev(n.to) as number) : null;
      const by = n.by ? (ev(n.by) as number) : 1;
      for (const comp of asComps(ev(n.comps))) ops.turnComponent(rt, s, comp, to ?? (s.components[comp]?.turn ?? 0) + by, c);
      return;
    }
    case 'mark': {
      const by = ev(n.by) as number;
      for (const comp of asComps(ev(n.comps))) ops.mark(rt, s, comp, n.name, by, c);
      return;
    }
    case 'moveAll': {
      const from = ev(n.from) as ZoneId, to = ev(n.to) as ZoneId;
      // Relative order is kept: bottom-first onto the top, or top-first under the bottom.
      const items = [...s.zones[from].items];
      if (n.at === 'bottom') items.reverse();
      for (const comp of items) ops.moveComponent(rt, s, comp, to, n.at ?? 'top', c);
      return;
    }
    case 'gather': {
      const to = ev(n.to) as ZoneId;
      for (const z of Object.values(s.zones)) {
        if (!n.zones.includes(z.name) || z.id === to) continue;
        for (const comp of [...z.items]) ops.moveComponent(rt, s, comp, to, 'top', c);
      }
      return;
    }
    case 'shuffle': {
      const zid = ev(n.zone) as ZoneId;
      if (n.top === undefined && n.skip === undefined) return ops.shuffleZone(rt, s, zid, c);
      const size = s.zones[zid]?.items.length ?? 0;
      return ops.shuffleZone(rt, s, zid, c, { skip: n.skip ? (ev(n.skip) as number) : 0, n: n.top ? (ev(n.top) as number) : size });
    }
    case 'reveal':
      for (const comp of asComps(ev(n.comps))) ops.reveal(rt, s, comp, c);
      return;
    case 'peek': {
      const seatsV = ev(n.seats);
      const seats = (Array.isArray(seatsV) ? seatsV : [seatsV]) as SeatId[];
      for (const comp of asComps(ev(n.comps))) ops.peek(rt, s, comp, seats, c);
      return;
    }
    case 'adjust': {
      const k = key(n.counter, n.seat ? (ev(n.seat) as SeatId) : null);
      return ops.setCounter(rt, s, k, (s.counters[k] ?? 0) + (ev(n.by) as number), c);
    }
    case 'setCounter': {
      const k = key(n.counter, n.seat ? (ev(n.seat) as SeatId) : null);
      return ops.setCounter(rt, s, k, ev(n.value) as number, c);
    }
    case 'transfer': {
      const def = rt.counterDefs.get(n.counter);
      if (!def) throw new EngineError(`transfer: no counter "${n.counter}" in this pack`, n.id);
      let amount = ev(n.amount) as number;
      if (!Number.isSafeInteger(amount) || amount < 0) throw new EngineError(`transfer of ${n.counter}: ${amount} is not a whole number of 0 or more`, n.id);
      // Each end: a counter (a seat's, or the supply counter), marks on a component (tokens piled on a card or space),
      // or none (an unlimited supply, nowhere). What a source can give: down to its counter's min (a counter without a
      // min may go below zero, as debts and penalties do); marks never below zero.
      type End = Extract<Stmt, { k: 'transfer' }>['from'];
      const at = (e: End): { counter: string; min: number } | { comp: string } | null => {
        if ('seat' in e) return { counter: key(n.counter, ev(e.seat) as SeatId), min: def.min ?? -Infinity };
        if ('comp' in e) return { comp: ev(e.comp) as string };
        if (e.place === 'supply' && def.supply) return { counter: key(def.supply, null), min: rt.counterDefs.get(def.supply)?.min ?? -Infinity };
        return null;
      };
      const markName = (e: End) => ('comp' in e ? (e.mark ?? n.counter) : n.counter);
      const from = at(n.from), to = at(n.to);
      const have = from === null ? Infinity : 'comp' in from ? (s.components[from.comp]?.marks?.[markName(n.from)] ?? 0) : (s.counters[from.counter] ?? 0) - from.min;
      if (have < amount) {
        if (n.short === 'error') throw new EngineError(`transfer of ${amount} ${n.counter}: the source has only ${have}`, n.id);
        if (n.short !== 'partial') return;
        amount = have;
      }
      if (!amount) return;
      if (from && 'comp' in from) ops.mark(rt, s, from.comp, markName(n.from), -amount, c);
      else if (from) ops.setCounter(rt, s, from.counter, (s.counters[from.counter] ?? 0) - amount, c);
      if (to && 'comp' in to) ops.mark(rt, s, to.comp, markName(n.to), amount, c);
      else if (to) ops.setCounter(rt, s, to.counter, (s.counters[to.counter] ?? 0) + amount, c);
      return;
    }
    case 'setVar': {
      const seat = n.seat ? (ev(n.seat) as SeatId) : null;
      const def = rt.varDefs.get(n.name);
      const owner = seat && def?.visibility === 'owner' ? seat : null;
      return ops.setVar(rt, s, key(n.name, seat), ev(n.value), owner, c);
    }
    case 'setStatus':
      return ops.setStatus(rt, s, ev(n.seat) as SeatId, n.status, c);
    case 'emit': {
      const data: Record<string, Json> = {};
      for (const [k, e] of Object.entries(n.data ?? {})) data[k] = ev(e);
      ops.emitEvent(rt, s, n.event, data, c);
      const triggers = rt.triggers.get(n.event) ?? [];
      for (const t of [...triggers].reverse()) {
        if (t.def.when && !truthy(evaluate(rt, s, t.def.when, { frames: [{ env: { event: data } }], parent: chain }))) continue;
        push(stack, t.id, { event: data });
      }
      return;
    }
    case 'legacy':
      return runLegacy(rt, s, n, ev, c);
    case 'roll': {
      const total = ops.roll(rt, s, n.dice, n.stream ?? 'dice', c);
      bindTop(stack, chain.parent?.parent, n.bind, total);
      return;
    }
    default:
      throw new EngineError(`unknown block kind "${(n as Stmt).k}"`, c.block);
  }
}

function orderSeats(ctx: Ctx, order: Order, chain: Chain): SeatId[] {
  const { rt, s } = ctx;
  const ev = (e: Parameters<typeof evaluate>[2], ch: Chain = chain) => evaluate(rt, s, e, ch);
  switch (order.k) {
    case 'clockwise':
    case 'counterClockwise': {
      const start = order.from ? (ev(order.from) as SeatId) : s.seats[0];
      const i = s.seats.indexOf(start);
      if (i < 0) throw new EngineError(`order starts at unknown seat "${start}"`);
      const n = s.seats.length;
      const dir = order.k === 'clockwise' ? 1 : -1;
      return Array.from({ length: n }, (_, j) => s.seats[(i + dir * j + n * n) % n]);
    }
    case 'byKey': {
      const keyed = s.seats.map((seat, i) => ({ seat, i, k: ev(order.key, { frames: [{ env: { seat } }], parent: chain }) }));
      keyed.sort((a, b) => {
        const x = a.k as number, y = b.k as number;
        if (x === null && y === null) return a.i - b.i;
        if (x === null) return 1;
        if (y === null) return -1;
        return (order.desc ? y - x : x - y) || a.i - b.i;
      });
      return keyed.map((x) => x.seat);
    }
    case 'list':
      return ev(order.seats) as SeatId[];
  }
}

// ---------------------------------------------------------------- choices

function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const pick = (start: number, acc: T[]) => {
    if (acc.length === k) {
      out.push([...acc]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      acc.push(items[i]);
      pick(i + 1, acc);
      acc.pop();
    }
  };
  pick(0, []);
  return out;
}

function enumerate(ctx: Ctx, spec: ChoiceSpec, chain: Chain, block?: string): Json[] {
  const { rt, s } = ctx;
  const ev = (e: Parameters<typeof evaluate>[2]) => evaluate(rt, s, e, chain);
  const list = (v: Json): Json[] => {
    if (!Array.isArray(v)) throw new EngineError('choice source must be a list', block);
    return [...new Set(v.map((x) => canonical(x)))].map((x) => JSON.parse(x) as Json);
  };
  switch (spec.k) {
    case 'chooseComponent': {
      const items = list(ev(spec.from));
      const min = spec.min ?? 1, max = spec.max ?? 1;
      if (min === 1 && max === 1) return items;
      const out: Json[] = [];
      for (let k = min; k <= Math.min(max, items.length); k++) out.push(...combinations(items, k));
      return out;
    }
    case 'chooseSeat':
    case 'chooseZone':
    case 'chooseOption':
      return list(ev(spec.from));
    case 'chooseNumber': {
      const lo = ev(spec.min) as number, hi = ev(spec.max) as number;
      const out: number[] = [];
      for (let i = lo; i <= hi; i++) out.push(i);
      return out;
    }
    case 'confirm':
      return [true];
  }
}

// ---------------------------------------------------------------- answers

export class IllegalAnswer extends Error {}

/** Every legal answer for a seat right now (one entry per open prompt). */
export function legalAnswers(s: GameState, seat: SeatId): Answer[] {
  const out: Answer[] = [];
  for (const p of s.prompts) if (p.seat === seat) for (const choice of p.options) out.push({ seat, prompt: p.id, choice });
  return out;
}

/** Validate an answer against the enumerated legal set and apply it. Mutates `s`. */
export function applyAnswer(rt: Runtime, s: GameState, a: Answer): void {
  if (s.result) throw new IllegalAnswer('the game is over');
  const p = s.prompts.find((x) => x.id === a.prompt);
  if (!p) throw new IllegalAnswer(`no open prompt "${a.prompt}" (stale or already answered)`);
  if (p.seat !== a.seat) throw new IllegalAnswer(`prompt ${p.id} belongs to ${p.seat}, not ${a.seat}`);
  const wanted = canonical(a.choice);
  if (!p.options.some((o) => canonical(o) === wanted)) throw new IllegalAnswer(`choice ${wanted} is not legal for prompt ${p.id}`);

  // Find the stack holding the prompt frame.
  let stack = s.stack;
  let parent: Chain | undefined;
  if (p.branch !== null) {
    const top = s.stack[s.stack.length - 1];
    stack = ((top.data!.branches as unknown) as Record<string, Frame[]>)[p.branch];
    parent = { frames: s.stack };
  }
  const frame = stack[stack.length - 1];
  const asked = (frame.data?.asked ?? []) as string[];
  if (!asked.includes(p.id)) throw new EngineError(`prompt ${p.id} is not on top of its stack`);
  const node = resolve(rt, frame.node) as Extract<Stmt, { k: 'prompt' | 'race' }>;

  s.prompts = s.prompts.filter((x) => !asked.includes(x.id));
  stack.pop();
  bindTop(stack, parent, node.bind, a.choice);
  if (node.k === 'race') bindTop(stack, parent, node.winner, a.seat);
  s.log.push({ i: s.log.length, op: 'answer', data: { seat: a.seat, prompt: p.id, choice: a.choice }, vis: [a.seat], pub: ['seat', 'prompt'], block: p.block, ...(p.rule ? { rule: p.rule } : {}) });
  s.v++;
  run(rt, s);
}

/**
 * Withdraw every open prompt and ask again from the current state. Only for
 * test rigging (scenarios that rearrange components) and host-side recovery;
 * normal play never needs it.
 */
export function reopenPrompts(rt: Runtime, s: GameState): void {
  const reset = (stack: Frame[]) => {
    const top = stack[stack.length - 1];
    if (top?.data?.asked) delete top.data.asked;
  };
  reset(s.stack);
  const top = s.stack[s.stack.length - 1];
  if (top && resolve(rt, top.node).k === 'allSeats' && top.pc === 1) {
    for (const branch of Object.values((top.data!.branches as unknown) as Record<string, Frame[]>)) reset(branch);
  }
  s.prompts = [];
  run(rt, s);
}

export { lookup, zoneId };
