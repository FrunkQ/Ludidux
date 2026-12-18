// Board helper: PIECE MOVES. How pieces move and capture, as data, and the legal
// moves that follow. Use it when pieces move from cell to cell: chess and its
// variants, draughts, Halma-style hopping, any "this piece moves like that" game.
// Needs a board from SPACES; put it in a game with GAME.
//
// Directions: compass names (n, ne, e, ...) are fixed on the board; relative names
// f, fr, r, br, b, bl, l, fl turn with the side's facing (side 1 faces n, side 2 s
// unless `facing` says otherwise); sets 'orth', 'diag', 'all'. Leap offsets are
// [right, forward] in the mover's own frame (KNIGHT is the knight's eight).
//
// Patterns (each kind of piece has a list):
//   { step: dirs }              one cell in each direction
//   { slide: dirs, range? }     any distance (up to range), stopped by the first piece
//   { slide: dirs, min, range } exactly min..range cells (a two-cell first move)
//   { leap: offsets }           straight there; pieces in between do not matter
//   { jump: dirs, over? }       over the next cell's piece to the empty cell beyond;
//                               an enemy jumped over is captured; jumps chain
//   capture: 'may' (default) | 'only' | 'never'
//   firstMove: true             only if the piece has never moved
//   passable / takePassing      capture in passing (en passant) on the crossed cells
//   rule: 'R4'                  tags the moves the pattern makes
// Board-wide options: royal (never left attacked), mustCapture (true | 'most'),
// chain ('must' | 'may' | 'none'), castle, promote (swap in a spare piece).
// Move names: from cell, every landing cell, promotion letter: e2e4, e7e8q, c3e5g7.

import { COMPASS, RELATIVE, type Compass, type Geometry, type Vec } from './spaces.js';

// ------------------------------------------------------------------ pieces

export type DirSpec = string | readonly string[];

export interface Pattern {
  step?: DirSpec;
  slide?: DirSpec;
  leap?: readonly Vec[];
  jump?: DirSpec;
  /** Slide: most cells (default no limit). */
  range?: number;
  /** Slide: fewest cells (default 1). */
  min?: number;
  capture?: 'may' | 'only' | 'never';
  /** Jump: what may be jumped over (default 'enemy'). Enemies jumped over are captured. */
  over?: 'enemy' | 'own' | 'any';
  firstMove?: boolean;
  passable?: boolean;
  takePassing?: boolean;
  rule?: string;
}

export interface Piece {
  kind: number;
  side: number;
  /** The component on the cell (when read from a game). */
  id?: string;
}

export interface Promotion {
  /** Kind that promotes (a pawn, a draughts man). */
  kind: number;
  /** Kinds it may become; one kind means no choice and no letter in the move name. */
  to: readonly number[];
  /** How many rows at the far end (seen from the side's facing) count. Default 1. */
  rows?: number;
  /** Or the cells, by side. */
  cells?: Record<number, readonly string[]>;
  /** Zone holding spare pieces to swap in (with props kind and side). */
  spares: string;
  /** Zone the promoted piece goes to. */
  retired: string;
  /** A jump chain stops when the piece promotes (English draughts). Default true. */
  endsChain?: boolean;
  rule?: string;
}

export interface Castle {
  royal: number;
  partner: number;
  /** Cells the royal piece moves towards the partner; the partner lands on the cell the royal crossed last. */
  distance: number;
  /** Directions to look for the partner (default l and r). */
  dirs?: DirSpec;
  rule?: string;
}

export interface Def {
  /** The grid zone the board is (shape 'grid'). */
  zone: string;
  geometry: Geometry;
  /** How each kind of piece moves, by its `kind` prop. */
  pieces: Record<number, readonly Pattern[]>;
  kindProp?: string;
  sideProp?: string;
  /** Number of sides (default 2). Seat sN plays side N. */
  sides?: number;
  /** Which way each side faces (default 1: n, 2: s). */
  facing?: Record<number, Compass>;
  /** Zone captured pieces go to; per seat (`taken@s1`) unless `capturedShared`. Default 'taken'. */
  captured?: string;
  capturedShared?: boolean;
  /** Kind that may never be left attacked (a king). */
  royal?: number;
  royalRule?: string;
  /** Rule tag for taking captured pieces off (default: the moving pattern's rule). */
  captureRule?: string;
  /** Rule tag for a capture in passing. */
  passingRule?: string;
  /** Captures must be made when possible; 'most' = the sequence taking most pieces. */
  mustCapture?: boolean | 'most';
  /** Jump chains: 'must' continue while a jump is possible (default), 'may' stop anywhere, 'none'. */
  chain?: 'must' | 'may' | 'none';
  castle?: Castle;
  promote?: Promotion;
  /** Letters for promotion choices in move names (default q r b n for 5 4 3 2). */
  letters?: Record<number, string>;
  /** Moves of these kinds reset the quiet-move count (as captures do). */
  quietResetKinds?: readonly number[];
  /** Values for the material count (a bot's evaluation). */
  values?: Record<number, number>;
  /** Starting layout: cell name -> component slot, taken from zone `box`. */
  start?: Record<string, string>;
  box?: string;
  /** Prefix for this module's var and script block names (default 'board'). */
  name?: string;
}

export interface Position {
  cells: (Piece | null)[];
  /** Cells that have been the start or end of a move (pieces there have moved). */
  touched: readonly number[];
  /** Last move's crossed cells open to capture in passing: [victim, ...crossed], or []. */
  passing: readonly number[];
  toMove: number;
}

export interface Move {
  from: number;
  to: number;
  /** Landing cells of a jump chain before `to`. */
  via?: number[];
  /** Cells whose pieces are captured. */
  take: number[];
  promo?: number;
  partner?: { from: number; to: number };
  passing?: number[];
  /** A capture in passing. */
  inPassing?: boolean;
  name: string;
  rule?: string;
}

// ------------------------------------------------------------------ rules engine (pure)

export interface Rules {
  readonly def: Def;
  readonly g: Geometry;
  /** Legal moves for the side to move. */
  legal(p: Position): Move[];
  /** Moves by the piece rules, before the royal and must-capture checks. */
  pseudo(p: Position, side?: number): Move[];
  play(p: Position, m: Move): Position;
  attacked(p: Position, cell: number, by: number): boolean;
  /** Is a royal piece of `side` attacked? */
  inCheck(p: Position, side: number): boolean;
  /** Key for repetition: pieces, side to move, castling rights, a usable capture in passing. */
  key(p: Position): string;
  nextSide(side: number): number;
  /** Position from a start layout (cell name -> piece). */
  position(layout: Record<string, Piece>, toMove?: number): Position;
}

export function rules(def: Def): Rules {
  const g = def.geometry;
  const sides = def.sides ?? 2;
  const facing = def.facing ?? { 1: 'n', 2: 's' };
  const chain = def.chain ?? 'must';
  const letters = def.letters ?? { 5: 'q', 4: 'r', 3: 'b', 2: 'n' };
  const nextSide = (s: number) => (s % sides) + 1;

  // Direction names resolved per side, cached.
  const dirCache = new Map<number, Map<DirSpec, string[]>>();
  function dirs(spec: DirSpec, side: number): string[] {
    let bySide = dirCache.get(side);
    if (!bySide) dirCache.set(side, (bySide = new Map()));
    let out = bySide.get(spec);
    if (out) return out;
    const turn = COMPASS.indexOf((facing[side] ?? 'n') as Compass);
    const one = (d: string): string[] => {
      if (d === 'all') return [...g.dirNames];
      if (d === 'orth') return ['f', 'r', 'b', 'l'].flatMap(one);
      if (d === 'diag') return ['fr', 'br', 'bl', 'fl'].flatMap(one);
      const ri = RELATIVE.indexOf(d);
      if (ri >= 0) {
        if (g.kind === 'hex') throw new Error(`board: relative direction '${d}' needs a square or compass board`);
        return [COMPASS[(ri + turn) % 8]];
      }
      return [d];
    };
    out = (typeof spec === 'string' ? [spec] : [...spec]).flatMap(one);
    bySide.set(spec, out);
    return out;
  }
  /** A leap offset [right, forward] turned to the side's facing. */
  function leapVec(v: Vec, side: number): Vec {
    const f = facing[side] ?? 'n';
    if (f === 'n') return v;
    if (f === 's') return [-v[0], -v[1]];
    if (f === 'e') return [v[1], -v[0]];
    if (f === 'w') return [-v[1], v[0]];
    throw new Error(`board: leaps need a facing of n, e, s or w`);
  }

  const promoCells = new Map<number, Set<number>>();
  function inPromo(cell: number, side: number): boolean {
    const pr = def.promote!;
    let set = promoCells.get(side);
    if (!set) {
      set = new Set();
      if (pr.cells) for (const n of pr.cells[side] ?? []) set.add(g.cellOf(n));
      else {
        const rows = pr.rows ?? 1, f = facing[side] ?? 'n';
        for (let c = 0; c < g.size; c++) {
          const [x, y] = g.pos(c);
          if ((f === 'n' && y >= g.h - rows) || (f === 's' && y < rows) || (f === 'e' && x >= g.w - rows) || (f === 'w' && x < rows)) set.add(c);
        }
      }
      promoCells.set(side, set);
    }
    return set.has(cell);
  }

  const name = (from: number, landings: number[], promo?: number) =>
    g.name(from) + landings.map((c) => g.name(c)).join('') + (promo !== undefined && def.promote && def.promote.to.length > 1 ? letters[promo] ?? String(promo) : '');

  function pseudo(p: Position, side = p.toMove, opts: { attackOnly?: boolean } = {}): Move[] {
    const out: Move[] = [];
    const touched = new Set(p.touched);
    const pushMove = (pc: Piece, m: Omit<Move, 'name'>) => {
      if (def.promote && pc.kind === def.promote.kind && inPromo(m.to, side)) {
        for (const k of def.promote.to) out.push({ ...m, promo: k, name: name(m.from, [...(m.via ?? []), m.to], k), rule: m.rule ?? def.promote.rule });
      } else out.push({ ...m, name: name(m.from, [...(m.via ?? []), m.to]) });
    };
    for (let from = 0; from < g.size; from++) {
      const pc = p.cells[from];
      if (!pc || pc.side !== side) continue;
      for (const pat of def.pieces[pc.kind] ?? []) {
        const cap = pat.capture ?? 'may';
        if (opts.attackOnly && cap === 'never') continue;
        if (pat.firstMove && touched.has(from)) continue;
        const rule = pat.rule;
        // Steps and slides.
        const lineDirs = pat.step ?? pat.slide;
        if (lineDirs !== undefined) {
          const max = pat.step !== undefined ? 1 : pat.range ?? Infinity;
          const min = pat.min ?? 1;
          for (const d of dirs(lineDirs, side)) {
            let c = from;
            const crossed: number[] = [];
            for (let k = 1; k <= max; k++) {
              c = g.go(c, d);
              if (c < 0) break;
              const q = p.cells[c];
              if (q) {
                if (q.side !== side && cap !== 'never' && k >= min) pushMove(pc, { from, to: c, take: [c], rule });
                break;
              }
              if (k >= min) {
                if (cap !== 'only') {
                  const passing = pat.passable && crossed.length ? [c, ...crossed] : undefined;
                  pushMove(pc, { from, to: c, take: [], rule, ...(passing ? { passing } : {}) });
                } else if (pat.takePassing && p.passing.length && p.passing.indexOf(c, 1) > 0) {
                  const victim = p.passing[0];
                  if (p.cells[victim] && p.cells[victim]!.side !== side) pushMove(pc, { from, to: c, take: [victim], rule, inPassing: true });
                }
              }
              crossed.push(c);
            }
          }
        }
        // Leaps.
        if (pat.leap) {
          for (const v0 of pat.leap) {
            const c = g.go(from, leapVec(v0, side));
            if (c < 0) continue;
            const q = p.cells[c];
            if (q && q.side === side) continue;
            if (q && cap !== 'never') pushMove(pc, { from, to: c, take: [c], rule });
            if (!q && cap !== 'only') pushMove(pc, { from, to: c, take: [], rule });
          }
        }
        // Jumps (chained).
        if (pat.jump !== undefined) {
          const jumpDirs = dirs(pat.jump, side);
          const over = pat.over ?? 'enemy';
          const walk = (at: number, via: number[], take: number[], jumped: Set<number>) => {
            let any = false;
            for (const d of jumpDirs) {
              const mid = g.go(at, d);
              if (mid < 0 || jumped.has(mid)) continue;
              const q = p.cells[mid];
              if (!q) continue;
              const enemy = q.side !== side;
              if ((over === 'enemy' && !enemy) || (over === 'own' && enemy)) continue;
              const land = g.go(mid, d);
              if (land < 0 || (p.cells[land] && land !== from) || via.includes(land)) continue;
              any = true;
              const take2 = enemy ? [...take, mid] : take;
              const jumped2 = new Set(jumped).add(mid);
              const promotes = def.promote && pc.kind === def.promote.kind && inPromo(land, side) && (def.promote.endsChain ?? true);
              const canGoOn = chain !== 'none' && !promotes;
              const deeper = canGoOn ? walk(land, [...via, land], take2, jumped2) : false;
              if (!deeper || chain === 'may') {
                if (!(cap === 'only' && take2.length === 0) && !(cap === 'never' && take2.length > 0)) {
                  pushMove(pc, { from, to: land, ...(via.length ? { via: [...via] } : {}), take: take2, rule });
                }
              }
            }
            return any;
          };
          walk(from, [], [], new Set());
        }
      }
    }
    // Castling: the royal piece moves towards an unmoved partner over empty, unattacked cells.
    const cs = def.castle;
    if (cs && !opts.attackOnly) {
      for (let from = 0; from < g.size; from++) {
        const pc = p.cells[from];
        if (!pc || pc.side !== side || pc.kind !== cs.royal || touched.has(from)) continue;
        if (isAttackedByOthers(p, from, side)) continue;
        for (const d of dirs(cs.dirs ?? ['l', 'r'], side)) {
          const path: number[] = [];
          let c = from;
          for (;;) {
            c = g.go(c, d);
            if (c < 0 || p.cells[c]) break;
            path.push(c);
          }
          if (c < 0 || path.length < cs.distance) continue;
          const q = p.cells[c]!;
          if (q.side !== side || q.kind !== cs.partner || touched.has(c)) continue;
          const kingPath = path.slice(0, cs.distance);
          if (kingPath.some((x) => isAttackedByOthers(p, x, side))) continue;
          const to = kingPath[kingPath.length - 1];
          out.push({ from, to, take: [], partner: { from: c, to: kingPath[kingPath.length - 2] }, name: name(from, [to]), rule: cs.rule });
        }
      }
    }
    return out;
  }

  /** Could a piece of side `by` capture onto `cell` (treating the cell as holding an enemy)? Walks only, no move lists. */
  function attacked(p: Position, cell: number, by: number): boolean {
    for (let from = 0; from < g.size; from++) {
      const pc = p.cells[from];
      if (!pc || pc.side !== by || from === cell) continue;
      for (const pat of def.pieces[pc.kind] ?? []) {
        if ((pat.capture ?? 'may') === 'never') continue;
        if (pat.firstMove && p.touched.includes(from)) continue;
        const lineDirs = pat.step ?? pat.slide;
        if (lineDirs !== undefined) {
          const max = pat.step !== undefined ? 1 : pat.range ?? Infinity;
          const min = pat.min ?? 1;
          for (const d of dirs(lineDirs, by)) {
            let c = from;
            for (let k = 1; k <= max; k++) {
              c = g.go(c, d);
              if (c < 0) break;
              if (c === cell) {
                if (k >= min) return true;
                break;
              }
              if (p.cells[c]) break;
            }
          }
        }
        if (pat.leap) for (const v0 of pat.leap) if (g.go(from, leapVec(v0, by)) === cell) return true;
        if (pat.jump !== undefined && (pat.over ?? 'enemy') !== 'own') {
          for (const d of dirs(pat.jump, by)) {
            const land = g.go(cell, d);
            if (g.go(from, d) === cell && land >= 0 && !p.cells[land]) return true;
          }
        }
      }
    }
    return false;
  }
  function isAttackedByOthers(p: Position, cell: number, side: number) {
    for (let s = 1; s <= sides; s++) if (s !== side && attacked(p, cell, s)) return true;
    return false;
  }
  function inCheck(p: Position, side: number): boolean {
    if (def.royal === undefined) return false;
    for (let c = 0; c < g.size; c++) {
      const q = p.cells[c];
      if (q && q.side === side && q.kind === def.royal && isAttackedByOthers(p, c, side)) return true;
    }
    return false;
  }

  function play(p: Position, m: Move): Position {
    const cells = p.cells.slice();
    const pc = cells[m.from]!;
    for (const t of m.take) cells[t] = null;
    cells[m.from] = null;
    cells[m.to] = m.promo !== undefined ? { kind: m.promo, side: pc.side } : pc;
    const touched = new Set(p.touched);
    touched.add(m.from).add(m.to);
    if (m.partner) {
      cells[m.partner.to] = cells[m.partner.from];
      cells[m.partner.from] = null;
      touched.add(m.partner.from).add(m.partner.to);
    }
    for (const t of m.take) touched.add(t);
    return { cells, touched: [...touched].sort((a, b) => a - b), passing: m.passing ?? [], toMove: nextSide(p.toMove) };
  }

  function legal(p: Position): Move[] {
    let ms = pseudo(p);
    if (def.royal !== undefined) ms = ms.filter((m) => !inCheck(play(p, m), p.toMove));
    if (def.mustCapture && ms.some((m) => m.take.length)) {
      ms = ms.filter((m) => m.take.length);
      if (def.mustCapture === 'most') {
        const most = Math.max(...ms.map((m) => m.take.length));
        ms = ms.filter((m) => m.take.length === most);
      }
    }
    return ms;
  }

  function key(p: Position): string {
    const pieces = p.cells.map((q) => (q ? `${q.side}${q.kind}` : '.')).join(',');
    let rights = '-';
    if (def.castle) {
      // Unmoved royal pieces, and unmoved partners whose royal piece is unmoved too.
      const t = new Set(p.touched);
      const home = (c: number, kind: number) => p.cells[c]?.kind === kind && !t.has(c);
      const sidesHome = new Set<number>();
      for (let c = 0; c < g.size; c++) if (home(c, def.castle.royal)) sidesHome.add(p.cells[c]!.side);
      const cs: number[] = [];
      for (let c = 0; c < g.size; c++) if ((home(c, def.castle.royal) || home(c, def.castle.partner)) && sidesHome.has(p.cells[c]!.side)) cs.push(c);
      if (cs.length) rights = cs.join('.');
    }
    const passingUsable = p.passing.length && pseudo(p).some((m) => m.take.length === 1 && m.take[0] === p.passing[0] && m.to !== p.passing[0]) ? p.passing.join('.') : '-';
    return `${pieces} ${p.toMove} ${rights} ${passingUsable}`;
  }

  function position(layout: Record<string, Piece>, toMove = 1): Position {
    const cells: (Piece | null)[] = new Array(g.size).fill(null);
    for (const [n, pc] of Object.entries(layout)) cells[g.cellOf(n)] = pc;
    return { cells, touched: [], passing: [], toMove };
  }

  return { def, g, legal, pseudo: (p, side) => pseudo(p, side), play, attacked, inCheck, key, nextSide, position };
}

/** Perft: the number of move sequences of a given length (for checking a move generator). */
export function perft(r: Rules, p: Position, depth: number): number {
  if (depth === 0) return 1;
  const ms = r.legal(p);
  if (depth === 1) return ms.length;
  let n = 0;
  for (const m of ms) n += perft(r, r.play(p, m), depth - 1);
  return n;
}

