// Card and component lists from files the person already has: CSV, TSV, plain
// text (one item per line, number first) or JSON. Step zero of every import:
// reading a list costs nothing, reading pictures costs time or money.

import type { AssetItem, ItemKind } from './types.js';

export type Row = Record<string, string>;

export interface Table {
  columns: string[];
  rows: Row[];
}

/** RFC 4180-ish CSV: quoted fields, doubled quotes, newlines inside quotes. */
export function parseDelimited(text: string, delim?: string): Table {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.indexOf('\n') === -1 ? src.length : src.indexOf('\n'));
  const d = delim ?? ([['\t', 0], [';', 0], [',', 0]] as [string, number][])
    .map(([c]) => [c, firstLine.split(c).length - 1] as [string, number])
    .sort((a, b) => b[1] - a[1])[0]![0];
  const records: string[][] = [];
  let field = '';
  let rec: string[] = [];
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === d) { rec.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      rec.push(field); field = '';
      if (rec.some((f) => f.trim() !== '')) records.push(rec);
      rec = [];
    } else field += ch;
  }
  rec.push(field);
  if (rec.some((f) => f.trim() !== '')) records.push(rec);
  const header = (records.shift() ?? []).map((h, i) => h.trim() || `col${i + 1}`);
  const rows = records.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
  return { columns: header, rows };
}

/** One item per line: "047 Name of thing" or "047, Name". */
export function parseLines(text: string): Table {
  const rows: Row[] = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([A-Za-z]{0,4}-?\d+[A-Za-z]?)[\s.,:;)\-]+(.+)$/.exec(line);
    rows.push(m ? { number: m[1]!, name: m[2]!.trim() } : { name: line });
  }
  return { columns: ['number', 'name'], rows };
}

function flatten(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(flatten).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** An array of objects, or an object holding one (the largest array found). */
export function parseJson(text: string): Table {
  const data = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
  const arrays: unknown[][] = [];
  const seek = (v: unknown, depth: number) => {
    if (Array.isArray(v)) { arrays.push(v); return; }
    if (v && typeof v === 'object' && depth < 3) for (const x of Object.values(v)) seek(x, depth + 1);
  };
  seek(data, 0);
  // An object keyed by id ({ "047": {...}, ... }) also counts as a list.
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const vals = Object.entries(data as Record<string, unknown>);
    if (vals.length > 1 && vals.every(([, x]) => x && typeof x === 'object' && !Array.isArray(x)))
      arrays.push(vals.map(([k, x]) => ({ key: k, ...(x as object) })));
  }
  const list = arrays.filter((a) => a.some((x) => x && typeof x === 'object')).sort((a, b) => b.length - a.length)[0] ?? [];
  const columns: string[] = [];
  const rows = list.filter((x) => x && typeof x === 'object').map((x) => {
    const r: Row = {};
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      if (!columns.includes(k)) columns.push(k);
      r[k] = flatten(v);
    }
    return r;
  });
  return { columns, rows };
}

/** Pick the parser from the file name and content. */
export function parseList(name: string, text: string): Table {
  const lower = name.toLowerCase();
  const t = text.trimStart();
  if (lower.endsWith('.json') || t.startsWith('[') || t.startsWith('{')) return parseJson(text);
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) return parseDelimited(text, lower.endsWith('.tsv') ? '\t' : undefined);
  const first = t.slice(0, t.indexOf('\n') === -1 ? undefined : t.indexOf('\n'));
  if (/[,\t;]/.test(first) && first.split(/[,\t;]/).length >= 2 && !/^\d/.test(first)) return parseDelimited(text);
  return parseLines(text);
}

/** Which column holds what. Every field optional; the person can change any. */
export interface ColumnMap {
  number?: string;
  name?: string;
  text?: string;
  count?: string;
  group?: string;
  /** Columns kept as fields on each item (cost, tags, points ...). */
  fields: string[];
}

const GUESS: [keyof Omit<ColumnMap, 'fields'>, RegExp][] = [
  ['number', /^(#|no\.?|num(ber)?|card ?(no|num(ber)?)|cardnumber|code|id|key|ref)$/i],
  ['name', /^(name|title|card ?name)$/i],
  ['text', /^(text|description|desc|rules ?text|effect|ability|card ?text)$/i],
  ['count', /^(count|qty|quantity|copies|amount|number of copies|x)$/i],
  ['group', /^(type|kind|group|category|deck|set|card ?type)$/i],
];

export function guessColumns(table: Table): ColumnMap {
  const map: ColumnMap = { fields: [] };
  for (const col of table.columns) {
    const hit = GUESS.find(([key, re]) => !map[key] && re.test(col.trim()));
    if (hit) map[hit[0]] = col;
  }
  map.fields = table.columns.filter((c) => !Object.values(map).includes(c));
  return map;
}

/** Normalise a printed number for matching: "#047" "47" "047a" -> "47", "47a". */
export function normNumber(s: string | undefined): string {
  if (!s) return '';
  const m = /([A-Za-z]*)-?0*(\d+)([A-Za-z]?)/.exec(s.trim());
  if (!m) return s.trim().toLowerCase();
  return `${m[1]!.toLowerCase()}${m[2]}${m[3]!.toLowerCase()}`;
}

/** Turn list rows into items. Ids come from the number where there is one. */
export function rowsToItems(table: Table, map: ColumnMap, kind: ItemKind, idPrefix = kind): AssetItem[] {
  const used = new Set<string>();
  return table.rows.map((r, i) => {
    const number = map.number ? r[map.number] || undefined : undefined;
    let id = `${idPrefix}-${number ? normNumber(number).replace(/[^a-z0-9]+/g, '') : String(i + 1).padStart(3, '0')}`;
    while (used.has(id)) id += '_';
    used.add(id);
    const countRaw = map.count ? Number.parseInt(r[map.count] ?? '', 10) : Number.NaN;
    const fields = Object.fromEntries(map.fields.map((f) => [f, r[f] ?? '']).filter(([, v]) => v !== ''));
    const item: AssetItem = { id, kind, count: Number.isFinite(countRaw) && countRaw > 0 ? countRaw : 1 };
    if (number) item.number = number;
    if (map.name && r[map.name]) item.name = r[map.name];
    if (map.text && r[map.text]) item.text = r[map.text];
    if (map.group && r[map.group]) item.group = r[map.group];
    if (Object.keys(fields).length) item.fields = fields;
    return item;
  });
}
