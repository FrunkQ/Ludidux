// The binding plan: before any code, each rule and each item is bound to (a component from the glossary) +
// (a mechanism) -> a helper row. Owner, 22 Dec 17:40: "clearly picking a component and a mechanism ... and
// mechanically putting the board together like that. When it doesn't find a component, it needs to go
// looking for a component, and if it doesn't find a mechanism, it should try again using synonyms and other
// words. If something still doesn't quite gel after looking at it, build it yourself."
//
// The lookup order the pipeline enforces:
//   1. a component not in the glossary  -> UNKNOWN TERM, back to the glossary step (glossary.ts);
//   2. a mechanism with no menu row     -> a second search of the menu by other words (the menu's own
//      recognition words plus the glossary's other names), whose best rows are served like NEED HELPERS;
//   3. still nothing                    -> own code, with a note saying what was looked for (the gap list).
// A static check then holds the pack to its plan: every rule and item bound, every bound helper called.

import { fenced } from './model.js';
import { knownRows, suggestRows } from './context.js';
import { rowCalls, type GlossaryEntry } from './glossary.js';

export interface Binding {
  /** A rule id (R5) or an item slot (card-12). */
  ref: string;
  /** The glossary entry id of the component it acts on. */
  component: string;
  /** What happens, in plain words (drawn, placed, completed, paid, scored ...). */
  mechanism: string;
  /** The helper menu row that does it, or "own" for own code. */
  row: string;
  /** How the row was found: named by the builder, found by the second search, or none fits. */
  via?: 'named' | 'search' | 'own';
  /** Own code: what was looked for. */
  lookedFor?: string;
}

export const OWN = 'own';

/** The ask for the plan, before the encode stage writes code. */
export function bindingAsk(refs: string[]): string {
  return `Stage 5a, binding plan (no code yet). For every rule and every item below, pick the component it acts on (an entry id from the game glossary) and the mechanism (what happens to it, in plain words), then the helper menu row that does that mechanism. Choose by what happens, not by what the component is made of. If no row fits, give "row": "${OWN}" and say in "lookedFor" what you looked for.
Return JSON in one \`\`\`bindings block, one object per rule or item: [{"ref": "R5 or the item slot", "component": "glossary id", "mechanism": "plain words", "row": "menu row id or ${OWN}", "lookedFor": "only for own"}]
Rules and items: ${refs.join(', ')}`;
}

/** Bindings from a reply (a ```bindings block); [] if there is none. */
export function parseBindings(text: string): Binding[] {
  const b = fenced(text, 'bindings')[0];
  if (!b) return [];
  try {
    const a = JSON.parse(b) as unknown;
    if (!Array.isArray(a)) return [];
    return a
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && typeof (x as { ref?: unknown }).ref === 'string')
      .map((x) => ({ ref: String(x.ref).trim(), component: String(x.component ?? '').trim(), mechanism: String(x.mechanism ?? '').trim(), row: String(x.row ?? '').trim(), ...(typeof x.lookedFor === 'string' && x.lookedFor.trim() ? { lookedFor: x.lookedFor.trim() } : {}) }));
  } catch {
    return [];
  }
}

export interface Resolved {
  bindings: Binding[];
  /** Components the plan names that the glossary lacks (back to the glossary step). */
  unknownComponents: string[];
  /** Rows the second search found for unbound mechanisms (to serve their files). */
  searched: string[];
  /** Rules and items with no binding at all. */
  missing: string[];
}

/**
 * Steps 1 to 3 of the lookup, free: components checked against the glossary; a mechanism with no known row
 * searched again by other words (its own words, the component's names and concept); what still has no row is own code.
 */
export function resolveBindings(plan: Binding[], refs: string[], g: GlossaryEntry[], search: (words: string) => string[] = (w) => suggestRows(w, 2)): Resolved {
  const ids = new Set(g.map((e) => e.id));
  const unknownComponents = [...new Set(plan.map((b) => b.component).filter((c) => c && !ids.has(c)))];
  const searched = new Set<string>();
  const bindings = plan.map((b): Binding => {
    if (b.row !== OWN && knownRows([b.row]).length) return { ...b, via: 'named' };
    const e = g.find((x) => x.id === b.component);
    const found = search(`${b.mechanism} ${b.lookedFor ?? ''} ${e ? `${e.names.join(' ')} ${e.concept} ${e.mechanism}` : b.component}`);
    if (found.length) {
      found.forEach((r) => searched.add(r));
      return { ...b, row: found[0], via: 'search' };
    }
    return { ...b, row: OWN, via: 'own', lookedFor: b.lookedFor ?? b.mechanism };
  });
  const bound = new Set(bindings.map((b) => b.ref));
  return { bindings, unknownComponents, searched: [...searched], missing: refs.filter((r) => !bound.has(r)) };
}

/** The plan as a short table for the encode and repair prompts: grouped by row, so it stays small. */
export function bindingTable(bs: Binding[]): string {
  if (!bs.length) return '';
  const by = new Map<string, Binding[]>();
  for (const b of bs) by.set(b.row, [...(by.get(b.row) ?? []), b]);
  const rows = [...by.entries()].sort(([a], [b]) => (a === OWN ? 1 : b === OWN ? -1 : a.localeCompare(b)));
  return `Binding plan (component + mechanism -> helper; follow it: use each row's helper for its rules and items${by.has(OWN) ? ', and write own code only for the "own" ones, each with a comment saying what was looked for' : ''}):\n${rows
    .map(([row, list]) => {
      const named = list.filter((b) => b.via !== 'search');
      const found = list.filter((b) => b.via === 'search');
      const refs = (xs: Binding[]) => xs.map((b) => `${b.ref} (${b.component}: ${b.mechanism})`).join('; ');
      return [named.length ? `- ${row}: ${refs(named)}` : '', found.length ? `- ${row}, suggested by a second search of the menu for what you marked own code (use it if it fits; if not, own code with a comment saying what you looked for): ${refs(found)}` : ''].filter(Boolean).join('\n');
    })
    .join('\n')}`;
}

/** Bound helper rows the pack never calls and never names in a why-not comment or scriptNotes entry. */
export function unboundCalls(packTs: string, bs: Binding[]): { row: string; refs: string[] }[] {
  const at = packTs.indexOf('scriptNotes');
  const notes = at >= 0 ? packTs.slice(at) : '';
  const comments = (packTs.match(/\/\/[^\n]*/g) ?? []).filter((c) => /\b(not used|not fit|does not|instead)\b/i.test(c)).join('\n');
  // Only rows the builder named itself are held to: a second-search row is a suggestion (a loose word match once
  // turned eight "own code" rules of a dry run into market.row), offered with its files but not enforced.
  const rows = [...new Set(bs.filter((b) => b.via !== 'search' && b.via !== 'own').map((b) => b.row).filter((r) => r !== OWN))];
  return rows
    .filter((r) => rowCalls(r).length && !notes.includes(r) && !comments.includes(r) && !rowCalls(r).some((c) => packTs.includes(c)))
    .map((r) => ({ row: r, refs: bs.filter((b) => b.row === r).map((b) => b.ref) }));
}
