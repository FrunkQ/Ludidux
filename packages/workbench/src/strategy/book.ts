// The strategy book: a game's kept strategy notes, each tied to a fact the code can
// measure, with the evidence that earned it its place. A note steers the search
// player as a small bonus on moves that change its fact (see rollout.ts `nudge`),
// so play costs nothing per move. Notes come from mining finished games, from a
// model, or from a person; every one is tested the same way before it is kept.
//
// Facts are read off any pack with no game knowledge: what a move changes for the
// seat making it (its counters, the size of its zones, the components it takes in
// or gives up), split by the stage of the game.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import type { GameState, Runtime, SeatId } from '@ludidux/core';
import type { Before, Nudge } from '@ludidux/referee';

export type Stage = 'early' | 'mid' | 'late';
export const STAGES: Stage[] = ['early', 'mid', 'late'];

/** Stage of the game from the answer count, by thirds of a typical game's length. */
export function stageOf(v: number, meanAnswers: number): Stage {
  const f = meanAnswers > 0 ? v / meanAnswers : 0;
  return f < 1 / 3 ? 'early' : f < 2 / 3 ? 'mid' : 'late';
}

function ownZone(s: GameState, zone: string | undefined, seat: SeatId): boolean {
  if (!zone) return false;
  const z = s.zones[zone];
  return !!z && (z.owner === seat || !!z.owners?.includes(seat));
}

/**
 * What a move changed for the seat that made it, as named facts:
 *  c:<counter>   change in the seat's own counter
 *  z:<zone>      change in the number of components in the seat's zones of that name
 *  in:<slot>     components of that slot that came into the seat's zones from elsewhere
 *  in:<type>.    the same by component type (trailing dot keeps types and slots apart)
 *  out:<type>.   components of that type that left the seat's zones
 *  p:<prop>=<v>  components taken in whose text prop has that value (a quest's kind, a card's colour)
 *  p:<prop>      the sum of a number prop over components taken in (points printed on them, costs)
 *  match:<prop>  components taken in whose text prop matches one already in the seat's zones
 *                (more of a kind you hold: sets)
 *  goal:<prop>   components taken in whose prop value is named on a piece the seat holds
 *                (a secret goal card that lists the kinds it rewards, as words or numbers)
 *  put:<zone>    the seat's own pieces placed in that shared zone (a worker on a space); for zones
 *                that belong to a component, put:<host type>. and put:<host slot> instead
 *  own:<type>.   components of that type marked as the seat's (a bought building with an owner token:
 *                a mark kind naming the seat, or an "own" mark whose count is the seat's number)
 */
export function moveFacts(before: Before, after: GameState, seat: SeatId, ownPieces?: ReadonlySet<string>, goalTypes?: ReadonlySet<string>): Record<string, number> {
  const f: Record<string, number> = {};
  const add = (k: string, n: number) => {
    if (n) f[k] = (f[k] ?? 0) + n;
  };
  const tag = `@${seat}`;
  const keys = new Set([...Object.keys(before.counters), ...Object.keys(after.counters)]);
  for (const k of keys) if (k.endsWith(tag)) add(`c:${k.slice(0, -tag.length)}`, (after.counters[k] ?? 0) - (before.counters[k] ?? 0));
  for (const [id, now] of Object.entries(after.where)) {
    const was = before.where[id];
    if (was === now) continue;
    const c = after.components[id];
    const inNow = ownZone(after, now, seat);
    const inWas = ownZone(after, was, seat);
    if (inNow) add(`z:${after.zones[now].name}`, 1);
    if (inWas) add(`z:${after.zones[was].name}`, -1);
    // A seat's own pieces coming back (workers, markers) are not things it chose to take.
    if (inNow && !inWas && !ownPieces?.has(c.slot)) {
      add(`in:${c.slot}`, 1);
      add(`in:${c.type}.`, 1);
      for (const [k, v] of Object.entries(c.props)) {
        if (typeof v === 'number') {
          add(`p:${k}`, v);
          // A goal card that names kinds by number: the same number under a related prop (type -> types, type2, lordType).
          const kl = k.toLowerCase();
          const heldNow = held(before, after, seat, id);
          const related = heldNow.some((o) => Object.entries(after.components[o].props).some(([k2, v2]) => k2 !== k && k2.toLowerCase().includes(kl) && (v2 === v || (typeof v2 === 'string' && v2.split(/[\s,;|]+/).includes(String(v))))));
          // Or the same non-zero number anywhere on the seat's goal piece (one per seat, dealt at the start: a secret lord or objective).
          const onGoal = v !== 0 && heldNow.some((o) => goalTypes?.has(after.components[o].type) && Object.values(after.components[o].props).some((v2) => v2 === v));
          if (related || onGoal) add(`goal:${k}`, 1);
        }
        else {
          add(`p:${k}=${v}`, 1);
          const mine = held(before, after, seat, id);
          if (mine.some((o) => after.components[o].props[k] === v)) add(`match:${k}`, 1);
          // The same value named on a held piece under any prop (a goal card listing the kinds it rewards).
          const word = String(v);
          if (mine.some((o) => Object.entries(after.components[o].props).some(([k2, v2]) => k2 !== k && typeof v2 === 'string' && v2.split(/[\s,;|]+/).includes(word)))) add(`goal:${k}`, 1);
        }
      }
    }
    if (inWas && !inNow) add(`out:${c.type}.`, 1);
    // A seat's own piece placed out on the table (a worker on a space): which zone it went to.
    if (inWas && !inNow && ownPieces?.has(c.slot) && now) {
      // Zones that belong to a component ("name@<component>", a space's or building's slots) are named by their host.
      const host = now.includes('@') ? after.components[now.slice(now.lastIndexOf('@') + 1)] : undefined;
      if (host) {
        add(`put:${host.type}.`, 1);
        add(`put:${host.slot}`, 1);
      } else add(`put:${after.zones[now].name}`, 1);
    }
  }
  // Tokens naming the seat put on a component (an owner mark on a bought building, a claim).
  if (before.marks) {
    for (const [id, c] of Object.entries(after.components)) {
      if (!c.marks) continue;
      for (const [kind, n] of Object.entries(c.marks)) {
        const was = before.marks[id]?.[kind] ?? 0;
        if (n === was) continue;
        const seatNo = after.seats.indexOf(seat) + 1;
        const mine = kind.includes(seat) ? n > was : /own/i.test(kind) && n === seatNo;
        if (mine) add(`own:${c.type}.`, 1);
      }
    }
  }
  return f;
}

/** Components the seat already held before the move (other than `except`). */
function held(before: Before, after: GameState, seat: SeatId, except: string): string[] {
  return Object.entries(before.where).filter(([o, z]) => o !== except && ownZone(after, z, seat)).map(([o]) => o);
}

export interface NoteEvidence {
  /** Paired test games played (focal seat with the note vs the same seat without it, same seeds). */
  games: number;
  /** Mean change in the focal seat's standing (score minus mean of the others) from adding the note. */
  delta: number;
  /** Games where the note made the focal seat better / worse off. */
  better: number;
  worse: number;
  /** Spread of the per-game changes (standard deviation). */
  sd?: number;
  /** The same on seeds never used to find or test it. */
  fresh?: { games: number; delta: number; better: number; worse: number; sd?: number };
}

export interface StrategyNote {
  id: string;
  /** Plain words for a person (and for a model to read). */
  text: string;
  fact: string;
  stage: Stage | 'any';
  /** Bonus per unit of the fact, in score points. Negative = avoid. */
  weight: number;
  source: 'mined' | 'model' | 'person';
  /** Who, for a person's or a guide's note (e.g. "Alex", "strategy guide"). */
  author?: string;
  /** shelved = did not help yet; kept in the book and tried again in later rounds, beside whatever notes are kept by then (a weak idea can be half of a strong hybrid). */
  status: 'kept' | 'candidate' | 'shelved' | 'retired';
  evidence?: NoteEvidence;
  /** Learning round it was added in. */
  round?: number;
  /** Why it was put forward (e.g. the mined correlation). */
  basis?: string;
  /** Plan this note belongs to (notes of one plan are rated together); its own id when absent. */
  plan?: string;
}

export interface StrategyBook {
  pack: string;
  seats: number;
  /** Typical answers in a game, for stages. */
  meanAnswers: number;
  /** Slots that start in some seat's own zones (its workers, markers): left out of "taken" facts. */
  ownPieces?: string[];
  /** Types each seat holds exactly one of at the start (a secret lord or objective): what goal facts match against. */
  goalTypes?: string[];
  notes: StrategyNote[];
  /** One line per learning round. */
  history: { round: number; tried: number; kept: string[]; retired: string[]; standing?: number }[];
}

export function emptyBook(pack: string, seats: number): StrategyBook {
  return { pack, seats, meanAnswers: 0, notes: [], history: [] };
}
export function loadBook(path: string, pack: string, seats: number): StrategyBook {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as StrategyBook) : emptyBook(pack, seats);
}
export function saveBook(path: string, b: StrategyBook): void {
  writeFileSync(path, JSON.stringify(b, null, 1) + '\n');
}

/** Plain words for a fact; `names` maps slots (and counters, zones, types) to readable names where a names file is given. */
export function factWords(fact: string, names: Record<string, string> = {}): string {
  const [kind, raw] = [fact.slice(0, fact.indexOf(':')), fact.slice(fact.indexOf(':') + 1)];
  const id = raw.endsWith('.') ? raw.slice(0, -1) : raw;
  const n = names[id] ?? id;
  if (kind === 'c') return `your ${n}`;
  if (kind === 'z') return `cards in your ${n}`;
  if (kind === 'in') return raw.endsWith('.') ? `${n} pieces you take` : `${n} taken`;
  if (kind === 'out') return `${n} pieces you give up`;
  if (kind === 'p') return raw.includes('=') ? `pieces taken with ${names[raw.split('=')[0]] ?? raw.split('=')[0]} ${names[raw.split('=')[1]] ?? raw.split('=')[1]}` : `the ${n} on pieces you take`;
  if (kind === 'match') return `pieces taken whose ${n} matches pieces you hold`;
  if (kind === 'goal') return `pieces taken whose ${n} your goal card rewards`;
  if (kind === 'put') return `your pieces placed on ${n}`;
  if (kind === 'own') return `${n} pieces you come to own`;
  return fact;
}

export function noteText(fact: string, stage: Stage | 'any', weight: number, names?: Record<string, string>): string {
  const when = stage === 'any' ? '' : ` in the ${stage} game`;
  return `${weight > 0 ? 'Favour' : 'Avoid'} moves that raise ${factWords(fact, names)}${when}.`;
}

/** Kept notes grouped by plan (a note with no plan is a plan of its own). */
export function plansOf(b: StrategyBook): { id: string; notes: StrategyNote[]; text: string }[] {
  const by = new Map<string, StrategyNote[]>();
  for (const n of b.notes.filter((x) => x.status === 'kept')) by.set(n.plan ?? n.id, [...(by.get(n.plan ?? n.id) ?? []), n]);
  return [...by].map(([id, notes]) => ({ id, notes, text: notes.map((n) => n.text).join(' ') }));
}

/** The nudge for the search player: the sum of kept notes whose fact the move changes, at this stage. */
export function bookNudge(b: StrategyBook, extra: StrategyNote[] = [], strength: (n: StrategyNote) => number = () => 1): Nudge {
  const notes = [...b.notes.filter((n) => n.status === 'kept'), ...extra];
  const own = new Set(b.ownPieces ?? []);
  const goals = new Set(b.goalTypes ?? []);
  return (_rt: Runtime, before: Before, after: GameState, seat: SeatId) => {
    if (!notes.length) return { value: 0 };
    const f = moveFacts(before, after, seat, own, goals);
    const st = stageOf(before.v, b.meanAnswers);
    let value = 0;
    const reasons: string[] = [];
    for (const n of notes) {
      if (n.stage !== 'any' && n.stage !== st) continue;
      const x = f[n.fact];
      if (!x) continue;
      const k = strength(n);
      if (!k) continue;
      value += n.weight * x * k;
      reasons.push(n.text.replace(/\.$/, ''));
    }
    return { value, reasons };
  };
}
