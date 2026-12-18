// Board helper: GAME. Binds a board (SPACES) and its piece moves (PIECE MOVES) to
// a pack: the vars, the script blocks, and flow blocks for a turn.
//
//   const B = board.define({ zone: 'board', geometry, pieces, start, ... });
//   vars: B.vars, hooks: { ...B.hooks, ...your own }, flow: B.setup(), then each turn
//   B.turn(seat); end checks with B.stuck(seat), B.inCheck(seat),
//   B.endWhenStuck(seat, mover), B.repeats(), B.quiet(), B.material(seat).
//   B.read(api) gives the board's `cells` for LINES AND GROUPS inside your own blocks.
//   fromRows(rows, legend) turns a picture of the start position into `start`.

import type { Json } from '@ludidux/graph';
import type { ExprHook, HookApi, Stmt, StmtHook, VarDef } from '@ludidux/core';
import { $, chooseOption, endGame, list, prompt, scriptValue, script, seats, seq, v, when, type E, type List, type Num, type Bool, type Seat } from '../../builders.js';
import { FILES } from './spaces.js';
import { helperHooks } from '../../scripts.js';
import { rules, type Def, type Piece, type Position, type Rules } from './pieces.js';

// ------------------------------------------------------------------ in a game

/** Turn a picture of the board into a start layout. rows[0] is the far row (highest y), read left to right; '.' is empty. */
export function fromRows(rows: readonly string[], legend: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const h = rows.length;
  rows.forEach((row, i) => [...row].forEach((ch, x) => {
    if (ch !== '.' && ch !== ' ') out[`${FILES[x]}${h - i}`] = legend[ch];
  }));
  return out;
}

export interface Bound {
  readonly rules: Rules;
  /** Vars to add to the pack (touched cells, capture in passing, quiet count, history). */
  readonly vars: VarDef[];
  /** Script blocks to add to the pack's hooks. */
  readonly hooks: Record<string, StmtHook | ExprHook>;
  /** Script block: put the start layout on the board and note the start position. */
  setup(): Stmt;
  /** Ask the seat for a move (options = move names) and carry it out. */
  turn(seat: E<Seat>, opts?: { bind?: string; label?: string }): Stmt;
  /** The seat has no legal move. */
  stuck(seat: E<Seat>): E<Bool>;
  /** The seat's royal piece is attacked. */
  inCheck(seat: E<Seat>): E<Bool>;
  /** How many times the position now on the board has been seen (since the last capture or reset move). */
  repeats(): E<Num>;
  /** Moves in a row with no capture and no move by a `quietResetKinds` piece. */
  quiet(): E<Num>;
  /** Material for a seat (own minus others, by `values`). */
  material(seat: E<Seat>): E<Num>;
  /** A seat that is stuck loses if in check (or always, `stuckLoses`), otherwise every seat ties. */
  endWhenStuck(seat: E<Seat>, mover: E<Seat>, opts?: { stuckLoses?: boolean; winRule?: string; drawRule?: string }): Stmt;
  /** The position as the rules see it, read from the game. */
  read(api: HookApi, toMove?: number): Position;
}

const sideOfSeat = (seat: Json) => Number(String(seat).replace(/^s/, ''));

/** Bind a board to a pack: vars, script blocks and flow helpers. */
export function define(def: Def): Bound {
  const r = rules(def);
  const g = def.geometry;
  const P = def.name ?? 'board';
  const V = { touched: `${P}Touched`, passing: `${P}Passing`, quiet: `${P}Quiet`, history: `${P}History` };
  const kindProp = def.kindProp ?? 'kind', sideProp = def.sideProp ?? 'side';
  const lit_ = (x: Json) => ({ k: 'lit', v: x }) as never;

  function read(api: HookApi, toMove = 1): Position {
    const s = api.state;
    const cells: (Piece | null)[] = new Array(g.size).fill(null);
    for (const id of s.zones[def.zone].items) {
      const c = g.cellAtPos(s.pos[id]);
      const comp = s.components[id];
      cells[c] = { kind: comp.props[kindProp] as number, side: comp.props[sideProp] as number, id };
    }
    return { cells, touched: (s.vars[V.touched] as number[]) ?? [], passing: (s.vars[V.passing] as number[]) ?? [], toMove };
  }

  const hooks: Bound['hooks'] = {
    [`${P}Setup`]: (api) => {
      const out: Stmt[] = [];
      const used = new Set<string>();
      const box = def.box ?? 'box';
      for (const [cellName, slot] of Object.entries(def.start ?? {})) {
        const id = api.zoneItems(box).find((c) => api.state.components[c].slot === slot && !used.has(c));
        if (!id) throw new Error(`board: no ${slot} left in ${box} for ${cellName}`);
        used.add(id);
        out.push({ k: 'place', comp: lit_(id), to: lit_(def.zone), pos: lit_(g.pos(g.cellOf(cellName))) } as Stmt);
      }
      return out;
    },
    /** The start position counts towards repetition: note it once the pieces are placed. */
    [`${P}Note`]: (api) => [{ k: 'setVar', name: V.history, value: lit_([r.key(read(api, 1))]) } as Stmt],
    [`${P}Moves`]: (api, seat) => r.legal(read(api, sideOfSeat(seat))).map((m) => m.name),
    [`${P}Play`]: (api, seat, moveName) => {
      const side = sideOfSeat(seat);
      const p = read(api, side);
      const m = r.legal(p).find((x) => x.name === moveName);
      if (!m) throw new Error(`board: ${String(moveName)} is not a legal move`);
      const out: Stmt[] = [];
      const captured = def.capturedShared ? def.captured ?? 'taken' : `${def.captured ?? 'taken'}@${seat}`;
      const tag = (st: Stmt, rule?: string) => (rule ? ({ ...st, rule } as Stmt) : st);
      for (const t of m.take) out.push(tag({ k: 'move', comps: lit_(p.cells[t]!.id!), to: lit_(captured), at: 'top' } as Stmt, (m.inPassing ? def.passingRule : def.captureRule) ?? m.rule));
      const mover = p.cells[m.from]!;
      if (m.promo !== undefined) {
        const pr = def.promote!;
        const spare = api.zoneItems(pr.spares).find((c) => api.prop(c, kindProp) === m.promo && api.prop(c, sideProp) === side);
        if (!spare) throw new Error(`board: no spare piece of kind ${m.promo} for side ${side}`);
        out.push(tag({ k: 'move', comps: lit_(mover.id!), to: lit_(pr.retired), at: 'top' } as Stmt, pr.rule));
        out.push(tag({ k: 'place', comp: lit_(spare), to: lit_(def.zone), pos: lit_(g.pos(m.to)) } as Stmt, pr.rule));
      } else out.push(tag({ k: 'place', comp: lit_(mover.id!), to: lit_(def.zone), pos: lit_(g.pos(m.to)) } as Stmt, m.rule));
      if (m.partner) out.push(tag({ k: 'place', comp: lit_(p.cells[m.partner.from]!.id!), to: lit_(def.zone), pos: lit_(g.pos(m.partner.to)) } as Stmt, m.rule));
      const next = r.play(p, m);
      const reset = m.take.length > 0 || (def.quietResetKinds ?? []).includes(mover.kind);
      const quiet = reset ? 0 : ((api.state.vars[V.quiet] as number) ?? 0) + 1;
      const history = reset ? [] : [...((api.state.vars[V.history] as string[]) ?? [])];
      history.push(r.key(next));
      out.push(
        { k: 'setVar', name: V.touched, value: lit_([...next.touched]) } as Stmt,
        { k: 'setVar', name: V.passing, value: lit_([...next.passing]) } as Stmt,
        { k: 'setVar', name: V.quiet, value: lit_(quiet) } as Stmt,
        { k: 'setVar', name: V.history, value: lit_(history) } as Stmt,
      );
      return out;
    },
    [`${P}Stuck`]: (api, seat) => r.legal(read(api, sideOfSeat(seat))).length === 0,
    [`${P}Check`]: (api, seat) => r.inCheck(read(api, sideOfSeat(seat)), sideOfSeat(seat)),
    [`${P}Repeats`]: (api) => {
      const h = (api.state.vars[V.history] as string[]) ?? [];
      const now = h[h.length - 1];
      return now === undefined ? 0 : h.filter((x) => x === now).length;
    },
    [`${P}Material`]: (api, seat) => {
      const side = sideOfSeat(seat);
      let n = 0;
      for (const q of read(api).cells) if (q) n += (q.side === side ? 1 : -1) * (def.values?.[q.kind] ?? 0);
      return n;
    },
  };

  return {
    rules: r,
    vars: [
      { name: V.touched, initial: [] },
      { name: V.passing, initial: [] },
      { name: V.quiet, initial: 0 },
      { name: V.history, initial: [] },
    ],
    hooks: helperHooks('board.game', hooks),
    read,
    setup: () => seq(script(`${P}Setup`), script(`${P}Note`)),
    turn: (seat, opts = {}) => {
      const bind = opts.bind ?? 'move';
      return seq(prompt(seat, chooseOption(scriptValue<List<Json>>(`${P}Moves`, seat)), bind, { label: opts.label ?? 'move' }), script(`${P}Play`, seat, $(bind)));
    },
    stuck: (seat) => scriptValue<Bool>(`${P}Stuck`, seat),
    inCheck: (seat) => scriptValue<Bool>(`${P}Check`, seat),
    repeats: () => scriptValue<Num>(`${P}Repeats`),
    quiet: () => v<Num>(V.quiet),
    material: (seat) => scriptValue<Num>(`${P}Material`, seat),
    endWhenStuck(seat, mover, o = {}) {
      const tagged = (st: Stmt, rule?: string) => (rule ? ({ ...st, rule } as Stmt) : st);
      const win = tagged(endGame(list<Seat>(mover)), o.winRule);
      const tie = tagged(endGame(seats()), o.drawRule);
      return when(scriptValue<Bool>(`${P}Stuck`, seat), o.stuckLoses ? win : when(scriptValue<Bool>(`${P}Check`, seat), win, tie));
    },
  };
}
