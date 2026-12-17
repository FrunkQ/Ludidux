// Strategy learning on ldx.hundred-four (a 104-card simultaneous row game).
// One measured hand of ten turns at a table of several seats; the model sits at
// s1 and is scored by how many other seats it beat on penalty points.
// The rules below are written in our own words.

import type { GameState, SeatId } from '@ludidux/core';
import hundredFour from '../../../../packs/hundred-four/pack.js';
import type { GameRecord } from './learn.js';
import type { LearnGame } from './games.js';

const ROWS = ['row1', 'row2', 'row3', 'row4'];


const RULES = [
  'Cards are numbered 1 to 104. Each card carries penalty points: 1 for most cards, 2 for multiples of 5, 3 for multiples of 10, 5 for multiples of 11, 7 for card 55.',
  'Four rows are on the table, each started with one card. Every player holds 10 cards. A hand lasts 10 turns.',
  'Each turn every player secretly chooses one card from their hand; then all chosen cards are revealed and placed one at a time, lowest card first.',
  'A card goes on the end of the row whose last card is the highest number that is still lower than the card.',
  'If that row already holds 5 cards, the player takes those 5 cards as penalties and the new card starts the row.',
  'If the card is lower than the last card of every row, the player chooses any row, takes all of its cards as penalties, and the card starts that row.',
  'The player with the fewest penalty points at the end of the hand does best.',
].join('\n');

const val = (s: GameState, id: string) => s.components[id].props.value as number;
const heads = (s: GameState, id: string) => s.components[id].props.heads as number;
const items = (s: GameState, z: string) => s.zones[z]?.items ?? [];
const pileHeads = (s: GameState, seat: SeatId) => items(s, `pile@${seat}`).reduce((a, id) => a + heads(s, id), 0);
const penalty = (s: GameState, seat: SeatId) => (s.counters[`penalty@${seat}`] ?? 0) as number;
/** Penalty taken this hand: counted from the pile until the hand is scored, then from the counter. */
const handPenalty = (s: GameState, seat: SeatId) => penalty(s, seat) || pileHeads(s, seat);
const rowText = (s: GameState, r: string) => {
  const cs = items(s, r);
  return `row ${r.slice(3)}: ${cs.map((id) => val(s, id)).join(' ')}  (${cs.length} cards, ${cs.reduce((a, id) => a + heads(s, id), 0)} penalty points)`;
};

export function hundredFourGame(seatCount: number): LearnGame {
  const g: LearnGame = {
    name: 'hundred-four',
    pack: hundredFour,
    rules: RULES + `\nThere are ${seatCount} players at the table.`,
    seats: seatCount,
    sides: ['s1'],
    opponents: ['careful', 'random'],
    careful,
    sideName: () => 'one of ' + seatCount + ' players',
    render(s, seat) {
      const hand = items(s, `hand@${seat}`).map((id) => val(s, id)).sort((a, b) => a - b);
      const p = s.prompts.find((x) => x.seat === seat);
      const others = s.seats.filter((x) => x !== seat).map((x) => `${handPenalty(s, x)}`).join(', ');
      return [
        `Turn ${11 - hand.length - (p?.label === 'take-row' ? 1 : 0)} of 10.`,
        'Table:',
        ...ROWS.map((r) => '  ' + rowText(s, r)),
        `Your hand: ${hand.join(' ')}`,
        `Your penalty points so far: ${handPenalty(s, seat)}. Other players: ${others}.`,
        p?.label === 'take-row'
          ? `Your card ${items(s, `pending@${seat}`).map((id) => val(s, id)).join('')} is lower than every row: choose a row to take (answer with the row number).`
          : 'Choose the card to play this turn (answer with the card number).',
      ].join('\n');
    },
    label(choice, s) {
      if (choice.startsWith('row')) return `row ${choice.slice(3)}`;
      return s ? String(val(s, choice)) : choice;
    },
    parse(text, legal, s) {
      const m = text.match(/MOVE\s*:\s*(?:row\s*)?(\d+)/i);
      if (!m) return null;
      const n = Number(m[1]);
      if (legal[0]?.startsWith('row')) return legal.includes(`row${n}`) ? `row${n}` : null;
      return legal.find((id) => val(s, id) === n) ?? null;
    },
    key: () => '',
    outcome(s, seat) {
      if (!s.result && !s.seats.some((x) => penalty(s, x) > 0)) return null;
      const mine = penalty(s, seat);
      const others = s.seats.filter((x) => x !== seat).map((x) => penalty(s, x));
      return others.reduce((a, p) => a + (p > mine ? 1 : p === mine ? 0.5 : 0), 0) / others.length;
    },
    tally: handPenalty,
    note(s, seat, label, choice) {
      if (label === 'take-row') return `took ${rowText(s, choice)}`;
      const hand = items(s, `hand@${seat}`).map((id) => val(s, id)).sort((a, b) => a - b);
      const v = val(s, choice);
      const rows = ROWS.map((r) => items(s, r).map((id) => val(s, id)).slice(-1)[0]).join(', ');
      return `played ${v} on turn ${11 - hand.length} (card ${hand.indexOf(v) + 1} of ${hand.length} from lowest; row ends were ${rows})`;
    },
    finalBoard(s, seat) {
      return `  penalty points this hand: you ${penalty(s, seat)}, others ${s.seats.filter((x) => x !== seat).map((x) => penalty(s, x)).join(', ')}`;
    },
    evidence: evidenceByCard,
    notesHint: 'Say how to choose a card early, mid and late in the hand, and how to choose a row when you must take one.',
    explainHint: 'Say why it works, and how well you expect it to do against careful players.',
  };
  return g;
}

/** Penalty points taken per card played, by when it was played and where it sat in the hand. */
function evidenceByCard(games: GameRecord[]): string {
  const cells = new Map<string, { n: number; pts: number; hit: number }>();
  for (const g of games) {
    const plays = g.moves.filter((m) => m.by === 'model' && m.label === 'choose');
    plays.forEach((m, i) => {
      const next = i + 1 < plays.length ? plays[i + 1].tally! : g.finalTally!;
      const taken = next - m.tally!;
      const mm = m.note!.match(/turn (\d+) \(card (\d+) of (\d+)/)!;
      const turn = Number(mm[1]);
      const pos = (Number(mm[2]) - 1) / Math.max(1, Number(mm[3]) - 1);
      const when = turn <= 3 ? 'turns 1-3' : turn <= 7 ? 'turns 4-7' : 'turns 8-10';
      const where = Number(mm[3]) === 1 ? 'only card' : pos < 1 / 3 ? 'one of your lowest' : pos > 2 / 3 ? 'one of your highest' : 'a middle card';
      const k = `${when}, ${where}`;
      const e = cells.get(k) ?? { n: 0, pts: 0, hit: 0 };
      e.n++;
      e.pts += taken;
      if (taken > 0) e.hit++;
      cells.set(k, e);
    });
  }
  const lines = [...cells.entries()].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
  const avg = (g: GameRecord[]) => (g.reduce((a, x) => a + (x.finalTally ?? 0), 0) / Math.max(1, g.length)).toFixed(1);
  return [
    ...lines.map(([k, e]) => `  ${k}: played ${e.n} times, took penalties ${e.hit} times, ${(e.pts / e.n).toFixed(2)} points per card`),
    `  your average penalty per hand: ${avg(games)}`,
  ].join('\n');
}

/**
 * Rule-of-thumb opponent: play the card that lands closest above a row end on a
 * row with room; if none, play the lowest card. When a row must be taken, take
 * the one with the fewest penalty points. Simple, and much better than random.
 */
function careful(s: GameState, seat: SeatId, legal: string[]): string {
  const rowPts = (r: string) => items(s, r).reduce((a, id) => a + heads(s, id), 0);
  if (legal[0].startsWith('row')) return [...legal].sort((a, b) => rowPts(a) - rowPts(b) || a.localeCompare(b))[0];
  let best: { id: string; gap: number } | null = null;
  for (const id of legal) {
    const v = val(s, id);
    let target: { end: number; len: number } | null = null;
    for (const r of ROWS) {
      const cs = items(s, r);
      const end = val(s, cs[cs.length - 1]);
      if (end < v && (!target || end > target.end)) target = { end, len: cs.length };
    }
    if (target && target.len < 5 && (!best || v - target.end < best.gap)) best = { id, gap: v - target.end };
  }
  if (best) return best.id;
  return [...legal].sort((a, b) => val(s, a) - val(s, b))[0];
}
