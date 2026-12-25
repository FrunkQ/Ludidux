// Self-improving search player: learns a strategy book by playing itself. No model
// needed; each round costs only playouts.
//
//   npx tsx packages/workbench/src/strategy/learn-book.ts --pack seventeen-piles --seats 4 --rounds 4 --book runs/books/seventeen-piles-4p.json
//
// Each round:
//  1. Mine: the current player (search + kept notes) plays itself; every move's facts
//     (see book.ts) are added up per seat and stage and set against how the seat
//     finished (its score minus the others' mean). Facts that go with finishing well
//     or badly become candidate notes, weighted by points per unit of the fact.
//  2. Test: each candidate is played in one seat against the current player, on the
//     same seeds as games with no candidate (paired), so luck cancels out.
//  3. Keep the best candidate only if it helps on the test seeds and again on fresh
//     seeds it has never seen. One change per round; failures are remembered and not
//     shelved, not thrown away: they come back two rounds later, beside whatever is
//     kept by then (a weak idea can be half of a strong hybrid).
//  4. --recheck: each kept note is tested by leaving it out; notes that no longer pay
//     their way are shelved the same way.
// --bench N plays the current player against plain search and one-move-ahead players
// at the start and end, for the score curve.

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { applyAnswer, newGame, Runtime, type Answer, type GameState } from '@ludidux/core';
import { beforeOf, makePlayer, playMatch, rolloutPlayer, scoreOf, type Player } from '@ludidux/referee';
import { allPacks } from '../../../../packs/local.js';
import { bookNudge, loadBook, moveFacts, noteText, saveBook, stageOf, type NoteEvidence, type Stage, type StrategyBook, type StrategyNote } from './book.js';

const argv = process.argv.slice(2);
const opt = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const packName = opt('pack', 'seventeen-piles')!;
const seats = Number(opt('seats', '4'));
const rounds = Number(opt('rounds', '3'));
const mineGames = Number(opt('mine', '8'));
const testGames = Number(opt('test', '8'));
const freshGames = Number(opt('fresh', '8'));
const tryN = Number(opt('try', '4'));
const samples = Number(opt('samples', '3'));
const depth = Number(opt('depth', '6'));
const margin = Number(opt('margin', '0.25'));
const minSupport = Number(opt('support', '0.25'));
const scale = Number(opt('scale', '1'));
const bench = Number(opt('bench', '0'));
const bookPath = resolve(opt('book', `runs/books/${packName}-${seats}p.json`)!);
const logPath = bookPath.replace(/\.json$/, '.log.jsonl');
mkdirSync(dirname(bookPath), { recursive: true });

const packs = await allPacks();
const pack = packs[packName];
if (!pack) throw new Error(`unknown pack ${packName}`);
const rt = new Runtime(pack);
const book: StrategyBook = loadBook(bookPath, packName, seats);
const names: Record<string, string> = process.env.LUDIDUX_NAMES
  ? Object.fromEntries(Object.entries(JSON.parse(readFileSync(process.env.LUDIDUX_NAMES, 'utf8')) as Record<string, string | { name: string }>).map(([k, v]) => [k, typeof v === 'string' ? v : v.name]))
  : {};
const log = (o: object) => appendFileSync(logPath, JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n');
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const sd = (a: number[]) => {
  const m = mean(a);
  return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : 0;
};
const round2 = (x: number) => Math.round(x * 100) / 100;
const keptIds = () => book.notes.filter((n) => n.status === 'kept').map((n) => n.id);

/** The search player with the book's kept notes, plus any extra notes, minus one left out. */
function player(seed: string, extra: StrategyNote[] = [], without?: string): Player {
  const b = without ? { ...book, notes: book.notes.filter((n) => n.id !== without) } : book;
  const any = b.notes.some((n) => n.status === 'kept') || extra.length > 0;
  return rolloutPlayer(seed, { samples, depth, ...(any ? { nudge: bookNudge(b, extra) } : {}) }, extra.length ? 'candidate' : without ? 'without' : 'book');
}

interface Played {
  state: GameState;
  answers: Answer[];
  error?: string;
}
/** One game; `make` gets each seat's player seed (`<game seed>:<seat>`). */
async function play(seed: string, make: (playerSeed: string, seat: string) => Player): Promise<Played> {
  const s0 = newGame(rt, seed, seats);
  const rec = await playMatch(rt, { seed, seats, players: s0.seats.map((seat) => make(`${seed}:${seat}`, seat)), maxAnswers: 20000 });
  const s = newGame(rt, seed, seats);
  for (const a of rec.answers) applyAnswer(rt, s, a);
  return { state: s, answers: rec.answers, ...(rec.error ? { error: rec.error } : {}) };
}
function standing(s: GameState, seat: string): number {
  const others = s.seats.filter((x) => x !== seat).map((x) => scoreOf(rt, s, x));
  return scoreOf(rt, s, seat) - mean(others);
}

// ---- 1. mining ----
async function mine(round: number): Promise<StrategyNote[][]> {
  if (!book.ownPieces) {
    const s0 = newGame(rt, 'pieces', seats);
    // Only slots found nowhere but seats' own zones at the start (a starting card also sold in a shared market stays a fact).
    const slotOf = (id: string) => s0.components[id].slot;
    const shared = new Set(Object.entries(s0.where).filter(([, z]) => !s0.zones[z]?.owner).map(([id]) => slotOf(id)));
    book.ownPieces = [...new Set(Object.entries(s0.where).filter(([id, z]) => s0.zones[z]?.owner && !shared.has(slotOf(id))).map(([id]) => slotOf(id)))];
  }
  if (!book.goalTypes) {
    const s0 = newGame(rt, 'pieces', seats);
    const per = s0.seats.map((seat) => {
      const n = new Map<string, number>();
      for (const [id, z] of Object.entries(s0.where)) if (s0.zones[z]?.owner === seat) n.set(s0.components[id].type, (n.get(s0.components[id].type) ?? 0) + 1);
      return n;
    });
    book.goalTypes = [...per[0]].filter(([t, k]) => k === 1 && per.every((m) => m.get(t) === 1)).map(([t]) => t);
  }
  const own = new Set(book.ownPieces);
  const goals = new Set(book.goalTypes);
  const rows: { f: Record<string, number>; y: number }[] = [];
  let total = 0;
  for (let g = 0; g < mineGames; g++) {
    const seed = `mine-${round}-${g}`;
    const p = await play(seed, (sd) => player(sd));
    total += p.answers.length;
    if (!book.meanAnswers) book.meanAnswers = p.answers.length;
    const s = newGame(rt, seed, seats);
    const per: Record<string, Record<string, number>> = Object.fromEntries(s.seats.map((x) => [x, {}]));
    for (const a of p.answers) {
      const before = beforeOf(s);
      applyAnswer(rt, s, a);
      const st = stageOf(before.v, book.meanAnswers);
      for (const [k, n] of Object.entries(moveFacts(before, s, a.seat, own, goals))) {
        per[a.seat][`${k}|${st}`] = (per[a.seat][`${k}|${st}`] ?? 0) + n;
        per[a.seat][`${k}|any`] = (per[a.seat][`${k}|any`] ?? 0) + n;
      }
    }
    for (const seat of s.seats) rows.push({ f: per[seat], y: standing(s, seat) });
  }
  book.meanAnswers = Math.round(total / mineGames);
  // Shelved notes come back after two rounds, to be tried beside whatever is kept by then.
  const tried = new Set(book.notes.filter((n) => n.status === 'kept' || (n.round ?? 0) >= round - 2).map((n) => `${n.fact}|${n.stage}`));
  const ys = rows.map((r) => r.y);
  const my = mean(ys);
  const sy = sd(ys);
  const cands: (StrategyNote & { r: number })[] = [];
  for (const k of new Set(rows.flatMap((r) => Object.keys(r.f)))) {
    if (tried.has(k)) continue;
    const xs = rows.map((r) => r.f[k] ?? 0);
    // Facts seen in too few seat-games (one rare card) are luck, not a strategy.
    if (xs.filter((x) => x !== 0).length < minSupport * xs.length) continue;
    const sx = sd(xs);
    if (sx === 0 || sy === 0) continue;
    const mx = mean(xs);
    const r = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / ((xs.length - 1) * sx * sy);
    const slope = (r * sy) / sx;
    const weight = round2(slope * scale);
    if (!weight) continue;
    const at = k.lastIndexOf('|');
    const fact = k.slice(0, at);
    const stage = k.slice(at + 1) as Stage | 'any';
    cands.push({ r, id: '', text: noteText(fact, stage, weight, names), fact, stage, weight, source: 'mined', status: 'candidate', round, basis: `r=${r.toFixed(2)} over ${rows.length} seat-games; ${slope.toFixed(2)} points per unit` });
  }
  cands.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  // One stage per fact per round, so a strong fact does not crowd out the rest.
  const seen = new Set(book.notes.filter((n) => n.status === 'kept').map((n) => n.fact));
  const pick = cands.filter((c) => !seen.has(c.fact) && (seen.add(c.fact), true));
  if (proposer) return propose(round, cands, rows.length);
  return pick.slice(0, tryN).map(({ r: _r, ...c }, i) => [{ ...c, id: `n${book.notes.length + i + 1}` }]);
}

// --propose haiku|sonnet: a model reads the menu of measured facts (plain words, how each
// went with finishing well) plus the rules, and proposes whole plans: a few notes that
// work together. Each plan is then tested like any candidate, as one group. A model
// proposes; only the paired games decide.
const proposer = opt('propose');
async function propose(round: number, cands: (StrategyNote & { r: number })[], seatGames: number): Promise<StrategyNote[][]> {
  const { AnthropicModel, costOf } = await import('../pipeline/model.js');
  const mp = await import('./model-player.js');
  const menu = cands.slice(0, 120);
  const byKey = new Map(menu.map((c, i) => [`f${i + 1}`, c]));
  const kept = book.notes.filter((n) => n.status === 'kept').map((n) => n.text);
  const shelved = book.notes
    .filter((n) => n.status === 'shelved' || n.status === 'retired')
    .slice(-30)
    .map((n) => `${n.text} (${n.evidence ? `change ${n.evidence.delta}` : 'untested'})`);
  const rules = process.env.LUDIDUX_RULES ? readFileSync(process.env.LUDIDUX_RULES, 'utf8') : '';
  const system = [
    "You help a game-playing program find strategies. It plays by quick search and can be steered by notes: each note favours or avoids moves that raise one measured fact, in the early, mid or late game or always. Propose whole plans of 1 to 4 notes that work together, the way a strong player thinks: routes to points, timing, keeping several ways to score open. Use only facts from the menu. A fact's r says how it went with finishing well in self-play (correlation, not cause). Do not just repeat the strongest correlations; mix in ideas from your understanding of the rules and of games of this type.",
    rules ? `The rules:\n${rules}` : '',
    `Answer with JSON only: {"plans": [{"name": "<short plan name>", "why": "<one sentence>", "notes": [{"fact": "<menu id>", "stage": "early|mid|late|any", "do": "favour|avoid"}]}]} with up to ${tryN} plans.`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const prompt = [
    `Measured facts (${seatGames} seat-games of self-play):`,
    ...menu.map((c, i) => `f${i + 1}: ${c.text.replace(/^(Favour|Avoid) moves that raise /, '').replace(/\.$/, '')} [${c.stage}; r ${c.r.toFixed(2)}]`),
    kept.length ? `Notes already kept:\n${kept.join('\n')}` : 'No notes kept yet.',
    shelved.length ? `Tried and not (yet) helpful:\n${shelved.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const model = proposer === 'sonnet' ? 'claude-sonnet-5-5' : 'claude-haiku-5-5';
  const reply = await new AnthropicModel(model).call({ job: 'stream.learn.claude', system, prompt, maxTokens: 4000, effort: 'low' });
  const usd = costOf(reply.model, reply.tokens);
  mp.record({ run: `learn-${round}`, job: 'stream.learn.claude', model: reply.model, tokens: reply.tokens, usd });
  console.log(`  ${model} proposed plans for $${usd.toFixed(4)}`);
  let out: { plans?: { name?: string; why?: string; notes?: { fact?: string; stage?: string; do?: string }[] }[] } = {};
  try {
    out = JSON.parse(reply.text.slice(reply.text.indexOf('{'), reply.text.lastIndexOf('}') + 1));
  } catch {
    return [];
  }
  const typical = mean(menu.map((c) => Math.abs(c.weight))) || 1;
  let n = book.notes.length;
  return (out.plans ?? [])
    .slice(0, tryN)
    .map((p) => {
      const plan = `${p.name ?? 'plan'} (r${round})`;
      return (p.notes ?? [])
        .map((x) => ({ x, c: byKey.get(x.fact ?? '') }))
        .filter(({ c }) => c)
        .map(({ x, c }) => {
          const stage = (['early', 'mid', 'late', 'any'].includes(x.stage ?? '') ? x.stage : c!.stage) as Stage | 'any';
          const sign = x.do === 'avoid' ? -1 : 1;
          const weight = round2(sign * Math.max(Math.abs(c!.weight), typical));
          return { id: `n${++n}`, text: noteText(c!.fact, stage, weight, names), fact: c!.fact, stage, weight, source: 'model' as const, status: 'candidate' as const, round, plan, basis: `${model} plan "${p.name}": ${p.why ?? ''}` };
        });
    })
    .filter((g) => g.length);
}

function groupTips(raw: Partial<StrategyNote>[], round: number): StrategyNote[][] {
  let n = book.notes.length;
  const notes: StrategyNote[] = raw
    .filter((x) => x.fact && x.weight)
    .map((x) => ({ id: `n${++n}`, text: x.text ?? noteText(x.fact!, x.stage ?? 'any', x.weight!, names), fact: x.fact!, stage: x.stage ?? 'any', weight: x.weight!, source: 'person', status: 'candidate', round, ...(x.plan ? { plan: x.plan } : {}), ...(x.author ? { author: x.author } : {}), basis: `${x.author ?? 'person'}'s tip` }));
  const by = new Map<string, StrategyNote[]>();
  for (const x of notes) by.set(x.plan ?? x.id, [...(by.get(x.plan ?? x.id) ?? []), x]);
  return [...by.values()];
}

// ---- 2. paired tests ----
const baseCache = new Map<string, GameState>();
async function baseline(seed: string): Promise<GameState> {
  const key = `${seed}#${keptIds().join(',')}`;
  if (!baseCache.has(key)) baseCache.set(key, (await play(seed, (sd) => player(sd))).state);
  return baseCache.get(key)!;
}
/** The focal seat (turned each game) plays `focal`, the rest the current book; compared with the same seeds all on the current book. */
async function paired(prefix: string, n: number, focal: (seed: string) => Player): Promise<NoteEvidence> {
  const deltas: number[] = [];
  for (let g = 0; g < n; g++) {
    const seed = `${prefix}-${g}`;
    const base = await baseline(seed);
    const at = base.seats[g % seats];
    const test = await play(seed, (sd, seat) => (seat === at ? focal(sd) : player(sd)));
    deltas.push(standing(test.state, at) - standing(base, at));
    // A note that changes no game at all in the first three is not worth the rest of the test.
    if (g === 2 && deltas.every((d) => d === 0) && test.answers.length === (await baseline(seed)).v) return { games: g + 1, delta: 0, better: 0, worse: 0, sd: 0 };
  }
  return { games: n, delta: round2(mean(deltas)), better: deltas.filter((d) => d > 0).length, worse: deltas.filter((d) => d < 0).length, sd: round2(sd(deltas)) };
}
/** How sure: the pooled mean change over its standard error, test and fresh games together. */
function sureness(a: NoteEvidence, b: NoteEvidence): number {
  const n = a.games + b.games;
  const m = (a.delta * a.games + b.delta * b.games) / n;
  const v = ((a.sd ?? 0) ** 2 * (a.games - 1) + (b.sd ?? 0) ** 2 * (b.games - 1)) / Math.max(1, n - 2);
  return v > 0 ? m / Math.sqrt(v / n) : 0;
}
const minSure = Number(opt('sure', '2'));

/** The book player against plain search (same settings, no notes) and one-move-ahead players, seats turned. */
async function benchmark(label: string) {
  if (!bench) return;
  const kinds = ['book', 'rollout', 'greedy', 'rollout'];
  const out: Record<string, number[]> = { book: [], rollout: [], greedy: [] };
  const wins: Record<string, number> = { book: 0, rollout: 0, greedy: 0 };
  for (let g = 0; g < bench; g++) {
    const seed = `bench-${g}`;
    const s0 = newGame(rt, seed, seats);
    const kindOf = (seat: string) => kinds[(s0.seats.indexOf(seat) + g) % kinds.length];
    const p = await play(seed, (sd, seat) => (kindOf(seat) === 'book' ? player(sd) : kindOf(seat) === 'rollout' ? rolloutPlayer(sd, { samples, depth }, 'rollout') : makePlayer('greedy', sd)));
    for (const seat of p.state.seats) {
      out[kindOf(seat)].push(scoreOf(rt, p.state, seat));
      if (p.state.result?.winners.includes(seat)) wins[kindOf(seat)]++;
    }
  }
  const line = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { mean: round2(mean(v)), wins: wins[k], seats: v.length }]));
  console.log(`bench ${label} (${bench} games): ${JSON.stringify(line)}`);
  log({ bench: label, games: bench, ...line });
}

// --test-notepad N: the notepad player (plans re-rated every --every turns by --judge jev|none)
// in one seat against the book player, paired on the same seeds; no learning rounds.
const notepadGames = Number(opt('test-notepad', '0'));
if (notepadGames) {
  const { notepadPlayer } = await import('./notepad-player.js');
  const judgeName = opt('judge', 'jev');
  const mp = judgeName === 'jev' ? await import('./model-player.js') : null;
  const every = Number(opt('every', '3'));
  const e = await paired('notepad', notepadGames, (sd) => notepadPlayer(sd, book, { samples, depth, every, ...(mp ? { judge: mp.jevJudge, describe: mp.describeView } : {}) }));
  const usd = mp ? Object.values(mp.spentBy('notepad-')).reduce((a, x) => a + x, 0) : 0;
  console.log(`notepad player (judge ${judgeName}, every ${every}) vs book player: change ${e.delta} (better ${e.better}, worse ${e.worse}, sd ${e.sd}); model spend $${usd.toFixed(4)} = $${(usd / notepadGames).toFixed(5)} per notepad seat per game`);
  log({ notepad: judgeName, every, evidence: e, usd, usdPerSeatGame: usd / notepadGames });
  process.exit(0);
}

await benchmark('start');
const first = book.history.length;
for (let r = first; r < first + rounds; r++) {
  const t0 = Date.now();
  const mined = await mine(r);
  // --try-notes file.json: notes written by a person or from a guide ([{text, fact, stage, weight, plan?, author?}]),
  // tested first, in the first round of this run, each plan as one group; same paired games, same bar.
  const rawTips: StrategyNote[][] = r === first && opt('try-notes') ? groupTips(JSON.parse(readFileSync(opt('try-notes')!, 'utf8')) as Partial<StrategyNote>[], r) : [];
  // --tip-scales 0.25,1: a tip's right strength is a guess, so each is tried at several (a tip pushed too hard
  // crowds out everything else; one pushed too softly changes nothing). Each strength is its own candidate.
  const scales = (opt('tip-scales', '1') ?? '1').split(',').map(Number).filter((x) => x > 0);
  let tipId = book.notes.length + rawTips.flat().length;
  const tips: StrategyNote[][] = rawTips.flatMap((g) =>
    scales.map((k) => (k === 1 ? g : g.map((n) => ({ ...n, id: `n${++tipId}`, weight: round2(n.weight * k), plan: `${n.plan ?? n.id} x${k}`, basis: `${n.basis} (strength x${k})` })))),
  );
  const cands = [...tips, ...mined];
  console.log(`round ${r}: ${cands.length} candidates (game ~${book.meanAnswers} answers)`);
  let best: { c: StrategyNote[]; e: NoteEvidence } | null = null;
  const failed: { c: StrategyNote[]; e: NoteEvidence }[] = [];
  const said = (g: StrategyNote[]) => (g.length > 1 || g[0].plan ? `plan "${g[0].plan}": ${g.map((n) => n.text).join(' ')}` : `${g[0].id} ${g[0].text} [weight ${g[0].weight}; ${g[0].basis}]`);
  for (const c of cands) {
    const e = await paired(`test-${r}`, testGames, (sd) => player(sd, c));
    console.log(`  ${said(c)}: change ${e.delta} (better ${e.better}, worse ${e.worse})`);
    log({ round: r, test: c, evidence: e });
    if (e.delta > margin && e.better > e.worse && (!best || e.delta > best.e.delta)) {
      if (best) failed.push(best);
      best = { c, e };
    } else failed.push({ c, e });
  }
  const kept: string[] = [];
  const retired: string[] = [];
  if (best) {
    const fresh = await paired(`fresh-${r}`, freshGames, (sd) => player(sd, best!.c));
    // Kept only if it helps on fresh seeds too and the change over all its games is clearly more than noise.
    const t = sureness(best.e, fresh);
    const ok = fresh.delta > margin / 2 && fresh.better >= fresh.worse && t >= minSure;
    console.log(`  fresh seeds ${said(best.c)}: change ${fresh.delta} (better ${fresh.better}, worse ${fresh.worse}); sureness ${t.toFixed(2)} (need ${minSure}) -> ${ok ? 'KEPT' : 'dropped'}`);
    log({ round: r, fresh: best.c.map((n) => n.id), evidence: fresh, sureness: t, kept: ok });
    for (const n of best.c) book.notes.push({ ...n, status: ok ? 'kept' : 'shelved', evidence: { ...best.e, fresh }, ...(ok ? {} : { basis: `${n.basis}; failed on fresh seeds` }) });
    if (ok) kept.push(...best.c.map((n) => n.id));
  }
  // Candidates that lost are shelved, to come back later beside whatever is kept by then.
  for (const { c, e } of failed) for (const n of c) book.notes.push({ ...n, status: 'shelved', evidence: e, basis: `${n.basis}; did not help in test (round ${r})` });
  if (argv.includes('--recheck')) {
    for (const n of book.notes.filter((x) => x.status === 'kept' && !kept.includes(x.id))) {
      const e = await paired(`recheck-${r}-${n.id}`, testGames, (sd) => player(sd, [], n.id));
      console.log(`  recheck ${n.id} left out: change ${e.delta}`);
      if (e.delta >= 0) {
        n.status = 'shelved';
        n.round = r;
        n.basis = `${n.basis}; shelved in round ${r} (leaving it out changed ${e.delta})`;
        retired.push(n.id);
      }
    }
  }
  book.history.push({ round: r, tried: cands.length, kept, retired });
  saveBook(bookPath, book);
  console.log(`round ${r} done in ${Math.round((Date.now() - t0) / 1000)} s; kept: ${book.notes.filter((n) => n.status === 'kept').map((n) => `${n.text} (${n.weight})`).join(' ') || 'none'}`);
}
await benchmark('end');
