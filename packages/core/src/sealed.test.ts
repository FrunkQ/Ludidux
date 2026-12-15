import { describe, expect, it } from 'vitest';
import { canonical, keyedInt } from '@ludidux/graph';
import eightRanks from '../../../packs/eight-ranks/pack.js';
import hundredFour from '../../../packs/hundred-four/pack.js';
import { Runtime, applyAnswer, canSee, determinize, legalAnswers, newGame, run, seal, unseal, view, type GamePack, type GameState } from './index.js';

const noLog = (v: ReturnType<typeof view>) => ({ ...v, log: [] });

/** Play random games and call check at every position. */
function walk(pack: GamePack, seats: number, games: number, check: (rt: Runtime, s: GameState) => void) {
  const rt = new Runtime(pack);
  for (let g = 0; g < games; g++) {
    const s = newGame(rt, `sealed-${g}`, seats);
    run(rt, s);
    for (let step = 0; !s.result && step < 400; step++) {
      check(rt, s);
      const seat = s.prompts[0].seat;
      const legal = legalAnswers(s, seat);
      applyAnswer(rt, s, legal[keyedInt(`pick-${g}`, 'a', step, legal.length)]);
    }
  }
}

describe.each([
  ['eight-ranks', eightRanks, 4, 12],
  ['hundred-four', hundredFour, 4, 3],
] as const)('sealed state: %s', (_name, pack, seats, games) => {
  it('holds nothing the seat may not see', () => {
    walk(pack, seats, games, (rt, s) => {
      for (const seat of s.seats) {
        const { state } = seal(rt, s, seat);
        expect(state.seed).toBe('');
        for (const [id, c] of Object.entries(state.components)) {
          if (/^x\d+$/.test(id)) expect(c.slot === '' && Object.keys(c.props).length === 0).toBe(true);
          else expect(canSee(s, seat, id)).toBe(true);
        }
        for (const p of state.prompts) if (p.seat !== seat) expect(p.options).toEqual([]);
      }
    });
  });

  it('does not change when hidden information changes (no leaks through ids in the flow)', () => {
    walk(pack, seats, games, (rt, s) => {
      for (const seat of s.seats) {
        const a = canonical(seal(rt, s, seat).state);
        const b = canonical(seal(rt, determinize(s, seat, 'other world'), seat).state);
        expect(b).toBe(a);
      }
    });
  });

  it('unseals into a runnable game that shows the seat exactly its view', () => {
    walk(pack, seats, games, (rt, s) => {
      for (const seat of s.seats) {
        const u = unseal(rt, seal(rt, s, seat), 'phone');
        expect(noLog(view(rt, u, seat))).toEqual(noLog(view(rt, s, seat)));
        // The phone can play its own legal moves forward on its copy.
        for (const a of legalAnswers(u, seat)) applyAnswer(rt, structuredClone(u), a);
      }
    });
  });
});
