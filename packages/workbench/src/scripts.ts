// Script audit: what each script block a pack wrote itself actually does.
// The note says what the builder thinks; the audit checks for itself, from the
// code (static signals) and from a few playouts (which blocks it returned,
// whether it read zone contents). Component handling found here goes to the
// double check and then to the gap list; game logic is only counted.

import { walkBlocks, type Json } from '@ludidux/graph';
import type { ExprHook, GamePack, HookApi, ScriptNote, StmtHook } from '@ludidux/core';
import { checkedKind, helperOf, scriptSignals, signalWords, type ScriptSignals } from '@ludidux/kit';
import { simulate } from '@ludidux/referee';

export interface ScriptAudit {
  name: string;
  note?: ScriptNote;
  /** The checker's own kind, from what the code does. */
  kind: ScriptNote['kind'];
  /** The note's label matches the checker's kind. */
  labelAgrees: boolean;
  signals: ScriptSignals;
  /** Plain words for the signals. */
  why: string[];
  /** Times it ran in the audit playouts (0: never seen running). */
  calls: number;
  /** The code (clipped), for the double check and the gap list. */
  code: string;
}

const MOVING = new Set(['move', 'moveAll', 'place', 'shuffle', 'gather', 'tuck', 'flip', 'turn', 'mark', 'rollFace', 'setFace', 'reveal', 'peek', 'legacy']);

/** Audit every script block the pack wrote itself (helpers' own are skipped). */
export function auditScripts(pack: GamePack, opts: { games?: number; seed?: string } = {}): ScriptAudit[] {
  const own = Object.entries(pack.hooks ?? {}).filter(([, fn]) => !helperOf(fn));
  if (!own.length) return [];
  const seen = new Map<string, { calls: number; reads: boolean; moves: boolean }>(own.map(([n]) => [n, { calls: 0, reads: false, moves: false }]));
  // Run a few games with each own script block wrapped: count calls, zone reads and the blocks it returns.
  const wrapped: Record<string, StmtHook | ExprHook> = { ...pack.hooks };
  for (const [name, fn] of own) {
    const rec = seen.get(name)!;
    wrapped[name] = ((api: HookApi, ...args: Json[]) => {
      rec.calls++;
      const spy: HookApi = {
        get state() { return api.state; },
        get pack() { return api.pack; },
        eval: (e) => api.eval(e),
        zoneItems: (z) => { rec.reads = true; return api.zoneItems(z); },
        prop: (c, n) => api.prop(c, n),
      };
      const out = (fn as (a: HookApi, ...x: Json[]) => unknown)(spy, ...args);
      if (out && typeof out === 'object') {
        try {
          walkBlocks(out, (b) => { if (MOVING.has(b.k as string)) rec.moves = true; });
        } catch { /* a value, not blocks */ }
      }
      return out;
    }) as StmtHook;
  }
  if (opts.games !== 0) {
    try {
      simulate({ ...pack, hooks: wrapped }, { seats: pack.players.min, games: opts.games ?? 10, bots: 'random', seed: opts.seed ?? 'audit', maxFailures: 1, sealedEvery: 1000 });
    } catch { /* the referee gate reports faults; the audit only watches */ }
  }
  return own.map(([name, fn]) => {
    const code = String(fn);
    const st = scriptSignals(code);
    const rec = seen.get(name)!;
    const signals: ScriptSignals = { moves: st.moves || rec.moves, reads: st.reads || rec.reads, usesHelper: st.usesHelper };
    const kind = checkedKind(signals);
    const note = pack.scriptNotes?.[name];
    return { name, note, kind, labelAgrees: !note || note.kind === kind, signals, why: signalWords(signals), calls: rec.calls, code: code.length > 3000 ? `${code.slice(0, 3000)}\n// ... (${code.length - 3000} more characters)` : code };
  });
}

/** Counts for a run's measures: script blocks, how many handle components, how many notes disagree. */
export function scriptCounts(a: ScriptAudit[]): Record<string, number> {
  return {
    scripts: a.length,
    componentHandling: a.filter((x) => x.kind === 'component handling').length,
    gameLogic: a.filter((x) => x.kind === 'game logic').length,
    labelDisagrees: a.filter((x) => !x.labelAgrees).length,
    closestNone: a.filter((x) => x.note?.closest === 'none').length,
    closestUnknown: a.filter((x) => x.note?.closest === 'unknown').length,
  };
}
