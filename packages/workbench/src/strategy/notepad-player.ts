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
import { bookNudge, plansOf, type StrategyBook } from './book.js';

export type Judge = (seed: string, state: string, plans: { id: string; text: string }[], seat: SeatId) => Promise<Record<string, number>>;

/** What each other seat seems to be collecting: the most common text props among the pieces it holds in view. */
export function opponentReads(rt: Runtime, s: GameState, seat: SeatId, names: (slot: string) => string = (x) => x): string[] {
  const v = view(rt, s, seat);
  return v.seats
    .filter((x) => x !== seat)
    .map((x) => {
      const count = new Map<string, number>();
      let pieces = 0;
      for (const z of Object.values(v.zones)) {
        if (z.owner !== x || !z.items) continue;
        for (const it of z.items) {
          if ('hidden' in it) continue;
          pieces++;
          for (const [k, val] of Object.entries(it.props ?? {})) if (typeof val === 'string' && val) count.set(`${k} ${names(val)}`, (count.get(`${k} ${names(val)}`) ?? 0) + 1);
        }
      }
      const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3);
      return `${x}: ${pieces} pieces in view${top.length ? `; mostly ${top.map(([k, n]) => `${k} (${n})`).join(', ')}` : ''}`;
    });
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
      if (decisions++ % o.every === 0) {
        reads = opponentReads(rt, s, seat);
        if (o.judge && plans.length > 1) {
          const state = [o.describe?.(rt, s, seat) ?? '', `Your notepad:\n${pad()}`].filter(Boolean).join('\n\n');
          const r = await o.judge(seed, state, plans, seat).catch(() => null);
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
