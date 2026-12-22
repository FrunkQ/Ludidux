// Every card written: a pack may not leave items out.
//
// Added after a run whose first draft said in its header "Not encoded yet: the special effects of
// individual intrigue cards, plot quests and advanced buildings", kept that line through every
// repair, and ended with 34 of 59 testable cards doing nothing. Two free checks:
// - admissions: a comment in the pack saying something was left out (not encoded, not
//   implemented, out of scope, TODO, stub, placeholder, simplified, for now);
// - uncovered items: an item whose line has an effect, with no code of its own (flowcheck.ts) and
//   numbers its props do not carry (a plain quest whose reward is in its props needs no code of
//   its own; a building that gives 2 gold to its owner and 3 adventurers to you does).

import type { GamePack } from '@ludidux/core';
import type { ItemFlows } from './flowcheck.js';

const ADMIT = /\bnot (yet )?(encoded|implemented|modelled|modeled|supported|handled|covered)\b|\bout of scope\b|\bTODO\b|\bFIXME\b|\bstub(bed|s)?\b|\bplaceholder\b|\bsimplified\b|\bfor now\b|\bleft out\b|\bomitted\b|\bnot included\b|\bapproximat(e|ed|ion)\b|\bknown gaps?\b|\bgaps? in this\b|\bnever offered\b|\bnot offered\b/i;

/** Comment lines of a pack's source that admit something was left out (with their line numbers). */
export function admissions(src: string): string[] {
  const out: string[] = [];
  const lines = src.split(/\r?\n/);
  let inBlock = false;
  lines.forEach((l, i) => {
    const t = l.trim();
    const comment = inBlock || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') ? t : (/\/\/(.*)$/.exec(l)?.[1] ?? '');
    if (t.startsWith('/*')) inBlock = !t.includes('*/');
    else if (inBlock && t.includes('*/')) inBlock = false;
    if (comment && ADMIT.test(comment)) out.push(`line ${i + 1}: ${t.slice(0, 160)}`);
  });
  return out;
}

/** The numbers an item line's effects name (amounts), for comparing with the item's props. */
const numbersIn = (s: string) => [...s.matchAll(/\b\d+\b/g)].map((m) => Number(m[0]));

/**
 * Items whose line has an effect that nothing in the pack carries out: no code of their own, and
 * numbers in their effects that their props do not hold. `effects`: each item's effect words (what,
 * amount, who), from its checked line; an item with none, or "none", is not counted.
 */
export function uncoveredItems(pack: GamePack, flows: ItemFlows[], effects: Map<string, string>): string[] {
  const propsOf = new Map(pack.components.map((c) => [c.slot, (c as { props?: Record<string, unknown> }).props ?? {}]));
  const props = new Map([...propsOf].map(([s, p]) => [s, Object.values(p).filter((v): v is number => typeof v === 'number')]));
  const found = new Map(flows.map((f) => [f.slot, f.found]));
  // A prop used as a key into a table or a script (read, but never compared with a literal): an
  // item with a value of it that picks out few items is handled through that table.
  const use = propUse(pack);
  const count = new Map<string, number>();
  for (const p of propsOf.values()) for (const [k, v] of Object.entries(p)) count.set(`${k}=${v}`, (count.get(`${k}=${v}`) ?? 0) + 1);
  // Or a value of it that picks out few items, compared with that literal somewhere (a check for a
  // completed quest with plot 8 handles that quest wherever it sits).
  const keyed = (slot: string) => Object.entries(propsOf.get(slot) ?? {}).some(([k, v]) => v !== 0 && (count.get(`${k}=${v}`) ?? 0) <= 5 && (use.comparedTo.has(`${k}=${JSON.stringify(v)}`) || (use.read.has(k) && !use.compared.has(k))));
  const out: string[] = [];
  for (const [slot, words] of effects) {
    if (!words.trim() || /^none\.?$/i.test(words.trim())) continue;
    if (!props.has(slot) || found.get(slot) || keyed(slot)) continue;
    const have = new Set(props.get(slot));
    const need = numbersIn(words).filter((n) => n > 0);
    if (!need.length || need.some((n) => !have.has(n))) out.push(slot);
  }
  return out;
}

/** Props the rules read (blocks, or a script's own code naming them), and those compared with a literal. */
function propUse(pack: GamePack): { read: Set<string>; compared: Set<string>; comparedTo: Set<string> } {
  const read = new Set<string>(), compared = new Set<string>(), comparedTo = new Set<string>();
  const names = new Set(pack.components.flatMap((c) => Object.keys((c as { props?: Record<string, unknown> }).props ?? {})));
  const seen = new Set<unknown>();
  const walk = (x: unknown): void => {
    if (typeof x === 'function') {
      const src = x.toString();
      for (const n of names) if (new RegExp(`['"\`]${n}['"\`]|\\.${n}\\b`).test(src)) read.add(n);
      return;
    }
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    const o = x as Record<string, unknown>;
    if (o.k === 'prop' && typeof o.name === 'string') read.add(o.name);
    if (o.k === 'op' && o.op === '==' && Array.isArray(o.args)) {
      const [a, b] = o.args as Record<string, unknown>[];
      const p = a?.k === 'prop' ? a : b?.k === 'prop' ? b : null;
      const l = a?.k === 'lit' ? a : b?.k === 'lit' ? b : null;
      if (p && l && typeof p.name === 'string') { compared.add(p.name); comparedTo.add(`${p.name}=${JSON.stringify(l.v)}`); }
    }
    for (const v of Array.isArray(x) ? x : Object.values(o)) walk(v);
  };
  walk({ ...pack, components: pack.components.map((c) => (c as { effect?: unknown }).effect) });
  return { read, compared, comparedTo };
}

/** The effect words of each item from an items.json record ({ lines: { slot: { effects } } }). */
export function effectWords(items: { lines?: Record<string, { effects?: { what?: string; amount?: string; who?: string; change?: string }[]; text?: string }> }): Map<string, string> {
  return new Map(Object.entries(items.lines ?? {}).map(([slot, l]) => [slot, l.text ?? (l.effects ?? []).map((e) => `${e.who ?? ''} ${e.change ?? ''} ${e.amount ?? ''} ${e.what ?? ''}`.trim()).join('; ')]));
}
