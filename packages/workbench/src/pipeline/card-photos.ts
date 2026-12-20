// Read photos of real cards, tiles and board spaces into structured records, for any game.
// Photos may show several items each. Each photo goes to a vision model (default a small one);
// every call goes through the spending ledger and its cap. Items the model could not read
// cleanly are listed with their photo's file name, so a better photo can be taken.
//
//   npx tsx packages/workbench/src/pipeline/card-photos.ts --dir <photo folder> [--model claude-haiku-5-5] [--cap 150] [--out <file>]
//
// The records are the game's own words: keep them outside the repo (the default output is
// cards.json in the photo folder).

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { AnthropicModel, fenced, Ledger, type Attachment } from './model.js';

export interface CardRecord {
  name: string;
  /** quest, intrigue, building, lord, board space... in the game's own words. */
  type: string;
  subtype?: string;
  /** Where or how it is played or used. */
  playedFrom?: string;
  /** Every word printed on it, as printed. */
  text: string;
  cost?: string;
  requires?: string;
  rewards?: string;
  vp?: string;
  /** Icons or symbols, described. */
  icons?: string;
  copies?: number;
  /** yes, or what could not be read. */
  legible: string;
  /** Filled in by the reader: the photo it came from. */
  photo?: string;
}

const MEDIA: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

export const PHOTO_PROMPT = `This photo shows one or more cards, tiles or board spaces from a board game. Read every item you can see.
For each, give its name, type, every word printed on it exactly as printed, and all its details: costs, requirements, rewards, victory points, icons, where it is played or used.
If any part is cut off, blurred or hidden, say exactly what in "legible"; otherwise "yes". Do not fill gaps from memory.
Return JSON in one \`\`\`json block: [{"name": "...", "type": "...", "subtype": "...", "playedFrom": "...", "text": "...", "cost": "...", "requires": "...", "rewards": "...", "vp": "...", "icons": "...", "legible": "yes | what is unclear"}]`;

/** The records in a reply, or []. */
export function parseCards(text: string): CardRecord[] {
  try {
    const a = JSON.parse(fenced(text, 'json')[0] ?? text) as unknown;
    return Array.isArray(a) ? (a.filter((x) => x && typeof x === 'object' && typeof (x as CardRecord).name === 'string') as CardRecord[]) : [];
  } catch {
    return [];
  }
}

/** Records from several photos, one per item: a later clean reading replaces an unclear one of the same name. */
export function mergeCards(all: CardRecord[]): CardRecord[] {
  const out = new Map<string, CardRecord>();
  for (const c of all) {
    const k = `${c.type}|${c.name}`.toLowerCase().replace(/[^a-z|]/g, '');
    const had = out.get(k);
    if (!had || (had.legible !== 'yes' && c.legible === 'yes')) out.set(k, c);
  }
  return [...out.values()];
}

const isMain = !!process.argv[1]?.replace(/\\/g, '/').endsWith('pipeline/card-photos.ts');
if (isMain) {
  const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const dir = resolve(arg('dir') ?? '.');
  const out = arg('out') ?? join(dir, 'cards.json');
  const model = new AnthropicModel(arg('model') ?? 'claude-haiku-5-5');
  const ledger = new Ledger(resolve('runs/ledger.jsonl'), Number(arg('cap') ?? 100));
  const photos = readdirSync(dir).filter((f) => MEDIA[extname(f).toLowerCase()]).sort();
  const done = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as CardRecord[]) : [];
  const seen = new Set(done.map((c) => c.photo));
  const all = [...done];
  for (const p of photos) {
    if (seen.has(p)) continue; // already read; delete its records to read it again
    const image: Attachment = { kind: 'image', name: p, data: readFileSync(join(dir, p)).toString('base64'), mediaType: MEDIA[extname(p).toLowerCase()] };
    const req = { job: `card-photos.${p}`, system: 'You transcribe board game components exactly.', prompt: PHOTO_PROMPT, attachments: [image], maxTokens: 8000 };
    ledger.check(model.model, req);
    const reply = await model.call(req);
    const e = ledger.record('card-photos', req, reply);
    const cards = parseCards(reply.text).map((c) => ({ ...c, photo: p }));
    all.push(...cards);
    writeFileSync(out, JSON.stringify(mergeCards(all), null, 1));
    console.log(`${p}: ${cards.length} items, ${cards.filter((c) => c.legible !== 'yes').length} unclear, $${e.usd.toFixed(4)}`);
  }
  const merged = mergeCards(all);
  writeFileSync(out, JSON.stringify(merged, null, 1));
  const unclear = merged.filter((c) => c.legible !== 'yes');
  console.log(`${merged.length} items in ${out}; ${unclear.length} not read cleanly:`);
  for (const c of unclear) console.log(`  ${c.photo}: ${c.name} (${c.type}): ${c.legible}`);
}
