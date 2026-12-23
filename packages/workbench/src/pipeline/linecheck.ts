// Line-to-code checks, for any game whose items (cards, tiles, spaces) have a checked line each (items.ts).
// The item check makes sure a line says what the card says; these make sure the code does what the line says.
//
//   (a) Code quote: the encoding model quotes, per item, the lines of pack.ts that carry it out; a judge
//       compares each quote with the item's line.
//   (b) Item tests: a model writes one small scenario test per item from its line alone (it never sees
//       the pack's code); the tests run against the pack. In calibration a test the gold pack also fails is
//       a bad test: it is dropped and logged.
//   (c) Playout summary: what each item changed in random playouts (cardcheck.ts), against its line.
//
// Each check names the items it doubts; the pipeline sends those into a repair round with the reason.

import { fenced } from './model.js';
import { checkCards, type CardJudge } from './cardcheck.js';

export interface ItemLineRef {
  slot: string;
  /** The item's checked line (items.ts renderItem), or its text on the sheet when there is no line. */
  line: string;
}
export interface Doubt {
  slot: string;
  /** places: the code takes from a place the line does not name, or never draws from the deck the line names (flowcheck.ts). */
  check: 'quote' | 'test' | 'playout' | 'places';
  reason: string;
}

// ---------------------------------------------------------------- (a) code quote

// b9 (22 Dec): batches of 30 items, each quoting the shared dispatch code again and again, ran 5 of 6 replies
// into the 16,000-token cap; a cut-off block parsed as {} and every item in it was doubted as "no code" (150 of
// 166). Now: shared code is quoted once under a name (@S1) and referred to; batches are smaller (QUOTE_BATCH);
// a cut-off reply keeps the entries it finished; an item the reply never reached is not checked, not doubted.
export const QUOTE_BATCH = 10;
/** Items no reply reached are asked again in batches this small. */
export const QUOTE_RETRY_BATCH = 3;

export function quotesAsk(items: ItemLineRef[]): string {
  return `For each item below, quote the exact lines of your pack.ts that carry out that item: its data (row, props, counts) and the code that runs its effect, verbatim, joined with " | ". Leave nothing out; if nothing in the pack carries it out, give "".
Code that several items share (a dispatch, a common handler) is quoted ONCE under a name starting with @ ("@S1": "the shared lines"), and each item that uses it gives that name plus its own lines ("@S1 | its own row and branch"). Never repeat the same shared lines under two items.
Return JSON in one \`\`\`quotes block: {"@S1": "shared code", "slot": "@S1 | its own code", ...}
Items:
${items.map((i) => `- ${i.slot}: ${i.line}`).join('\n')}`;
}

/** Complete "key": "string" pairs of a JSON object, read one by one (for a reply cut off mid-object). */
function stringPairs(b: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*(?=[,}\n])/g;
  for (let m = re.exec(b); m; m = re.exec(b)) {
    try {
      out[JSON.parse(`"${m[1]}"`) as string] = JSON.parse(`"${m[2]}"`) as string;
    } catch {
      /* a broken escape: skip the pair */
    }
  }
  return out;
}

/** Quotes from a reply (a ```quotes block of slot -> code), with shared @names expanded; {} if there is none. */
export function parseQuotes(text: string): Record<string, string> {
  // A block cut off by the token cap has no closing fence: take what follows the opening one.
  const open = /```(?:quotes|json)[^\n]*\n([\s\S]*)$/.exec(text)?.[1];
  const b = fenced(text, 'quotes')[0] ?? fenced(text, 'json')[0] ?? open;
  if (!b) return {};
  let raw: Record<string, string>;
  try {
    const j = JSON.parse(b) as Record<string, unknown>;
    raw = Object.fromEntries(Object.entries(j).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  } catch {
    raw = stringPairs(b);
  }
  const shared = Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith('@')));
  const expand = (v: string) => v.replace(/@\w+/g, (n) => shared[n] ?? n);
  return Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('@')).map(([k, v]) => [k, expand(v)]));
}

/**
 * Items whose quoted code does not carry out their line (or that have no code at all: an explicit "").
 * An item missing from the quotes (the reply never reached it) is not checked: it is counted, not doubted.
 */
export async function checkQuotes(items: ItemLineRef[], quotes: Record<string, string>, judge: CardJudge): Promise<Doubt[]> {
  const answered = items.filter((i) => i.slot in quotes);
  const out: Doubt[] = answered.filter((i) => !quotes[i.slot].trim()).map((i) => ({ slot: i.slot, check: 'quote' as const, reason: 'no code carries this item out' }));
  const have = answered.filter((i) => quotes[i.slot].trim());
  const mm = await checkCards({ components: have.map((i) => ({ slot: i.slot, note: i.line })) }, Object.fromEntries(have.map((i) => [i.slot, `Code: ${quotes[i.slot]}`])), judge);
  for (const m of mm) out.push({ slot: m.slot, check: 'quote', reason: `the code quoted for it does not carry out "${m.note}"` });
  return out;
}

// ---------------------------------------------------------------- (b) item tests

/**
 * The test API as it really is: the public members of a class read from its source (each with the first line of
 * its comment), so the listing never drifts from the code. Used with the Scenario class of @ludidux/referee.
 */
export function classApi(src: string, className: string): string {
  const body = src.slice(src.indexOf(`export class ${className}`));
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  let comment = '';
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    if (/^}$/.test(raw)) break;
    if (l.startsWith('/**')) comment = l.replace(/^\/\*\*\s*/, '').replace(/\*\/$/, '').trim();
    else if (l.startsWith('*') && !comment) comment = l.replace(/^\*\s*/, '').trim();
    const m = /^(static |get |readonly )?(\w+)(\(.*\))?(:\s*[^{=;()]+(?:\([^)]*\))?[^{=;]*)?\s*[{;]$/.exec(l);
    if (m && raw.startsWith('  ') && !raw.startsWith('   ') && !/^(private|constructor|if|for|return)\b/.test(l)) {
      out.push(`- ${(m[1] ?? '').trim() ? `${m[1].trim()} ` : ''}${m[2]}${m[3] ?? ''}${m[4] ? m[4].replace(/\s+$/, '') : ''}${comment ? `  // ${comment}` : ''}`);
      comment = '';
    } else if (l && !l.startsWith('*') && !l.startsWith('/**')) comment = '';
  }
  return out.join('\n');
}

/** The ask for one batch of item tests: from each line alone, with a passing test file as the example of the API. */
/**
 * Test patterns for kinds of item whose faults slipped past single-step tests (b9, 22 Dec: most wrong cards
 * took a goal but never completed or scored it). Generic: a goal may be any component.
 */
export const ITEM_TEST_PATTERNS = `Patterns for items that need more than one step (use them when an item's line does this):
- An item that gives a goal to hold and complete (a quest, contract, order, mission; a card, tile or anything else): arrange the needs printed on the goal in the player's supply, use the item, take the goal, complete it the same turn if the rules allow, then expect the goal in the done place, the needs paid and the reward gained. Where the rules allow only one completion per turn, also expect that a second goal ready the same turn is not completed.
- An item that completes a goal at once or adds a bonus when one is completed: expect the bonus only when the goal is completed.
- An item with an owner benefit (a space or building another seat uses): have another seat use it and expect both the user's and the owner's gains.`;

export function itemTestsAsk(items: ItemLineRef[], example: string, sheet: unknown, api?: string, glossary = ''): string {
  return `Write one small scenario test per item below, from its line alone, in the same style and with the same imports as this test file:
\`\`\`ts
${example}
\`\`\`
${api ? `The Scenario class has exactly these members and no others (call nothing else on it; a test that uses anything not listed here or defined in your file does not compile and is thrown away):\n${api}\n` : ''}
Use only the functions, Scenario methods and helpers that the example file itself uses or defines; copy any helper you need into your file. Each test: arrange the least state the item needs (use the approved sheet's zones, slots and counters), play or use the item, then expect the changes its line says (what the player gains or pays, what opponents get or lose). Name each test with the item's slot first, e.g. it('intrigue-07: ...'). Do not test anything the line does not say.
${ITEM_TEST_PATTERNS}
${glossary ? `${glossary}\n` : ''}Return the file in one block that starts with \`\`\`ts items.test.ts
Approved component sheet: ${JSON.stringify(sheet)}
Items:
${items.map((i) => `- ${i.slot}: ${i.line}`).join('\n')}`;
}

/** Type errors from tsc output, by file (paths as tsc prints them, slashes forward). */
export function tscErrorsByFile(out: string): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const m of out.matchAll(/^(.+?\.ts)\((\d+),\d+\): error (TS\d+: .*)$/gm)) {
    const f = m[1].replace(/\\/g, '/');
    by.set(f, [...(by.get(f) ?? []), `line ${m[2]}: ${m[3]}`]);
  }
  return by;
}

/** The ask to fix one item test file that does not type-check. */
export function itemTestsFixAsk(code: string, errors: string[], api: string): string {
  return `This test file does not type-check. Fix it so that it compiles, changing only what the errors need; keep every test. The Scenario class has exactly these members:\n${api}\nErrors:\n${errors.slice(0, 20).join('\n')}\nFile:\n\`\`\`ts\n${code}\n\`\`\`\nReturn the whole file in one block that starts with \`\`\`ts items.test.ts`;
}

/** The slot a test is about, from its name ("intrigue-07: ..."), or null. */
export const testSlot = (name: string): string | null => /\b([a-z]+-\d+)\s*:/.exec(name)?.[1] ?? null;

/**
 * Failed item tests as doubts. `goldFailed`: test names the gold pack also fails (bad tests, dropped);
 * pass null when there is no gold pack.
 */
export function testDoubts(failed: { name: string; error: string }[], goldFailed: Set<string> | null): { doubts: Doubt[]; dropped: string[] } {
  const doubts: Doubt[] = [];
  const dropped: string[] = [];
  for (const f of failed) {
    if (goldFailed?.has(f.name)) { dropped.push(f.name); continue; }
    const slot = testSlot(f.name);
    if (slot) doubts.push({ slot, check: 'test', reason: `its test "${f.name}" fails: ${f.error.slice(0, 200)}` });
  }
  return { doubts, dropped };
}

// ---------------------------------------------------------------- (c) playout summary

/** Items whose summary from random playouts does not match their line. */
export async function checkPlayouts(items: ItemLineRef[], does: Record<string, string>, judge: CardJudge): Promise<Doubt[]> {
  const mm = await checkCards({ components: items.map((i) => ({ slot: i.slot, note: i.line })) }, does, judge);
  return mm.map((m) => ({ slot: m.slot, check: 'playout' as const, reason: `in random games it did: ${m.does}` }));
}

/** The repair finding for doubted items: one line each, grouped by item, with every reason. */
export function doubtsFinding(doubts: Doubt[], lines: Record<string, string>): string {
  const by = new Map<string, Doubt[]>();
  for (const d of doubts) by.set(d.slot, [...(by.get(d.slot) ?? []), d]);
  return `Items whose code may not do what their line says (check each against its line and fix the code):\n${[...by].map(([s, ds]) => `- ${s} (${lines[s] ?? ''}): ${ds.map((d) => `${d.check}: ${d.reason}`).join('; ')}`).join('\n')}`;
}
