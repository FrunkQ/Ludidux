// The free learning player with a notepad. The search player still picks every move
// (quick playouts, no model). Its strategy book's kept notes, grouped into plans,
// steer the search, and its notepad carries from turn to turn:
//   PLANS      how much each plan steers right now (re-rated every few turns)
//   OPPONENTS  what each other seat seems to be collecting, read from what it holds in view
//   PERSON     lines a person typed in (a learning game): passed to the judge as suggestions
// A judge rates which plans still hold up in this position: Jev (one cheap call every
// few turns, an answer in percentages) or none (all plans steer equally). Never one
// plan only: every plan keeps a floor, so the player can switch when it is blocked.

import { view, type GameState, type Runtime, type SeatId } from '@ludidux/core';
import { rolloutPlayer, type Player, type Decision } from '@ludidux/referee';
import { bookNudge, plansOf, stageOf, type StrategyBook } from './book.js';

export type Judge = (seed: string, state: string, plans: { id: string; text: string }[], seat: SeatId) => Promise<Record<string, number>>;

/** What each other seat seems to be collecting: the most common text props among the pieces it holds in view. */
/** What each opponent has been gathering since the game began, from what this seat can see: the start of a read of
 * what they are going for. Kept between reads by the player (one tracker per seat it plays). */
export interface ReadTracker {
  seen: Map<SeatId, Set<string>>;
  gained: Map<SeatId, Map<string, number>>;
  start: Map<string, number>;
  started: boolean;
}
export const newTracker = (): ReadTracker => ({ seen: new Map(), gained: new Map(), start: new Map(), started: false });

export function opponentReads(rt: Runtime, s: GameState, seat: SeatId, names: (slot: string) => string = (x) => x, track?: ReadTracker): string[] {
  const v = view(rt, s, seat);
  const out = v.seats
    .filter((x) => x !== seat)
    .map((x) => {
      const count = new Map<string, number>();
      let pieces = 0;
      for (const z of Object.values(v.zones)) {
        if (z.owner !== x || !z.items) continue;
        for (const it of z.items) {
          if ('hidden' in it) continue;
          pieces++;
          // A piece seen in their zones for the first time after the start counts as gathered, by its kinds.
          if (track) {
            const seen = track.seen.get(x) ?? new Set<string>();
            track.seen.set(x, seen);
            const id = (it as { id?: string }).id ?? `${it.slot}#${pieces}`;
            if (!seen.has(id)) {
              seen.add(id);
              if (track.started) {
                const g = track.gained.get(x) ?? new Map<string, number>();
                track.gained.set(x, g);
                const kinds = Object.entries(it.props ?? {}).filter(([, val]) => typeof val === 'string' && val);
                for (const [k, val] of kinds.length ? kinds : [['', it.slot]]) {
                  const key = k ? `${k} ${names(String(val))}` : names(String(val));
                  g.set(key, (g.get(key) ?? 0) + 1);
                }
              }
            }
          }
          let tagged = false;
          for (const [k, val] of Object.entries(it.props ?? {}))
            if (typeof val === 'string' && val) {
              count.set(`${k} ${names(val)}`, (count.get(`${k} ${names(val)}`) ?? 0) + 1);
              tagged = true;
            }
          // Pieces with no kind are counted by what they are.
          if (!tagged) count.set(names(it.slot), (count.get(names(it.slot)) ?? 0) + 1);
        }
      }
      const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const tag = `@${x}`;
      const ctr = Object.entries(v.counters).filter(([k, n]) => k.endsWith(tag) && n).map(([k, n]) => `${k.slice(0, -tag.length)} ${n}`);
      let trend = '';
      if (track?.started) {
        // Counters that grew most since the start, and the kinds of piece they gathered most: what they are going for.
        const grew = Object.entries(v.counters)
          .filter(([k]) => k.endsWith(tag))
          .map(([k, n]) => [k.slice(0, -tag.length), n - (track.start.get(k) ?? 0)] as const)
          .filter(([, d]) => d > 0)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3);
        const got = [...(track.gained.get(x) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 3);
        const bits = [...grew.map(([k, d]) => `${k} +${d}`), ...got.map(([k, n]) => `${n} ${k}`)];
        if (bits.length) trend = `; since the start gathered ${bits.join(', ')}`;
      }
      return `${x}: ${ctr.length ? `${ctr.join(', ')}; ` : ''}${pieces} pieces in view${top.length ? `, mostly ${top.map(([k, n]) => `${k} (${n})`).join(', ')}` : ''}${trend}`;
    });
  if (track && !track.started) {
    for (const [k, n] of Object.entries(v.counters)) track.start.set(k, n);
    track.started = true;
  }
  return out;
}

export interface NotepadOptions {
  samples: number;
  depth: number;
  /** Re-rate the plans every this many of the seat's own decisions. */
  every: number;
  judge?: Judge;
  /** Lowest share any plan keeps, so none is dropped entirely (default 0.1 of an equal share). */
  floor?: number;
  describe?: (rt: Runtime, s: GameState, seat: SeatId) => string;
}

export function notepadPlayer(seed: string, book: StrategyBook, o: NotepadOptions, name = 'notepad'): Player {
  const plans = plansOf(book);
  let share: Record<string, number> = Object.fromEntries(plans.map((p) => [p.id, 1 / Math.max(1, plans.length)]));
  let person = '';
  let reads: string[] = [];
  let decisions = 0;
  const trackers = new Map<SeatId, ReadTracker>();
  const pad = () =>
    [
      `PLANS: ${plans.map((p) => `${Math.round((share[p.id] ?? 0) * 100)}% ${p.text}`).join(' | ') || 'none kept yet'}`,
      `OPPONENTS: ${reads.join(' | ') || 'not read yet'}`,
      person ? `PERSON: ${person}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  const strength = (n: { id: string; plan?: string }) => (share[n.plan ?? n.id] ?? 0) * plans.length;
  const search = rolloutPlayer(seed, { samples: o.samples, depth: o.depth, nudge: bookNudge(book, [], strength) }, name);
  return {
    name,
    notepad: {
      get: pad,
      // A person's edits: lines that are not the player's own sections are kept as suggestions.
      set: (t: string) => {
        person = t
          .split('\n')
          .filter((l) => !/^(PLANS|OPPONENTS):/.test(l))
          .map((l) => l.replace(/^PERSON:\s*/, ''))
          .join(' ')
          .trim()
          .slice(0, 1000);
      },
    },
    async decide(rt, s, seat): Promise<Decision> {
      const tr = trackers.get(seat) ?? newTracker();
      trackers.set(seat, tr);
      // Read every turn so nothing gathered between judge calls is missed; the judge still runs every N turns.
      reads = opponentReads(rt, s, seat, undefined, tr);
      if (decisions++ % o.every === 0) {
        if (o.judge && plans.length > 1) {
          // The stage of the game matters: a plan for the early game is spent by the late game.
          const pct = book.meanAnswers ? Math.min(100, Math.round((100 * s.v) / book.meanAnswers)) : 0;
          const stageLine = `Game stage: ${stageOf(s.v, book.meanAnswers)} (about ${pct}% of a typical game played).`;
          const state = [stageLine, o.describe?.(rt, s, seat) ?? '', `Your notepad:\n${pad()}`].filter(Boolean).join('\n\n');
          const r = await o.judge(seed, state, plans.map((p) => ({ id: p.id, text: p.text })), seat).catch(() => null);
          if (r) {
            const floor = (o.floor ?? 0.1) / plans.length;
            const raw = plans.map((p) => Math.max(floor, r[p.id] ?? 0));
            const sum = raw.reduce((a, x) => a + x, 0);
            share = Object.fromEntries(plans.map((p, i) => [p.id, raw[i] / sum]));
          }
        }
      }
      const d = (await search.decide(rt, s, seat)) as Decision;
      return { ...d, why: { ...(d.why ?? { summary: '' }), pad: pad() } };
    },
  };
}
