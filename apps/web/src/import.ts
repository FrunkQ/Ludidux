// Bring a game in: the import tool, step 1 (files). A card list first (step
// zero: text that already exists costs nothing), then pictures from files, a
// folder or a zip, matched to items by number, name or order. Every item shows
// as a pocket to check. The result is an asset pack kept on this device.
// Step 2 adds photos and scans: every item found in one picture with no layout
// given (loose on a table, or a sheet edge to edge), flattened, tidied and
// sharpened, then lined up with the list by reading its text in the browser.

import {
  ITEM_KINDS, assignByText, cutSheet, backClues, likelyBack, layoutPrint, turnHalf, upsideDownPrints, backSvg, colourStats, findGrid, findItems, gridCells, readingOrder, sharpness, tidyFace, blobSource, checkPack, componentDraft, emptyPack, faceGoodEnough, guessColumns, imageKey,
  inventory, isImagePath, itemsFromPictures, listZip, matchPictures, mimeOf, parseList, readEntry, readPackFile,
  rowsToItems, suggestSlots, textFaceSvg, writePackFile,
  type AssetItem, type AssetPack, type BackDef, type ByteSource, type ColumnMap, type ImageRef, type ItemKind, type PictureMatch, type ReadCandidate, type Table, type ZipEntry, type Found, type Grid, type Point, type Raster,
} from '@ludidux/intake';
import { deletePack, getImage, imageKeys, listPacks, loadPack, putImage, savePack } from '@ludidux/intake/store';
import { packs } from './packs.js';
import { h } from './ui/render.js';
import { blobFromRaster, canvasFromRaster, rasterFromBlob } from './intake/pixels.js';
import { readFace, warmUp } from './intake/ocr.js';

const app = document.getElementById('app')!;
let pack: AssetPack | null = null;
let selected = '';
let dirty = false;
let shrink = true;
let known = new Set<string>();
const urls = new Map<string, string>();

/** Pictures waiting to be placed: from loose files or a zip. */
interface Pending { path: string; bytes: () => Promise<Uint8Array>; match?: PictureMatch; blob?: Blob; candidates?: ReadCandidate[]; sure?: boolean; type?: string; notes?: string[] }
let pending: Pending[] = [];
let pendingNote = '';
let table: Table | null = null;
let tableName = '';
let colMap: ColumnMap | null = null;
let listKind: ItemKind = 'card';

const uid = () => Math.random().toString(36).slice(2, 10);
let statusMsg = '';
const status = (msg: string) => { statusMsg = msg; const s = document.getElementById('status'); if (s) s.textContent = msg; };
const sel = <T extends string>(value: T, options: [T, string][], on: (v: T) => void) => {
  const s = h('select', {});
  for (const [v, label] of options) s.append(h('option', v === value ? { value: v, selected: '' } : { value: v }, label));
  s.onchange = () => on(s.value as T);
  return s;
};
const button = (label: string, on: () => void | Promise<void>, attrs: Record<string, string> = {}) => {
  const b = h('button', { type: 'button', ...attrs }, label);
  b.onclick = async () => { b.disabled = true; try { await on(); } catch (e) { status(`Problem: ${(e as Error).message}`); } finally { b.disabled = false; } };
  return b;
};
function pickFiles(opts: { accept?: string; multiple?: boolean; folder?: boolean }): Promise<File[]> {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file' });
    if (opts.accept) i.accept = opts.accept;
    i.multiple = !!opts.multiple;
    if (opts.folder) i.setAttribute('webkitdirectory', '');
    i.onchange = () => resolve([...(i.files ?? [])]);
    i.click();
  });
}
function download(name: string, data: Uint8Array | string, mime: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data as BlobPart], { type: mime })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function urlFor(ref?: ImageRef): Promise<string | undefined> {
  if (!ref) return undefined;
  if (!urls.has(ref.key)) {
    const blob = await getImage(ref.key);
    if (!blob) return undefined;
    urls.set(ref.key, URL.createObjectURL(blob));
  }
  return urls.get(ref.key);
}

const sniff = (b: Uint8Array) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : 'image/webp');

/** Store a picture, shrunk to a sensible size unless the person turned that off. */
async function storePicture(bytes: Uint8Array, path: string): Promise<ImageRef> {
  const typed = mimeOf(path);
  let blob = new Blob([bytes as BlobPart], { type: typed === 'application/octet-stream' ? sniff(bytes) : typed });
  const bmp = await createImageBitmap(blob);
  let w = bmp.width;
  let hh = bmp.height;
  const LONG = 1400;
  if (shrink && Math.max(w, hh) > LONG) {
    const k = LONG / Math.max(w, hh);
    w = Math.round(w * k); hh = Math.round(hh * k);
    const c = h('canvas', {}); c.width = w; c.height = hh;
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, hh);
    blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.88));
  }
  bmp.close();
  const data = new Uint8Array(await blob.arrayBuffer());
  const key = await imageKey(data);
  if (!known.has(key)) { await putImage(key, blob); known.add(key); }
  return { key, mime: blob.type || 'image/jpeg', w, h: hh, source: path };
}

/** Items of a type that has its own back (from a face-down scan) use it. */
function applyTypeBacks() {
  for (const b of pack?.backs ?? []) {
    if (!b.group) continue;
    for (const i of pack!.items) if (!i.back && i.group?.toLowerCase() === b.group.toLowerCase()) i.back = b.id;
  }
}
const hasBackFor = (type: string) => !!pack?.backs.some((b) => b.group?.toLowerCase() === type.toLowerCase());

function touch() { applyTypeBacks(); dirty = true; render(); }

// ---------------------------------------------------------------- panels

function packPanel(all: AssetPack[]): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, 'Asset pack'));
  const choose = sel(pack?.id ?? '', [['', '(choose or start one)'], ...all.map((a) => [a.id, a.title] as [string, string])], async (id) => {
    pack = id ? (await loadPack(id)) ?? null : null; selected = ''; dirty = false; render();
  });
  const title = h('input', { placeholder: 'Your name for the game', size: '28' });
  p.append(h('div', { class: 'row' }, choose,
    title, button('Start a new one', () => { pack = emptyPack(uid(), title.value.trim() || 'Untitled game'); selected = ''; touch(); }),
    button('Open a pack file…', async () => {
      const [f] = await pickFiles({ accept: '.ldxassets,.zip' });
      if (!f) return;
      const { pack: got, images } = await readPackFile(blobSource(f));
      for (const [key, img] of images) if (!known.has(key)) { await putImage(key, new Blob([img.data as BlobPart], { type: img.mime })); known.add(key); }
      pack = got; await savePack(pack); dirty = false; status(`Opened ${got.title}: ${got.items.length} items, ${images.size} pictures.`); render();
    })));
  if (!pack) return p;
  const rules = sel(pack.rulePack ?? '', [['', '(no rule pack yet)'], ...Object.values(packs).map((g) => [g.id, g.id] as [string, string])], (v) => { pack!.rulePack = v || undefined; touch(); });
  const name = h('input', { value: pack.title, size: '28' });
  name.onchange = () => { pack!.title = name.value; touch(); };
  p.append(h('div', { class: 'row' }, h('label', {}, 'Title ', name), h('label', {}, 'Dresses rule pack ', rules),
    button(dirty ? 'Save' : 'Saved', async () => { await savePack(pack!); dirty = false; status('Saved on this device.'); render(); }, dirty ? {} : { disabled: '' }),
    button('Export file', async () => {
      const data = await writePackFile(pack!, async (k) => { const b = await getImage(k); return b ? new Uint8Array(await b.arrayBuffer()) : null; });
      download(`${pack!.title.replace(/[^\w-]+/g, '_')}.ldxassets`, data, 'application/zip');
    }),
    button('Delete', async () => { if (!confirm(`Delete ${pack!.title} from this device?`)) return; await deletePack(pack!.id); pack = null; render(); })));
  return p;
}

function listPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '1. A list of the components'),
    h('p', { class: 'muted' }, 'Start with a list if one exists (a CSV, JSON or text file you have): it costs nothing and gives names, numbers and text. Pictures come next.'));
  p.append(h('div', { class: 'row' }, button('Load a list file…', async () => {
    const [f] = await pickFiles({ accept: '.csv,.tsv,.json,.txt' });
    if (!f) return;
    table = parseList(f.name, await f.text()); tableName = f.name; colMap = guessColumns(table); render();
  })));
  if (table && colMap) {
    const m = colMap;
    const colSel = (key: keyof Omit<ColumnMap, 'fields'>) => sel(m[key] ?? '', [['', '(none)'], ...table!.columns.map((c) => [c, c] as [string, string])], (v) => {
      m[key] = v || undefined; m.fields = table!.columns.filter((c) => ![m.number, m.name, m.text, m.count, m.group].includes(c)); render();
    });
    p.append(h('p', {}, `${tableName}: ${table.rows.length} rows. Check which column is which:`),
      h('div', { class: 'row' }, h('label', {}, 'Number ', colSel('number')), h('label', {}, 'Name ', colSel('name')), h('label', {}, 'Text ', colSel('text')),
        h('label', {}, 'Copies ', colSel('count')), h('label', {}, 'Group ', colSel('group')),
        h('label', {}, 'These are ', sel(listKind, ITEM_KINDS.map((k) => [k, `${k}s`] as [ItemKind, string]), (v) => { listKind = v; }))),
      h('p', { class: 'muted' }, `Kept as fields: ${m.fields.join(', ') || 'none'}`),
      h('div', { class: 'row' }, button(`Add ${table.rows.length} items`, () => {
        const items = rowsToItems(table!, m, listKind);
        const have = new Set(pack!.items.map((i) => i.id));
        let added = 0;
        for (const it of items) if (!have.has(it.id)) { pack!.items.push(it); added++; }
        pack!.sources = [...(pack!.sources ?? []), { kind: 'list', name: tableName }];
        status(`Added ${added} items${added < items.length ? ` (${items.length - added} already there)` : ''}.`);
        table = null; touch();
      }), button('Cancel', () => { table = null; render(); })));
  }
  return p;
}

async function addPending(list: Pending[], note: string) {
  pending = list.filter((x) => isImagePath(x.path));
  const matches = matchPictures(pending.map((x) => ({ path: x.path })), pack!.items.filter((i) => !i.face));
  const byPath = new Map(matches.map((m) => [m.path, m]));
  for (const x of pending) x.match = byPath.get(x.path);
  pendingNote = note;
  render();
}

/** Read the text on pictures and line them up with list items that have no face yet. */
async function readAndAssign(list: Pending[]) {
  const type = list.find((x) => x.type)?.type;
  const all = pack!.items.filter((i) => !i.face && (i.name || i.number));
  // Sheets are grouped by type, so only that type's list items can match (when the list has types).
  const sameType = type ? all.filter((i) => i.group && i.group.toLowerCase() === type.toLowerCase()) : [];
  const open = sameType.length ? sameType : all;
  if (!open.length) { status('Every list item already has a picture (or the list has no names or numbers to read for).'); return; }
  warmUp();
  const texts: string[] = [];
  for (let i = 0; i < list.length; i++) {
    status(`Reading ${i + 1} of ${list.length}… (the reader downloads once, a few MB)`);
    const blob = list[i]!.blob ?? new Blob([(await list[i]!.bytes()) as BlobPart], { type: mimeOf(list[i]!.path) });
    const face = canvasFromRaster(await rasterFromBlob(blob, 1400));
    texts.push(await readFace(face, (t) => assignByText([t], open)[0]!.sure));
  }
  const a = assignByText(texts, open);
  let sure = 0;
  a.forEach((x, i) => {
    const p = list[i]!;
    p.candidates = x.candidates;
    p.sure = x.sure;
    p.match = { path: p.path, reason: x.itemId ? 'text' : 'none', back: false, ...(x.itemId ? { itemId: x.itemId } : {}) };
    if (x.sure) sure++;
  });
  status(`Read ${list.length} pictures: ${sure} lined up for sure, ${a.filter((x) => x.itemId && !x.sure).length} to check, ${a.filter((x) => !x.itemId).length} not found in the list.`);
}

// ---------------------------------------------------------------- photos and scans

interface Photo { name: string; raster: Raster; found: Found[]; grid: Grid | null; mode: 'loose' | 'grid' | 'one' }
let photo: Photo | null = null;
let tidyOn = true;
let matchColours = false;
let readText = true;
let photoKind: ItemKind = 'card';
let sheetType = '';

function detect(raster: Raster, name: string): Photo {
  const found = readingOrder(findItems(raster).filter((f) => !f.cutOff || findItems(raster).length === 1));
  const big = found.length === 1 && found[0]!.area > raster.width * raster.height * 0.6;
  const grid = found.length <= 1 || big ? findGrid(raster) : null;
  const mode: Photo['mode'] = grid && grid.cols * grid.rows > 1 ? 'grid' : found.length ? 'loose' : 'one';
  return { name, raster, found, grid, mode };
}

function outlines(): { corners: Point[]; shape: Found['shape']; warn?: string }[] {
  if (!photo) return [];
  if (photo.mode === 'grid' && photo.grid) return gridCells(photo.grid, 2).map((c) => ({ corners: c, shape: 'rect' as const }));
  if (photo.mode === 'one') { const { width: w, height: hh } = photo.raster; return [{ corners: [[0, 0], [w, 0], [w, hh], [0, hh]], shape: 'rect' }]; }
  return photo.found.map((f) => ({ corners: f.corners, shape: f.shape, warn: f.maybeSeveral ? 'may be two touching' : f.cutOff ? 'cut off by the edge' : undefined }));
}

function photoPreview(): HTMLCanvasElement {
  const c = canvasFromRaster(photo!.raster);
  const ctx = c.getContext('2d')!;
  const lw = Math.max(2, Math.round(c.width / 300));
  ctx.lineWidth = lw;
  ctx.font = `${lw * 9}px sans-serif`;
  outlines().forEach((o, i) => {
    ctx.strokeStyle = o.warn ? '#f80' : '#3c6';
    ctx.beginPath();
    o.corners.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = o.warn ? '#f80' : '#3c6';
    ctx.fillText(String(i + 1), o.corners[0]![0] + lw * 2, o.corners[0]![1] + lw * 10);
  });
  c.className = 'photo';
  return c;
}

function photoPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '2. Photos and scans'),
    h('p', { class: 'muted' }, 'Lay items out on a plain surface with a little space between them, or scan a sheet. The tool finds every item by itself (no layout to set), flattens it, evens out the colour and sharpens it.'));
  const take = async (camera: boolean) => {
    const i = h('input', { type: 'file', accept: 'image/*' });
    if (camera) i.setAttribute('capture', 'environment');
    const f = await new Promise<File | undefined>((res) => { i.onchange = () => res(i.files?.[0]); i.click(); });
    if (!f) return;
    status('Looking for items…');
    photo = detect(await rasterFromBlob(f), f.name);
    status('');
    render();
  };
  p.append(h('details', { class: 'howto', ...(pack!.items.some((i) => i.face) ? {} : { open: '' }) },
    h('summary', {}, 'Best way in: a flatbed scanner (how to scan)'),
    h('ol', {},
      h('li', {}, h('strong', {}, 'Group the cards by type first'), ' (all quests, then all intrigue, and so on): one type per scan. Say the type below before you cut out, so every card lands in the right group and only that type\'s list entries are matched.'),
      h('li', {}, h('strong', {}, 'Add one card face down for each type'), ', showing its back, as the last card of that type (on the last scan, or a scan of its own). The tool spots it and uses it as the back for that type. If every type has the same back, one is enough.'),
      h('li', {}, 'Take the cards out of their sleeves and lay them on the glass in any arrangement and any rotation, not overlapping, with a small gap between them. Keep them clear of the edge of the glass.'),
      h('li', {}, 'Pick a background that contrasts with the card edges. Most cards have dark or black edges: close the lid or lay a plain white sheet over them, so the background is white. Only for pale-edged cards, leave the lid open in a dim room or use a black cloth.'),
      h('li', {}, 'Scan in colour at 300 DPI or more and save as PNG or JPEG. Load several scans at once below.'),
      h('li', {}, 'No scanner? A phone photo works too: straight down from above, even light, no glare, cards on a plain surface.')),
    h('p', { class: 'muted' }, 'The tool finds every card on each scan, straightens it, evens the colour, reads its text to match your list, and lists anything it is unsure of for you to check.')));
  const typeIn = h('input', { list: 'types', placeholder: 'e.g. quest', value: sheetType, size: '16' });
  typeIn.oninput = () => { sheetType = typeIn.value.trim(); };
  const groups = [...new Set(pack!.items.map((i) => i.group).filter((g): g is string => !!g))];
  p.append(h('div', { class: 'row' },
    h('label', {}, h('strong', {}, 'Card type on these scans '), typeIn),
    h('datalist', { id: 'types' }, ...groups.map((g) => h('option', { value: g }))),
    h('span', { class: 'muted' }, 'Include one card of this type face down, for its back.')));
  const needType = () => { if (!sheetType && photoKind === 'card') { status('Say which type of card is on these scans first (one type per scan).'); typeIn.focus(); return true; } return false; };
  p.append(h('div', { class: 'row' },
    button('Scans from files (several at once)…', async () => {
      if (needType()) return;
      const files = await pickFiles({ accept: 'image/*', multiple: true });
      const list: Pending[] = [];
      const prints: { item: Pending; clues: ReturnType<typeof backClues>; layout: number[]; png: boolean }[] = [];
      let ref: ReturnType<typeof colourStats> | undefined;
      for (const [n, f] of files.entries()) {
        status(`Cutting out scan ${n + 1} of ${files.length}…`);
        const res = cutSheet(await rasterFromBlob(f, 4200), { type: sheetType || undefined, portrait: photoKind === 'card', tidy: tidyOn, reference: ref });
        for (const note of res.notes) list.push({ path: f.name, bytes: async () => new Uint8Array(), notes: [note] });
        for (const c of res.crops) {
          if (matchColours && !ref) ref = colourStats(c.face);
          const blob = await blobFromRaster(c.face, c.shape !== 'rect');
          const item: Pending = { path: `${f.name.replace(/\.[a-z0-9]+$/i, '')}-${c.index}.${c.shape !== 'rect' ? 'png' : 'jpg'}`, blob, bytes: async () => new Uint8Array(await blob.arrayBuffer()), type: sheetType || undefined, notes: c.check };
          list.push(item);
          prints.push({ item, clues: backClues(c.face), layout: layoutPrint(c.face), png: c.shape !== 'rect' });
          if (/back/i.test(f.name)) item.match = { path: item.path, reason: 'none', back: true };
        }
      }
      // The card shown face down is the odd one out among one type's crops.
      let backNote = '';
      if (sheetType && !hasBackFor(sheetType) && !list.some((x) => x.match?.back)) {
        const b = likelyBack(prints.map((x) => x.clues));
        if (b >= 0) { const it = prints[b]!.item; it.match = { path: it.path, reason: 'none', back: true }; it.notes = [...(it.notes ?? []), 'looks like the card back']; backNote = ` One looks like the ${sheetType} back: check it under step 3.`; }
        else backNote = ` No ${sheetType} back found. Load all the ${sheetType} scans together with one card face down among them, or add the back from a picture under step 4.`;
      }
      // Cards of one type share a layout: turn any scanned upside down to match the rest.
      const faces = prints.filter((x) => !x.item.match?.back);
      const flip = upsideDownPrints(faces.map((x) => x.layout));
      for (const [i, x] of faces.entries()) {
        if (!flip[i] || !x.item.blob) continue;
        const blob = await blobFromRaster(turnHalf(await rasterFromBlob(x.item.blob, 4200)), x.png);
        x.item.blob = blob; x.item.bytes = async () => new Uint8Array(await blob.arrayBuffer());
      }
      const good = list.filter((x) => x.blob && !x.match?.back);
      const canRead = readText && pack!.items.some((i) => !i.face && (i.name || i.number));
      if (canRead) { try { await readAndAssign(good); } catch (e) { status(`Could not read the text (${String((e as Error)?.message ?? e)}); give each picture to an item by hand.`); } }
      else status(`Cut out ${good.length} cards from ${files.length} scans.`);
      if (backNote) status(statusMsg + backNote);
      pending = [...pending, ...list.filter((x) => x.blob || x.notes?.length)];
      pendingNote = `${files.length} scans`;
      render();
    }),
    button('Take a photo', () => { if (!needType()) void take(true); }),
    button('One photo or scan, with a preview…', () => { if (!needType()) void take(false); })));
  if (!photo) return p;
  const n = outlines().length;
  const how = photo.mode === 'grid' ? `a sheet of ${photo.grid!.rows} rows by ${photo.grid!.cols} columns` : photo.mode === 'loose' ? `${n} separate item${n === 1 ? '' : 's'}` : 'one item filling the picture';
  const warns = outlines().filter((o) => o.warn).length;
  p.append(h('p', {}, `${photo.name}: found ${how}.${warns ? ` ${warns} marked orange need a look.` : ''}`), photoPreview());
  const rows = h('input', { type: 'number', min: '1', max: '20', value: String(photo.grid?.rows ?? 1), style: 'width:4em' });
  const cols = h('input', { type: 'number', min: '1', max: '20', value: String(photo.grid?.cols ?? 1), style: 'width:4em' });
  const box = (v: boolean, set: (b: boolean) => void, label: string) => { const c = h('input', { type: 'checkbox' }); c.checked = v; c.onchange = () => set(c.checked); return h('label', {}, c, label); };
  p.append(h('div', { class: 'row' },
    h('span', { class: 'muted' }, 'Wrong? '),
    photo.mode !== 'loose' && photo.found.length ? button('Treat as loose items', () => { photo!.mode = 'loose'; render(); }) : null,
    h('label', {}, 'Sheet: rows ', rows, ' columns ', cols),
    button('Use as a sheet', () => {
      const { width: w, height: hh } = photo!.raster;
      const R = Math.max(1, Number(rows.value) || 1), C = Math.max(1, Number(cols.value) || 1);
      photo!.grid = { rows: R, cols: C, x0: 0, y0: 0, cellW: w / C, cellH: hh / R }; photo!.mode = 'grid'; render();
    }),
    button('One item', () => { photo!.mode = 'one'; render(); })));
  p.append(h('div', { class: 'row' },
    box(tidyOn, (b) => { tidyOn = b; }, 'Tidy up (even colour, sharpen)'),
    box(matchColours, (b) => { matchColours = b; }, 'Match colours to the first item'),
    box(readText, (b) => { readText = b; }, 'Read the text to line up with the list'),
    h('label', {}, 'New items are ', sel(photoKind, ITEM_KINDS.map((k) => [k, `${k}s`] as [ItemKind, string]), (v) => { photoKind = v; })),
    button(`Cut out ${n} item${n === 1 ? '' : 's'}`, async () => {
      const outs = outlines();
      const list: Pending[] = [];
      let ref: ReturnType<typeof colourStats> | undefined;
      for (let i = 0; i < outs.length; i++) {
        status(`Cutting out ${i + 1} of ${outs.length}…`);
        const o = outs[i]!;
        const face = tidyFace(photo!.raster, o.corners, o.shape, tidyOn ? { reference: ref, portrait: photoKind === 'card' } : { normalise: false, sharpen: 0, reference: ref, portrait: photoKind === 'card' });
        if (matchColours && !ref) ref = colourStats(face);
        const blob = await blobFromRaster(face, o.shape !== 'rect');
        const soft = sharpness(face) < 3 ? ' (looks blurred)' : '';
        list.push({ type: sheetType || undefined, notes: soft ? ['looks blurred'] : o.warn ? [o.warn] : [], path: `${photo!.name.replace(/\.[a-z0-9]+$/i, '')}${soft ? '-blurred' : ''}-${i + 1}.${o.shape !== 'rect' ? 'png' : 'jpg'}`, blob, bytes: async () => new Uint8Array(await blob.arrayBuffer()) });
      }
      photo = null;
      const canRead = readText && pack!.items.some((i) => !i.face && (i.name || i.number));
      if (canRead) { try { await readAndAssign(list); } catch (e) { status(`Could not read the text (${String((e as Error)?.message ?? e)}); give each picture to an item by hand.`); } }
      pending = [...pending, ...list];
      pendingNote = 'the photo';
      if (!canRead) status(`Cut out ${list.length}. Give each to an item below, or make new items from them.`);
      render();
    }),
    button('Discard', () => { photo = null; render(); })));
  return p;
}

function checkPanel(): HTMLElement | null {
  const unsure = pending.filter((x) => (x.candidates && !x.sure) || (x.notes?.length && !(x.match?.itemId && x.sure)));
  if (!unsure.length) return null;
  const p = h('div', { class: 'panel' }, h('h2', {}, `Check ${unsure.length} unsure match${unsure.length === 1 ? '' : 'es'}`),
    h('p', { class: 'muted' }, 'The reader was not sure about these, or the cut-out needs a look. Pick the right item, or leave them.'));
  const open = pack!.items.filter((i) => !i.face);
  const label = (it: AssetItem) => `${it.number ? `${it.number} ` : ''}${it.name ?? it.id}`;
  for (const x of unsure.slice(0, 40)) {
    if (!x.blob) { p.append(h('p', { class: 'problems' }, `${x.path}: ${(x.notes ?? []).join('; ')}`)); continue; }
    const img = h('img', { alt: x.path, style: 'height:7rem' });
    void (async () => { img.src = URL.createObjectURL(x.blob ?? new Blob([(await x.bytes()) as BlobPart], { type: mimeOf(x.path) })); })();
    const guesses = (x.candidates ?? []).map((c) => [c.itemId, `${label(pack!.items.find((i) => i.id === c.itemId)!)} (${c.why.join(', ')})`] as [string, string]);
    const rest = open.filter((i) => !guesses.some(([id]) => id === i.id)).map((i) => [i.id, label(i)] as [string, string]);
    let choice = x.match?.itemId ?? '';
    const s = sel(choice, [['', '(not in the list)'], ...guesses, ...rest], (v) => { choice = v; });
    p.append(h('div', { class: 'row' }, img, x.notes?.length ? h('span', { class: 'pill' }, x.notes.join('; ')) : null, s, button('Accept', async () => {
      const it = pack!.items.find((i) => i.id === choice);
      if (!it) return;
      it.face = await storePicture(await x.bytes(), x.path); it.faceOk = faceGoodEnough(it.face);
      pending = pending.filter((y) => y !== x); touch();
    })));
  }
  return p;
}

function picturesPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '3. Picture files'),
    h('p', { class: 'muted' }, 'Scans or downloads, one item per picture. File names with the item\'s number or name match by themselves; otherwise pictures go in order. A big zip opens without unpacking.'));
  const shrinkBox = h('input', { type: 'checkbox' }); shrinkBox.checked = shrink; shrinkBox.onchange = () => { shrink = shrinkBox.checked; };
  p.append(h('div', { class: 'row' },
    button('Add pictures…', async () => {
      const files = await pickFiles({ accept: 'image/*', multiple: true });
      await addPending(files.map((f) => ({ path: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) })), `${files.length} files`);
    }),
    button('Add a folder…', async () => {
      const files = await pickFiles({ folder: true });
      await addPending(files.map((f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) })), 'a folder');
    }),
    button('Open a zip…', async () => {
      const [f] = await pickFiles({ accept: '.zip' });
      if (!f) return;
      const src: ByteSource = blobSource(f);
      const entries: ZipEntry[] = (await listZip(src)).filter((e) => !e.dir);
      const lists = entries.filter((e) => /\.(csv|tsv|json|txt)$/i.test(e.name));
      if (lists.length) status(`This zip also holds ${lists.length} list file(s): ${lists.slice(0, 5).map((e) => e.name).join(', ')}. Extract and load one under step 1 to get names and text.`);
      await addPending(entries.map((e) => ({ path: e.name, bytes: () => readEntry(src, e) })), `${f.name} (${entries.length} files)`);
    }),
    h('label', {}, shrinkBox, 'Shrink big pictures to 1400 px')));
  if (!pending.length) return p;
  const matched = pending.filter((x) => x.match?.itemId && (x.match.reason !== 'text' || x.sure));
  const backs = pending.filter((x) => x.match?.back);
  const rest = pending.filter((x) => x.blob !== undefined || !x.notes?.length).filter((x) => !x.match?.itemId && !x.match?.back);
  const unsureN = pending.filter((x) => x.match?.itemId && !matched.includes(x)).length;
  const why = (r: string) => matched.filter((x) => x.match!.reason === r).length;
  p.append(h('p', {}, `From ${pendingNote}: ${pending.length} pictures. Matched ${matched.length} (by number ${why('number')}, by name ${why('name')}, by reading ${why('text')}, by order ${why('order')}); ${unsureN} to check; ${backs.length} look like backs; ${rest.length} unmatched.`));
  const kindSel = sel<ItemKind>('card', ITEM_KINDS.map((k) => [k, `${k}s`] as [ItemKind, string]), (v) => { newKind = v; });
  let newKind: ItemKind = 'card';
  p.append(h('div', { class: 'row' },
    matched.length ? button(`Use the ${matched.length} matches`, async () => {
      let n = 0;
      for (const x of matched) {
        const it = pack!.items.find((i) => i.id === x.match!.itemId);
        if (!it) continue;
        it.face = await storePicture(await x.bytes(), x.path);
        it.faceOk = faceGoodEnough(it.face);
        if (++n % 10 === 0) status(`Stored ${n} of ${matched.length}…`);
      }
      pending = pending.filter((x) => !matched.includes(x));
      status(`Stored ${n} pictures.`); touch();
    }) : null,
    rest.length ? h('span', {}, kindSel, button(`Make ${rest.length} new items from the unmatched pictures`, async () => {
      const start = pack!.items.filter((i) => i.kind === newKind).length + 1;
      const items = itemsFromPictures(rest.map((x) => x.path), newKind, start);
      items.forEach((it, i) => { const t = [...rest].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))[i]!.type; if (t) it.group = t; });
      const byPath = new Map(rest.map((x) => [x.path, x]));
      const sorted = [...rest].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
      for (let i = 0; i < items.length; i++) {
        const x = byPath.get(sorted[i]!.path)!;
        items[i]!.face = await storePicture(await x.bytes(), x.path);
        items[i]!.faceOk = faceGoodEnough(items[i]!.face!);
        while (pack!.items.some((o) => o.id === items[i]!.id)) items[i]!.id += '_';
        pack!.items.push(items[i]!);
        if ((i + 1) % 10 === 0) status(`Stored ${i + 1} of ${items.length}…`);
      }
      pending = pending.filter((x) => !rest.includes(x));
      status(`Added ${items.length} items.`); touch();
    })) : null,
    rest.length && pack!.items.some((i) => !i.face && (i.name || i.number)) ? button(`Read the text on the ${rest.length} unmatched`, async () => { await readAndAssign(rest); render(); }) : null,
    button('Clear', () => { pending = []; render(); })));
  if (backs.length) {
    const row = h('div', { class: 'pockets' });
    for (const x of backs) {
      const art = h('div', { class: 'art' });
      if (x.blob) art.append(h('img', { src: URL.createObjectURL(x.blob), alt: 'back' }));
      const label = x.type ? `the ${x.type} back` : pack!.backs.length ? 'a back' : 'the default back';
      row.append(h('div', { class: 'pocket filled' }, art, h('div', { class: 'cap' }, `Looks like ${label}`),
        button(x.type ? `Use as the ${x.type} back` : 'Use as a back', async () => {
          const b: BackDef = { id: `back-${uid()}`, image: await storePicture(await x.bytes(), x.path), ...(x.type ? { group: x.type } : {}) };
          pack!.backs.push(b); pack!.defaultBack ??= b.id;
          pending = pending.filter((y) => y !== x); status(`Saved ${label}.`); touch();
        }),
        button('Not a back', () => { x.match = undefined; x.notes = (x.notes ?? []).filter((n) => n !== 'looks like the card back'); render(); })));
    }
    p.append(h('p', {}, 'Card backs found:'), row);
  }
  if (rest.length) p.append(h('p', { class: 'muted' }, `Unmatched: ${rest.slice(0, 8).map((x) => x.path).join(', ')}${rest.length > 8 ? '…' : ''}. You can also give one to an item from the item's own panel.`));
  return p;
}

function backsPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '4. Backs'),
    h('p', { class: 'muted' }, 'One back can serve every item, or one per group. With no good picture, draw one from a colour, a pattern and a name.'));
  const colour = h('input', { type: 'color', value: '#2c4a7a' });
  let pattern: NonNullable<BackDef['generated']>['pattern'] = 'diamonds';
  const label = h('input', { placeholder: 'Name on the back', value: pack!.title, size: '18' });
  p.append(h('div', { class: 'row' }, colour,
    sel(pattern, [['plain', 'plain'], ['stripes', 'stripes'], ['dots', 'dots'], ['diamonds', 'diamonds']], (v) => { pattern = v; }), label,
    button('Make a back', () => { const b: BackDef = { id: `back-${uid()}`, generated: { colour: colour.value, pattern, label: label.value || undefined } }; pack!.backs.push(b); pack!.defaultBack ??= b.id; touch(); }),
    button('Back from a picture…', async () => {
      const [f] = await pickFiles({ accept: 'image/*' });
      if (!f) return;
      const b: BackDef = { id: `back-${uid()}`, image: await storePicture(new Uint8Array(await f.arrayBuffer()), f.name) };
      pack!.backs.push(b); pack!.defaultBack ??= b.id; touch();
    })));
  const row = h('div', { class: 'pockets' });
  for (const b of pack!.backs) {
    const art = h('div', { class: 'art' });
    if (b.generated) art.innerHTML = backSvg(b.generated, 160);
    else void urlFor(b.image).then((u) => { if (u) art.append(h('img', { src: u, alt: 'back' })); });
    const isDefault = pack!.defaultBack === b.id;
    const groups = [...new Set(pack!.items.map((i) => i.group ?? ''))].filter(Boolean);
    row.append(h('div', { class: `pocket filled${isDefault ? ' sel' : ''}` }, art,
      h('div', { class: 'cap' }, [isDefault ? 'default back' : '', b.group ? `${b.group} back` : ''].filter(Boolean).join(', ') || b.id),
      isDefault ? null : button('Make default', () => { pack!.defaultBack = b.id; touch(); }),
      groups.length ? sel('', [['', 'use for group…'], ...groups.map((g) => [g, g] as [string, string])], (g) => { b.group = g; for (const i of pack!.items) if (i.group === g) i.back = b.id; touch(); }) : null,
      button('Remove', () => { pack!.backs = pack!.backs.filter((x) => x !== b); if (pack!.defaultBack === b.id) pack!.defaultBack = pack!.backs[0]?.id; for (const i of pack!.items) if (i.back === b.id) delete i.back; touch(); })));
  }
  if (pack!.backs.length) p.append(row);
  return p;
}

function pocket(it: AssetItem): HTMLElement {
  const art = h('div', { class: 'art' });
  const useFace = it.face && it.faceOk !== false;
  if (useFace) void urlFor(it.face).then((u) => { if (u) art.append(h('img', { src: u, alt: it.name ?? it.id, loading: 'lazy' })); });
  else if (it.name || it.text) art.innerHTML = textFaceSvg(it, 160);
  const b = h('button', { type: 'button', class: `pocket${useFace ? ' filled' : it.name || it.text ? ' filled textonly' : ''}${selected === it.id ? ' sel' : ''}`, title: it.name ?? it.id },
    art, h('div', { class: 'cap' }, `${it.number ? `${it.number} ` : ''}${it.name ?? it.id}${it.count > 1 ? ` ×${it.count}` : ''}`));
  b.onclick = () => { selected = selected === it.id ? '' : it.id; render(); };
  return b;
}

function detailPanel(it: AssetItem): HTMLElement {
  const art = h('div', { class: 'art' });
  if (it.face && it.faceOk !== false) void urlFor(it.face).then((u) => { if (u) art.append(h('img', { src: u, alt: it.name ?? it.id })); });
  else art.innerHTML = textFaceSvg(it, 220);
  const field = (label: string, value: string, set: (v: string) => void, area = false) => {
    const i = area ? h('textarea', { rows: '4' }) : h('input', {});
    i.value = value; i.onchange = () => { set(i.value); touch(); };
    return h('label', {}, label, i);
  };
  const rule = pack!.rulePack ? Object.values(packs).find((g) => g.id === pack!.rulePack) : undefined;
  const form = h('div', {},
    h('div', { class: 'row' }, h('strong', {}, it.id), h('label', {}, 'Kind ', sel(it.kind, ITEM_KINDS.map((k) => [k, k] as [ItemKind, string]), (v) => { it.kind = v; touch(); }))),
    field('Number', it.number ?? '', (v) => { it.number = v || undefined; }),
    field('Name', it.name ?? '', (v) => { it.name = v || undefined; }),
    field('Group', it.group ?? '', (v) => { it.group = v || undefined; }),
    field('Copies', String(it.count), (v) => { const n = Number.parseInt(v, 10); if (n > 0) it.count = n; }),
    field('Text', it.text ?? '', (v) => { it.text = v || undefined; }, true),
    it.fields ? h('p', { class: 'muted' }, Object.entries(it.fields).map(([k, v]) => `${k}: ${v}`).join(' · ')) : null,
    rule ? h('label', {}, 'Rule pack slot', sel(it.slot ?? '', [['', '(not linked)'], ...rule.components.map((c) => [c.slot, `${c.slot} (${c.type} ×${c.count})`] as [string, string])], (v) => { it.slot = v || undefined; touch(); })) : null,
    h('div', { class: 'row' },
      button('Picture from a file…', async () => {
        const [f] = await pickFiles({ accept: 'image/*' });
        if (!f) return;
        it.face = await storePicture(new Uint8Array(await f.arrayBuffer()), f.name); it.faceOk = faceGoodEnough(it.face); touch();
      }),
      pending.length ? sel('', [['', 'or a waiting picture…'], ...pending.filter((x) => !x.match?.itemId).slice(0, 300).map((x) => [x.path, x.path] as [string, string])], async (path) => {
        const x = pending.find((y) => y.path === path);
        if (!x) return;
        it.face = await storePicture(await x.bytes(), x.path); it.faceOk = faceGoodEnough(it.face); pending = pending.filter((y) => y !== x); touch();
      }) : null,
      it.face ? h('label', {}, (() => { const c = h('input', { type: 'checkbox' }); c.checked = it.faceOk !== false; c.onchange = () => { it.faceOk = c.checked; touch(); }; return c; })(), 'Picture good enough to show') : null,
      it.face ? button('Remove picture', () => { delete it.face; delete it.faceOk; touch(); }) : null,
      button('Delete item', () => { pack!.items = pack!.items.filter((x) => x !== it); selected = ''; touch(); })),
    it.face ? h('p', { class: 'muted' }, `${it.face.w}×${it.face.h} px${it.face.source ? ` from ${it.face.source}` : ''}${faceGoodEnough(it.face) ? '' : ' (small: a face drawn from text is used unless you tick the box)'}`) : null);
  return h('div', { class: 'panel detail' }, art, form);
}

function pocketsPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, `5. Check every item (${pack!.items.length})`),
    h('p', { class: 'muted' }, 'Solid: has a picture. Amber: shown as a face drawn from its text. Dashed: nothing yet. Click an item to fix it.'));
  const addRow = h('div', { class: 'row' }, button('Add an item by hand', () => {
    const n = pack!.items.length + 1;
    const it: AssetItem = { id: `item-${String(n).padStart(3, '0')}-${uid().slice(0, 3)}`, kind: 'card', count: 1 };
    pack!.items.push(it); selected = it.id; touch();
  }));
  const rule = pack!.rulePack ? Object.values(packs).find((g) => g.id === pack!.rulePack) : undefined;
  if (rule) addRow.append(button('Link items to rule pack slots by number', () => {
    const s = suggestSlots(pack!.items.filter((i) => !i.slot), rule.components.map((c) => ({ slot: c.slot, type: c.type, count: c.count, props: c.props })));
    for (const [id, slot] of Object.entries(s)) pack!.items.find((i) => i.id === id)!.slot = slot;
    status(`Linked ${Object.keys(s).length} items.`); touch();
  }));
  p.append(addRow);
  const it = pack!.items.find((i) => i.id === selected);
  if (it) p.append(detailPanel(it));
  const groups = new Map<string, AssetItem[]>();
  for (const i of pack!.items) { const g = `${i.kind}${i.group ? `: ${i.group}` : ''}`; groups.set(g, [...(groups.get(g) ?? []), i]); }
  for (const [g, items] of groups) {
    p.append(h('h3', {}, `${g} (${items.length})`));
    const grid = h('div', { class: 'pockets' });
    for (const i of items) grid.append(pocket(i));
    p.append(grid);
  }
  return p;
}

function summaryPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '6. What the pack holds'));
  const t = h('table', {}, h('tr', {}, ...['Kind', 'Group', 'Items', 'Copies', 'Pictures', 'Text', 'Linked'].map((x) => h('th', {}, x))));
  for (const l of inventory(pack!)) t.append(h('tr', {}, h('td', {}, l.kind), h('td', {}, l.group), ...[l.items, l.copies, l.withFace, l.withText, l.linked].map((n) => h('td', { class: 'num' }, String(n)))));
  p.append(t);
  const problems = checkPack(pack!, (k) => known.has(k));
  if (problems.length) p.append(h('ul', { class: 'problems' }, ...problems.slice(0, 20).map((x) => h('li', {}, x))));
  p.append(h('div', { class: 'row' },
    button('Download draft component sheet', () => download('components.draft.json', JSON.stringify(componentDraft(pack!), null, 1), 'application/json')),
    h('span', { class: 'muted' }, 'Counts and neutral ids only, for the creation pipeline. Names and text stay in the asset pack.')));
  return p;
}

async function render() {
  const all = await listPacks();
  app.replaceChildren(packPanel(all), h('p', { id: 'status', class: 'muted' }, statusMsg));
  if (pack) app.append(...[listPanel(), photoPanel(), checkPanel(), picturesPanel(), backsPanel(), pocketsPanel(), summaryPanel()].filter((x): x is HTMLElement => !!x));
}

window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
known = await imageKeys();
void render();
