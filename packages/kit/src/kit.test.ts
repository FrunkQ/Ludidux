import { describe, expect, it } from 'vitest';
import {
  $, add, brk, cards, definePack, endGame, eq, lintPack, loop, move, prompt, chooseComponent, seats, seq, top, zone,
  type Comp, type GamePack, type Seat,
} from './index.js';

const base = (flow: GamePack['flow'], extra: Partial<GamePack> = {}): GamePack => ({
  id: 'ldx.test',
  version: '0.0.1',
  players: { min: 2, max: 2 },
  rules: [{ id: 'R1', ref: 'p.1' }],
  zones: [
    { name: 'deck', shape: 'stack', visibility: 'hidden' },
    { name: 'hand', shape: 'set', visibility: 'owner', perSeat: true },
  ],
  components: [{ slot: 'card-1', type: 'card', count: 3, zone: 'deck', props: { value: 1 } }],
  flow,
  ...extra,
});

const codes = (p: GamePack) => lintPack(p).filter((i) => i.level === 'error').map((i) => i.code);

describe('Kit lints', () => {
  it('accepts a well-formed pack', () => {
    const p = base(seq(move(top(zone('deck')), zone('hand', $<Seat>('seat'))), endGame(seats())));
    // $seat is bound by the engine only inside seat loops; here we bind it explicitly for the lint.
    expect(codes(p)).toEqual([]);
  });
  it('catches a loop that can never end', () => {
    expect(codes(base(seq(loop(move(top(zone('deck')), zone('deck'))), endGame(seats()))))).toContain('loop-no-exit');
  });
  it('accepts a loop with a matching break', () => {
    expect(codes(base(seq(loop(brk('x'), { label: 'x' }), endGame(seats()))))).toEqual([]);
  });
  it('catches unknown zones and missing seats on per-seat zones', () => {
    const c = codes(base(seq(move(top(zone('nowhere')), zone('hand')), endGame(seats()))));
    expect(c).toContain('unknown-zone');
    expect(c).toContain('zone-needs-seat');
  });
  it('catches names that are never bound', () => {
    expect(codes(base(seq(move($<Comp>('mystery'), zone('deck')), endGame(seats()))))).toContain('unbound-name');
  });
  it('catches a flow with no end', () => {
    expect(codes(base(seq()))).toContain('no-end');
  });
  it('catches unknown rule ids and warns on unencoded rules', () => {
    const p = base(seq({ ...endGame(seats()), rule: 'R9' }));
    expect(codes(p)).toContain('unknown-rule');
    expect(lintPack(p).some((i) => i.code === 'rule-not-encoded')).toBe(true);
  });
  it('warns when a component prop looks like printed text', () => {
    const p = base(endGame(seats()), { components: [{ slot: 'x', type: 'card', count: 1, props: { name: 'Some Card Title' } }] });
    expect(lintPack(p).some((i) => i.code === 'raw-rules-only')).toBe(true);
  });
  it('definePack throws on errors', () => {
    expect(() => definePack(base(seq()))).toThrow(/no-end/);
  });
  it('prompts bind names for later blocks', () => {
    const p = base(seq(prompt($<Seat>('seat'), chooseComponent(cards(zone('deck'))), 'pick'), move($<Comp>('pick'), zone('deck')), endGame(seats())));
    expect(codes(p)).toEqual([]);
  });
});

describe('Kit types', () => {
  it('refuse a seat where a number belongs', () => {
    // @ts-expect-error a list of seats is not a number
    add(seats(), 1);
    // @ts-expect-error a seat is not a number
    eq(add(1, 2), $<Seat>('seat'));
    expect(true).toBe(true);
  });
});
