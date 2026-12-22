// The game's glossary: the first thing learnt while reading a game's rules, passed to every later stage.
//
// Owner, 22 Dec 2026: "the first steps in ingesting a game is read the rules. As you read the rules, you
// identify the components. You identify what they may be called by ... a synonym database for those
// objects", and "concepts are not tied to components": a quest may be a card or a tile; flipping is the
// same for a card, a tile, a die or a coin. So each entry names a set of things (or a game term) by what
// it IS in the game (concept) and how it is USED (mechanism), in words that fit any component, lists every
// name the rulebook, cards and FAQ use for it, and maps it to the helper menu rows that handle it.
//
// Why: b9 (Sonnet) planned workers.define and objectives.held in its brief, but the encode prompt never saw
// the brief, no example pack uses either helper, and it hand-wrote worker placement and quest completion
// in plain blocks (no script block, so the script detector saw nothing). Now the glossary table goes into
// every builder prompt, the encoder is told to use each set's helper unless it asks for another, and a
// free check lists mapped helpers the pack never calls.
//
// Generic: nothing here names a game. A game's own glossary lives in its run folder (glossary.json).

import { HELPER_MENU } from '@ludidux/kit';
import { fenced } from './model.js';
import { knownRows } from './context.js';

export interface GlossaryEntry {
  /** Short neutral id: goal-items, action-spaces, adventurers. */
  id: string;
  /** Every name the sources use for it (the rulebook's, the cards', the FAQ's), kinds included ("mandatory quest"). */
  names: string[];
  /** What it is in this game, in words that fit any component: "goals a player holds and completes for a reward". */
  concept: string;
  /** How it is used: "taken from a face-up row of four; completed by paying the needs printed on it; one per turn". */
  mechanism: string;
  /** The component it happens to be here (card, tile, die, token, board space ...): information, never a limit. */
  component?: string;
  /** The fixed word that stands for its symbol on items, if it has one. */
  symbol?: string;
  /** Helper menu row ids that handle it (unknown ids are dropped when read). */
  rows: string[];
  /** Zones of the approved sheet that hold it, if any. */
  zones?: string[];
}

/** Told to every builder that reads or uses the glossary. */
export const GENERIC_NOTE = `Concepts are not tied to components. A helper works on anything that plays its role: a deck may be cards or tiles, a worker may be a meeple, a die or a card, a goal may be a card, a tile or a space on the board, and flipping, drawing, drafting, placing or paying work the same whatever the thing is. Choose a helper by what a thing does in the game, never by what it is made of.`;

/** The ask that builds the glossary, sent with the systems brief (the rules, rulebook, cards and FAQ in view). */
export const GLOSSARY_ASK = `Then, before anything else is built, the game's glossary: every set of things in the game (each deck, each kind of token, resource, piece or tile, the board's spaces, any track) and every game term a card uses, as JSON in one \`\`\`glossary block:
[{"id": "short-neutral-id", "names": ["every name the rulebook, cards and FAQ use for it, kinds too"], "concept": "what it is in the game, in words that fit any component", "mechanism": "how it is used: gained, held, played, placed, completed, scored, limits", "component": "what it happens to be here (cards, tiles, dice ...)", "symbol": "the fixed word for its symbol, if it has one", "rows": ["helper menu row ids that handle it"], "zones": ["zones of the approved sheet that hold it"]}]
${GENERIC_NOTE}
Map every set to the menu rows that do its job, by role: goals held and completed (whatever they are made of) are the goals rows; things placed on spaces to take an action are the workers rows; a face-up row to take from is market.row; resources paid and gained are the resources rows; and so on. Use row ids exactly as the menu writes them. A set no row handles gets "rows": [].`;

/** Told to each card-reading batch: names its items use that the glossary lacks come back to extend it. */
export const GLOSSARY_MORE = `If an item calls something by a name the glossary does not list (another name for a set, a kind of it, a new term), add it after the items in one \`\`\`glossary block with the entry's id and only the new names: [{"id": "existing-or-new-id", "names": ["new name"], "concept": "", "mechanism": "", "rows": []}]. Leave the block out if there is nothing new.`;

/** Told to the encoder (and repairs): each set's mapped helper is the default. */
export const USE_GLOSSARY = `For each set in the glossary, use the helper it is mapped to; the example packs may not use it, so follow the helper's own file and its menu row. If it truly does not fit, ask for another (NEED HELPERS), or write your own code with a comment that names the row and says why not ("// workers not used: ..."; a script block also gets its scriptNotes entry). A pack that leaves a mapped helper unused with no such note goes back to repair.`;

/** Glossary entries from a reply (a ```glossary block), unknown row ids dropped; [] if there is none. */
export function parseGlossary(text: string): GlossaryEntry[] {
  const b = fenced(text, 'glossary')[0];
  if (!b) return [];
  try {
    const a = JSON.parse(b) as unknown;
    if (!Array.isArray(a)) return [];
    return a
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string')
      .map((x) => {
        const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim()) : []);
        const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
        const e: GlossaryEntry = { id: String(x.id).trim(), names: strs(x.names), concept: str(x.concept) ?? '', mechanism: str(x.mechanism) ?? '', rows: knownRows(strs(x.rows)) };
        const component = str(x.component);
        const symbol = str(x.symbol);
        const zones = strs(x.zones);
        return { ...e, ...(component ? { component } : {}), ...(symbol ? { symbol } : {}), ...(zones.length ? { zones } : {}) };
      });
  } catch {
    return [];
  }
}

/** Names (and rows) found later, by card reading or a FAQ: merged into the entries with the same id; new ids are added. */
export function mergeGlossary(base: GlossaryEntry[], more: GlossaryEntry[]): GlossaryEntry[] {
  const out = base.map((e) => ({ ...e, names: [...e.names], rows: [...e.rows] }));
  for (const m of more) {
    const e = out.find((x) => x.id === m.id);
    if (!e) {
      out.push(m);
      continue;
    }
    for (const n of m.names) if (!e.names.some((x) => x.toLowerCase() === n.toLowerCase())) e.names.push(n);
    for (const r of m.rows) if (!e.rows.includes(r)) e.rows.push(r);
  }
  return out;
}

/** The glossary as a short table for the top of every later prompt. */
export function glossaryTable(g: GlossaryEntry[]): string {
  if (!g.length) return '';
  const line = (e: GlossaryEntry) =>
    `- ${e.id}: ${e.concept}${e.mechanism ? `; ${e.mechanism}` : ''}. Called: ${e.names.join(', ') || e.id}${e.component ? `. Here: ${e.component}` : ''}${e.symbol ? `. Symbol word: ${e.symbol}` : ''}${e.zones?.length ? `. Zones: ${e.zones.join(', ')}` : ''}. Helper: ${e.rows.length ? e.rows.join(', ') : 'none (own code, with a scriptNotes entry)'}`;
  return `Game glossary (what each thing in this game is, every name it goes by, and the helper that handles it):\n${g.map(line).join('\n')}\n${GENERIC_NOTE}`;
}

/** The helper rows the glossary maps sets to (for narrowing the context). */
export const glossaryRows = (g: GlossaryEntry[]): string[] => [...new Set(g.flatMap((e) => e.rows))];

/** Same things, other names: for a judge comparing an item's words with a line, the entries either text names. */
export function synonymsFor(g: GlossaryEntry[], ...texts: string[]): string {
  const t = texts.join(' ').toLowerCase();
  const hit = g.filter((e) => e.names.length > 1 && e.names.some((n) => n.length > 2 && t.includes(n.toLowerCase())));
  return hit.length ? `\n(Same thing, other names: ${hit.map((e) => e.names.join(' = ')).join('; ')}.)` : '';
}

/** What a pack's code shows when it uses a row: its namespace (workers., objectives.) or, for a core builder, its call. */
export function rowCalls(id: string): string[] {
  for (const grp of HELPER_MENU) {
    const r = grp.rows.find((x) => x.id === id);
    if (!r) continue;
    const how = r.how ?? '';
    const imports = [...how.matchAll(/import \{ ([\w, ]+) \}/g)].flatMap((m) => m[1].split(',').map((s) => s.trim())).filter(Boolean);
    if (imports.length) return imports.map((n) => `${n}.`);
    const spaces = [...how.matchAll(/\b([a-z][A-Za-z]+)\.[a-z][A-Za-z]+\(/g)].map((m) => `${m[1]}.`);
    if (spaces.length) return [...new Set(spaces)];
    const call = /\b([a-z][A-Za-z]+)\(/.exec(how)?.[1];
    return call ? [`${call}(`] : [];
  }
  return [];
}

/**
 * Glossary sets whose helpers the pack never calls and never names (a scriptNotes entry naming the row
 * counts: the builder said why it did not fit). Free and static.
 */
export function unusedHelpers(packTs: string, g: GlossaryEntry[]): { id: string; rows: string[] }[] {
  const at = packTs.indexOf('scriptNotes');
  const notes = at >= 0 ? packTs.slice(at) : '';
  // Or a comment saying why not: "// workers not used: a worker may join an occupied space here".
  const comments = (packTs.match(/\/\/[^\n]*/g) ?? []).filter((c) => /\b(not used|not fit|does not|instead)\b/i.test(c)).join('\n');
  const used = (row: string) => notes.includes(row) || comments.includes(row) || rowCalls(row).some((c) => packTs.includes(c));
  return g.filter((e) => e.rows.length && !e.rows.some(used)).map((e) => ({ id: e.id, rows: e.rows }));
}
