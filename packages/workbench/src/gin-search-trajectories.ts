// Gin Rummy games played by search players on the hand-built pack, written in the
// OpenSpiel trajectory format that compare-gin replays, so a model-built pack can
// be checked at every decision a search player meets: legal moves, who moves, and
// the end scores. With --worlds, it also writes the worlds the planner imagines.
// At each search decision, the hidden cards are reshuffled the way the planner
// does it (core determinize). Then, for each candidate move, the game is replayed
// in that world from the deal, the candidate is played, and play goes on to the
// end. A model pack that agrees on all of these lists the same moves and scores
// for every position the planner looks at, so a planner on it would choose the
// same moves.
//
//   npx tsx packages/workbench/src/gin-search-trajectories.ts --games 20 --worlds 2 --out /tmp/gin-search.jsonl.gz
//   npx tsx packages/workbench/src/compare-gin.ts /tmp/gin-search.jsonl.gz path/to/model/pack.ts
//
// Swapping hidden cards for each other is consistent with everything the seat
// saw: those cards only ever sat in the other hand or the stock.

import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { Json } from '@ludidux/graph';
import { keyedInt, keyedPermutation } from '@ludidux/graph';
import { determinize, legalAnswers, Runtime, type GameState, type GamePack } from '@ludidux/core';
import { playingcards } from '@ludidux/kit';
import { rolloutPlayer, Scenario } from '@ludidux/referee';

const { slotOf, indexOf } = playingcards;
const WORDS: Record<string, string> = { take: 'Draw upcard', upcard: 'Draw upcard', stock: 'Draw stock', pass: 'Pass', knock: 'Knock' };
const canonMeld = (slots: string[]) => [...slots].sort((a, b) => indexOf(a) - indexOf(b)).join('');

type Step = { chance: number } | { p: number; legal: string[]; a: string };
export interface GinGame { game: number; deal: number[]; steps: Step[]; returns: number[]; world?: { of: number; at: number; seat: string; candidate: string } }

const nameOf = (s: Readonly<GameState>, o: Json): string => {
  if (typeof o === 'string') return WORDS[o] ?? (s.components[o] ? s.components[o].slot : o);
  if (Array.isArray(o)) return canonMeld(o.map((x) => s.components[x as string]?.slot ?? String(x)));
  return JSON.stringify(o);
};
const CARDS = /^([2-9TJQKA][cdhs])+$/;
const mapName = (n: string, sigma: Map<string, string>) => (!CARDS.test(n) ? n : n.length === 2 ? sigma.get(n) ?? n : canonMeld((n.match(/../g) ?? []).map((c) => sigma.get(c) ?? c)));

/** A game from a deal (52 card indices: 10 + 10 + upcard + stock bottom first), followed by names; records what the pack offers. */
class Table {
  readonly sc: Scenario;
  readonly steps: Step[] = [];
  constructor(pack: GamePack, readonly deal: number[], seed: string) {
    this.sc = Scenario.given(pack, { seats: 2, seed }).arrange(
      { 'hand@s1': deal.slice(0, 10).map(slotOf), 'hand@s2': deal.slice(10, 20).map(slotOf), upcard: [slotOf(deal[20])], stock: deal.slice(21).map(slotOf) },
      'stock',
    );
  }
  get s() {
    return this.sc.session.state;
  }
  get prompt() {
    return this.s.prompts[0];
  }
  legal(): string[] {
    const p = this.prompt;
    return p ? [...new Set(p.options.map((o) => nameOf(this.s, o)))].sort() : [];
  }
  /** Play the move with this name; false if the pack does not offer it. */
  play(name: string): boolean {
    const p = this.prompt;
    if (!p) return false;
    const pick = p.options.find((o) => nameOf(this.s, o) === name);
    if (pick === undefined) return false;
    const seat = p.seat;
    const before = new Set(this.s.zones[`hand@${seat}`].items);
    this.steps.push({ p: Number(seat.slice(1)) - 1, legal: this.legal(), a: name });
    this.sc.session.answer({ seat, prompt: p.id, choice: pick });
    if (name === 'Draw stock') {
      const drawn = this.s.zones[`hand@${seat}`].items.find((id) => !before.has(id));
      if (drawn) this.steps.push({ chance: indexOf(this.s.components[drawn].slot) });
    }
    return true;
  }
  returns(): number[] {
    return [this.s.counters['points@s1'] ?? 0, this.s.counters['points@s2'] ?? 0];
  }
}

export async function searchGames(pack: GamePack, o: { games: number; worlds: number; samples: number; depth: number; maxCandidates: number; seed: string }): Promise<{ lines: GinGame[]; decisions: number; worldGames: number; skipped: number }> {
  const rt = new Runtime(pack);
  const lines: GinGame[] = [];
  let decisions = 0, worldGames = 0, skipped = 0;
  for (let g = 0; g < o.games; g++) {
    const deal = keyedPermutation(o.seed, 'deal', g, 52);
    const t = new Table(pack, deal, `${o.seed}-${g}`);
    const players = { s1: rolloutPlayer(`${o.seed}-${g}-s1`, { samples: o.samples, depth: o.depth }, 'rollout'), s2: rolloutPlayer(`${o.seed}-${g}-s2`, { samples: o.samples, depth: o.depth }, 'rollout') };
    const names: string[] = [];
    for (let n = 0; n < 400 && t.prompt && !t.s.result; n++) {
      const seat = t.prompt.seat as 's1' | 's2';
      const legal = legalAnswers(t.s as GameState, seat);
      if (legal.length > 1) {
        decisions++;
        // The worlds this seat's planner imagines here, each played on from every candidate move.
        for (let w = 0; w < o.worlds; w++) {
          const d = determinize(t.s as GameState, seat, `${o.seed}:${g}:${n}:${w}`);
          const sigma = new Map<string, string>();
          for (const z of Object.keys(t.s.zones))
            t.s.zones[z].items.forEach((id, i) => {
              const a = t.s.components[id].slot, b = d.components[d.zones[z].items[i]].slot;
              if (a !== b) sigma.set(a, b);
            });
          const wdeal = deal.map((c) => indexOf(sigma.get(slotOf(c)) ?? slotOf(c)));
          const cands = [...new Set(t.legal())];
          const pickC = cands.length <= o.maxCandidates ? cands : keyedPermutation(o.seed, `cand.${g}.${n}.${w}`, 0, cands.length).slice(0, o.maxCandidates).map((i) => cands[i]);
          for (const cand of pickC) {
            const wt = new Table(pack, wdeal, `${o.seed}-${g}-w${n}.${w}`);
            const bad = names.findIndex((x) => !wt.play(mapName(x, sigma)));
            if (bad >= 0) {
              if (process.env.GIN_DEBUG) console.error(JSON.stringify({ g, n, w, bad, move: names[bad], mapped: mapName(names[bad], sigma), legal: wt.legal(), sigma: [...sigma].filter(([a]) => names.some((x) => x.includes(a))) }));
              skipped++;
              continue;
            }
            if (!wt.play(cand)) {
              skipped++;
              continue;
            }
            for (let k = 0; k < 400 && wt.prompt && !wt.s.result; k++) {
              const opts = wt.legal();
              wt.play(opts[keyedInt(`${o.seed}:${g}:${n}:${w}:${cand}`, 'roll', k, opts.length)]);
            }
            lines.push({ game: lines.length, deal: wdeal, steps: wt.steps, returns: wt.returns(), world: { of: g, at: n, seat, candidate: cand } });
            worldGames++;
          }
        }
      }
      const dec = await players[seat].decide(rt, t.s as GameState, seat);
      const name = nameOf(t.s, (dec.answer as { choice: Json }).choice);
      names.push(name);
      if (!t.play(name)) throw new Error(`game ${g}: the search player's move ${name} is not offered`);
    }
    lines.push({ game: lines.length, deal, steps: t.steps, returns: t.returns() });
  }
  return { lines, decisions, worldGames, skipped };
}

if (process.argv[1]?.endsWith('gin-search-trajectories.ts')) {
  const argv = process.argv.slice(2);
  const opt = (n: string, d: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const pack = (await import('../../../packs/gin-rummy/pack.js')).default;
  const r = await searchGames(pack, { games: Number(opt('games', '10')), worlds: Number(opt('worlds', '2')), samples: Number(opt('samples', '4')), depth: Number(opt('depth', '10')), maxCandidates: Number(opt('candidates', '99')), seed: opt('seed', 'gin-search') });
  const out = opt('out', 'runs/gin-search.jsonl.gz');
  const text = r.lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  writeFileSync(out, out.endsWith('.gz') ? gzipSync(text) : text);
  console.log(JSON.stringify({ out, games: Number(opt('games', '10')), searchDecisions: r.decisions, worldGames: r.worldGames, skippedWorlds: r.skipped, lines: r.lines.length }));
}
