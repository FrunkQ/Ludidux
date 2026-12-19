// Map layout editor: lay a scenario's map tiles out once, see that doorways meet,
// put figures, overlays and monsters on spaces for each player count, and save the
// result as setup data for a pack (maps.define({ layout })). Its controls are lifted
// from the Mappadux composite map editor (drag, turn with snapping, flip, stacking
// order, duplicate, delete, undo and redo, pan and zoom; see NOTICE), but tiles sit
// on whole-number spaces and turn in steps of the grid, never free floats.
//
// The page reads only rule data (spaces, sides, props). Pictures of a real game's
// tiles would come from a private asset pack on this device; none are needed here.
// Designing your own scenario is welcome, the same as house rules.

import { packs } from './packs.js';
import { attachGestures } from './maps/gestures.js';
import { LayoutModel, mapPacks, tileCells, type Layout } from './maps/editor.js';
import { LAYOUT as THREE_ROOMS } from '../../../packs/three-rooms/pack.js';

const EXAMPLES: Record<string, Layout> = { 'three-rooms': THREE_ROOMS };
const SQ = 40; // square side, in screen units
const HR = 24; // hex corner radius
const SVGNS = 'http://www.w3.org/2000/svg';

const app = document.getElementById('app')!;
const choices = mapPacks(packs);
const params = new URLSearchParams(location.search);
let packName = params.get('pack') && packs[params.get('pack')!] ? params.get('pack')! : choices[0]?.[0];
let model: LayoutModel;
let view = { x: 60, y: 60, zoom: 1 };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

// ------------------------------------------------------------------ geometry on screen

/** Centre of a cell on screen (before pan and zoom). */
function centre(at: readonly number[]): [number, number] {
  if (model.grid === 'hex') return [HR * Math.sqrt(3) * (at[0] + at[1] / 2), HR * 1.5 * at[1]];
  return [at[0] * SQ + SQ / 2, at[1] * SQ + SQ / 2];
}
/** Corners of a cell, clockwise from the start of side 0 (north-west corner on squares, top on hexes). */
function cornersOf(at: readonly number[]): [number, number][] {
  const [cx, cy] = centre(at);
  if (model.grid === 'hex') return [0, 1, 2, 3, 4, 5].map((k) => [cx + HR * Math.cos(((-90 + 60 * k) * Math.PI) / 180), cy + HR * Math.sin(((-90 + 60 * k) * Math.PI) / 180)]);
  const h = SQ / 2;
  return [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]];
}
/** The cell under a screen point (before pan and zoom). */
function cellAtPoint(x: number, y: number): [number, number] {
  if (model.grid !== 'hex') return [Math.floor(x / SQ), Math.floor(y / SQ)];
  const q = ((Math.sqrt(3) / 3) * x - y / 3) / HR, r = ((2 / 3) * y) / HR;
  let rx = Math.round(q), rz = Math.round(r);
  const ry = Math.round(-q - r);
  const dx = Math.abs(rx - q), dy = Math.abs(ry - (-q - r)), dz = Math.abs(rz - r);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (!(dy > dz)) rz = -rx - ry;
  return [rx + 0, rz + 0];
}
function toWorld(clientX: number, clientY: number): [number, number] {
  const r = canvas.getBoundingClientRect();
  return [(clientX - r.left - view.x) / view.zoom, (clientY - r.top - view.y) / view.zoom];
}

// ------------------------------------------------------------------ page

const canvas = svg('svg', { class: 'maps-canvas', role: 'application', 'aria-label': 'Map layout' }) as SVGSVGElement;
const world = svg('g');
canvas.append(world);
const side = el('aside', { class: 'maps-side' });
const palette = el('div', { class: 'maps-palette' });
const detail = el('div', { class: 'maps-detail' });
const problemsEl = el('ul', { class: 'maps-problems' });
const out = el('textarea', { class: 'maps-out', rows: '10', spellcheck: 'false', 'aria-label': 'Layout as setup data' }) as HTMLTextAreaElement;
const toolbar = el('div', { class: 'maps-toolbar' });

function header() {
  const h = el('header', { class: 'maps-head' });
  h.append(el('h1', {}, 'Map layout'));
  const lede = el('p', { class: 'lede' }, 'Lay out a scenario: drag tiles, turn them (R), flip them (F), check that doorways meet, put figures and monsters on spaces for each player count, and copy the setup data into a pack. Drag empty space to pan, wheel or pinch to zoom. ');
  const home = el('a', { href: '/' }, 'Home');
  lede.append(home);
  h.append(lede);
  const pick = el('select', { 'aria-label': 'Rule pack' }) as HTMLSelectElement;
  for (const [name, p] of choices) pick.append(new Option(`${name} (${p.id})`, name, false, name === packName));
  pick.addEventListener('change', () => {
    packName = pick.value;
    history.replaceState(null, '', `?pack=${encodeURIComponent(packName)}`);
    load();
  });
  const row = el('div', { class: 'controls' });
  row.append(el('label', {}, 'Rule pack '), pick);
  h.append(row);
  return h;
}

function tool(label: string, title: string, fn: () => void, disabled = false) {
  const b = el('button', { type: 'button', title }, label) as HTMLButtonElement;
  b.disabled = disabled;
  b.addEventListener('click', () => {
    fn();
    redraw();
  });
  return b;
}

function storeKey() {
  return `ludidux.maps.${packs[packName].id}`;
}
function save() {
  localStorage.setItem(storeKey(), JSON.stringify(model.toLayout()));
}

function load() {
  if (!packName) {
    app.replaceChildren(header(), el('p', {}, 'No rule pack here has map tiles yet.'));
    return;
  }
  const saved = localStorage.getItem(storeKey());
  let start: Layout | undefined;
  try {
    start = saved ? (JSON.parse(saved) as Layout) : EXAMPLES[packName];
  } catch {
    start = EXAMPLES[packName];
  }
  model = new LayoutModel(packs[packName], start);
  view = { x: 60, y: 60, zoom: 1 };
  redraw();
}

function redraw() {
  drawWorld();
  drawToolbar();
  drawPalette();
  drawDetail();
  const probs = model.problems();
  problemsEl.replaceChildren(...(probs.length ? probs.map((p) => el('li', {}, p)) : [el('li', { class: 'ok' }, 'No problems: tiles fit, doorways meet, every space can be reached.')]));
  out.value = model.toCode();
  save();
}

function drawToolbar() {
  const sel = model.selected;
  const tile = sel?.kind === 'tile' ? model.layout.tiles[sel.index] : undefined;
  const canFlip = !!(tile && model.def(tile.slot)?.back);
  toolbar.replaceChildren(
    tool('Undo', 'Undo (Ctrl+Z)', () => model.undo(), !model.canUndo),
    tool('Redo', 'Redo (Ctrl+Y)', () => model.redo(), !model.canRedo),
    tool('Turn', 'Turn clockwise (R; Shift+R back)', () => model.turn(1), !tile),
    tool('Flip', 'Turn over to its back (F)', () => model.flip(), !canFlip),
    tool('Forward', 'Bring forward (])', () => model.restack('forward'), !sel),
    tool('Back', 'Send back ([)', () => model.restack('back'), !sel),
    tool('Duplicate', 'Duplicate (D)', () => model.duplicate(), !sel),
    tool('Delete', 'Delete (Del)', () => model.remove(), !sel),
    tool('Fit', 'Show the whole map', fit),
    tool('Clear', 'Remove everything', () => model.change(() => ((model.layout.tiles = []), (model.layout.pieces = []), (model.selected = null)))),
  );
}

/** A spot for something new: the cell in the middle of the view. */
function middleCell(): [number, number] {
  const r = canvas.getBoundingClientRect();
  return cellAtPoint((r.width / 2 - view.x) / view.zoom, (r.height / 2 - view.y) / view.zoom);
}

function drawPalette() {
  palette.replaceChildren(el('h2', {}, 'Tiles'));
  for (const d of model.tiles) {
    const u = model.used(d.slot);
    const b = tool(`${d.slot} (${u.used}/${u.count})`, `Add ${d.slot}: ${d.spaces?.length ?? 0} spaces`, () => model.addTile(d.slot, middleCell()), u.used >= u.count);
    palette.append(b);
  }
  palette.append(el('h2', {}, 'Figures and overlays'));
  const zones = packs[packName].zones.filter((z) => z.shape === 'grid' || z.shape === 'hex').map((z) => z.name);
  for (const d of model.pieceDefs) {
    const u = model.used(d.slot);
    const zone = d.type === 'overlay' && zones.includes('overlays') ? 'overlays' : undefined;
    palette.append(tool(`${d.slot} (${u.used}/${u.count})`, `Put ${d.slot} on a space`, () => model.addPiece(d.slot, middleCell(), zone)));
  }
}

function drawDetail() {
  const sel = model.selected;
  detail.replaceChildren();
  if (!sel) {
    detail.append(el('p', { class: 'hint' }, 'Select a tile or a piece to change it.'));
    return;
  }
  if (sel.kind === 'tile') {
    const t = model.layout.tiles[sel.index];
    detail.append(el('h2', {}, t.slot), el('p', {}, `At ${t.at.join(', ')}, turn ${t.turn ?? 0}, ${t.side ? 'back' : 'front'} up. Layer ${sel.index + 1} of ${model.layout.tiles.length}.`));
    return;
  }
  const p = model.layout.pieces![sel.index];
  detail.append(el('h2', {}, p.slot), el('p', {}, `On ${p.at.join(', ')}${p.zone ? `, zone ${p.zone}` : ''}.`));
  const counts = el('fieldset');
  counts.append(el('legend', {}, 'Player counts (none ticked = every count)'));
  const pack = packs[packName];
  for (let n = pack.players.min; n <= pack.players.max; n++) {
    const lab = el('label');
    const box = el('input', { type: 'checkbox', value: String(n) }) as HTMLInputElement;
    box.checked = !!p.players?.includes(n);
    box.addEventListener('change', () => {
      model.setPlayers([...counts.querySelectorAll<HTMLInputElement>('input:checked')].map((b) => Number(b.value)));
      redraw();
    });
    lab.append(box, ` ${n} `);
    counts.append(lab);
  }
  const g = el('label', {}, 'Group (placed later, e.g. when a door opens) ');
  const gi = el('input', { type: 'text', value: p.group ?? '', size: '12' }) as HTMLInputElement;
  gi.addEventListener('change', () => {
    model.setGroup(gi.value);
    redraw();
  });
  g.append(gi);
  detail.append(counts, g);
}

const TILE_FILLS = ['#e9dcc4', '#d8e4cf', '#d6dcea', '#ecd6d6', '#e4d9ec', '#d9ece9'];

function drawWorld() {
  world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.zoom})`);
  world.replaceChildren();
  const m = model.map();
  // Faint grid round the map for orientation.
  const grid = svg('g', { class: 'maps-grid' });
  const xs = model.layout.tiles.flatMap((t) => tileCells(model, t).map((c) => t.at[0] + c.at[0]));
  const ys = model.layout.tiles.flatMap((t) => tileCells(model, t).map((c) => t.at[1] + c.at[1]));
  const [x0, x1, y0, y1] = xs.length ? [Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...ys) - 3, Math.max(...ys) + 3] : [-2, 12, -2, 8];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) grid.append(svg('polygon', { points: cornersOf([x, y]).map((p) => p.join(',')).join(' ') }));
  world.append(grid);
  // Cells covered by more than one tile.
  const seen = new Map<string, number>();
  for (const t of model.layout.tiles) for (const c of tileCells(model, t)) seen.set(`${t.at[0] + c.at[0]},${t.at[1] + c.at[1]}`, (seen.get(`${t.at[0] + c.at[0]},${t.at[1] + c.at[1]}`) ?? 0) + 1);

  model.layout.tiles.forEach((t, i) => {
    const g = svg('g', { class: 'maps-tile', 'data-tile': i, tabindex: 0 });
    if (model.selected?.kind === 'tile' && model.selected.index === i) g.classList.add('selected');
    const fill = TILE_FILLS[model.tiles.findIndex((d) => d.slot === t.slot) % TILE_FILLS.length];
    for (const { space, at } of tileCells(model, t)) {
      const pos = [t.at[0] + at[0], t.at[1] + at[1]];
      const corners = cornersOf(pos);
      const cell = svg('polygon', { points: corners.map((p) => p.join(',')).join(' '), fill, class: 'maps-cell' });
      if ((seen.get(`${pos[0]},${pos[1]}`) ?? 0) > 1) cell.classList.add('overlap');
      g.append(cell);
      const props = space.props ?? {};
      const [cx, cy] = centre(pos);
      if (props.obstacle) g.append(svg('polygon', { points: corners.map((p) => [(p[0] + cx) / 2, (p[1] + cy) / 2].join(',')).join(' '), class: 'maps-obstacle' }));
      if (props.cost && props.cost > 1) {
        const tx = svg('text', { x: cx, y: cy + 4, class: 'maps-prop' });
        tx.textContent = String(props.cost);
        g.append(tx);
      }
      // Sides as placed: the map's own link kinds, so doorways that meet show as joined.
      const cellNo = m.cellAt(pos);
      const n = corners.length;
      for (let s = 0; s < n; s++) {
        const kind = cellNo >= 0 && m.spaces[cellNo].tile === `t${i}` ? m.link(cellNo, s) : 'edge';
        if (kind === 'open') continue;
        const [a, b] = [corners[s], corners[(s + 1) % n]];
        g.append(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: `maps-side ${/^[a-z]+$/.test(kind) ? `k-${kind}` : 'k-other'}` }));
      }
    }
    const cells = tileCells(model, t).map((c) => cornersOf([t.at[0] + c.at[0], t.at[1] + c.at[1]])).flat();
    if (cells.length) {
      const top = Math.min(...cells.map((p) => p[1]));
      const lx = Math.min(...cells.filter((p) => p[1] < top + 1).map((p) => p[0]));
      const label = svg('text', { x: lx + 3, y: top + 10, class: 'maps-label' });
      label.textContent = `${t.slot}${t.turn ? ` ↻${t.turn}` : ''}${t.side ? ' (back)' : ''}`;
      g.append(label);
    }
    world.append(g);
  });

  (model.layout.pieces ?? []).forEach((p, i) => {
    const [cx, cy] = centre(p.at);
    const g = svg('g', { class: `maps-piece${p.zone === 'overlays' ? ' overlay' : ''}`, 'data-piece': i, tabindex: 0 });
    if (model.selected?.kind === 'piece' && model.selected.index === i) g.classList.add('selected');
    const stackAt = (model.layout.pieces ?? []).slice(0, i).filter((q) => q.at[0] === p.at[0] && q.at[1] === p.at[1]).length;
    const dx = stackAt * 6;
    g.append(svg('circle', { cx: cx + dx, cy: cy + dx, r: model.grid === 'hex' ? 13 : 15 }));
    const tx = svg('text', { x: cx + dx, y: cy + dx + 4 });
    tx.textContent = abbrev(p.slot);
    g.append(tx);
    const tags = [p.players ? p.players.join('') + 'p' : '', p.group ? `@${p.group}` : ''].filter(Boolean).join(' ');
    if (tags) {
      const tg = svg('text', { x: cx + dx, y: cy + dx + 24, class: 'maps-tag' });
      tg.textContent = tags;
      g.append(tg);
    }
    world.append(g);
  });
}

const abbrev = (slot: string) => slot.replace(/[^a-z0-9]/gi, '').replace(/^(.)[a-z]*?(\d*)$/i, '$1$2').slice(0, 3) || slot.slice(0, 2);

function fit() {
  const pts = model.layout.tiles.flatMap((t) => tileCells(model, t).flatMap((c) => cornersOf([t.at[0] + c.at[0], t.at[1] + c.at[1]])));
  if (!pts.length) return;
  const r = canvas.getBoundingClientRect();
  const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0])), minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  const zoom = Math.max(0.2, Math.min(3, Math.min((r.width - 40) / (maxX - minX || 1), (r.height - 40) / (maxY - minY || 1))));
  view = { zoom, x: (r.width - (maxX - minX) * zoom) / 2 - minX * zoom, y: (r.height - (maxY - minY) * zoom) / 2 - minY * zoom };
}

// ------------------------------------------------------------------ pointer: drag items, pan, zoom

let drag: { sel: { kind: 'tile' | 'piece'; index: number }; startCell: [number, number]; startAt: [number, number]; moved: boolean; riders: { index: number; at: [number, number] }[] } | null = null;

function itemUnder(target: EventTarget | null): { kind: 'tile' | 'piece'; index: number } | null {
  const g = (target as Element | null)?.closest?.('[data-tile],[data-piece]');
  if (!g) return null;
  return g.hasAttribute('data-piece') ? { kind: 'piece', index: Number(g.getAttribute('data-piece')) } : { kind: 'tile', index: Number(g.getAttribute('data-tile')) };
}

canvas.addEventListener('pointerdown', (e) => {
  const hit = itemUnder(e.target);
  if (!hit || e.button !== 0) return;
  e.stopPropagation();
  model.selected = hit;
  const it = hit.kind === 'tile' ? model.layout.tiles[hit.index] : model.layout.pieces![hit.index];
  // Pieces standing on a tile ride along when it is dragged.
  const on = hit.kind === 'tile' ? new Set(tileCells(model, model.layout.tiles[hit.index]).map((c) => `${it.at[0] + c.at[0]},${it.at[1] + c.at[1]}`)) : new Set<string>();
  const riders = (model.layout.pieces ?? []).flatMap((p, index) => (on.has(`${p.at[0]},${p.at[1]}`) ? [{ index, at: [p.at[0], p.at[1]] as [number, number] }] : []));
  drag = { sel: hit, startCell: cellAtPoint(...toWorld(e.clientX, e.clientY)), startAt: [it.at[0], it.at[1]], moved: false, riders };
  canvas.setPointerCapture(e.pointerId);
  redraw();
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const c = cellAtPoint(...toWorld(e.clientX, e.clientY));
  const at: [number, number] = [drag.startAt[0] + c[0] - drag.startCell[0], drag.startAt[1] + c[1] - drag.startCell[1]];
  const it = drag.sel.kind === 'tile' ? model.layout.tiles[drag.sel.index] : model.layout.pieces![drag.sel.index];
  if (it.at[0] === at[0] && it.at[1] === at[1]) return;
  if (!drag.moved) {
    // One undo step for the whole drag, taken before the first change.
    const back = drag.startAt;
    model.change(() => model.moveTo([back[0], back[1]], drag!.sel));
    drag.moved = true;
  }
  model.moveTo(at, drag.sel);
  for (const r of drag.riders) model.moveTo([r.at[0] + at[0] - drag.startAt[0], r.at[1] + at[1] - drag.startAt[1]], { kind: 'piece', index: r.index });
  redraw();
});
const endDrag = () => {
  drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

let panStart = { x: 0, y: 0 };
let pinchStart = { zoom: 1, x: 0, y: 0 };
attachGestures(canvas, {
  shouldStart: (e) => !itemUnder(e.target),
  onDrag: (g) => {
    if (g.phase === 'start') {
      panStart = { x: view.x, y: view.y };
      if (Math.abs(g.dx) + Math.abs(g.dy) === 0 && model.selected) {
        model.selected = null;
        redraw();
      }
      return;
    }
    view.x = panStart.x + g.dx;
    view.y = panStart.y + g.dy;
    world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.zoom})`);
  },
  onTwoFinger: (g) => {
    if (g.phase === 'start') pinchStart = { zoom: view.zoom, x: view.x, y: view.y };
    const r = canvas.getBoundingClientRect();
    const zoom = Math.max(0.2, Math.min(4, pinchStart.zoom * g.scale));
    const mx = g.midX - r.left - g.panDx, my = g.midY - r.top - g.panDy;
    view = { zoom, x: mx - ((mx - pinchStart.x) * zoom) / pinchStart.zoom + g.panDx, y: my - ((my - pinchStart.y) * zoom) / pinchStart.zoom + g.panDy };
    world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.zoom})`);
  },
  onWheel: (w) => {
    const r = canvas.getBoundingClientRect();
    const zoom = Math.max(0.2, Math.min(4, view.zoom / w.factor));
    const mx = w.clientX - r.left, my = w.clientY - r.top;
    view = { zoom, x: mx - ((mx - view.x) * zoom) / view.zoom, y: my - ((my - view.y) * zoom) / view.zoom };
    world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.zoom})`);
  },
});

document.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).closest('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'z') e.shiftKey ? model.redo() : model.undo();
  else if (ctrl && k === 'y') model.redo();
  else if (ctrl) return;
  else if (k === 'r') model.turn(e.shiftKey ? -1 : 1);
  else if (k === 'f') model.flip();
  else if (k === ']') model.restack('forward');
  else if (k === '[') model.restack('back');
  else if (k === 'd') model.duplicate();
  else if (k === 'delete' || k === 'backspace') model.remove();
  else if (k === 'escape') model.selected = null;
  else if (k.startsWith('arrow') && model.selected) {
    const sel = model.selected;
    const it = sel.kind === 'tile' ? model.layout.tiles[sel.index] : model.layout.pieces![sel.index];
    const d = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] }[k]!;
    model.change(() => model.moveTo([it.at[0] + d[0], it.at[1] + d[1]]));
  } else return;
  e.preventDefault();
  redraw();
});

// ------------------------------------------------------------------ output

function outputPanel() {
  const box = el('section', { class: 'maps-output' });
  box.append(el('h2', {}, 'Setup data'), el('p', { class: 'hint' }, 'Paste this into a pack as the layout for maps.define. Scenario layouts of published games belong in a private asset pack on your own device, not in a shared rule pack.'));
  const row = el('div', { class: 'controls' });
  const copy = el('button', { type: 'button' }, 'Copy') as HTMLButtonElement;
  copy.addEventListener('click', () => void navigator.clipboard?.writeText(out.value).then(() => (copy.textContent = 'Copied'), () => out.select()));
  const json = el('button', { type: 'button' }, 'Download JSON');
  json.addEventListener('click', () => {
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(model.toLayout(), null, 2)], { type: 'application/json' })), download: `${packName}-layout.json` });
    a.click();
  });
  const paste = el('button', { type: 'button' }, 'Load JSON');
  paste.addEventListener('click', () => {
    const text = prompt('Paste a layout (JSON)');
    if (!text) return;
    try {
      const l = JSON.parse(text) as Layout;
      if (!Array.isArray(l.tiles)) throw new Error('no tiles');
      model.change(() => ((model.layout = { grid: model.grid, tiles: l.tiles, pieces: l.pieces ?? [] }), (model.selected = null)));
      redraw();
    } catch (err) {
      alert(`Not a layout: ${(err as Error).message}`);
    }
  });
  const example = el('button', { type: 'button' }, 'Example layout');
  example.addEventListener('click', () => {
    const ex = EXAMPLES[packName];
    if (!ex) return;
    model.change(() => ((model.layout = JSON.parse(JSON.stringify({ ...ex, pieces: ex.pieces ?? [] }))), (model.selected = null)));
    redraw();
  });
  row.append(copy, json, paste, example);
  box.append(row, out);
  return box;
}

app.classList.add('maps-page');
const body = el('div', { class: 'maps-body' });
const stage = el('div', { class: 'maps-stage' });
stage.append(toolbar, canvas);
side.append(palette, detail, el('h2', {}, 'Checks'), problemsEl);
body.append(stage, side);
app.append(header(), body, outputPanel());
load();
requestAnimationFrame(() => {
  fit();
  redraw();
});
