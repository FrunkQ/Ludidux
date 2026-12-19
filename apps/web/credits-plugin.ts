// Build step: list every third-party package that ends up in the built site, with
// its licence text, as credits.json. The About page shows it. Generated from the
// bundle itself, so the list cannot drift from what we actually ship.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Plugin } from 'vite';

export interface Credit {
  name: string;
  version: string;
  license: string;
  author?: string;
  homepage?: string;
  /** Full licence (and NOTICE) text from the package, where it ships one. */
  text?: string;
}

/** The package folder a bundled module comes from, or undefined for our own code. */
export function packageRoot(id: string): string | undefined {
  const clean = id.replace(/^\0/, '').split('?')[0].replace(/\\/g, '/');
  const at = clean.lastIndexOf('/node_modules/');
  if (at < 0) return undefined;
  const rest = clean.slice(at + '/node_modules/'.length).split('/');
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  if (!name) return undefined;
  return `${clean.slice(0, at)}/node_modules/${name}`;
}

function who(a: unknown): string | undefined {
  if (!a) return undefined;
  if (typeof a === 'string') return a.replace(/\s*<[^>]*>/g, '').replace(/\s*\([^)]*\)/g, '').trim() || undefined;
  if (typeof a === 'object' && 'name' in a) return String((a as { name: unknown }).name);
  return undefined;
}

function licenceText(root: string): string | undefined {
  const files = readdirSync(root).filter((f) => /^(licen[cs]e|copying|notice)(\.|-|$)/i.test(f)).sort();
  const parts = files.map((f) => readFileSync(join(root, f), 'utf8').trim()).filter(Boolean);
  return parts.length ? parts.join('\n\n') : undefined;
}

export function readCredit(root: string): Credit | undefined {
  const file = join(root, 'package.json');
  if (!existsSync(file)) return undefined;
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const lic = pkg.license ?? (Array.isArray(pkg.licenses) ? (pkg.licenses as { type?: string }[]).map((l) => l.type).join(' OR ') : undefined);
  const repo = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository as { url?: string } | undefined)?.url;
  const home = (typeof pkg.homepage === 'string' && pkg.homepage) || repo?.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://');
  return {
    name: String(pkg.name),
    version: String(pkg.version ?? ''),
    license: String(lic ?? 'see licence text'),
    author: who(pkg.author),
    homepage: home && /^https:\/\//.test(home) ? home : undefined,
    text: licenceText(root),
  };
}

/** Vite plugin: writes credits.json beside the built pages. */
export function credits(): Plugin {
  return {
    name: 'ludidux-credits',
    apply: 'build',
    generateBundle() {
      const roots = new Set<string>();
      for (const id of this.getModuleIds()) {
        const r = packageRoot(id);
        if (r && !r.split('/').some((s) => s.startsWith('@ludidux'))) roots.add(r.split('/').join(sep));
      }
      const list = [...roots]
        .map(readCredit)
        .filter((c): c is Credit => !!c && !c.name.startsWith('@ludidux/'))
        .sort((a, b) => a.name.localeCompare(b.name));
      // One entry per package name (two copies at different versions list both versions).
      const merged = new Map<string, Credit>();
      for (const c of list) {
        const had = merged.get(c.name);
        if (had && had.version !== c.version) had.version = `${had.version}, ${c.version}`;
        else if (!had) merged.set(c.name, c);
      }
      this.emitFile({ type: 'asset', fileName: 'credits.json', source: JSON.stringify({ packages: [...merged.values()] }) });
    },
  };
}

