// Helpers for the referee repair loop: check the pack against the approved sheet,
// name the files a repair must return, and point out failures a repair left unchanged.
// Batch 2 showed why: a model wrote its own zone names (so no card could be placed),
// and another repeated the same syntax error in its tests file for three rounds
// because the repair prompt asked only for pack.ts.

import type { GamePack } from '@ludidux/core';

interface SheetLike {
  zones?: { name: string }[];
  components?: { slot: string; count?: number }[];
  counters?: { name: string }[];
}

/** What differs between the pack and the approved component sheet, in plain lines (empty when they match). */
export function sheetDiff(sheet: SheetLike, pack: Pick<GamePack, 'zones' | 'components' | 'counters'>): string[] {
  const out: string[] = [];
  const names = (l: { name: string }[] | undefined) => new Set((l ?? []).map((x) => x.name));
  const missing = (want: Set<string>, have: Set<string>) => [...want].filter((x) => !have.has(x));
  const zw = names(sheet.zones), zh = names(pack.zones);
  const zm = missing(zw, zh), zx = missing(zh, zw);
  if (zm.length) out.push(`Zones on the sheet but not in the pack: ${zm.join(', ')}.`);
  if (zx.length) out.push(`Zones in the pack but not on the sheet: ${zx.join(', ')}.`);
  const cw = names(sheet.counters), ch = names(pack.counters);
  const cm = missing(cw, ch);
  if (cm.length) out.push(`Counters on the sheet but not in the pack: ${cm.join(', ')}.`);
  const count = (l: { slot: string; count?: number }[] | undefined) => {
    const m = new Map<string, number>();
    for (const c of l ?? []) m.set(c.slot, (m.get(c.slot) ?? 0) + (c.count ?? 1));
    return m;
  };
  const sw = count(sheet.components), sh = count(pack.components);
  const sm = [...sw.keys()].filter((s) => !sh.has(s));
  const sx = [...sh.keys()].filter((s) => !sw.has(s));
  const sc = [...sw.keys()].filter((s) => sh.has(s) && sh.get(s) !== sw.get(s));
  const few = (l: string[]) => (l.length > 12 ? `${l.slice(0, 12).join(', ')} and ${l.length - 12} more` : l.join(', '));
  if (sm.length) out.push(`Components on the sheet but not in the pack: ${few(sm)}.`);
  if (sx.length) out.push(`Components in the pack but not on the sheet: ${few(sx)}.`);
  if (sc.length) out.push(`Components with a different count from the sheet: ${few(sc.map((s) => `${s} (sheet ${sw.get(s)}, pack ${sh.get(s)})`))}.`);
  return out;
}

/** Files a repair reply must return whole, from the failure texts (the tests file when its own type check or loading fails). */
export function brokenFiles(failures: string[]): string[] {
  const files = new Set<string>();
  for (const f of failures) {
    if (/rules\.test\.ts\(\d+,\d+\): error TS|rules\.test\.ts:\d+:\d+: ERROR|Transform failed[\s\S]{0,400}rules\.test\.ts|SyntaxError[\s\S]{0,200}rules\.test\.ts/.test(f)) files.add('rules.test.ts');
    if (/pack\.ts\(\d+,\d+\): error TS|pack\.ts:\d+:\d+: ERROR/.test(f)) files.add('pack.ts');
  }
  return [...files];
}

/** The first file(line,col) location named in a failure, for telling whether a repair changed it. */
export function firstLocation(failure: string): string | undefined {
  return /(?:[\w.-]*[\\/])*([\w.-]+\.ts)[(:]\d+[,:]\d+\)?[^\n]*/.exec(failure)?.[0].replace(/^(?:[\w.-]*[\\/])*/, '').trim();
}

/** Lines telling the model which failures came back unchanged after its last fix (same headline and same first location). */
export function unchanged(previous: string[], now: string[], headline: (f: string) => string): string[] {
  const key = (f: string) => `${headline(f)} @ ${firstLocation(f) ?? ''}`;
  const before = new Set(previous.map(key));
  return now.filter((f) => before.has(key(f))).map((f) => `Your last fix did not change this: ${firstLocation(f) ?? headline(f)}`);
}
