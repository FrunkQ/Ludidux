// The card and deck helpers. Each helper has one cross-use case: the same
// helper working on something that is not a card (tiles in a stack, dice in a
// bag, pieces dealt by owner, tiles held and passed like a hand).
import { describe, expect, it } from 'vitest';
import { Runtime, applyAnswer, canSee, legalAnswers, newGame, type ComponentDef, type GameState, type Stmt, type ZoneDef } from '@ludidux/core';
import {
  $, cards, count, definePack, endGame, eq, gt, lit, prop, rollFace, seats, seq, shuffle, sum, top, zone, typeOf,
  deckOrder, deckSetup, shuffling, hands, gaining, bag, drafting, seatCount, type Comp, type Seat,
} from '../../index.js';

const Z = (name: string, extra: Partial<ZoneDef> = {}): ZoneDef => ({ name, shape: 'stack', visibility: 'hidden', ...extra });
const deckOf = (k: number, zoneName = 'deck', extra: Partial<ComponentDef> = {}): ComponentDef[] =>
  Array.from({ length: k }, (_, i) => ({ slot: `c${i + 1}`, type: 'card', count: 1, zone: zoneName, props: { v: i + 1 }, ...extra }));

function game(opts: { zones: ZoneDef[]; components: ComponentDef[]; flow: Stmt; seats?: number; seed?: string }) {
  const pack = definePack({
    id: 'ldx.test-cards', version: '0', players: { min: 1, max: 6 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: opts.zones, components: opts.components, vars: ['lead', 'who', 'threes', 'bust'].map((name) => ({ name })), flow: seq(opts.flow, endGame(seats())),
  });
  const rt = new Runtime(pack);
  const s = newGame(rt, opts.seed ?? 'cards', opts.seats ?? 2);
  /** Slots in a zone, top first. */
  const topFirst = (z: string) => [...s.zones[z].items].reverse().map((id) => s.components[id].slot);
  const idOf = (slot: string) => Object.values(s.components).find((c) => c.slot === slot)!.id;
  /** Answer the open prompt of a seat with the first option that passes a test. */
  const answer = (seat: string, pick: (choice: unknown) => boolean) => {
    const a = legalAnswers(s, seat).find((x) => pick(x.choice));
    if (!a) throw new Error(`no answer for ${seat}: ${JSON.stringify(legalAnswers(s, seat).map((x) => x.choice))}`);
    applyAnswer(rt, s, a);
  };
  return { rt, s: s as GameState, topFirst, idOf, answer };
}

const deck = zone('deck'), pile = zone('pile'), out = zone('out');
const square = { shape: 'square' as const, type: 'tile' };

describe('deck order: put a card anywhere', () => {
  it('puts a card at a position from the top, and takes one from a position', () => {
    const g = game({
      zones: [Z('deck'), Z('pile')],
      components: [...deckOf(5), { slot: 'x', type: 'card', count: 1, zone: 'pile' }],
      flow: seq(deckOrder.putAt(top(pile), deck, 3), deckOrder.takeAt(deck, pile, 5)),
    });
    // c5 is on top (the last one in). x went in third from the top, then the fifth from the top (c2) came out.
    expect(g.topFirst('deck')).toEqual(['c5', 'c4', 'x', 'c3', 'c1']);
    expect(g.topFirst('pile')).toEqual(['c2']);
  });

  it('puts a card at a random position within bounds, the same way every replay', () => {
    const depths = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const g = game({ seed: `r${i}`, zones: [Z('deck'), Z('pile')], components: [...deckOf(10), { slot: 'x', type: 'card', count: 1, zone: 'pile' }], flow: deckOrder.putRandom(top(pile), deck, { from: 3, to: 5 }) });
      depths.add(g.topFirst('deck').indexOf('x') + 1);
      const again = game({ seed: `r${i}`, zones: [Z('deck'), Z('pile')], components: [...deckOf(10), { slot: 'x', type: 'card', count: 1, zone: 'pile' }], flow: deckOrder.putRandom(top(pile), deck, { from: 3, to: 5 }) });
      expect(again.topFirst('deck')).toEqual(g.topFirst('deck'));
    }
    expect([...depths].sort()).toEqual([3, 4, 5]);
  });

  it('turns the discard pile over into the deck, keeping its top card', () => {
    const g = game({ zones: [Z('deck'), Z('pile', { visibility: 'topPublic' })], components: deckOf(4, 'pile'), flow: deckOrder.turnOver(pile, deck, { keepTop: 1 }) });
    // pile top first was c4 c3 c2 c1; c4 stays, the rest turned over: c1 is now on top of the deck.
    expect(g.topFirst('pile')).toEqual(['c4']);
    expect(g.topFirst('deck')).toEqual(['c1', 'c2', 'c3']);
  });

  it('moves a run off the top keeping its order, and draws from the bottom', () => {
    const g = game({ zones: [Z('deck'), Z('pile'), Z('out')], components: deckOf(5), flow: seq(deckOrder.moveTop(deck, pile, 2), deckOrder.drawBottom(deck, out, 2)) });
    expect(g.topFirst('pile')).toEqual(['c5', 'c4']);
    expect(g.topFirst('out')).toEqual(['c2', 'c1']);
    expect(g.topFirst('deck')).toEqual(['c3']);
  });

  it('says what happens when the deck runs out: reshuffle, turn over, stop, or end the game', () => {
    const run = (whenEmpty: deckOrder.WhenEmpty) => game({ zones: [Z('deck'), Z('pile'), Z('out')], components: [...deckOf(2), ...deckOf(3, 'pile').map((c) => ({ ...c, slot: `p${c.slot}` }))], flow: deckOrder.draw(deck, out, 4, whenEmpty) });
    expect(run('stop').topFirst('out')).toHaveLength(2);
    expect(run({ refill: pile }).topFirst('out')).toHaveLength(4);
    const turned = run({ refill: pile, shuffle: false });
    expect(turned.topFirst('out')).toEqual(['pc2', 'pc1', 'c1', 'c2']);
    const ended = run({ run: endGame(lit([]) as never) });
    expect(ended.s.result?.winners).toEqual([]);
  });

  it('reveals until a match, searches, and lets a seat look at the top cards and rearrange them', () => {
    const g = game({
      zones: [Z('deck'), Z('pile', { visibility: 'public' }), Z('out', { visibility: 'public' }), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' })],
      components: deckOf(8),
      flow: seq(
        deckOrder.revealUntil(deck, (c) => eq(prop(c, 'v'), 6), out, pile),
        deckOrder.search(lit('s1') as never, deck, (c) => gt(prop(c, 'v'), 2), zone('hand', lit('s1') as never), { shuffle: false }),
        deckOrder.lookAndArrange(lit('s1') as never, deck, 3, { mayBottom: true }),
      ),
    });
    expect(g.topFirst('out')).toEqual(['c6']);
    expect(g.topFirst('pile')).toEqual(['c7', 'c8']);
    const slot = (id: unknown) => g.s.components[id as string]?.slot;
    // Search: only matching cards are offered; s1 saw the whole deck while looking.
    expect(legalAnswers(g.s, 's1').map((a) => slot(a.choice)).sort()).toEqual(['c3', 'c4', 'c5']);
    g.answer('s1', (c) => slot(c) === 'c5');
    expect(g.topFirst('hand@s1')).toEqual(['c5']);
    // Look at the top three (c4 c3 c2): send c2 to the bottom, then put c4 under c3.
    g.answer('s1', (c) => Array.isArray(c) && c.length === 1 && slot(c[0]) === 'c2');
    expect(legalAnswers(g.s, 's1').map((a) => slot(a.choice)).sort()).toEqual(['c3', 'c4']);
    g.answer('s1', (c) => slot(c) === 'c4');
    expect(g.topFirst('deck')).toEqual(['c3', 'c4', 'c1', 'c2']);
    expect(canSee(g.s, 's1', g.idOf('c3'))).toBe(true);
    expect(canSee(g.s, 's2', g.idOf('c3'))).toBe(false);
    expect(g.s.result).not.toBeNull();
  });
});

describe('deck order on things that are not cards', () => {
  it('cross-use: a stack of square tiles takes a tile third from the top, and a run moves off it in order', () => {
    const g = game({
      zones: [Z('stack', { visibility: 'public' }), Z('pile', { visibility: 'public' })],
      components: [...deckOf(4, 'stack', square), { slot: 'x', count: 1, zone: 'pile', ...square }],
      flow: seq(deckOrder.putAt(top(pile), zone('stack'), 3), deckOrder.moveTop(zone('stack'), pile, 2)),
    });
    expect(g.topFirst('pile')).toEqual(['c4', 'c3']);
    expect(g.topFirst('stack')).toEqual(['x', 'c2', 'c1']);
  });
});

describe('shuffle types', () => {
  it('shuffles only the top part, the bottom part or a slice, leaving the rest in place', () => {
    for (let i = 0; i < 10; i++) {
      const g = game({ seed: `s${i}`, zones: [Z('deck')], components: deckOf(10), flow: seq(shuffling.topPart(deck, 3), shuffling.bottomPart(deck, 3), shuffling.slice(deck, 5, 2)) });
      const t = g.topFirst('deck');
      expect(t.slice(0, 3).sort()).toEqual(['c10', 'c8', 'c9']);
      expect(t.slice(3, 4)).toEqual(['c7']);
      expect(t.slice(4, 6).sort()).toEqual(['c5', 'c6']);
      expect(t.slice(6, 7)).toEqual(['c4']);
      expect(t.slice(7).sort()).toEqual(['c1', 'c2', 'c3']);
    }
  });

  it('shuffles one pile into another, or on its own onto the top', () => {
    const g = game({ zones: [Z('deck'), Z('pile'), Z('out')], components: [...deckOf(3), ...deckOf(2, 'pile').map((c) => ({ ...c, slot: `p${c.slot}` })), ...deckOf(2, 'out').map((c) => ({ ...c, slot: `o${c.slot}` }))], flow: seq(shuffling.pileOnTop(pile, deck), shuffling.shuffleIn(top(out), deck)) });
    expect(g.topFirst('deck')).toHaveLength(6);
    expect(g.topFirst('pile')).toEqual([]);
  });

  it('cross-use: dice shuffled in a stack keep the face they show', () => {
    const die = { type: 'die', shape: 'die' as const, faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } })) };
    const g = game({ zones: [Z('tray', { visibility: 'public' })], components: [0, 1, 2, 3].map((i) => ({ slot: `d${i}`, count: 1, zone: 'tray', ...die })), flow: seq(rollFace(cards(zone('tray'))), shuffling.topPart(zone('tray'), 2)) });
    const faces = Object.values(g.s.components).map((c) => c.props.pips).sort();
    expect(faces.every((f) => typeof f === 'number' && f >= 1 && f <= 6)).toBe(true);
    expect(g.topFirst('tray')).toHaveLength(4);
  });
});

describe('deck setup', () => {
  it('removes cards not used at this player count, trims, deals and picks some at random', () => {
    const comps = deckOf(12).map((c, i) => ({ ...c, props: { ...c.props, ...(i < 3 ? { players: 4 } : i < 5 ? { players: 3 } : {}) } }));
    const g = game({
      seats: 3,
      zones: [Z('deck'), Z('box', { shape: 'set' }), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' }), Z('pile', { visibility: 'public' })],
      components: comps,
      flow: seq(deckSetup.removeForPlayers(deck, zone('box')), deckSetup.trimTo(deck, 8, zone('box')), deckSetup.deal(deck, 'hand', 2), deckSetup.pickRandom(deck, pile, 1)),
    });
    // c1 c2 c3 need four players: out. c4 c5 (three) stay. Nine left, trimmed to the top eight (c4 goes).
    expect(g.topFirst('box').sort()).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(g.topFirst('hand@s1')).toEqual(['c9', 'c12']);
    expect(g.topFirst('hand@s3')).toEqual(['c7', 'c10']);
    expect(g.topFirst('pile')).toHaveLength(1);
    expect(g.topFirst('deck')).toHaveLength(1);
  });

  it('stacks a deck: piles as even as they can be, one seed in each, each pile shuffled on its own', () => {
    for (let i = 0; i < 20; i++) {
      const g = game({
        seed: `e${i}`,
        zones: [Z('deck'), Z('seeds')],
        components: [...deckOf(10), ...[1, 2, 3].map((k) => ({ slot: `e${k}`, type: 'card', count: 1, zone: 'seeds', props: { seed: 1 } }))],
        flow: deckSetup.stacked(deck, zone('seeds'), 3),
      });
      const t = g.topFirst('deck');
      expect(t).toHaveLength(13);
      // Piles of 4, 3, 3 cards plus one seed each, top first: 5, 4, 4. One seed per pile, and pile i holds only its own cards.
      const piles = [t.slice(0, 5), t.slice(5, 9), t.slice(9)];
      for (const p of piles) expect(p.filter((x) => x.startsWith('e'))).toHaveLength(1);
      expect(piles[0].filter((x) => x.startsWith('c')).sort()).toEqual(['c10', 'c7', 'c8', 'c9']);
      expect(piles[2].filter((x) => x.startsWith('c')).sort()).toEqual(['c1', 'c2', 'c3']);
    }
  });

  it('stacks tiers with the first listed on top', () => {
    const g = game({ zones: [Z('deck')], components: deckOf(9).map((c, i) => ({ ...c, props: { tier: (i % 3) + 1 } })), flow: deckSetup.tiers(deck, 'tier', [1, 2, 3]) });
    const tierOf = (slot: string) => (Number(slot.slice(1)) - 1) % 3 + 1;
    expect(g.topFirst('deck').map(tierOf)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
  });

  it('cross-use: pieces dealt to their owner seat by a prop, only the type asked for', () => {
    const g = game({
      seats: 3,
      zones: [Z('box', { shape: 'set' }), Z('supply', { visibility: 'public', perSeat: true, shape: 'set' })],
      components: [
        ...[1, 2, 3, 4].flatMap((o) => [{ slot: `m${o}`, type: 'piece', shape: 'piece' as const, count: 2, zone: 'box', props: { owner: o } }]),
        { slot: 'marker', type: 'marker', count: 1, zone: 'box', props: { owner: 1 } },
      ],
      flow: deckSetup.dealByOwner(zone('box'), 'supply', 'owner', (c) => eq(typeOf(c), 'piece')),
    });
    expect(g.topFirst('supply@s1')).toEqual(['m1', 'm1']);
    expect(g.topFirst('supply@s3')).toEqual(['m3', 'm3']);
    // A fourth colour with three players, and the marker (not a piece), stay in the box.
    expect(g.topFirst('box').sort()).toEqual(['m4', 'm4', 'marker']);
  });
});

describe('hands', () => {
  const handZones = [Z('deck'), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' }), Z('pairs', { visibility: 'public', perSeat: true, shape: 'row' }), hands.passZone()];
  const rankCards = (ranks: number[], zoneName: string, tag: string) => ranks.map((r, i) => ({ slot: `${tag}${i}`, type: 'card', count: 1, zone: zoneName, props: { rank: r } }));

  it('finds who holds a card with given props, and the card itself', () => {
    const g = game({
      seats: 3,
      zones: [...handZones, Z('out', { visibility: 'public' })],
      components: [...rankCards([1, 2], 'deck', 'a'), ...rankCards([7, 12], 'deck', 'b')],
      flow: seq(
        deckSetup.deal(deck, 'hand', 1, { seats: lit(['s2', 's3']) as never }),
        deckSetup.deal(deck, 'hand', 1, { seats: lit(['s1', 's3']) as never }),
        // The holder of rank 12 leads; the card with rank 2 goes out.
        { k: 'setVar', name: 'lead', value: hands.holder((c) => eq(prop(c, 'rank'), 12)) } as Stmt,
        { k: 'setVar', name: 'who', value: hands.holders((c) => gt(prop(c, 'rank'), 1)) } as Stmt,
        { k: 'move', comps: hands.findHeld((c) => eq(prop(c, 'rank'), 2)), to: zone('out') } as Stmt,
      ),
    });
    // Dealt from the top: s2 b1(12), s3 b0(7), then s1 a1(2), s3 a0(1).
    expect(g.s.vars.lead).toBe('s2');
    expect(g.s.vars.who).toEqual(['s1', 's2', 's3']);
    expect(g.topFirst('out')).toEqual(['a1']);
  });

  it('lays down pairs (three of a kind keeps one) and finds full sets', () => {
    const g = game({
      zones: handZones,
      components: rankCards([5, 9, 5, 5, 3, 9, 4], 'hand@s1', 'h').map((c) => ({ ...c, zone: 'deck' })),
      flow: seq(
        deckSetup.deal(deck, 'hand', 7, { seats: lit(['s1']) as never }),
        { k: 'setVar', name: 'threes', value: hands.sets(zone('hand', lit('s1') as never), 'rank', 3) } as Stmt,
        hands.collectSets(zone('hand', lit('s1') as never), zone('pairs', lit('s1') as never), 'rank', 2),
      ),
    });
    expect(g.s.vars.threes).toEqual([5]);
    const ranks = (z: string) => g.topFirst(z).map((sl) => g.s.components[g.idOf(sl)].props.rank).sort();
    expect(ranks('pairs@s1')).toEqual([5, 5, 9, 9]);
    expect(ranks('hand@s1')).toEqual([3, 4, 5]);
  });

  it('discards down to a limit, draws up to a size, passes hands and drafts', () => {
    const g = game({
      seats: 3,
      zones: [...handZones, Z('out', { visibility: 'public' }), Z('kept', { visibility: 'owner', perSeat: true, shape: 'set' })],
      components: deckOf(20),
      flow: seq(
        deckSetup.deal(deck, 'hand', 3),
        hands.limit(lit('s1') as never, zone('hand', lit('s1') as never), 1, out),
        hands.drawUpTo(zone('hand', lit('s2') as never), deck, 5),
        hands.passHands('hand'),
        hands.draftPick({ kept: 'kept', dir: -1 }),
      ),
    });
    g.answer('s1', () => true);
    g.answer('s1', () => true);
    expect(g.topFirst('out')).toHaveLength(2);
    // After passing left: s1 holds s3's three, s2 holds s1's one, s3 holds s2's five. Now each keeps one.
    expect(g.topFirst('hand@s1')).toHaveLength(3);
    expect(g.topFirst('hand@s2')).toHaveLength(1);
    expect(g.topFirst('hand@s3')).toHaveLength(5);
    for (const seat of ['s1', 's2', 's3']) g.answer(seat, () => true);
    // Kept one each, then passed right: s1 gets s2's (now empty), s2 gets s3's four, s3 gets s1's two.
    expect(['s1', 's2', 's3'].map((x) => g.topFirst(`kept@${x}`).length)).toEqual([1, 1, 1]);
    expect(['s1', 's2', 's3'].map((x) => g.topFirst(`hand@${x}`).length)).toEqual([0, 4, 2]);
  });

  it('a hand held facing away: everyone sees it but its owner', () => {
    const g = game({ zones: [Z('deck'), Z('hand', { visibility: 'others', perSeat: true, shape: 'set' })], components: deckOf(4), flow: deckSetup.deal(deck, 'hand', 1) });
    const id = g.idOf(g.topFirst('hand@s1')[0]);
    expect(canSee(g.s, 's1', id)).toBe(false);
    expect(canSee(g.s, 's2', id)).toBe(true);
    expect(canSee(g.s, 'table', id)).toBe(false);
  });

  it('cross-use: square tiles held like cards are passed and found by holder', () => {
    const g = game({
      zones: [Z('stack'), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' }), hands.passZone()],
      components: deckOf(4, 'stack', square),
      flow: seq(deckSetup.deal(zone('stack'), 'hand', 2), hands.passHands('hand'), { k: 'setVar', name: 'who', value: hands.holder((c) => eq(prop(c, 'v'), 4)) } as Stmt),
    });
    // c4 went to s1 and was passed to s2.
    expect(g.s.vars.who).toBe('s2');
  });
});

describe('cards getting in mid-game', () => {
  it('gains on top, at the bottom, at random or shuffled in; gains from a supply; upgrades; banishes', () => {
    const g = game({
      zones: [Z('deck'), Z('supply', { visibility: 'public' }), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' }), Z('box', { shape: 'set' })],
      components: [...deckOf(3), ...[1, 2, 3].map((k) => ({ slot: `w${k}`, type: 'card', count: 1, zone: 'supply', props: { wound: 1, level: k } }))],
      flow: seq(
        gaining.gainFrom(zone('supply'), (c) => eq(prop(c, 'level'), 1), deck, 'bottom'),
        gaining.gain(top(deck), zone('hand', lit('s2') as never)),
        gaining.upgrade(top(zone('hand', lit('s2') as never)) as never, zone('supply'), (c) => eq(prop(c, 'level'), 2)),
        gaining.gainFrom(zone('supply'), (c) => eq(prop(c, 'level'), 9), deck),
        gaining.banish(top(zone('supply'))),
      ),
    });
    expect(g.topFirst('deck')).toEqual(['c2', 'c1', 'w1']);
    expect(g.topFirst('hand@s2')).toEqual(['w2']);
    // c3 went back to the supply (on top), then was banished.
    expect(g.topFirst('box')).toEqual(['c3']);
  });

  it('cross-use: a cube gained into a bag', () => {
    const g = game({ zones: [bag.bagZone(), Z('supply', { visibility: 'public', shape: 'set' })], components: [{ slot: 'cube', type: 'cube', shape: 'token', count: 3, zone: 'supply' }], flow: gaining.gain(top(zone('supply')), zone('bag'), 'random') });
    expect(g.topFirst('bag')).toEqual(['cube']);
  });
});

describe('bags', () => {
  it('draws at random, puts back, and pushes its luck until bust', () => {
    const g = game({
      zones: [bag.bagZone(), Z('drawn', { visibility: 'public', shape: 'row' }), Z('box', { shape: 'set' })],
      components: [{ slot: 'white', type: 'chit', count: 6, zone: 'bag', props: { bad: 0 } }, { slot: 'black', type: 'chit', count: 3, zone: 'bag', props: { bad: 1 } }],
      flow: seq(
        bag.draw(zone('bag'), zone('box'), 2),
        bag.putBack(top(zone('box')), zone('bag')),
        bag.pushYourLuck(lit('s1') as never, zone('bag'), zone('drawn'), { bust: gt(sum(cards(zone('drawn')), (c) => prop(c, 'bad')), 1), onBust: { k: 'setVar', name: 'bust', value: lit(1) } as Stmt }),
      ),
    });
    expect(g.topFirst('box')).toHaveLength(1);
    let guard = 0;
    while (!g.s.result && guard++ < 20) g.answer('s1', (c) => c === 'draw');
    expect(g.s.result).not.toBeNull();
    const bad = g.topFirst('drawn').filter((x) => x === 'black').length;
    // Either it went bust (two black) or the bag ran dry.
    expect(bad === 2 ? g.s.vars.bust : g.topFirst('bag').length).toBe(bad === 2 ? 1 : 0);
  });

  it('cross-use: dice pulled from a bag and rolled', () => {
    const die = { type: 'die', shape: 'die' as const, faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } })) };
    const g = game({ zones: [bag.bagZone(), Z('tray', { visibility: 'public', shape: 'set' })], components: [{ slot: 'd', count: 5, zone: 'bag', ...die }], flow: seq(bag.draw(zone('bag'), zone('tray'), 3), rollFace(cards(zone('tray')))) });
    expect(g.topFirst('tray')).toHaveLength(3);
    expect(count).toBeTypeOf('function');
  });
});

describe('drafting: take some, pass the rest on', () => {
  const kept = (name: string) => Z(name, { visibility: 'owner', perSeat: true, shape: 'set' });
  /** Who is being asked right now, and how many options each has. */
  const asked = (g: ReturnType<typeof game>) => g.s.prompts.map((p) => `${p.seat}:${p.options.length}`).sort();

  it('a card that makes its player draw one per player, keep one and pass the rest round', () => {
    const g = game({
      seats: 4,
      zones: [Z('deck'), drafting.offerZone(), kept('quests')],
      components: deckOf(10),
      // Seat 3 played the card: only seat 3 draws; the set goes left from there.
      flow: drafting.passAround({ starter: lit('s3') as never, draw: { from: deck, n: seatCount() }, kept: 'quests' }),
    });
    expect(g.topFirst('deck')).toHaveLength(6);
    expect(asked(g)).toEqual(['s3:4']);
    const firstSet = g.topFirst('offer@s3').map(g.idOf);
    expect(canSee(g.s, 's3', firstSet[0])).toBe(true);
    expect(canSee(g.s, 's1', firstSet[0])).toBe(false);
    g.answer('s3', () => true);
    expect(asked(g)).toEqual(['s4:3']);
    g.answer('s4', () => true);
    expect(asked(g)).toEqual(['s1:2']);
    g.answer('s1', () => true);
    // The last seat gets the one left, with no real choice.
    expect(asked(g)).toEqual(['s2:1']);
    g.answer('s2', () => true);
    expect(['s1', 's2', 's3', 's4'].map((x) => g.topFirst(`quests@${x}`).length)).toEqual([1, 1, 1, 1]);
    expect(['s1', 's2', 's3', 's4'].map((x) => g.topFirst(`offer@${x}`).length)).toEqual([0, 0, 0, 0]);
    expect(g.topFirst('deck')).toHaveLength(6);
  });

  it('passes right, takes two each, and discards what nobody took', () => {
    const g = game({
      seats: 3,
      zones: [Z('deck'), Z('out', { visibility: 'public' }), drafting.offerZone(), kept('kept')],
      components: deckOf(10),
      flow: drafting.passAround({ starter: lit('s1') as never, draw: { from: deck, n: 7 }, kept: 'kept', take: 2, dir: -1, leftovers: { to: out } }),
    });
    for (const seat of ['s1', 's1', 's3', 's3', 's2', 's2']) g.answer(seat, () => true);
    expect(['s1', 's2', 's3'].map((x) => g.topFirst(`kept@${x}`).length)).toEqual([2, 2, 2]);
    expect(g.topFirst('out')).toHaveLength(1);
  });

  it('hand drafting: deal four, everyone picks one and passes, the last card is discarded', () => {
    const g = game({
      seats: 3,
      zones: [Z('deck'), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' }), hands.passZone(), Z('out', { visibility: 'public' }), kept('kept')],
      components: deckOf(12),
      flow: drafting.draftHands({ deal: { from: deck, n: 4 }, kept: 'kept', dir: hands.alternating(lit(1) as never), stopAt: 1, leftovers: { to: out } }),
    });
    for (let round = 4; round >= 2; round--) {
      // Everyone is asked at once, each from a hand of the same size.
      expect(asked(g)).toEqual([`s1:${round}`, `s2:${round}`, `s3:${round}`]);
      for (const seat of ['s1', 's2', 's3']) g.answer(seat, () => true);
    }
    expect(['s1', 's2', 's3'].map((x) => g.topFirst(`kept@${x}`).length)).toEqual([3, 3, 3]);
    expect(g.topFirst('out')).toHaveLength(3);
    expect(g.s.result).toBeTruthy();
  });

  it('hand drafting to the last card, picking two at a time', () => {
    const g = game({
      seats: 2,
      zones: [Z('deck'), Z('hand', { visibility: 'owner', perSeat: true, shape: 'set' }), hands.passZone(), kept('kept')],
      components: deckOf(10),
      flow: drafting.draftHands({ deal: { from: deck, n: 5 }, kept: 'kept', pick: 2 }),
    });
    while (g.s.prompts.length) g.answer(g.s.prompts[0].seat, () => true);
    expect(['s1', 's2'].map((x) => g.topFirst(`kept@${x}`).length).reduce((a, b) => a + b)).toBe(10);
  });

  it('cross-use: a rolled pool of dice, each player taking one in turn until it is gone', () => {
    const die = { type: 'die', shape: 'die' as const, faces: [1, 2, 3, 4, 5, 6].map((pips) => ({ props: { pips } })) };
    const g = game({
      seats: 3,
      zones: [Z('pool', { visibility: 'public', shape: 'set' }), kept('dice')],
      components: [{ slot: 'd', count: 5, zone: 'pool', ...die }],
      flow: seq(rollFace(cards(zone('pool'))), drafting.takeInTurn({ from: zone('pool'), kept: 'dice', starter: lit('s2') as never, laps: 'untilEmpty' })),
    });
    const facesBefore = Object.fromEntries(Object.values(g.s.components).map((c) => [c.id, c.props.pips]));
    for (const seat of ['s2', 's3', 's1', 's2', 's3']) g.answer(seat, () => true);
    expect(['s1', 's2', 's3'].map((x) => g.topFirst(`dice@${x}`).length)).toEqual([1, 2, 2]);
    // Taking a die does not reroll it.
    for (const c of Object.values(g.s.components)) expect(c.props.pips).toBe(facesBefore[c.id]);
  });

  it('cross-use: square tiles passed round face up, the starter keeping what is left', () => {
    const g = game({
      seats: 3,
      zones: [Z('stack'), drafting.offerZone('offer', { open: true }), kept('row')],
      components: deckOf(6, 'stack', square),
      flow: drafting.passAround({ starter: lit('s1') as never, draw: { from: zone('stack'), n: 5 }, kept: 'row', leftovers: 'keep' }),
    });
    expect(canSee(g.s, 's2', g.idOf(g.topFirst('offer@s1')[0]))).toBe(true);
    for (const seat of ['s1', 's2', 's3']) g.answer(seat, () => true);
    expect(['s1', 's2', 's3'].map((x) => g.topFirst(`row@${x}`).length)).toEqual([3, 1, 1]);
  });
});
