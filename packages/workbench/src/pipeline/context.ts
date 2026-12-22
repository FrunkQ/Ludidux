// The frozen context pack: what a builder model is shown besides the rulebook.
// Built once per batch and hashed, so every tier in a comparison sees the same
// thing. The game under test is always left out (its hand encoding, tests,
// answer key and held-back scenarios are never shown to a builder).
//
// Narrowing: once the game systems brief is written, the pack can be rebuilt
// with only the helper files whose menu rows the brief matches (the menu itself
// always stays whole). Added after a run whose context grew from 250k to 374k
// tokens as helpers were added, and whose model then left most cards out.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { hashOf } from '@ludidux/graph';
import { HELPER_MENU, menuFiles, renderMenu } from '@ludidux/kit';

export interface ContextPack {
  id: string;
  hash: string;
  text: string;
  files: string[];
  /** Menu rows the pack was narrowed to (none: every helper file is in). */
  rows?: string[];
}

const ALWAYS = ['docs/ENCODING.md', 'packages/kit/src/builders.ts', 'packages/referee/src/scenario.ts'];

export function buildContextPack(root: string, exclude: string[], hideModules: string[] = [], opts: { onlyFiles?: string[]; rows?: string[]; namespaces?: string[]; examples?: number } = {}): ContextPack {
  // The helper menu comes first, so a builder chooses helpers before reading code. Every file a
  // menu row points at is included (the menu test checks every Kit module is on the menu), unless
  // the pack is narrowed to the files of some rows.
  const hidden = (f: string) => hideModules.some((m) => f === `packages/kit/src/modules/${m}.ts` || f.startsWith(`packages/kit/src/modules/${m}/`));
  const keep = (f: string) => !opts.onlyFiles || ALWAYS.includes(f) || opts.onlyFiles.includes(f);
  const files: string[] = [...new Set([
    'docs/ENCODING.md',
    ...menuFiles(),
    'packages/referee/src/scenario.ts',
  ])].filter((f) => !hidden(f) && keep(f));
  const packsDir = join(root, 'packs');
  const names = readdirSync(packsDir).sort().filter((name) => !exclude.includes(name) && existsSync(join(packsDir, name, 'pack.ts')));
  // Narrowed: the example packs that use most of the chosen helpers (at most `examples`), ties by size, smallest first.
  const examples = !opts.onlyFiles ? names : (() => {
    const spaces = opts.namespaces ?? [];
    const scored = names.map((name) => {
      const src = readFileSync(join(packsDir, name, 'pack.ts'), 'utf8');
      return { name, uses: spaces.filter((s) => src.includes(`${s}.`)).length, size: src.length };
    });
    return scored.filter((x) => x.uses > 0).sort((a, b) => b.uses - a.uses || a.size - b.size).slice(0, opts.examples ?? 4).map((x) => x.name).sort();
  })();
  for (const name of examples) {
    files.push(`packs/${name}/pack.ts`);
    if (existsSync(join(packsDir, name, 'tests', 'rules.test.ts'))) files.push(`packs/${name}/tests/rules.test.ts`);
  }
  const note = opts.onlyFiles ? `\n\nThe Kit files below are the ones for the helpers this game's brief names, and the example packs are those that use them most. Every other helper on the menu exists too: use it by its menu row (the row's how line gives its calls).` : '';
  const text = `<menu>\n${renderMenu({ files: true, hidden })}${note}\n</menu>\n\n` + files.map((f) => `<file path="${f}">\n${readFileSync(join(root, f), 'utf8')}\n</file>`).join('\n\n');
  const hash = hashOf(text);
  return { id: `ctx-${hash.slice(0, 8)}`, hash, text, files, ...(opts.rows ? { rows: opts.rows } : {}) };
}

/**
 * Menu rows a text (the game systems brief, whose part 4 names the helpers that fit) names: by
 * row id or by the helper's own namespace as the brief writes it (workers.define, drafting.passAround).
 * Recognition phrases are left out: a brief describes the game in rulebook words, which match
 * many rows the game does not need.
 */
export function rowsNamed(text: string): string[] {
  const t = text.toLowerCase();
  const has = (k: string) => {
    const w = k.toLowerCase().trim();
    if (w.length < 4) return false;
    return new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t);
  };
  const out: string[] = [];
  for (const g of HELPER_MENU) {
    for (const r of g.rows) {
      const spaces = [...(r.how ?? '').matchAll(/\b([a-z][A-Za-z]+)\.[a-z][A-Za-z]+\(/g)].map((m) => m[1]);
      const imports = [...(r.how ?? '').matchAll(/import \{ (\w+) \}/g)].map((m) => m[1]);
      const keys = [r.id, ...imports.map((n) => `${n}.`), ...new Set(spaces.filter((s) => imports.includes(s)).map((s) => `${s}.`))];
      if (keys.some((k) => (k.endsWith('.') ? t.includes(k.toLowerCase()) : has(k)))) out.push(r.id);
    }
  }
  return out;
}

/** The context pack narrowed to the helper files of the rows a text names. */
export function narrowContextPack(root: string, exclude: string[], hideModules: string[], text: string): ContextPack {
  return contextForRows(root, exclude, hideModules, rowsNamed(text));
}

/** Menu row ids that exist, from a list a model wrote (unknown ids dropped). */
export function knownRows(ids: string[]): string[] {
  const all = new Set(HELPER_MENU.flatMap((g) => g.rows.map((r) => r.id)));
  return [...new Set(ids.map((x) => x.trim()).filter((x) => all.has(x)))];
}

/**
 * Helper requests in a builder's reply: lines "NEED HELPERS: id, id - why". The model asks for
 * more helper files instead of writing its own workaround (owner, 22 Dec: serve more on request
 * before it hand-codes one).
 */
export function helperRequests(reply: string): { rows: string[]; unknown: string[]; why: string } | null {
  const lines = [...reply.matchAll(/^\s*NEED HELPERS:\s*(.+)$/gim)].map((m) => m[1]);
  if (!lines.length) return null;
  const ids = lines.flatMap((l) => l.split(/\s[-–—:]\s|\(/)[0].split(/[,\s]+/)).map((x) => x.replace(/[`*'".;]/g, '').trim()).filter(Boolean);
  const rows = knownRows(ids);
  return { rows, unknown: ids.filter((x) => !rows.includes(x)), why: lines.join(' | ').slice(0, 500) };
}

/** Free word-overlap match of a description to menu rows (the menu recognition stand-in), best first. */
export function suggestRows(words: string, n = 3): string[] {
  const w = new Set((words.toLowerCase().match(/[a-z]+/g) ?? []).filter((x) => x.length > 3));
  const scored = HELPER_MENU.flatMap((g) => g.rows.map((r) => ({ id: r.id, s: (`${r.name} ${r.useWhen} ${(r.aka ?? []).join(' ')}`.toLowerCase().match(/[a-z]+/g) ?? []).filter((x) => x.length > 3 && w.has(x)).length })));
  return scored.filter((x) => x.s > 1).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.id);
}

/** The context pack with the helper files of exactly these rows (and the example packs that use them). */
export function contextForRows(root: string, exclude: string[], hideModules: string[], rows: string[]): ContextPack {
  const chosen = new Set(rows);
  const onlyFiles = [...new Set(HELPER_MENU.flatMap((g) => g.rows.filter((r) => chosen.has(r.id)).flatMap((r) => r.files ?? [])))];
  // The helpers' namespaces as packs import them (workers, drafting, market...), to pick example packs that use them.
  const namespaces = [...new Set(HELPER_MENU.flatMap((g) => g.rows.filter((r) => chosen.has(r.id)).flatMap((r) => [...(r.how ?? '').matchAll(/import \{ (\w+) \}/g)].map((m) => m[1]))))];
  return buildContextPack(root, exclude, hideModules, { onlyFiles, rows, namespaces });
}
