// Tested strategy claims. The model writes plain-English notes and, beside them,
// the same advice as a policy: an ordered list of preferences over a fixed menu of
// game facts. A policy costs nothing to play, so every claim can be measured over
// hundreds of games: the whole policy against the game's bars, and each rule by
// playing the policy with and without it on the same deals.

import { keyedInt } from '@ludidux/graph';
import { applyAnswer, legalAnswers, newGame, Runtime, type GameState, type SeatId } from '@ludidux/core';
import type { LearnGame } from './games.js';
import type { OpponentKind } from './learn.js';
import { Solver } from './solver.js';

/** What a feature can see: the state before the move, the seat, and every choice made so far in the game. */
export interface FeatureCtx {
  s: GameState;
  seat: SeatId;
  history: { seat: SeatId; choice: string }[];
}

export interface Feature {
  about: string;
  /** Null when the fact does not apply to this decision (e.g. card facts when choosing a row). */
  of(c: FeatureCtx, choice: string): number | null;
}
export interface ContextFeature {
  about: string;
  of(c: FeatureCtx): number;
}
export interface FeatureMenu {
  context: Record<string, ContextFeature>;
  move: Record<string, Feature>;
}

export interface PolicyRule {
  /** The note this rule tests. */
  note: number;
  /** Optional conditions on context facts; the rule applies only when all hold. */
  if?: { feature: string; min?: number; max?: number }[];
  prefer: string;
  want: 'high' | 'low';
}
export interface Policy {
  rules: PolicyRule[];
}

/** Problems with a policy against a menu (empty = fine). */
export function checkPolicy(p: Policy, menu: FeatureMenu): string[] {
  const out: string[] = [];
  if (!p || !Array.isArray(p.rules)) return ['the policy must be {"rules": [...]}'];
  p.rules.forEach((r, i) => {
    if (!menu.move[r.prefer]) out.push(`rule ${i + 1}: "${r.prefer}" is not a move fact`);
    if (r.want !== 'high' && r.want !== 'low') out.push(`rule ${i + 1}: want must be "high" or "low"`);
    for (const c of r.if ?? []) if (!menu.context[c.feature]) out.push(`rule ${i + 1}: "${c.feature}" is not a situation fact`);
  });
  return out;
}

export type Chooser = (c: FeatureCtx, legal: string[], tag: string) => string;

/** Rules in order: each keeps only the choices best on its fact; ties at the end are broken at random. */
export function policyChooser(p: Policy, menu: FeatureMenu, seed: string): Chooser {
  let n = 0;
  return (c, legal, tag) => {
    let pool = legal;
    for (const r of p.rules) {
      if (pool.length === 1) break;
      if ((r.if ?? []).some((k) => {
        const v = menu.context[k.feature].of(c);
        return (k.min !== undefined && v < k.min) || (k.max !== undefined && v > k.max);
      })) continue;
      const vals = pool.map((x) => menu.move[r.prefer].of(c, x));
      if (vals.every((v) => v === null)) continue;
      const score = vals.map((v) => (v === null ? -Infinity : r.want === 'high' ? v : -v));
      const top = Math.max(...score);
      pool = pool.filter((_, i) => score[i] === top);
    }
    return pool[keyedInt(seed, tag, n++, pool.length)];
  };
}

export interface Measure {
  score: number;
  table: Record<string, number>;
}

/** Play a chooser in the game's seats against its opponents; same deals for the same seed. */
export interface MeasureOpts {
  gamesPerCell: number;
  seed: string;
  opponents?: OpponentKind[];
  /** For opponent kind 'league': makes a fresh set of opponent choosers; each opponent seat gets one, fixed for the game. */
  league?: () => Chooser[];
}

export function measure(game: LearnGame, chooser: Chooser | null, opts: MeasureOpts): Measure {
  const rt = new Runtime(game.pack, {});
  const solver = game.solvable ? new Solver(rt, game.key) : null;
  const seats = game.seats ?? 2;
  const table: Record<string, number> = {};
  let total = 0;
  let count = 0;
  for (const side of game.sides ?? ['s1', 's2'])
    for (const opp of opts.opponents ?? game.opponents ?? ['perfect', 'random']) {
      let pts = 0;
      for (let i = 0; i < opts.gamesPerCell; i++) {
        const tag = `${side}.${opp}.${i}`;
        const s = newGame(rt, `${opts.seed}:${tag}`, seats);
        const history: FeatureCtx['history'] = [];
        let k = 0;
        const field = opp === 'league' ? opts.league!() : [];
        const seatChooser = new Map<SeatId, Chooser>();
        if (opp === 'league') for (const st of s.seats) if (st !== side) seatChooser.set(st, field[keyedInt(opts.seed, `league:${tag}`, Number(st.slice(1)), field.length)]);
        const done = () => !!s.result || (game.outcome ? game.outcome(s, side) !== null : false);
        while (!done()) {
          const p = s.prompts.find((x) => x.seat === side) ?? s.prompts[0];
          const legal = legalAnswers(s, p.seat).map((a) => String(a.choice));
          let choice: string;
          const kind: OpponentKind | 'me' = p.seat === side ? 'me' : opp;
          if (kind === 'me' && chooser) choice = chooser({ s, seat: p.seat, history }, legal, `${tag}.${k}`);
          else if (kind === 'league') choice = seatChooser.get(p.seat)!({ s, seat: p.seat, history }, legal, `${tag}.${p.seat}.${k}`);
          else if (kind === 'careful' || (kind === 'me' && !chooser)) choice = game.careful!(s, p.seat, legal);
          else if (kind === 'perfect') {
            const g = solver!.graded(s);
            const top = Math.max(...g.map((x) => x.value));
            const pool = g.filter((x) => x.value === top).map((x) => String(x.answer.choice));
            choice = pool[keyedInt(opts.seed, `opp:${tag}`, k, pool.length)];
          } else if (kind === 'me' || kind === 'random' || kind === 'greedy') choice = legal[keyedInt(opts.seed, `rand:${tag}`, k, legal.length)];
          else throw new Error(`unknown opponent ${kind}`);
          history.push({ seat: p.seat, choice });
          applyAnswer(rt, s, { seat: p.seat, prompt: p.id, choice });
          k++;
        }
        let points: number;
        if (game.outcome) points = game.outcome(s, side)!;
        else {
          const w = s.result!.winners;
          points = w.length !== 1 ? 0.5 : w[0] === side ? 1 : 0;
        }
        pts += points;
      }
      table[`${game.sideName(side)} vs ${opp}`] = pts / opts.gamesPerCell;
      total += pts;
      count += opts.gamesPerCell;
    }
  return { score: total / count, table };
}

export interface RuleTest {
  rule: PolicyRule;
  /** Score with the rule minus score without it, on the same deals. */
  effect: number;
}
export interface PairTest {
  a: number;
  b: number;
  /** Score with both rules minus score without either, on the same deals. */
  effect: number;
}
export interface PolicyTest {
  full: Measure;
  rules: RuleTest[];
  /** Pairs of rules that only show their worth together (dropping both costs clearly more than dropping each alone). */
  pairs?: PairTest[];
}

export function testPolicy(game: LearnGame, menu: FeatureMenu, p: Policy, opts: MeasureOpts): PolicyTest {
  const full = measure(game, policyChooser(p, menu, opts.seed), opts);
  const rules = p.rules.map((rule, i) => {
    const without = measure(game, policyChooser({ rules: p.rules.filter((_, j) => j !== i) }, menu, opts.seed), opts);
    return { rule, effect: full.score - without.score };
  });
  const pairs: PairTest[] = [];
  for (let a = 0; a < p.rules.length; a++)
    for (let b = a + 1; b < p.rules.length; b++) {
      const without = measure(game, policyChooser({ rules: p.rules.filter((_, j) => j !== a && j !== b) }, menu, opts.seed), opts);
      const effect = full.score - without.score;
      if (effect > rules[a].effect + rules[b].effect + 0.02) pairs.push({ a, b, effect });
    }
  return { full, rules, pairs };
}

/** Random play in the model's seat, a measure of the floor (chooser that ignores everything). */
export const randomChooser = (seed: string): Chooser => {
  let n = 0;
  return (_c, legal, tag) => legal[keyedInt(seed, `floor:${tag}`, n++, legal.length)];
};
