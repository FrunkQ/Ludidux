import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import pack from '../pack.js';

// At the first prompt of a game, s1 has drawn for their turn (2 cards) and
// every other seat holds 1. Arrangements set hands and the top of the deck.
const start = (seats: number, zones: Record<string, string[]>) => Scenario.given(pack, { seats }).arrange(zones);

describe('setup (R1-R3)', () => {
  it('sets one card aside face down, and three face up with two seats', () => {
    const g = Scenario.given(pack, { seats: 2 });
    expect(g.slots('aside')).toHaveLength(1);
    expect(g.slots('open')).toHaveLength(3);
    expect(g.visibleSlots('s2', 'aside')).toEqual([null]);
    expect(g.visibleSlots('table', 'open')!.every((x) => x !== null)).toBe(true);
    expect(g.slots('hand@s1')).toHaveLength(2);
    expect(g.slots('hand@s2')).toHaveLength(1);
  });
  it('sets no cards face up with three or four seats', () => {
    expect(Scenario.given(pack, { seats: 3 }).slots('open')).toHaveLength(0);
  });
});

describe('rank 1: guess a rank', () => {
  it('a correct guess puts the target out and shows their card', () => {
    const g = start(3, { 'hand@s1': ['rank-1', 'rank-4'], 'hand@s2': ['rank-3'], 'hand@s3': ['rank-2'] });
    g.play('s1', 'rank-1').play('s1', 's2');
    expect(g.options('s1')).toEqual([2, 3, 4, 5, 6, 7, 8]);
    g.play('s1', 3);
    expect(g.status('s2')).toBe('out');
    expect(g.slots('discard@s2')).toEqual(['rank-3']);
    expect(g.visibleSlots('s3', 'discard@s2')).toEqual(['rank-3']);
  });
  it('a wrong guess does nothing', () => {
    const g = start(2, { 'hand@s1': ['rank-1', 'rank-4'], 'hand@s2': ['rank-3'] });
    g.play('s1', 'rank-1').play('s1', 's2').play('s1', 5);
    expect(g.status('s2')).toBe('active');
    expect(g.prompt('s2')).toBeDefined();
  });
});

describe('rank 2: look at a hand', () => {
  it('only the player who looked sees the card', () => {
    const g = start(3, { 'hand@s1': ['rank-2', 'rank-4'], 'hand@s2': ['rank-6'], 'hand@s3': ['rank-1'] });
    expect(g.visibleSlots('s1', 'hand@s2')).toEqual([null]);
    g.play('s1', 'rank-2').play('s1', 's2');
    // s2 has since drawn for their turn: s1 knows the card it looked at, not the new one.
    expect(g.visibleSlots('s1', 'hand@s2')).toEqual(['rank-6', null]);
    expect(g.visibleSlots('s3', 'hand@s2')).toEqual([null, null]);
    expect(g.visibleSlots('table', 'hand@s2')).toEqual([null, null]);
  });
});

describe('rank 3: compare hands', () => {
  it('the lower rank is out', () => {
    const g = start(3, { 'hand@s1': ['rank-3', 'rank-6'], 'hand@s2': ['rank-2'], 'hand@s3': ['rank-1'] });
    g.play('s1', 'rank-3').play('s1', 's2');
    expect(g.status('s2')).toBe('out');
    expect(g.status('s1')).toBe('active');
  });
  it('the player who plays it can lose', () => {
    const g = start(2, { 'hand@s1': ['rank-3', 'rank-1'], 'hand@s2': ['rank-5'] });
    g.play('s1', 'rank-3').play('s1', 's2');
    // With two seats the round ends at once, so the result shows as s2's token.
    expect(g.counter('tokens', 's2')).toBe(1);
  });
  it('a tie does nothing, and only the two players see both cards', () => {
    const g = start(3, { 'hand@s1': ['rank-3', 'rank-2'], 'hand@s2': ['rank-2'], 'hand@s3': ['rank-1'] });
    g.play('s1', 'rank-3').play('s1', 's2');
    expect(g.status('s1')).toBe('active');
    expect(g.status('s2')).toBe('active');
    expect(g.visibleSlots('s2', 'hand@s1')).toEqual(['rank-2']);
    expect(g.visibleSlots('s3', 'hand@s1')).toEqual([null]);
  });
});

describe('rank 4: protection (R8)', () => {
  it('a protected seat cannot be targeted until its next turn', () => {
    const g = start(3, { 'hand@s1': ['rank-4', 'rank-1'], 'hand@s2': ['rank-1', 'rank-2'], 'hand@s3': ['rank-5'], deck: ['rank-2'] });
    g.play('s1', 'rank-4');
    expect(g.options('s2')).toContain('rank-1');
    g.play('s2', 'rank-1');
    expect(g.options('s2')).toEqual(['s3']);
  });
  it('a card with no legal target is played with no effect', () => {
    const g = start(2, { 'hand@s1': ['rank-4', 'rank-1'], 'hand@s2': ['rank-1'], deck: ['rank-2'] });
    g.play('s1', 'rank-4').play('s2', 'rank-1');
    // No target and no guess: the turn passes straight back to s1.
    expect(g.prompt('s1')).toBeDefined();
    expect(g.status('s1')).toBe('active');
  });
});

describe('rank 5: discard and draw', () => {
  it('targeting yourself is allowed, and discarding rank 8 puts you out', () => {
    const g = start(2, { 'hand@s1': ['rank-5', 'rank-8'], 'hand@s2': ['rank-1'] });
    g.play('s1', 'rank-5');
    expect(g.options('s1')).toEqual(['s1', 's2']);
    g.play('s1', 's1');
    expect(g.counter('tokens', 's2')).toBe(1);
  });
  it('with an empty deck the target takes the set-aside card', () => {
    const g = start(2, { 'hand@s1': ['rank-5', 'rank-1'], 'hand@s2': ['rank-2'], aside: ['rank-6'] });
    // Empty the deck into the box so the draw must come from the set-aside card.
    g.rig((s) => {
      for (const id of s.zones.deck.items) {
        s.zones.box.items.push(id);
        s.where[id] = 'box';
      }
      s.zones.deck.items = [];
    });
    g.play('s1', 'rank-5').play('s1', 's2');
    // The deck is empty, so the round ends straight after; the log shows the draw came from the set-aside card.
    const drew = g.state.log.find((e) => e.op === 'move' && e.data.from === 'aside' && e.data.to === 'hand@s2');
    expect(drew?.data.slot).toBe('rank-6');
  });
});

describe('rank 6: trade hands', () => {
  it('swaps the two remaining cards', () => {
    const g = start(2, { 'hand@s1': ['rank-6', 'rank-1'], 'hand@s2': ['rank-4'] });
    g.play('s1', 'rank-6').play('s1', 's2');
    expect(g.slots('hand@s1')).toEqual(['rank-4']);
    expect(g.slots('hand@s2')[0]).toBe('rank-1'); // plus the card s2 has drawn since
  });
});

describe('rank 7: forced discard (R5)', () => {
  it('must be played when held with rank 5 or 6', () => {
    expect(start(2, { 'hand@s1': ['rank-7', 'rank-6'], 'hand@s2': ['rank-1'] }).options('s1')).toEqual(['rank-7']);
    expect(start(2, { 'hand@s1': ['rank-7', 'rank-5'], 'hand@s2': ['rank-1'] }).options('s1')).toEqual(['rank-7']);
  });
  it('is optional otherwise', () => {
    expect(start(2, { 'hand@s1': ['rank-7', 'rank-8'], 'hand@s2': ['rank-1'] }).options('s1').sort()).toEqual(['rank-7', 'rank-8']);
  });
});

describe('rank 8', () => {
  it('playing it puts you out', () => {
    const g = start(2, { 'hand@s1': ['rank-8', 'rank-1'], 'hand@s2': ['rank-1'] });
    g.play('s1', 'rank-8');
    expect(g.counter('tokens', 's2')).toBe(1);
  });
});

describe('end of a round (R7, R10)', () => {
  it('the last seat standing wins a token and starts the next round', () => {
    const g = start(2, { 'hand@s1': ['rank-1', 'rank-4'], 'hand@s2': ['rank-3'] });
    g.play('s1', 'rank-1').play('s1', 's2').play('s1', 3);
    expect(g.counter('tokens', 's1')).toBe(1);
    expect(g.state.vars.start).toBe('s1');
    expect(g.prompt('s1')).toBeDefined();
  });
  it('when the deck runs out, the highest hand wins, and a full tie gives every tied seat a token', () => {
    const g = start(3, { 'hand@s1': ['rank-4', 'rank-1'], 'hand@s2': ['rank-5'], 'hand@s3': ['rank-5'], deck: ['rank-2', 'rank-2'] });
    // Leave exactly two cards in the deck: s2 and s3 draw them, then the round ends.
    g.rig((s) => {
      for (const id of s.zones.deck.items.slice(0, -2)) {
        s.zones.box.items.push(id);
        s.where[id] = 'box';
      }
      s.zones.deck.items = s.zones.deck.items.slice(-2);
    });
    g.play('s1', 'rank-4'); // s1 protected; s1 holds rank 1, discard total 4
    g.play('s2', 'rank-2').play('s2', 's3'); // s2 looks at s3; s2 holds 5, discard total 2
    g.play('s3', 'rank-2').play('s3', 's2'); // s3 holds 5, discard total 2: deck empty, round over
    expect(g.counter('tokens', 's2')).toBe(1);
    expect(g.counter('tokens', 's3')).toBe(1);
    expect(g.counter('tokens', 's1')).toBe(0);
  });
});

describe('winning the game (R11)', () => {
  it.each([
    [2, 7],
    [3, 5],
    [4, 4],
  ])('with %i seats the game ends at %i tokens', (seats, target) => {
    const r = simulate(pack, { seats, games: 20, seed: 'win' });
    expect(r.failures).toBe(0);
    expect(r.stats.rulesNeverFired).toEqual([]);
    const g = Scenario.given(pack, { seats, seed: 'win-check' });
    let guard = 0;
    while (!g.session.over && guard++ < 2000) {
      const p = g.state.prompts[0];
      g.session.answer({ seat: p.seat, prompt: p.id, choice: p.options[0] });
    }
    const { winners, scores } = g.state.result!;
    for (const w of winners) expect(scores[w]).toBeGreaterThanOrEqual(target);
    for (const [seat, sc] of Object.entries(scores)) if (!winners.includes(seat)) expect(sc).toBeLessThan(target);
  });
});
