// Node side of the wiring: keys, links and the joined Ovid server kept in files
// in the person's home folder (~/.ludidux), outside every repository.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isProvider, type Household, type KeyStore, type Link, type Links } from './index.js';

export const ludiduxHome = (env: Record<string, string | undefined> = process.env) => env.LUDIDUX_HOME || join(homedir(), '.ludidux');

function readJson<T>(path: string, fallback: T): T {
  try {
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writePrivate(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2), { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    /* Windows: the home folder's own permissions apply */
  }
}

/** Keys file (~/.ludidux/keys.json, readable by its owner only). */
export function fileKeys(path = join(ludiduxHome(), 'keys.json')): KeyStore {
  const all = () => readJson<Record<string, string>>(path, {});
  return {
    where: 'keys file',
    get: (n) => all()[n] || undefined,
    set: (n, k) => {
      const a = all();
      if (k) a[n] = k;
      else delete a[n];
      writePrivate(path, a);
    },
    names: () => Object.keys(all()),
  };
}

export function loadHousehold(path = join(ludiduxHome(), 'ovid.json')): Household | null {
  const h = readJson<Household | null>(path, null);
  return h && typeof h.via === 'string' && typeof h.token === 'string' ? h : null;
}

export function saveHousehold(h: Household | null, path = join(ludiduxHome(), 'ovid.json')): void {
  writePrivate(path, h);
}

/** Links file; links the person added. Built-in links are added by the caller. */
export function loadLinks(path = join(ludiduxHome(), 'links.json')): Links {
  const l = readJson<Links>(path, { list: [], jobs: {} });
  return { list: (l.list ?? []).filter((x) => x && typeof x.id === 'string' && isProvider(x.provider) && typeof x.model === 'string'), jobs: l.jobs ?? {} };
}

export function saveLinks(l: Links, path = join(ludiduxHome(), 'links.json')): void {
  writePrivate(path, l);
}

export function cleanLink(x: Partial<Link>): Link {
  if (!x.id || !/^[\w.-]{1,64}$/.test(x.id)) throw new Error('a link needs an id (letters, digits, . _ -)');
  if (!isProvider(x.provider)) throw new Error('unknown provider');
  if (!x.model) throw new Error('a link needs a model');
  if (x.base && !/^https?:\/\//.test(x.base)) throw new Error('an address starts with http:// or https://');
  const price = x.settings?.price;
  return {
    id: x.id,
    title: String(x.title || x.model).slice(0, 80),
    provider: x.provider,
    model: String(x.model).slice(0, 120),
    ...(x.base ? { base: x.base } : {}),
    ...(price && Number.isFinite(price.in) && Number.isFinite(price.out) ? { settings: { price: { in: Number(price.in), out: Number(price.out) } } } : {}),
  };
}
