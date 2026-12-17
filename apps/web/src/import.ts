// Bring a game in: the import tool, step 1 (files). A card list first (step
// zero: text that already exists costs nothing), then pictures from files, a
// folder or a zip, matched to items by number, name or order. Every item shows
// as a pocket to check. The result is an asset pack kept on this device.
// Camera, scanner sheets and tile cutting come in later steps.

import {
  ITEM_KINDS, backSvg, blobSource, checkPack, componentDraft, emptyPack, faceGoodEnough, guessColumns, imageKey,
  inventory, isImagePath, itemsFromPictures, listZip, matchPictures, mimeOf, parseList, readEntry, readPackFile,
  rowsToItems, suggestSlots, textFaceSvg, writePackFile,
  type AssetItem, type AssetPack, type BackDef, type ByteSource, type ColumnMap, type ImageRef, type ItemKind, type PictureMatch, type Table, type ZipEntry,
} from '@ludidux/intake';
import { deletePack, getImage, imageKeys, listPacks, loadPack, putImage, savePack } from '@ludidux/intake/store';
import { packs } from '../../../packs/registry.js';
import { h } from './ui/render.js';

const app = document.getElementById('app')!;
let pack: AssetPack | null = null;
let selected = '';
let dirty = false;
let shrink = true;
let known = new Set<string>();
const urls = new Map<string, string>();

/** Pictures waiting to be placed: from loose files or a zip. */
interface Pending { path: string; bytes: () => Promise<Uint8Array>; match?: PictureMatch }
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

/** Store a picture, shrunk to a sensible size unless the person turned that off. */
async function storePicture(bytes: Uint8Array, path: string): Promise<ImageRef> {
  let blob = new Blob([bytes as BlobPart], { type: mimeOf(path) });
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

function touch() { dirty = true; render(); }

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

function picturesPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '2. Pictures'),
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
  const matched = pending.filter((x) => x.match?.itemId);
  const backs = pending.filter((x) => x.match?.back);
  const rest = pending.filter((x) => !x.match?.itemId && !x.match?.back);
  const why = (r: string) => matched.filter((x) => x.match!.reason === r).length;
  p.append(h('p', {}, `From ${pendingNote}: ${pending.length} pictures. Matched ${matched.length} (by number ${why('number')}, by name ${why('name')}, by order ${why('order')}); ${backs.length} look like backs; ${rest.length} unmatched.`));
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
    backs.length ? button(`Use "${backs[0]!.path.split('/').pop()}" as the default back`, async () => {
      const img = await storePicture(await backs[0]!.bytes(), backs[0]!.path);
      const b: BackDef = { id: `back-${uid()}`, image: img };
      pack!.backs.push(b); pack!.defaultBack = b.id; pending = pending.filter((x) => x !== backs[0]); touch();
    }) : null,
    rest.length ? h('span', {}, kindSel, button(`Make ${rest.length} new items from the unmatched pictures`, async () => {
      const start = pack!.items.filter((i) => i.kind === newKind).length + 1;
      const items = itemsFromPictures(rest.map((x) => x.path), newKind, start);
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
    button('Clear', () => { pending = []; render(); })));
  if (rest.length) p.append(h('p', { class: 'muted' }, `Unmatched: ${rest.slice(0, 8).map((x) => x.path).join(', ')}${rest.length > 8 ? '…' : ''}. You can also give one to an item from the item's own panel.`));
  return p;
}

function backsPanel(): HTMLElement {
  const p = h('div', { class: 'panel' }, h('h2', {}, '3. Backs'),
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
      h('div', { class: 'cap' }, isDefault ? 'default back' : b.id),
      isDefault ? null : button('Make default', () => { pack!.defaultBack = b.id; touch(); }),
      groups.length ? sel('', [['', 'use for group…'], ...groups.map((g) => [g, g] as [string, string])], (g) => { for (const i of pack!.items) if (i.group === g) i.back = b.id; touch(); }) : null,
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
  const p = h('div', { class: 'panel' }, h('h2', {}, `4. Check every item (${pack!.items.length})`),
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
  const p = h('div', { class: 'panel' }, h('h2', {}, '5. What the pack holds'));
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
  if (pack) app.append(listPanel(), picturesPanel(), backsPanel(), pocketsPanel(), summaryPanel());
}

window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
known = await imageKeys();
void render();
