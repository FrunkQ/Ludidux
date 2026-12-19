import { describe, expect, it } from 'vitest';
import { Runtime, addGame, campaignStart, describeEntry, newCampaign, removeEntry, type Campaign } from '@ludidux/core';
import { Scenario, simulate } from '@ludidux/referee';
import pack from '../pack.js';

const rt = new Runtime(pack);
const c = (n: number) => `card-${n}`; // card-1 and card-2 are rank 1, ..., card-19 and card-20 rank 10
const prop = (g: Scenario, slot: string, name: string) => Object.values(g.state.components).find((x) => x.slot === slot)!.props[name];

/** Two seats; s1 holds three high cards, s2 three low ones, so s1 wins every round. */
function game(start: Campaign, s1 = [c(19), c(17), c(15)], s2 = [c(1), c(3), c(5)]) {
  return Scenario.given(pack, { seats: 2, start: campaignStart(rt, start) }).arrange({ 'hand@s1': s1, 'hand@s2': s2 });
}
/** Play the three rounds, each seat playing its hand in order. */
function rounds(g: Scenario, s1: string[], s2: string[]) {
  for (let i = 0; i < 3; i++) g.play('s1', s1[i]).play('s2', s2[i]);
  return g;
}
function keep(camp: Campaign, g: Scenario, seed = 'scenario'): Campaign {
  return addGame(rt, camp, { seed, seats: 2, state: g.session.state as never });
}

describe('rounds (R2, R3)', () => {
  it('the single highest pick scores; a tie for highest scores nobody', () => {
    const g = game(newCampaign(rt), [c(19), c(9), c(15)], [c(1), c(10), c(5)]);
    rounds(g, [c(19), c(9), c(15)], [c(1), c(10), c(5)]);
    expect(g.counter('points', 's1')).toBe(2); // c(9) and c(10) are both rank 5: nobody scores that round
    expect(g.counter('points', 's2')).toBe(0);
  });
});

describe('a three-game campaign (L1 to L5)', () => {
  it('stars, tears up, opens the envelope after game two, keeps the record', () => {
    let camp = newCampaign(rt);

    // Game 1: s1 wins 3-0, stars card-19 (rank 10 -> 11); s2 scored nothing and tears up card-1 (rank 1).
    const g1 = rounds(game(camp), [c(19), c(17), c(15)], [c(1), c(3), c(5)]);
    expect(g1.options('s1')).toEqual([c(19), c(17), c(15)]);
    g1.play('s1', c(19));
    expect(prop(g1, c(19), 'rank')).toBe(11); // the sticker takes effect at once
    expect(g1.options('s2')).toEqual([c(1)]); // only the lowest can be torn up
    g1.play('s2', c(1));
    expect(g1.slots('destroyed')).toEqual([c(1)]);
    expect(g1.counter('games')).toBe(1);
    expect(g1.counter('record')).toBe(10); // as played, before the sticker
    expect(g1.state.result?.winners).toEqual(['s1']);
    camp = keep(camp, g1);
    expect(camp.entries.map((e) => describeEntry(e))).toEqual([
      'card-19: rank is now 11 (game 1, L1)',
      'card-19: stars is now 1 (game 1, L1)',
      'card-1 destroyed (game 1, L3)',
      'games +1 (game 1, L4)',
      'record starts at 10 (game 1, L5)',
    ]);

    // Game 2 starts from the log: card-1 stays torn up, card-19 keeps its sticker, the tracks carry on.
    const g2start = Scenario.given(pack, { seats: 2, start: campaignStart(rt, camp) });
    expect(g2start.slots('destroyed')).toEqual([c(1)]);
    expect(g2start.counter('games')).toBe(1);
    expect(g2start.counter('record')).toBe(10);
    expect(prop(g2start, c(19), 'rank')).toBe(11);
    expect(g2start.slots('sealed')).toHaveLength(6);

    // Game 2: s1 wins again with card-19 and stars it a second time: two stars, so it retires.
    const g2 = rounds(game(camp, [c(19), c(18), c(16)], [c(2), c(4), c(6)]), [c(19), c(18), c(16)], [c(2), c(4), c(6)]);
    g2.play('s1', c(19)).play('s2', c(2));
    expect(g2.slots('retired')).toEqual([c(19)]);
    expect(prop(g2, c(19), 'stars')).toBe(2);
    expect(g2.slots('sealed')).toEqual([]); // second game ticked: the envelope opened into the deck
    expect(g2.slots('deck')).toEqual(expect.arrayContaining(['env-1', 'env-6']));
    expect(g2.counter('record')).toBe(11); // card-19 was played at rank 11
    camp = keep(camp, g2, 'scenario-2');

    // Game 3: the envelope cards are dealt like any other; the retired and torn-up cards never come back.
    const g3 = Scenario.given(pack, { seats: 2, seed: 'third', start: campaignStart(rt, camp) });
    expect(g3.slots('retired')).toEqual([c(19)]);
    expect(g3.slots('destroyed')).toEqual([c(1), c(2)]);
    expect(g3.slots('sealed')).toEqual([]);
    const inPlay = [...g3.slots('deck'), ...g3.slots('hand@s1'), ...g3.slots('hand@s2')];
    expect(inPlay).toHaveLength(26 - 3);
    expect(inPlay).toContain('env-3');
    expect(camp.games.map((x) => x.n)).toEqual([1, 2]);

    // Undoing a mistake: take the tearing up of card-2 out of the log and it is back in the deck next game.
    const i = camp.entries.findIndex((e) => e.op === 'destroy' && e.comp === c(2));
    const fixed = removeEntry(camp, i);
    const g3b = Scenario.given(pack, { seats: 2, seed: 'third', start: campaignStart(rt, fixed) });
    expect(g3b.slots('destroyed')).toEqual([c(1)]);
  });

  it('shows a sticker on a card to whoever can see it, and only to them', () => {
    let camp = newCampaign(rt);
    const g1 = rounds(game(camp), [c(19), c(17), c(15)], [c(1), c(3), c(5)]);
    g1.play('s1', c(19)).play('s2', c(1));
    camp = keep(camp, g1);
    const g2 = game(camp, [c(19), c(18), c(16)], [c(2), c(4), c(6)]);
    const mine = g2.view('s1').zones['hand@s1'].items!.find((x) => 'slot' in x && x.slot === c(19));
    expect(mine && 'edits' in mine ? mine.edits : null).toEqual({ rank: 11, stars: 1 });
    expect(g2.visibleSlots('s2', 'hand@s1')).toEqual([null, null, null]);
  });

  it('never drops to twelve cards in play or fewer, so long campaigns keep dealing four hands', () => {
    const r = simulate(pack, { seats: 4, games: 40, campaign: 10, seed: 'long' });
    expect(r.failures, JSON.stringify(r.failed[0]?.violations)).toBe(0);
  });
});

describe('referee', () => {
  it('plays chained campaigns with no failures', () => {
    for (const seats of [2, 3, 4]) {
      const r = simulate(pack, { seats, games: 60, seed: 'camp' });
      expect(r.failures, JSON.stringify(r.failed[0]?.violations)).toBe(0);
      expect(r.campaign?.length).toBe(3);
      expect(r.campaign!.entries.min).toBeGreaterThan(0);
      expect(r.stats.rulesNeverFired).toEqual([]);
    }
  });
});
