// Can a cheap model find the right helper from a rule's own words? Each case
// is a rule written the way rulebooks and cards put it, usually without naming
// the mechanism (our own wording, no printed text), with the menu rows that
// would be a right answer. A judge reads the helper menu and picks one row.
// Run with and without the recognition words (Also called, Works on) to see
// what they add.
//
//   npx tsx packages/workbench/src/menu-recognition.ts --judge jev [--runs 2]
//   npx tsx packages/workbench/src/menu-recognition.ts --judge fake   (free dry run)
//
// Jev goes through OpenRouter's Choice endpoint (OPENROUTER_API_KEY), as the
// helper double check does. About 70 calls a run, about 3 cents (21 Dec: 32/35 without
// the words, 34/35 with them, same answers over two runs; 22 Dec, 60 cases after more helper rows:
// 56-58/60 without, 60/60 with them over two runs).

import { createHash } from 'node:crypto';
import { HELPER_MENU, renderMenu } from '@ludidux/kit';
import { retryOnConnection } from './pipeline/model.js';

export interface RecognitionCase {
  rule: string;
  /** Menu row ids that count as right. */
  right: string[];
}

export const CASES: RecognitionCase[] = [
  // Not a card: the same concept on another component (Alex, 22 Dec: "flip a tile/card/dice/coin... all flip mechanisms").
  { rule: 'Flip the quest tile over to its completed side.', right: ['cards.state'] },
  { rule: 'Turn the coin over; it now shows its silver side.', right: ['cards.state', 'dice.faces'] },
  { rule: 'Reveal one ship token per player; in turn order each player takes one.', right: ['draft'] },
  { rule: 'Shuffle the contract back into the contract pile.', right: ['shuffle-types'] },
  { rule: 'Put a gold cube from the box onto this building tile for each worker on it.', right: ['counters.marks', 'transfer'] },
  { rule: 'Draw one card per player. Keep one and pass the rest to the player on your left.', right: ['draft'] },
  { rule: 'Roll the dice into the middle. Starting with the first player, each player takes one die.', right: ['draft'] },
  { rule: 'Choose a token from the face-up offer; going clockwise, each other player does the same.', right: ['draft'] },
  { rule: 'Turn this card sideways. It cannot be used again until the next round.', right: ['cards.state'] },
  { rule: 'Exhaust this tile to gain one stone.', right: ['cards.state', 'abilities.powers'] },
  { rule: 'Tuck this card beneath one of the cards in your area.', right: ['cards.state'] },
  { rule: 'Put this creature on the left of one of your trees. A tree has room for one creature on each of its sides.', right: ['attach'] },
  { rule: 'Put stone tiles beneath the half-built tower, one a turn. Once it has three it stands, and its owner may use what it does.', right: ['projects'] },
  { rule: 'This token may be spent as either a fish or a loaf.', right: ['stands-for', 'resources.wild'] },
  { rule: 'As long as you own the harbour, every blue die you roll can be used as if it were green.', right: ['stands-for'] },
  { rule: 'When the game ends, a striped tile may go in your red row or your yellow row, but not in both. Longer rows are worth more.', right: ['score.groups'] },
  { rule: 'You may keep one apprentice for each star you have. The old master sits outside this and needs no star.', right: ['limits'] },
  { rule: 'Lay down a card with a hammer to mine. Anyone else who lays down a hammer mines as well; the rest draw a card.', right: ['select.follow'] },
  { rule: 'This card shows two different animals. Pick one when you play it; the other is hidden and is worth nothing.', right: ['uses'] },
  { rule: 'Look at the top three cards of the deck and put them back in any order.', right: ['deck-order'] },
  { rule: 'Put this card fourth from the top of the draw pile.', right: ['deck-order'] },
  { rule: 'Search your deck for a card with a crown, put it in your hand, then shuffle.', right: ['deck-order'] },
  { rule: 'If the draw pile is empty, shuffle the discards to make a new draw pile.', right: ['deck-order', 'deckbuilding'] },
  { rule: 'Shuffle this card back into the top ten cards of the deck.', right: ['shuffle-types', 'deck-order'] },
  { rule: 'Pull two cubes from the cup without looking.', right: ['bag'] },
  { rule: 'Put the leftover tiles back into the pouch.', right: ['bag'] },
  { rule: 'Each other player adds a wound card to their discard pile.', right: ['gain'] },
  { rule: 'Rip up this card. It is out of every future game.', right: ['legacy'] },
  { rule: 'At the end of your turn, discard down to seven cards.', right: ['hand'] },
  { rule: 'The player holding the lowest card goes first.', right: ['hand', 'turns.order'] },
  { rule: 'Lay the tile so that every side matches the tile next to it.', right: ['tiles'] },
  { rule: 'Score one point for each finished road you have a follower on.', right: ['tiles'] },
  { rule: 'Before play with three players, take out every card marked 4+.', right: ['deck-setup'] },
  { rule: 'Deal six to each player; the rest form the stock.', right: ['deck-setup', 'cards.move'] },
  { rule: 'Put two eggs on this card.', right: ['counters.marks', 'cards.state'] },
  { rule: 'Pay three gold to the bank.', right: ['transfer'] },
  { rule: 'Take two coins from any other player.', right: ['transfer'] },
  { rule: 'Reroll any of your dice that show a blank face.', right: ['dice.faces'] },
  { rule: 'Slide a die from your pool onto this card; it stays there until the round ends.', right: ['dice.faces', 'pieces.place', 'workers'] },
  { rule: 'Place one of your agents on an empty action space.', right: ['workers', 'pieces.place'] },
  { rule: 'If the space is taken, send that meeple back to its owner and stand yours there.', right: ['workers.bump'] },
  { rule: 'When everyone has placed, go through the buildings in order; then all family members go home.', right: ['workers.recall'] },
  { rule: 'At the end of the round, hand the sun token to the player on your left.', right: ['turns.first'] },
  { rule: 'Whoever is furthest behind on the fame track plays first next round.', right: ['turns.order', 'tracks.order'] },
  { rule: 'Playing this card sends play back the other way and the next player misses a go.', right: ['turns.during'] },
  { rule: 'Once you decline to act you sit out the rest of the round; whoever declined first leads next round.', right: ['turns.pass'] },
  { rule: 'Move up to three spaces. You cannot enter a space with an enemy in it.', right: ['maps.figures', 'board.spaces'] },
  { rule: 'You may attack a figure within range 3 that you can see.', right: ['maps.sight'] },
  { rule: 'Each monster moves toward the nearest hero it could attack.', right: ['maps.focus'] },
  { rule: 'Get four of your pieces in a line to win.', right: ['board.lines'] },
  { rule: 'Move your marker two spaces up the fame track.', right: ['tracks'] },
  { rule: 'The first player to get to space 8 takes the 5 point bonus; anyone who gets there later takes 2.', right: ['tracks.bonus'] },
  { rule: 'Each time you raise the temperature, gain 1 point; it cannot go above the top space.', right: ['tracks.shared'] },
  { rule: 'Whoever is furthest back plays next; if two are on the same space, the one on top goes first.', right: ['tracks.order'] },
  { rule: 'Hand your whole hand to the player on your right.', right: ['hand', 'draft'] },
  { rule: 'Lead any card; the others must play the same suit if they can, and the highest takes all four.', right: ['tricks'] },
  { rule: 'Lay down three or more cards of the same rank, or in sequence in one suit.', right: ['rummy'] },
  { rule: 'When you buy a contract from the offer, slide the others along and turn up a new one at the end.', right: ['market.row'] },
  { rule: 'To take a card further along, leave one coin on every card you pass.', right: ['market.row'] },
  { rule: 'Keep three level-one and three level-two buildings face up, each topped up from its own pile.', right: ['market.tiers'] },
  { rule: 'Instead of buying, you may put one card from the display face up in front of you to buy on a later turn (no more than two).', right: ['market.reserve'] },
  { rule: 'To complete a contract, return the goods shown on it to the supply and take its reward.', right: ['goals.held'] },
  { rule: 'At the start, draw three route cards and keep at least two. Keep them hidden.', right: ['goals.secret'] },
  { rule: 'Each time you deliver, put a cube on the order. When every box is filled, it is done.', right: ['goals.progress'] },
  { rule: 'The first player to own five buildings takes this tile; nobody else can.', right: ['goals.shared'] },
  { rule: 'At the end, add up the cards you finished; subtract each one still unfinished.', right: ['goals.score'] },
  { rule: 'Going round the table, each player offers more coins or drops out; the last one in takes the power plant.', right: ['auction'] },
  { rule: 'Everyone hides some money in a closed hand; open together, and the most gets the card.', right: ['auction.sealed'] },
  { rule: 'The buyer hands the coins to the player who put the lot up, not to the bank.', right: ['auction.pay', 'auction'] },
  { rule: 'Whoever dropped out of the bidding first plays first next round.', right: ['auction.order'] },
  { rule: 'In turn, take one character card from the middle; you do its action first, then every other player may do the lesser version.', right: ['select.roles'] },
  { rule: 'All players lay one of their command cards face down, flip them together, and act from the lowest number up.', right: ['select.secret'] },
  { rule: 'Move your pawn clockwise up to three spaces round the wheel and do what that space says; each extra space costs a coin.', right: ['select.rondel'] },
];

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const rows = () => HELPER_MENU.flatMap((g) => g.rows.map((r) => ({ id: r.id, label: `${g.name}: ${r.name}` })));
const QUESTION = 'Which helper on the menu does this rule need? Pick the one that does what the rule does, whatever words it uses. Judge only from the menu.';

export type Pick = (menu: string, c: RecognitionCase) => Promise<{ choice: string; usd: number }>;

/** Jev through OpenRouter's Choice endpoint: one choice per rule, options in a fixed order keyed by the rule. */
export const jevPick =
  (model = 'typesafe/jev-1.14'): Pick =>
  async (menu, c) => {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error('OPENROUTER_API_KEY is not set');
    const criteria: Record<string, string> = { unknown: "I don't know" };
    for (const r of rows()) criteria[r.id] = `${r.id} (${r.label})`;
    const order = Object.keys(criteria).sort((a, b) => hash(c.rule + a).localeCompare(hash(c.rule + b)));
    const body = { model, state: `${menu}\n\nThe rule: "${c.rule}"`, questions: { q0: { type: 'choice', instructions: QUESTION, criteria: Object.fromEntries(order.map((k) => [k, criteria[k]])) } }, provider: { data_collection: 'deny' } };
    for (let attempt = 0; ; attempt++) {
      const res = await retryOnConnection(() => fetch('https://openrouter.ai/api/v1/systemone', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
      if ((res.status === 429 || res.status === 529) && attempt < 2) {
        await new Promise((ok) => setTimeout(ok, 3000));
        continue;
      }
      if (!res.ok) throw new Error(`Jev HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = (await res.json()) as { answers?: { q0?: { choice?: string } }; usage?: { cost?: number; total_cost?: number } };
      return { choice: j.answers?.q0?.choice ?? 'unknown', usd: j.usage?.cost ?? j.usage?.total_cost ?? 0 };
    }
  };

/** Free stand-in: picks the row whose recognition words share the most words with the rule (only sees what the menu shows). */
export const fakePick: Pick = async (menu, c) => {
  const words = new Set(c.rule.toLowerCase().match(/[a-z]+/g) ?? []);
  let best = 'unknown';
  let score = 0;
  for (const g of HELPER_MENU)
    for (const r of g.rows) {
      const text = menu.includes('Also called') ? `${r.name} ${r.useWhen} ${r.aka.join(' ')}` : `${r.name} ${r.useWhen}`;
      const s = (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 3 && words.has(w)).length;
      if (s > score) [best, score] = [r.id, s];
    }
  return { choice: best, usd: 0 };
};

export async function recognition(pick: Pick, recognitionWords: boolean, cases = CASES) {
  const menu = renderMenu({ recognition: recognitionWords });
  const out: { rule: string; right: string[]; choice: string; ok: boolean }[] = [];
  let usd = 0;
  for (const c of cases) {
    const a = await pick(menu, c);
    usd += a.usd;
    out.push({ rule: c.rule, right: c.right, choice: a.choice, ok: c.right.includes(a.choice) });
  }
  return { hits: out.filter((o) => o.ok).length, of: out.length, usd, out };
}

async function main() {
  const arg = (k: string) => process.argv[process.argv.indexOf(k) + 1];
  const judge = process.argv.includes('--judge') ? arg('--judge') : 'fake';
  const runs = process.argv.includes('--runs') ? Number(arg('--runs')) : 1;
  const pick = judge === 'jev' ? jevPick() : fakePick;
  let total = 0;
  for (let i = 0; i < runs; i++)
    for (const words of [false, true]) {
      const r = await recognition(pick, words);
      total += r.usd;
      console.log(`\n${words ? 'WITH' : 'WITHOUT'} recognition words (run ${i + 1}): ${r.hits}/${r.of} right, $${r.usd.toFixed(4)}`);
      for (const o of r.out) if (!o.ok) console.log(`  missed: "${o.rule}" -> ${o.choice} (right: ${o.right.join(' or ')})`);
    }
  console.log(`\nTotal $${total.toFixed(4)}`);
}

if (process.argv[1]?.endsWith('menu-recognition.ts')) main().catch((e) => (console.error(e), process.exit(1)));
