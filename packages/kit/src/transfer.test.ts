import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import { $, adjust, chooseOption, counter, definePack, endGame, eq, lintPack, list, lit, prompt, seats, seq, setCounter, top, transfer, when, zone, type E, type GamePack, type Seat } from './index.js';

const S = (s: string) => lit(s) as unknown as E<Seat>;

const pack = (flow: GamePack['flow'], counters: GamePack['counters']): GamePack => ({
  id: 'ldx.transfer-test',
  version: '0.0.1',
  players: { min: 2, max: 2 },
  rules: [{ id: 'R1', ref: 'p.1' }],
  zones: [{ name: 'deck', shape: 'stack', visibility: 'hidden' }],
  components: [{ slot: 'card-1', type: 'card', count: 1, zone: 'deck' }],
  counters,
  flow,
});
const coins: GamePack['counters'] = [
  { name: 'coins', perSeat: true, initial: 3, min: 0, supply: 'bank' },
  { name: 'bank', initial: 5, min: 0 },{ name: 'debt', perSeat: true },
  { name: 'vp', perSeat: true },
  { name: 'round', kind: 'bookkeeping' },
];
const play = (flow: GamePack['flow']) => Scenario.given(definePack(pack(seq(flow, endGame(seats())), coins)), { seats: 2 });

describe('transfer: every quantity comes from somewhere and goes somewhere', () => {
  it('moves an amount between seats, from the supply and to nowhere, in one step each', () => {
    const g = play(seq(transfer(2, 'coins', S('s1'), S('s2')), transfer(4, 'coins', 'supply', S('s1')), transfer(5, 'vp', 'nowhere', S('s2'))));
    expect([g.counter('coins', 's1'), g.counter('coins', 's2'), g.counter('bank'), g.counter('vp', 's2')]).toEqual([5, 5, 1, 5]);
  });
  it('when the source has too little: nothing moves by default, partial moves what there is', () => {
    expect(play(transfer(9, 'coins', S('s1'), S('s2'))).counter('coins', 's1')).toBe(3);
    const g = play(transfer(9, 'coins', S('s1'), 'supply', 'partial'));
    expect([g.counter('coins', 's1'), g.counter('bank')]).toEqual([0, 8]);
    expect(play(transfer(9, 'coins', 'supply', S('s1'))).counter('coins', 's1')).toBe(3);
  });
  it('a test names a refusal in its own word: "keep" takes the only refusal option ("no")', () => {
    const offer = seq(prompt(S('s2'), chooseOption(list(lit('pay'), lit('no'))), 'answer'), when(eq($('answer') as never, lit('pay') as never), transfer(2, 'coins', S('s2'), S('s1'))));
    expect(play(offer).play('s2', 'keep').counter('coins', 's2')).toBe(3);
    expect(play(offer).play('s2', 'pay').counter('coins', 's2')).toBe(1);
  });
  it('a counter without a min may go below zero (debts, penalties)', () => {
    expect(play(transfer(4, 'debt', S('s1'), 'nowhere')).counter('debt', 's1')).toBe(-4);
  });
  it('an amount can be any expression, such as everything a seat holds', () => {
    expect(play(transfer(counter('coins', S('s1')), 'coins', S('s1'), 'nowhere')).counter('coins', 's1')).toBe(0);
  });
  it('the lint asks for transfer on quantities and leaves bookkeeping counters alone', () => {
    const issues = lintPack(pack(seq(adjust('coins', S('s1'), 1), setCounter('round', null, 2), transfer(1, 'round', 'nowhere', 'supply'), endGame(seats())), coins));
    expect(issues.filter((i) => i.code === 'counter-needs-transfer' && i.level === 'error').length).toBe(1);
    expect(issues.some((i) => i.code === 'transfer-bookkeeping')).toBe(true);
  });
  it('moves tokens onto and off a component (a pile on a card or space)', () => {
    const g = play(seq(transfer(2, 'coins', S('s1'), { on: top(zone('deck')), mark: 'coin' }), transfer(1, 'coins', { on: top(zone('deck')), mark: 'coin' }, S('s2'))));
    expect([g.counter('coins', 's1'), g.counter('coins', 's2')]).toEqual([1, 4]);
  });
});
