// Script blocks under review. A pack's own script blocks each carry a note
// (ScriptNote: rule, kind, what it does, closest helper, why not). This file
// marks helpers' own script blocks (which need no note) and classifies a script
// block by what its code does, so the checker does not rely on the label alone:
// code that moves, shuffles, deals, places, or finds and counts components is
// "component handling" whatever the note says, and goes on the gap list.

import type { ExprHook, ScriptNote, StmtHook } from '@ludidux/core';
import { menuIds } from './menu.js';

type Hook = StmtHook | ExprHook;
const HELPER = Symbol.for('ludidux.helper-hook');

/** Mark script blocks a helper makes for a pack (board.define's), so the pack needs no notes for them. */
export function helperHooks<T extends Record<string, Hook>>(helper: string, hooks: T): T {
  for (const fn of Object.values(hooks)) Object.defineProperty(fn, HELPER, { value: helper, enumerable: false });
  return hooks;
}

/** The helper that made this script block, if a helper did. */
export const helperOf = (fn: unknown): string | undefined => (typeof fn === 'function' ? (fn as unknown as Record<symbol, string>)[HELPER] : undefined);

export const NOTE_KINDS = ['game logic', 'component handling'] as const;

/** What a note is missing or gets wrong (empty when it is fine). */
export function noteProblems(note: ScriptNote | undefined, ruleIds: Set<string>): string[] {
  if (!note || typeof note !== 'object') return ['has no script note'];
  const p: string[] = [];
  if (note.rule !== 'glue' && !ruleIds.has(note.rule)) p.push(`note names rule "${note.rule}", which is not in the rules list (use a rule id, or glue)`);
  if (!NOTE_KINDS.includes(note.kind)) p.push(`note kind "${note.kind}" must be "game logic" or "component handling"`);
  if (!note.does || !String(note.does).trim()) p.push('note does not say what the code does');
  const ids = menuIds();
  if (note.closest !== 'none' && note.closest !== 'unknown' && !ids.includes(note.closest)) p.push(`note names closest helper "${note.closest}", which is not on the helper menu (use a menu row id, none, or unknown)`);
  if (!note.whyNot || !String(note.whyNot).trim()) p.push('note does not say why the closest helper did not fit (say glue for glue)');
  return p;
}

// Signals in code. Builder calls that produce component-moving blocks, and reads of
// where components are. Kept to words that survive TypeScript compilation.
const MOVES = /\b(move|moveAll|place|shuffle|draw|gather|tuck|flip|turnTo|turnBy|mark|rollFace|setFace|reveal|peek|destroy|retire|unlock|keepIn)\s*\)?\s*\(|\bk\s*:\s*['"`](move|moveAll|place|shuffle|gather|tuck|flip|turn|mark|rollFace|setFace|reveal|peek|legacy)['"`]/;
const READS = /\bzoneItems\s*\(|\.zone\b|\.pos\b|\bstate\.zones\b|\bposOf\s*\(|\bObject\.(keys|values|entries)\(\s*\w+\.state\.components\s*\)/;
/** Calls into Kit helpers: a block that leans on one is glue around it. */
const USES_HELPER = /\b(tricks|rummy|tiles|board|market|deckbuilding|playingcards|deckSetup|deckOrder|shuffling|hands|gaining|bag|B)\s*\.\s*\w+\s*\(|\b(handIds|trickWinner|legal|minDeadwood|placements|regions)\s*\(/;

export interface ScriptSignals {
  /** Returns or builds blocks that move, shuffle, place, flip or mark components. */
  moves: boolean;
  /** Reads which components are where (zone contents, positions). */
  reads: boolean;
  /** Calls a Kit helper. */
  usesHelper: boolean;
}

/** Signals from a script block's own code (and any local functions it was given as text). */
export function scriptSignals(code: string): ScriptSignals {
  return { moves: MOVES.test(code), reads: READS.test(code), usesHelper: USES_HELPER.test(code) };
}

/**
 * The checker's own kind for a script block: anything that moves components is
 * component handling; reading where components are without a helper is too;
 * the rest (and thin glue around a helper's reads) is game logic.
 */
export function checkedKind(s: ScriptSignals): ScriptNote['kind'] {
  if (s.moves) return 'component handling';
  if (s.reads && !s.usesHelper) return 'component handling';
  return 'game logic';
}

/** Plain words for the signals, for reports. */
export function signalWords(s: ScriptSignals): string[] {
  return [s.moves ? 'moves components' : '', s.reads ? 'reads where components are' : '', s.usesHelper ? 'calls a Kit helper' : ''].filter(Boolean);
}
