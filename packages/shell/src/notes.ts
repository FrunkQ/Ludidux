// Every seat's notepad: free text on plans, what earlier turns set up, what the
// others seem to be doing. People and AI players use the same one. The table
// keeps them (so a phone that sleeps or is swapped loses nothing), saved beside
// the game, never inside it: notes are not game state and no rule can read them.
//
// Who may read what is decided here and nowhere else:
// - A person's notes: only that person, unless they share them. Never opened by
//   the kind of game, only by their owner.
// - An AI player's notes: anyone in a learning game, no one in a competition game.
// - A competition game has no sharing at all, and stays one until it ends.

import type { SeatId } from '@ludidux/core';

export type GameMode = 'learning' | 'competition';

/** Longest notepad kept, in characters. */
export const MAX_NOTE = 4000;

export interface NotesFile {
  mode: GameMode;
  /** People's notes by player id, so they follow the person and a new player in the same seat starts empty. */
  people: Record<string, { text: string; shared: boolean }>;
  /** AI players' notes by seat. */
  ai: Record<SeatId, string>;
}

/** Another seat's notepad, as someone who may read it sees it. */
export interface OpenNote {
  seat: SeatId;
  ai: boolean;
  text: string;
  /** This reader may type over it (an AI player that reads its notes, in a learning game). */
  editable: boolean;
}

/** Everything one device is told about notepads. Notes it may not read are not mentioned at all. */
export interface NotesView {
  mode: GameMode;
  /** This player's own notes; null for the table screen and for watchers. */
  own: { text: string; shared: boolean } | null;
  others: OpenNote[];
}

export function emptyNotes(mode: GameMode = 'learning'): NotesFile {
  return { mode, people: {}, ai: {} };
}

/**
 * Someone edited `base` into `edited`, but the notepad has moved on to `current`
 * (the AI rewrote it meanwhile). Keep the new notes and add the lines the person wrote.
 */
export function mergeNote(base: string, edited: string, current: string): string {
  if (base === current) return edited;
  const had = new Set([...base.split('\n'), ...current.split('\n')].map((l) => l.trim()));
  const added = edited.split('\n').filter((l) => l.trim() && !had.has(l.trim()));
  return added.length ? [current.trimEnd(), ...added].filter(Boolean).join('\n') : current;
}

/** Trim to the limit, keeping the end when `keepEnd` (added lines are at the end). */
export function clipNote(text: string, keepEnd = false): string {
  return text.length <= MAX_NOTE ? text : keepEnd ? text.slice(-MAX_NOTE) : text.slice(0, MAX_NOTE);
}
