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
  /** What sort of thing: a component set, a space or place on the board, a zone, a phase, a role, a game term. */
  kind?: string;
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
  /** The component sheet's types (or slot prefixes) that are this set: every physical item is tied to one entry. */
  types?: string[];
  /** How many there are, from the components list. */
  count?: number;
}

/** Told to every builder that reads or uses the glossary. */
export const GENERIC_NOTE = `Concepts are not tied to components. Whatever can happen to a card can happen to any other component: a deck may be cards or tiles, a worker may be a meeple, a die or a card, a goal may be a card, a tile or a space on the board, and flipping, drawing, drafting, placing, paying or scoring work the same whatever the thing is. Choose a helper by what a thing does in the game, never by what it is made of. Concepts carry parameters, never fixed numbers: "worth X points", "costs X", "draw X".`;

/**
 * Components first (owner, 22 Dec 17:37): before the rules are read for anything else, go to the rulebook's
 * components list (or, with none, look at every component and make one), and tie every physical item to a
 * listed set, so everything read later can be cross-referenced against it.
 */
export const COMPONENTS_FIRST = `Before anything else is read for rules: find the rulebook's list of components (the contents list, usually near the start). If it has none, make one yourself from every component the rules, the card list and the approved sheet show. Every physical item on the approved sheet (each card, tile, token, piece, die, board space) must belong to exactly one entry: list the sheet types it covers in "types". Everything read later is checked against this list.`;

/** The ask that builds the glossary: the components list first, every set with its names, concept, mechanism and helpers. */
export const GLOSSARY_ASK = `Write the game's glossary: a catalogue of everything the rules can refer to by name. One entry for every set on the components list (each deck, each kind of token, resource, piece, die or tile), every space, location, area and track on the board, every zone (supply, discard, display, hand), every phase, round and part of a turn, every role, and every game term the rules or items use. As JSON in one \`\`\`glossary block:
[{"id": "short-neutral-id", "kind": "component | space | zone | phase | role | term", "names": ["every name the rulebook, cards and FAQ use for it, kinds too"], "concept": "what it is in the game, in words that fit any component, with parameters (worth X, cost X)", "mechanism": "how it is used: gained, held, played, placed, completed, scored, limits", "component": "what it happens to be here (cards, tiles, dice ...)", "count": n, "symbol": "the fixed word for its symbol, if it has one", "types": ["the approved sheet's component types that are this set"], "rows": ["helper menu row ids that handle it"], "zones": ["zones of the approved sheet that hold it"]}]
${GENERIC_NOTE}
Map every set to the menu rows that do its job, by role: goals held and completed (whatever they are made of) are the goals rows; things placed on spaces to take an action are the workers rows; a face-up row to take from is market.row; resources paid and gained are the resources rows; and so on. Use row ids exactly as the menu writes them. A set no row handles gets "rows": [].`;

/**
 * Every builder, once a glossary exists: a term it cannot place is reported, never guessed (owner, 22 Dec 17:39:
 * "If you don't know what something is from the glossary, then the glossary is incomplete").
 */
export const UNKNOWN_TERM_ASK = `When a game glossary is given: if you meet a term (a name for a thing, place, phase, role or rule) that is not in it under any of its names, do not guess what it is. Write a line \`UNKNOWN TERM: <term> (where you saw it)\` for each, then carry on with your best reading; the glossary is completed from the sources and the next step sees it.`;

/** Terms a reply reported as unknown (lines "UNKNOWN TERM: term (where)"), deduplicated. */
export function unknownTerms(text: string): { term: string; where: string }[] {
  const out = new Map<string, { term: string; where: string }>();
  for (const m of text.matchAll(/^[\s>*-]*UNKNOWN TERM:\s*(.+?)\s*(?:\(([^)]*)\))?\s*$/gim)) {
    const term = m[1].replace(/[`*"]/g, '').trim();
    if (term && !out.has(term.toLowerCase())) out.set(term.toLowerCase(), { term, where: (m[2] ?? '').trim() });
  }
  return [...out.values()];
}

/** The cheap call that completes the glossary from the sources for unknown terms. */
export function termsAsk(terms: { term: string; where: string }[], g: GlossaryEntry[]): string {
  return `The game glossary is missing these terms (a builder met them and could not place them):
${terms.map((t) => `- ${t.term}${t.where ? ` (seen in: ${t.where})` : ''}`).join('\n')}
For each, look it up in the rulebook, card list and FAQ. If it is another name for an entry already in the glossary, return that entry's id with the new name. If it is a new thing, return a whole new entry. Return JSON in one \`\`\`glossary block, in the same shape as the glossary. For a term the sources do not define, write a line \`UNDEFINED: <term> - what is unclear\` instead.
Existing entries (ids and names): ${g.map((e) => `${e.id} (${e.names.join(', ')})`).join('; ')}`;
}

/** Terms the sources do not define (lines "UNDEFINED: term - why"), for the person's list. */
export const undefinedTerms = (text: string): { term: string; why: string }[] =>
  [...text.matchAll(/^[\s>*-]*UNDEFINED:\s*(.+?)(?:\s+[-–—]\s+(.*))?\s*$/gim)].map((m) => ({ term: m[1].replace(/[`*"]/g, '').trim(), why: (m[2] ?? '').trim() }));

/** Told to the spec writer: rules are read against the components list. */
export const CROSS_REFERENCE = `Cross-reference the rules against the components list in the glossary: when a rule names a thing that is not on the list (by any of its names), add an ambiguity for it whose question starts with "Not on the components list:" and says what the rule calls it.`;

/** Questions the spec raised about things not on the components list. */
export const unlistedQuestions = (amb: { question?: string }[]): string[] => amb.map((a) => a.question ?? '').filter((q) => /^not on the components list/i.test(q));

/** The approved sheet's component types that no glossary entry claims (each physical item belongs to one set). */
export function untiedTypes(sheet: unknown, g: GlossaryEntry[]): string[] {
  const types = [...new Set(((sheet as { components?: { type?: string }[] }).components ?? []).map((c) => c.type).filter((t): t is string => !!t))];
  const claimed = new Set(g.flatMap((e) => e.types ?? []));
  return types.filter((t) => !claimed.has(t));
}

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
        const kind = str(x.kind);
        if (kind) (e as GlossaryEntry).kind = kind;
        const types = strs(x.types);
        const count = typeof x.count === 'number' && x.count > 0 ? x.count : undefined;
        return { ...e, ...(component ? { component } : {}), ...(symbol ? { symbol } : {}), ...(zones.length ? { zones } : {}), ...(types.length ? { types } : {}), ...(count ? { count } : {}) };
      });
  } catch {
    return [];
  }
}

/** Names (and rows) found later, by card reading or a FAQ: merged into the entries with the same id; new ids are added. */
export function mergeGlossary(base: GlossaryEntry[], more: GlossaryEntry[]): GlossaryEntry[] {
  const out = base.map((e) => ({ ...e, names: [...e.names], rows: [...e.rows], ...(e.types ? { types: [...e.types] } : {}) }));
  for (const m of more) {
    const e = out.find((x) => x.id === m.id);
    if (!e) {
      out.push(m);
      continue;
    }
    for (const n of m.names) if (!e.names.some((x) => x.toLowerCase() === n.toLowerCase())) e.names.push(n);
    for (const r of m.rows) if (!e.rows.includes(r)) e.rows.push(r);
    for (const t of m.types ?? []) if (!(e.types ??= []).includes(t)) e.types.push(t);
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
