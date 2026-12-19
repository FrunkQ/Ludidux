// Runs on a private game (packs/local-*): its rulebook and cards must not reach the
// public repo, and model-written text (questions, findings, notes, code) can quote
// them. privateText keeps only numbers, booleans and identifier-like strings (no
// spaces); other text becomes a placeholder, and so does any string holding one of
// the game's private names.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const isPrivate = (game: string | undefined): boolean => !!game && game.startsWith('local-');

/** Names from every packs/local-* names.local.json on this machine. */
export function privateNames(root: string): string[] {
  const dir = join(root, 'packs');
  const out: string[] = [];
  for (const d of existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith('local-')) : []) {
    const f = join(dir, d, 'names.local.json');
    if (!existsSync(f)) continue;
    for (const [k, n] of Object.entries(JSON.parse(readFileSync(f, 'utf8')) as Record<string, string>)) if (!k.startsWith('_') && n.length > 3) out.push(n);
  }
  return out;
}

/** Fixed values with spaces that say nothing about the game (script note kinds). */
const KEEP = new Set(['game logic', 'component handling']);

export function privateText(v: unknown, names: string[] = []): unknown {
  if (typeof v === 'string') {
    const lower = v.toLowerCase();
    return (KEEP.has(v) || /^[\w.:@+\-/]{0,80}$/.test(v)) && !names.some((n) => lower.includes(n.toLowerCase())) ? v : '(private game)';
  }
  if (Array.isArray(v)) return v.map((x) => privateText(x, names));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, privateText(x, names)]));
  return v;
}
