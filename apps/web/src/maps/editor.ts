// The map layout editor's working model, with no page in it (so it is tested on
// its own). A layout is what a pack's maps.define({ layout }) reads: tiles by slot
// at whole-number positions with a turn and a side, and pieces on spaces with the
// player counts they are for and a group placed later. Undo and redo keep whole
// snapshots, as the Mappadux composite editor does (capped at 100).

import type { ComponentDef, GamePack } from '@ludidux/core';
import { sideSpaces } from '@ludidux/core';
import { maps } from '@ludidux/kit';

export type Layout = maps.Layout;
type Tile = Layout['tiles'][number];
type Piece = NonNullable<Layout['pieces']>[number];

export interface Selection {
  kind: 'tile' | 'piece';
  index: number;
}

export const isTile = (d: ComponentDef) => (d.spaces?.length ?? 0) > 0 || (d.back?.spaces?.length ?? 0) > 0;

/** Packs that have at least one map tile. */
export const mapPacks = (packs: Record<string, GamePack>) => Object.entries(packs).filter(([, p]) => p.components.some(isTile));

export class LayoutModel {
  layout: Layout = { tiles: [], pieces: [] };
  selected: Selection | null = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];

  constructor(readonly pack: GamePack, start?: Layout) {
    if (start) this.layout = clone({ tiles: start.tiles ?? [], pieces: start.pieces ?? [], ...(start.grid ? { grid: start.grid } : {}) });
    this.layout.grid = this.grid;
  }

  get grid(): 'square' | 'hex' {
    return this.pack.components.find((d) => isTile(d) && d.grid)?.grid ?? 'square';
  }
  get tiles(): ComponentDef[] {
    return this.pack.components.filter(isTile);
  }
  /** Components that can stand or lie on a space: anything that is not a tile. */
  get pieceDefs(): ComponentDef[] {
    return this.pack.components.filter((d) => !isTile(d));
  }
  def(slot: string) {
    return this.pack.components.find((d) => d.slot === slot);
  }
  /** How many of a slot the layout uses (the most at any one player count, for pieces) against how many the pack has. */
  used(slot: string): { used: number; count: number } {
    const count = this.def(slot)?.count ?? 0;
    const tiles = this.layout.tiles.filter((t) => t.slot === slot).length;
    let pieces = 0;
    for (let n = this.pack.players.min; n <= this.pack.players.max; n++) pieces = Math.max(pieces, (this.layout.pieces ?? []).filter((p) => p.slot === slot && (!p.players || p.players.includes(n))).length);
    return { used: tiles + pieces, count };
  }

  private snap() {
    this.undoStack.push(JSON.stringify({ l: this.layout, s: this.selected }));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }
  /** Run a change as one undo step. */
  change(fn: () => void) {
    this.snap();
    fn();
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(JSON.stringify({ l: this.layout, s: this.selected }));
    ({ l: this.layout, s: this.selected } = JSON.parse(prev));
  }
  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(JSON.stringify({ l: this.layout, s: this.selected }));
    ({ l: this.layout, s: this.selected } = JSON.parse(next));
  }

  addTile(slot: string, at: [number, number]) {
    this.change(() => {
      this.layout.tiles.push({ slot, at });
      this.selected = { kind: 'tile', index: this.layout.tiles.length - 1 };
    });
  }
  addPiece(slot: string, at: [number, number], zone?: string) {
    this.change(() => {
      (this.layout.pieces ??= []).push({ slot, at, ...(zone ? { zone } : {}) });
      this.selected = { kind: 'piece', index: this.layout.pieces.length - 1 };
    });
  }
  private item(sel = this.selected): Tile | Piece | undefined {
    if (!sel) return undefined;
    return sel.kind === 'tile' ? this.layout.tiles[sel.index] : this.layout.pieces?.[sel.index];
  }
  /** Move the selection to a position (no undo step: a drag makes one when it starts). */
  moveTo(at: [number, number], sel = this.selected) {
    const it = this.item(sel);
    if (it) it.at = at;
  }
  /** Turn the selected tile one step clockwise (or back). */
  turn(by = 1) {
    const sel = this.selected;
    if (sel?.kind !== 'tile') return;
    const n = this.grid === 'hex' ? 6 : 4;
    this.change(() => {
      const t = this.layout.tiles[sel.index];
      const before = this.corner(t);
      const r = ((((t.turn ?? 0) + by) % n) + n) % n;
      if (r) t.turn = r;
      else delete t.turn;
      // Turn in place: keep the tile's top-left where it was, rather than swinging it round its origin.
      const after = this.corner(t);
      t.at = [t.at[0] + before[0] - after[0], t.at[1] + before[1] - after[1]];
    });
  }
  /** Top-left of a tile's spaces as placed (smallest row, then smallest column in it). */
  private corner(t: Tile): [number, number] {
    const cells = tileCells(this, t).map((c) => c.at);
    if (!cells.length) return [0, 0];
    const y = Math.min(...cells.map((c) => c[1]));
    return [Math.min(...cells.filter((c) => c[1] === y).map((c) => c[0])), y];
  }
  /** Turn the selected tile over, if it has a back with spaces. */
  flip() {
    const sel = this.selected;
    if (sel?.kind !== 'tile') return;
    const t = this.layout.tiles[sel.index];
    const d = this.def(t.slot);
    if (!d?.back) return;
    this.change(() => {
      if (t.side) delete t.side;
      else t.side = 1;
    });
  }
  /** Stacking order: a tile later in the list lies on top. */
  restack(dir: 'forward' | 'back' | 'front' | 'bottom') {
    const sel = this.selected;
    if (!sel) return;
    const list: (Tile | Piece)[] = sel.kind === 'tile' ? this.layout.tiles : (this.layout.pieces ?? []);
    const i = sel.index;
    const j = dir === 'forward' ? Math.min(list.length - 1, i + 1) : dir === 'back' ? Math.max(0, i - 1) : dir === 'front' ? list.length - 1 : 0;
    if (i === j) return;
    this.change(() => {
      const [it] = list.splice(i, 1);
      list.splice(j, 0, it);
      this.selected = { kind: sel.kind, index: j };
    });
  }
  duplicate() {
    const it = this.item();
    const sel = this.selected;
    if (!it || !sel) return;
    this.change(() => {
      const copy = clone(it);
      copy.at = [it.at[0] + 1, it.at[1] + 1];
      if (sel.kind === 'tile') this.layout.tiles.push(copy as Tile);
      else (this.layout.pieces ??= []).push(copy as Piece);
      this.selected = { kind: sel.kind, index: (sel.kind === 'tile' ? this.layout.tiles : this.layout.pieces!).length - 1 };
    });
  }
  remove() {
    const sel = this.selected;
    if (!sel) return;
    this.change(() => {
      if (sel.kind === 'tile') this.layout.tiles.splice(sel.index, 1);
      else this.layout.pieces?.splice(sel.index, 1);
      this.selected = null;
    });
  }
  /** Player counts a selected piece is for (empty = every count). */
  setPlayers(counts: number[]) {
    const sel = this.selected;
    if (sel?.kind !== 'piece') return;
    this.change(() => {
      const p = this.layout.pieces![sel.index];
      const all = counts.length === 0 || counts.length === this.pack.players.max - this.pack.players.min + 1;
      if (all) delete p.players;
      else p.players = [...counts].sort((a, b) => a - b);
    });
  }
  setGroup(group: string) {
    const sel = this.selected;
    if (sel?.kind !== 'piece') return;
    this.change(() => {
      const p = this.layout.pieces![sel.index];
      if (group.trim()) p.group = group.trim();
      else delete p.group;
    });
  }

  /** The stitched map of the tiles as laid out now. */
  map(): maps.MapGraph {
    return maps.stitch(
      this.layout.tiles.map((t, i) => ({ id: `t${i}`, slot: t.slot, def: this.def(t.slot)!, at: t.at, turn: t.turn ?? 0, side: t.side ?? 0 })).filter((t) => t.def),
      {},
    );
  }

  /** Problems to show: overlaps, doorways to nowhere or into walls, cut-off spaces, too many of a slot, pieces off the map. */
  problems(): string[] {
    const m = this.map();
    const c = maps.check(m);
    const out = [
      ...c.overlaps.map((x) => x.replace(/tiles t(\d+) and t(\d+)/, (_, a, b) => `tiles ${this.layout.tiles[+a].slot} and ${this.layout.tiles[+b].slot}`)),
      ...c.blocked.map((x) => `doorway at ${x} meets a wall`),
      ...c.nowhere.map((x) => `doorway at ${x} leads nowhere (fine for an exit)`),
      ...(c.unreachable.length ? [`${c.unreachable.length} space(s) cannot be reached: ${c.unreachable.slice(0, 6).join(' ')}${c.unreachable.length > 6 ? ' ...' : ''}`] : []),
    ];
    for (const slot of new Set([...this.layout.tiles.map((t) => t.slot), ...(this.layout.pieces ?? []).map((p) => p.slot)])) {
      const u = this.used(slot);
      if (u.used > u.count) out.push(`${slot}: ${u.used} used, the pack has ${u.count}`);
    }
    (this.layout.pieces ?? []).forEach((p) => {
      if (m.cellAt(p.at) < 0) out.push(`${p.slot} at ${p.at.join(',')} is not on a space`);
    });
    return out;
  }

  /** The layout as setup data for maps.define({ layout }). */
  toLayout(): Layout {
    const l = clone(this.layout);
    if (!l.pieces?.length) delete l.pieces;
    return l;
  }
  /** As TypeScript to paste into a pack. */
  toCode(name = 'LAYOUT'): string {
    const j = (x: unknown) => JSON.stringify(x).replace(/"(\w+)":/g, '$1: ').replace(/,/g, ', ').replace(/"/g, "'");
    const l = this.toLayout();
    const lines = [`export const ${name}: maps.Layout = {`, `  grid: '${l.grid ?? 'square'}',`, '  tiles: ['];
    for (const t of l.tiles) lines.push(`    ${j(t)},`);
    lines.push('  ],');
    if (l.pieces) {
      lines.push('  pieces: [');
      for (const p of l.pieces) lines.push(`    ${j(p)},`);
      lines.push('  ],');
    }
    lines.push('};');
    return lines.join('\n');
  }
}

/** Spaces a tile shows on the side given, already turned, relative to its origin. */
export function tileCells(model: LayoutModel, t: Tile) {
  const d = model.def(t.slot);
  if (!d) return [];
  return sideSpaces(d, t.side).map((s) => ({ space: s, at: maps.turnCell(model.grid, s.at, t.turn ?? 0) }));
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
