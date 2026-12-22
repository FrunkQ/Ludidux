// Child process: load a candidate pack and run the machine gates that need it in
// memory (lint, referee playouts, fidelity against the gold pack). Runs in its
// own process so a runaway candidate can be killed by a timeout.
//   tsx check-pack.ts <candidate pack.ts> <games> [gold pack name]
// Prints one JSON object on the last line of stdout.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { GamePack } from '@ludidux/core';
import { lintPack } from '@ludidux/kit';
import { simulate } from '@ludidux/referee';
import { allPacks } from '../../../../packs/local.js';
import { fidelity } from '../fidelity.js';
import { auditScripts } from '../scripts.js';
import { sheetDiff } from './repair.js';
import { cardActivity, describeCards, inertCards } from './cardcheck.js';
import { itemFlows, zonePlaces } from './flowcheck.js';
import { effectWords, uncoveredItems } from './coverage.js';

// Optional: --sheet <components.json> compares the pack with the approved component sheet.
const argv = process.argv.slice(2);
const si = argv.indexOf('--sheet');
const sheetFile = si >= 0 ? argv.splice(si, 2)[1] : undefined;
// Optional: --items <items.json> (the checked item lines) lists items whose effect nothing in the pack carries out (coverage.ts).
const ii = argv.indexOf('--items');
const itemsFile = ii >= 0 ? argv.splice(ii, 2)[1] : undefined;
const [file, gamesArg, goldName] = argv;
// The gold game's answer key may name bookkeeping counters that fidelity should not compare.
const keyFile = goldName ? join(dirname(fileURLToPath(import.meta.url)), '../../../../packs', goldName, 'key', 'answer-key.json') : '';
const ignoreCounters = keyFile && existsSync(keyFile) ? ((JSON.parse(readFileSync(keyFile, 'utf8')) as { fidelityIgnoreCounters?: string[] }).fidelityIgnoreCounters ?? []) : [];
const games = Number(gamesArg ?? 200);

const out: Record<string, unknown> = {};
try {
  const mod = await import(pathToFileURL(file).href);
  const pack = mod.default as GamePack;
  if (!pack || typeof pack !== 'object' || !Array.isArray(pack.components)) throw new Error('pack.ts has no definePack default export');
  out.loaded = true;
  if (sheetFile) {
    const sheet = JSON.parse(readFileSync(sheetFile, 'utf8'));
    out.sheetDiff = sheetDiff(sheet, pack);
    // Card activity from random playouts: cards that never change anything, and what each card does in plain words.
    try {
      const act = cardActivity(pack, { games: 15, seed: 'cards' });
      out.inertCards = inertCards(act, sheet);
      out.cardDoes = describeCards(act);
    } catch (e) {
      out.cardError = String((e as Error).message ?? e).slice(0, 300);
    }
  }
  // Where each item takes things from and puts them, read statically from its code (flowcheck.ts).
  try {
    const flows = itemFlows(pack);
    out.itemFlows = flows.map(({ moves: _m, ...f }) => f);
    out.zonePlaces = zonePlaces(pack);
    if (itemsFile && existsSync(itemsFile)) out.uncoveredItems = uncoveredItems(pack, flows, effectWords(JSON.parse(readFileSync(itemsFile, 'utf8'))));
  } catch (e) {
    out.flowError = String((e as Error).message ?? e).slice(0, 300);
  }
  out.lint = lintPack(pack).map((i) => `${i.level}: ${i.message}`);
  // Static link check: every declared rule must be tagged on at least one block.
  const tagged = new Set<string>();
  const seen = new Set<unknown>();
  const emptyTagged = new Set<string>();
  const emptyCount = new Map<string, number>();
  const walk = (v: unknown): void => {
    // Script blocks may make tagged blocks at run time: a rule id quoted in their code counts.
    if (typeof v === 'function') for (const m of v.toString().matchAll(/['"`]([A-Z]+\d+[a-z]?)['"`]/g)) tagged.add(m[1]);
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    const o = v as Record<string, unknown>;
    // A tag on a block that does no game work does not link the rule: models used these to pass
    // (an empty seq, a bare emit note, an if whose condition can never hold).
    const lit = (e: unknown) => (e && typeof e === 'object' && (e as { k?: string }).k === 'lit' ? JSON.stringify((e as { v: unknown }).v) : undefined);
    const c = o.c as { k?: string; op?: string; args?: unknown[] } | undefined;
    const neverTrue = o.k === 'if' && !o.else && !!c && ((c.k === 'lit' && !(c as { v?: unknown }).v) || (c.k === 'op' && c.op === '==' && c.args?.length === 2 && lit(c.args[0]) !== undefined && lit(c.args[1]) !== undefined && lit(c.args[0]) !== lit(c.args[1])));
    const empty = (o.k === 'seq' && (!Array.isArray(o.body) || o.body.length === 0)) || o.k === 'emit' || neverTrue;
    if (typeof o.k === 'string' && typeof o.rule === 'string' && !empty) tagged.add(o.rule);
    if (typeof o.k === 'string' && typeof o.rule === 'string' && empty) {
      emptyTagged.add(o.rule);
      emptyCount.set(o.rule, (emptyCount.get(o.rule) ?? 0) + 1);
    }
    for (const x of Array.isArray(v) ? v : Object.values(o)) walk(x);
  };
  walk({ ...pack, rules: undefined });
  out.rulesOnEmptyBlocks = [...emptyTagged].filter((id) => !tagged.has(id));
  const { min, max } = pack.players;
  const counts = [...new Set([min, Math.round((min + max) / 2), max])];
  out.referee = counts.map((seats) => {
    const r = simulate(pack, { seats, games, bots: 'random', seed: 'gate', maxFailures: 3, sealedEvery: 10 });
    return {
      seats,
      games: r.games,
      failures: r.failures,
      byInvariant: r.byInvariant,
      first: r.failed[0] ? { seed: r.failed[0].seed, violations: r.failed[0].violations.slice(0, 3) } : null,
      rulesNeverFired: r.stats.rulesNeverFired,
    };
  });
  // Linked = tagged on a block that does game work, or seen firing in the playouts (a Kit helper
  // that carries out a rule tags the moves it makes from its own data, e.g. board pieces with rule: 'R4'). A rule tagged only
  // on blocks that do no work stays unlinked even if those markers fire.
  const neverFired = (out.referee as { rulesNeverFired: string[] }[]).reduce<Set<string> | null>((acc, r) => (acc ? new Set(r.rulesNeverFired.filter((x) => acc.has(x))) : new Set(r.rulesNeverFired)), null) ?? new Set<string>();
  // Helper data names its rules in the pack source (rule: 'R4', royalRule: 'R13'): count those written more often than the no-work markers account for.
  const src = readFileSync(file, 'utf8');
  const inSource = new Map<string, number>();
  for (const m of src.matchAll(/\b\w*[rR]ule\s*:\s*['"`]([A-Z]+\d+[a-z]?)['"`]/g)) inSource.set(m[1], (inSource.get(m[1]) ?? 0) + 1);
  const helperTagged = (id: string) => (inSource.get(id) ?? 0) > (emptyCount.get(id) ?? 0);
  out.rulesUntagged = ((pack as unknown as { rules?: { id: string }[] }).rules ?? []).map((r) => r.id).filter((id) => !tagged.has(id) && !helperTagged(id) && (neverFired.has(id) || emptyTagged.has(id)));
  // What each script block the pack wrote itself does (component handling or game logic), checked from its code and a few playouts.
  out.scripts = auditScripts(pack, { games: 10 });
  if (goldName) {
    const gold = (await allPacks())[goldName];
    // Meaning mode: the strict compare counts layout, so a pack that deals the same cards in another order differed
    // right after setup in every game (0 of 30 for every saved run, 30 of 30 for the reference against itself).
    // Whole games rarely agree on a large game; `depth` (median answers before the first difference) shows progress.
    out.fidelity = counts.map((seats) => {
      const f = fidelity(gold, pack, { seats, games: Math.max(10, Math.floor(games / 10)), seed: 'gate', ignoreCounters, meaning: true });
      const ats = f.divergences.map((d) => d.at).sort((a, b) => a - b);
      return { seats, games: f.games, agreed: f.agreed, depth: ats.length ? ats[Math.floor(ats.length / 2)] : null, divergences: f.divergences.slice(0, 3).map((d) => ({ seed: d.seed, at: d.at, what: d.what, gold: d.gold, candidate: d.candidate })) };
    });
  }
} catch (e) {
  out.loaded ??= false;
  out.error = String((e as Error).stack ?? e).split('\n').slice(0, 8).join('\n');
}
console.log(JSON.stringify(out));
