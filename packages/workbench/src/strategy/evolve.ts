// Control for the model-written strategies: blind search with no model at all.
// A policy is mutated at random (add, drop, swap, flip or condition a rule over the
// game's fact menu) and kept by the same self-play rule the league uses: it must
// score at least as well as the current best against the last few kept policies.
// Free to run. Answers "does the model add anything over trial and error?"
//
//   npx tsx packages/workbench/src/strategy/evolve.ts --game hundred-four --generations 60

import { keyedInt } from '@ludidux/graph';
import { learnGames, type LearnGame } from './games.js';
import { measure, policyChooser, randomChooser, type Measure, type Policy, type PolicyRule } from './policy.js';

export interface EvolveReport {
  game: string;
  generations: number;
  kept: { generation: number; policy: Policy; vsField: number }[];
  best: Policy;
  fresh: Record<string, Measure>;
}

export function evolve(game: LearnGame, opts: { generations: number; gamesPerCell: number; seed: string; log?: (l: string) => void }): EvolveReport {
  const menu = game.features!;
  const moveFacts = Object.keys(menu.move);
  const ctxFacts = Object.keys(menu.context);
  let n = 0;
  const r = (max: number) => keyedInt(opts.seed, 'evolve', n++, max);
  const randomRule = (): PolicyRule => {
    const rule: PolicyRule = { note: 0, prefer: moveFacts[r(moveFacts.length)], want: r(2) ? 'high' : 'low' };
    if (r(3) === 0) rule.if = [randomCondition()];
    return rule;
  };
  // Conditions use small thresholds drawn from 0..9 (turns, move numbers, counts in these games).
  const randomCondition = () => {
    const feature = ctxFacts[r(ctxFacts.length)];
    const v = r(10);
    return r(2) ? { feature, min: v } : { feature, max: v };
  };
  function mutate(p: Policy): Policy {
    const rules = p.rules.map((x) => ({ ...x, ...(x.if ? { if: x.if.map((c) => ({ ...c })) } : {}) }));
    const kind = rules.length ? r(5) : 0;
    if (kind === 0 && rules.length < 8) rules.splice(r(rules.length + 1), 0, randomRule());
    else if (kind === 1) rules.splice(r(rules.length), 1);
    else if (kind === 2 && rules.length > 1) {
      const i = r(rules.length - 1);
      [rules[i], rules[i + 1]] = [rules[i + 1], rules[i]];
    } else if (kind === 3) {
      const x = rules[r(rules.length)];
      x.want = x.want === 'high' ? 'low' : 'high';
    } else {
      const x = rules[r(rules.length)];
      x.if = x.if ? undefined : [randomCondition()];
    }
    return { rules: rules.map((x, i) => ({ ...x, note: i + 1 })) };
  }

  const pool: Policy[] = [];
  const field = () => {
    const members = pool.slice(-4);
    return {
      gamesPerCell: opts.gamesPerCell,
      seed: opts.seed,
      opponents: ['league' as const],
      league: () => (members.length ? members.map((m, i) => policyChooser(m, menu, `${opts.seed}:f${i}`)) : [randomChooser(`${opts.seed}:f`)]),
    };
  };
  let best: Policy = { rules: [] };
  const kept: EvolveReport['kept'] = [];
  for (let gen = 0; gen < opts.generations; gen++) {
    const cand = gen === 0 ? { rules: [randomRule()] } : mutate(best);
    const f = field();
    const c = measure(game, policyChooser(cand, menu, opts.seed), f).score;
    const b = gen === 0 ? -1 : measure(game, policyChooser(best, menu, opts.seed), f).score;
    if (c >= b) {
      best = cand;
      pool.push(cand);
      kept.push({ generation: gen, policy: cand, vsField: c });
      opts.log?.(`gen ${gen}: kept (${c.toFixed(3)} vs best ${b.toFixed(3)}): ${cand.rules.map((x) => `${x.want} ${x.prefer}${x.if ? ` if ${x.if.map((k) => `${k.feature}${k.min !== undefined ? '>=' + k.min : '<=' + k.max}`).join(',')}` : ''}`).join(' > ')}`);
    }
  }
  const fopts = { gamesPerCell: opts.gamesPerCell * 2, seed: `${opts.seed}:fresh` };
  const fresh: Record<string, Measure> = {
    'best evolved policy': measure(game, policyChooser(best, menu, opts.seed), fopts),
    'random play': measure(game, randomChooser(opts.seed), fopts),
  };
  if (game.careful) fresh['simple rule of thumb'] = measure(game, null, fopts);
  return { game: game.name, generations: opts.generations, kept, best, fresh };
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('strategy/evolve.ts');
if (isMain) {
  const argv = process.argv.slice(2);
  const opt = (name: string, d: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : d;
  };
  const game = learnGames[opt('game', 'hundred-four')];
  const rep = evolve(game, {
    generations: Number(opt('generations', '60')),
    gamesPerCell: Number(opt('games', game.seats && game.seats > 2 ? '150' : '50')),
    seed: opt('seed', 'evolve'),
    log: (l) => console.log(l),
  });
  for (const [k, m] of Object.entries(rep.fresh)) console.log(`fresh deals, ${k}: ${m.score.toFixed(3)} ${JSON.stringify(m.table)}`);
  console.log(JSON.stringify(rep.best));
}
