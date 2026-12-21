// Read cards, tiles and board spaces into structured records, for any game, from the crops the
// intake cutter writes (npm run intake -- cut <scans> --out <crops>: one straightened image per
// item, crops.json with sheet, index and type). Crops of one type go to a vision model a few at a
// time (default a small one); every call goes through the spending ledger and its cap. Each record
// keeps its sheet, index and crop file; items that could not be read cleanly are listed.
//
//   npx tsx packages/workbench/src/pipeline/card-photos.ts --crops <crops dir> [--model claude-haiku-5-5] [--cap 150] [--per-call 6] [--out <file>] [--legend "<icon key>"]
// --legend: what the game's icons mean (cube colours, coin, VP marks). Without one a small model misreads colours.
//
// The records are the game's own words: keep them outside the repo (the default output is
// cards.json in the crops folder).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { AnthropicModel, fenced, Ledger, type Attachment } from './model.js';
import { keyInstruction, normaliseSymbols, type IconKey } from './cardtext.js';

export interface CardRecord {
  name: string;
  /** The type from the scan's folder (quest, intrigue...), or what the model saw. */
  type: string;
  subtype?: string;
  /** Where or how it is played or used. */
  playedFrom?: string;
  /** The rules wording as printed (what the card tells players to do), symbols as the key's fixed words. */
  text: string;
  /** Flavour text (quotes, lore), kept apart: it never reaches the rules steps. */
  flavour?: string;
  /** Trademark, copyright and card-number lines, kept apart. */
  copyright?: string;
  cost?: string;
  requires?: string;
  rewards?: string;
  vp?: string;
  /** Icons or symbols, described. */
  icons?: string;
  /** The type's card back (no name or rules text): kept for the back picture, not a card. */
  back?: boolean;
  /** yes, or what could not be read. */
  legible: string;
  /** From the cutter: the crop file, its sheet and its place on the sheet. */
  file?: string;
  sheet?: string;
  index?: number;
}

/** One line of the cutter's crops.json (the fields this reader uses). */
export interface CropInfo {
  file: string;
  sheet: string;
  index: number;
  type?: string;
  check: string[];
  /** The cutter took this crop for the type's card back. */
  back?: boolean;
}

/** A model reply that describes a card back rather than a card (a second check beside the cutter's). */
export const readAsBack = (r: { name: string }): boolean => /^back$/i.test(r.name.trim()) || /card back/i.test(r.name);

const MEDIA: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

/** The ask for one call: n crops of one type, numbered in the order attached. */
export function cropsPrompt(n: number, type?: string, legend?: string | IconKey): string {
  const symbols = Array.isArray(legend) ? keyInstruction(legend) : `Write icons and symbols inside the text where they stand, in square brackets, as what they mean, for example [1 card], [2 coins], [1 worker], [3 red cubes], [score 2 VP].${legend ? `\nIcon key for this game (count every icon: several of the same icon mean that many): ${legend}` : ''}`;
  return `The ${n} images attached are ${n === 1 ? 'one item' : `${n} separate items`}${type ? ` of type "${type}"` : ''} from a board game, each straightened from a scan, numbered 1 to ${n} in the order attached. An image may be turned sideways or upside down.
For each image give the item's name, its rules wording exactly as printed in "text", and all its details: costs, requirements, rewards, victory points, icons, where it is played or used. Put flavour text (quotations and story, often in italics at the bottom) in "flavour" and trademark, copyright or card-number lines in "copyright", never in "text".
${symbols} Ignore a strip of a neighbouring card at an edge.
If an image shows the back of a card (no name and no rules text, only a back design), give "name": "BACK", "text": any word on it, "legible": "yes".
If any part is cut off, blurred or hidden, say exactly what in "legible"; otherwise "yes". Do not fill gaps from memory.
Return JSON in one \`\`\`json block, one entry per image: [{"image": 1, "name": "...", "subtype": "...", "playedFrom": "...", "text": "...", "flavour": "...", "copyright": "...", "cost": "...", "requires": "...", "rewards": "...", "vp": "...", "icons": "...", "legible": "yes | what is unclear"}]`;
}

/** The records in a reply, by image number (1-based), or an empty map. */
export function parseCards(text: string): Map<number, Omit<CardRecord, 'type'>> {
  const out = new Map<number, Omit<CardRecord, 'type'>>();
  try {
    const a = JSON.parse(fenced(text, 'json')[0] ?? text) as unknown;
    if (Array.isArray(a)) for (const [i, x] of a.entries()) if (x && typeof x === 'object' && typeof (x as CardRecord).name === 'string') out.set(Number((x as { image?: number }).image ?? i + 1), x as CardRecord);
  } catch {
    /* unreadable reply: every crop of the call is unread */
  }
  return out;
}

/** Crops grouped by type, then cut into calls of at most perCall. */
export function cropCalls(crops: CropInfo[], perCall = 6): CropInfo[][] {
  const byType = new Map<string, CropInfo[]>();
  for (const c of crops) byType.set(c.type ?? '', [...(byType.get(c.type ?? '') ?? []), c]);
  const out: CropInfo[][] = [];
  for (const list of byType.values()) for (let i = 0; i < list.length; i += perCall) out.push(list.slice(i, i + perCall));
  return out;
}

/** A record's wording in the key's fixed words (rules text, costs, requirements, rewards), with the symbols it could not place. */
export function fixRecord<T extends { text: string; cost?: string; requires?: string; rewards?: string; vp?: string }>(r: T, key: IconKey): { rec: T; unknown: string[] } {
  const unknown: string[] = [];
  const rec = { ...r };
  for (const f of ['text', 'cost', 'requires', 'rewards', 'vp'] as const) {
    if (typeof rec[f] !== 'string') continue;
    const n = normaliseSymbols(rec[f] as string, key);
    (rec as Record<string, unknown>)[f] = n.text;
    unknown.push(...n.unknown);
  }
  return { rec, unknown };
}

/** Why an item needs a look: not read, read unclearly, or the cutter doubted the crop. */
export function needsLook(c: CropInfo, r: CardRecord | undefined): string | null {
  if (!r) return 'not read';
  if (r.legible !== 'yes') return r.legible;
  if (c.check.length) return `crop: ${c.check.join('; ')}`;
  return null;
}

const isMain = !!process.argv[1]?.replace(/\\/g, '/').endsWith('pipeline/card-photos.ts');
if (isMain) {
  const arg = (n: string) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const dir = resolve(arg('crops') ?? '.');
  // --key <file.json>: the game's icon key (IconToken[]), one fixed word per symbol. Kept with the game's private files.
  const key = arg('key') ? (JSON.parse(readFileSync(resolve(arg('key')!), 'utf8')) as IconKey) : undefined;
  const out = arg('out') ?? join(dir, 'cards.json');
  const crops = JSON.parse(readFileSync(join(dir, 'crops.json'), 'utf8')) as CropInfo[];
  const model = new AnthropicModel(arg('model') ?? 'claude-haiku-5-5');
  const ledger = new Ledger(resolve('runs/ledger.jsonl'), Number(arg('cap') ?? 100));
  const done = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as CardRecord[]) : [];
  const records = new Map(done.map((r) => [r.file, readAsBack(r) ? { ...r, back: true } : r]));
  // Card backs found by the cutter are kept as the type's back, not read as cards.
  for (const c of crops.filter((x) => x.back && !records.has(x.file))) records.set(c.file, { name: 'BACK', type: c.type ?? '', text: '', legible: 'yes', back: true, file: c.file, sheet: c.sheet, index: c.index });
  for (const call of cropCalls(crops.filter((c) => !records.has(c.file)), Number(arg('per-call') ?? 6))) {
    const type = call[0].type;
    const attachments: Attachment[] = call.map((c) => ({ kind: 'image', name: c.file, data: readFileSync(join(dir, c.file)).toString('base64'), mediaType: MEDIA[extname(c.file).toLowerCase()] ?? 'image/jpeg' }));
    const req = { job: `card-photos.${call[0].file}`, system: 'You transcribe board game components exactly.', prompt: cropsPrompt(call.length, type, key ?? arg('legend')), attachments, maxTokens: 3000 * call.length };
    ledger.check(model.model, req);
    const reply = await model.call(req);
    const e = ledger.record('card-photos', req, reply);
    const got = parseCards(reply.text);
    call.forEach((c, i) => {
      const r = got.get(i + 1);
      if (!r) return;
      // With a key, every symbol becomes its fixed word; a symbol the key does not know is marked for a person.
      const fixed = key ? fixRecord(r, key) : { rec: r, unknown: [] };
      const legible = fixed.unknown.length ? `symbols not in the key: ${fixed.unknown.join(', ')}${r.legible === 'yes' ? '' : `; ${r.legible}`}` : r.legible;
      records.set(c.file, { ...fixed.rec, legible, type: type ?? '', file: c.file, sheet: c.sheet, index: c.index, ...(readAsBack(r) ? { back: true } : {}) });
    });
    writeFileSync(out, JSON.stringify([...records.values()], null, 1));
    console.log(`${type ?? '?'} ${call.map((c) => c.file).join(', ')}: ${got.size} of ${call.length} read, $${e.usd.toFixed(4)}`);
  }
  const byType = new Map<string, number>();
  for (const r of records.values()) if (!r.back) byType.set(r.type, (byType.get(r.type) ?? 0) + 1);
  const backs = [...records.values()].filter((r) => r.back);
  const backTypes = new Set(backs.map((b) => b.type));
  const noBack = [...byType.keys()].filter((t) => !backTypes.has(t));
  console.log(`${records.size - backs.length} cards in ${out}: ${[...byType].map(([t, n]) => `${t || '?'} ${n}`).join(', ')}`);
  console.log(`backs: ${backs.map((b) => `${b.type || '?'} ${b.file}`).join(', ') || 'none'}${noBack.length ? `; no back yet for ${noBack.join(', ')} (scan one card face down with that type)` : ''}`);
  const look = crops.map((c) => [c, needsLook(c, records.get(c.file))] as const).filter(([, why]) => why);
  console.log(`${look.length} to look at:`);
  for (const [c, why] of look) console.log(`  ${c.sheet} #${c.index} (${c.file}): ${why}`);
}
