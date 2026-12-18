// Move-by-move comparison of a Gin Rummy rule pack with OpenSpiel's gin_rummy.
//
//   python3 tools/openspiel/gin_trajectories.py --games 1000 > /tmp/gin.jsonl
//   npx tsx tools/openspiel/compare-gin.ts <games.jsonl[.gz]> [path/to/pack.ts] [--json out.json]
//
// Each OpenSpiel game is replayed through the pack: the deal and every stock draw
// are rigged to match, and at each decision the pack's legal choices (mapped to
// OpenSpiel's action names) must equal OpenSpiel's, for the same player. The
// final points must equal OpenSpiel's returns.
//
// Measures (named as in Code World Models, arXiv 2510.04542, for comparison):
//   transition accuracy = share of decision steps where player, legal set and
//                         (at the end) returns agree, over all OpenSpiel decisions (steps the pack
//                         never reached, after a crash, count as disagreements)
//   game agreement      = share of games that agree at every step and at the end
// OpenSpiel up to 2.0.2 differs from the rule (and from current OpenSpiel source)
// in two places: whether an 11-card hand may knock, and chains of layoffs on a
// run. Steps where that alone explains a difference are counted separately
// ("legacy") and the game is followed on.
//
// The pack must use the interface in docs/games/gin-rummy.md: zones stock,
// upcard, hand@s1/s2, and the choice words take, pass, stock, upcard, knock.

import type { Json } from '@ludidux/graph';
import type { GamePack } from '@ludidux/core';
import { playingcards, rummy } from '@ludidux/kit';
import { Scenario } from '@ludidux/referee';

const { slotOf, indexOf } = playingcards;
const WORDS: Record<string, string> = { take: 'Draw upcard', upcard: 'Draw upcard', stock: 'Draw stock', pass: 'Pass', knock: 'Knock' };
const WORDS_INV = new Set(Object.values(WORDS));
const tokens = (s: string) => s.match(/../g) ?? [];
const canonMeld = (slots: string[]) => [...slots].sort((a, b) => indexOf(a) - indexOf(b)).join('');
const canonOS = (a: string) => (WORDS_INV.has(a) ? a : a.length > 2 ? canonMeld(tokens(a)) : a);

interface Game { game: number; deal: number[]; steps: ({ chance: number } | { p: number; legal: string[]; a: string })[]; returns: number[] }

export interface GinComparison {
  pack: string;
  games: number;
  steps: number;
  transitionAccuracy: number;
  stepsAgreeExactly: number;
  stepsLegacyOnly: number;
  gamesAgree: number;
  gamesWithLegacyDifference: number;
  endsAgree: number;
  gameAgreement: number;
  /** Steps and games that differ only by offering runs longer than five cards (old rules text allowed them). */
  stepsLongRunsOnly: number;
  gamesWithLongRunsOnly: number;
  /** Game agreement counting those games too. */
  gameAgreementWithLongRuns: number;
  errors: number;
  firstDiffs: Json[];
}

/** Replay OpenSpiel games (JSON lines from gin_trajectories.py) through a pack. */
export function compareGin(pack: GamePack, jsonl: string, opts: { maxDiffs?: number } = {}): GinComparison {
  const maxDiffs = opts.maxDiffs ?? 10;
  const keep = Math.max(20, maxDiffs);
  let steps = 0, agree = 0, legacy = 0, textSteps = 0, games = 0, gamesAgree = 0, gamesLegacy = 0, gamesText = 0, endsAgree = 0, errors = 0;
  const firstDiffs: Json[] = [];
  for (const line of jsonl.split('\n').filter(Boolean)) {
    const g = JSON.parse(line) as Game;
    games++;
    // Every OpenSpiel decision counts; steps never reached (the pack crashed or stalled) count as failures.
    steps += g.steps.filter((x) => !('chance' in x)).length;
    try {
      const draws = g.steps.filter((x): x is { chance: number } => 'chance' in x).map((x) => x.chance);
      const used = new Set([...g.deal, ...draws]);
      const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c));
      const sc = Scenario.given(pack, { seats: 2, seed: `os-${g.game}` }).arrange(
        {
          'hand@s1': g.deal.slice(0, 10).map(slotOf),
          'hand@s2': g.deal.slice(10, 20).map(slotOf),
          upcard: [slotOf(g.deal[20])],
          stock: [...rest, ...[...draws].reverse()].map(slotOf),
        },
        'stock',
      );
      const s = sc.session;
      let ok = true;
      let legacyOnly = false;
      let textOnly = false;
      // The knock, followed from the recorded game: a pack may keep it under any name or form.
      let knocker: number | null = null;
      let knockerDone = false;
      const laid: number[][] = [];
      const laidOff: number[] = [];
      // Where a difference happened: decision number, the moves just before it, cards left in stock.
      const seen: string[] = [];
      let step = -1;
      for (const st of g.steps) {
        if ('chance' in st) continue;
        step++;
        const seat = `s${st.p + 1}`;
        const p = s.state.prompts.find((x) => x.seat === seat);
        const name = (o: Json): string => {
          if (typeof o === 'string') return WORDS[o] ?? (s.state.components[o] ? s.state.components[o].slot : o);
          if (Array.isArray(o)) return canonMeld(o.map((x) => s.state.components[x as string]?.slot ?? String(x)));
          return JSON.stringify(o);
        };
        const ours = p ? [...new Set(p.options.map(name))].sort() : [];
        const theirs = [...new Set(st.legal.map(canonOS))].sort();
        const same = JSON.stringify(ours) === JSON.stringify(theirs);
        if (same) agree++;
        else {
          // Only the knock option differs, and OpenSpiel's older 11-card method explains it?
          const diff = [...ours.filter((x) => !theirs.includes(x)), ...theirs.filter((x) => !ours.includes(x))];
          const hand = s.state.zones[`hand@${seat}`].items.map((id) => indexOf(s.state.components[id].slot));
          const up = s.state.zones.upcard.items.map((id) => indexOf(s.state.components[id].slot));
          const h11 = hand.length === 11 ? hand : [...hand, ...up];
          const legacyLayoffs = () => {
            // Only while laying off: after a knock that is not gin, and only single cards differ.
            if (knocker === null || !knockerDone || st.p === knocker || laid.flat().length >= 10 || !diff.every((x) => x.length === 2)) return false;
            const old = new Set(rummy.layoffsLegacy(laid, laidOff));
            const expect = ['Pass', ...hand.filter((c) => old.has(c)).map(slotOf)].sort();
            return JSON.stringify(expect) === JSON.stringify(theirs);
          };
          // Runs longer than five cards: OpenSpiel lays them as two melds. Rules text before 17 Dec said
          // "three or more", so a pack offering them follows that text (counted apart, not as agreement).
          const longRunsOnly = theirs.every((x) => ours.includes(x)) && diff.every((x) => x.length > 10 && ours.includes(x));
          if ((diff.length === 1 && diff[0] === 'Knock' && h11.length === 11 && rummy.minDeadwood(h11) !== rummy.minDeadwoodLegacy(h11)) || legacyLayoffs()) {
            legacy++;
            legacyOnly = true;
          } else if (longRunsOnly) {
            textSteps++;
            textOnly = true;
          } else {
            if (ok && firstDiffs.length < keep) firstDiffs.push({ game: g.game, step, seat, prompt: p?.label ?? null, ours, theirs, before: seen.slice(-4), stock: s.state.zones.stock.items.length } as Json);
            ok = false;
          }
        }
        const pick = p?.options.find((o) => name(o) === canonOS(st.a));
        if (!p || pick === undefined) {
          // The game cannot be followed: OpenSpiel took a move the pack does not offer.
          if (ok && firstDiffs.length < keep) firstDiffs.push({ game: g.game, step, seat, stuck: canonOS(st.a), ours, theirs, before: seen.slice(-4), stock: s.state.zones.stock.items.length } as Json);
          ok = false;
          break;
        }
        s.answer({ seat, prompt: p.id, choice: pick });
        const act = canonOS(st.a);
        seen.push(`${seat} ${act}`);
        if (act === 'Knock') knocker = st.p;
        else if (knocker === st.p && act === 'Pass') knockerDone = true;
        else if (knocker === st.p && act.length > 2) laid.push(tokens(act).map(indexOf));
        else if (knocker !== null && st.p !== knocker && act.length === 2) laidOff.push(indexOf(act));
      }
      const pts = [s.state.counters['points@s1'] ?? 0, s.state.counters['points@s2'] ?? 0];
      let endOk = !!s.state.result && pts[0] === g.returns[0] && pts[1] === g.returns[1];
      // OpenSpiel 2.0.2 scores equal deadwood after a knock as 0 to 0; current OpenSpiel and the
      // usual rules make it an undercut (the other player scores the 25 bonus).
      if (!endOk && s.state.result && knocker !== null && g.returns[0] === 0 && g.returns[1] === 0 && pts[knocker] === -25) {
        endOk = true;
        legacyOnly = true;
      }
      if (endOk) endsAgree++;
      else if (ok && firstDiffs.length < keep) firstDiffs.push({ game: g.game, end: true, ours: pts, theirs: g.returns, over: !!s.state.result, knocker: knocker === null ? null : `s${knocker + 1}`, before: seen.slice(-4), stock: s.state.zones.stock.items.length } as Json);
      if (ok && endOk && textOnly) gamesText++;
      else if (ok && endOk && !legacyOnly) gamesAgree++;
      else if (ok && endOk && legacyOnly) gamesLegacy++;
    } catch (e) {
      errors++;
      if (firstDiffs.length < keep) firstDiffs.push({ game: g.game, error: String((e as Error).message ?? e).slice(0, 300) });
    }
  }
  return {
    pack: pack.id,
    games,
    steps,
    transitionAccuracy: steps ? (agree + legacy) / steps : 0,
    stepsAgreeExactly: agree,
    stepsLegacyOnly: legacy,
    gamesAgree,
    gamesWithLegacyDifference: gamesLegacy,
    endsAgree,
    gameAgreement: games ? (gamesAgree + gamesLegacy) / games : 0,
    stepsLongRunsOnly: textSteps,
    gamesWithLongRunsOnly: gamesText,
    gameAgreementWithLongRuns: games ? (gamesAgree + gamesLegacy + gamesText) / games : 0,
    errors,
    firstDiffs: firstDiffs.slice(0, maxDiffs),
  };
}
