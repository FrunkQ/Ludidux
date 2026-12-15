// Held-back scenarios: written from the rulebook and the answer key, never
// shown to a builder model. They run at the end of a pipeline run only.
import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import type { GameState } from '@ludidux/core';
import pack from '../pack.js';

function free(s: GameState, slot: string): string {
  return [...s.zones.bag.items, ...s.zones.box.items].find((x) => s.components[x].slot === slot)!;
}
function relocate(s: GameState, id: string, zone: string, pos?: number[]) {
  const from = s.zones[s.where[id]];
  from.items.splice(from.items.indexOf(id), 1);
  s.zones[zone].items.push(id);
  s.where[id] = zone;
  if (pos) s.pos[id] = pos;
  else delete s.pos[id];
}
const deal = (g: Scenario, slot: string) =>
  g.rig((s) => {
    for (const id of [...s.zones.current.items]) relocate(s, id, 'bag');
    relocate(s, free(s, slot), 'current');
  });

describe('held back: seventy-two-tiles', () => {
  it('A5: a follower may only go on the tile just placed', () => {
    const g = Scenario.given(pack, { seats: 2, seed: 'hb' });
    deal(g, 'tile-u');
    g.play('s1', [1, 0, 1]);
    for (const o of g.options('s1')) if (o !== 'none') expect((o as number[]).slice(0, 2)).toEqual([1, 0]);
  });
  it('A4: a follower in a field stays when the road beside it is finished', () => {
    const g = Scenario.given(pack, { seats: 2, seed: 'hb' });
    g.rig((s) => {
      relocate(s, free(s, 'tile-w'), 'board', [-1, 0, 0]);
      relocate(s, s.zones['supply@s2'].items[0], 'claims', [0, 0, 3]); // the field below the start road
    });
    deal(g, 'tile-w');
    g.play('s1', [1, 0, 0]).play('s1', 'none');
    expect(g.slots('claims')).toEqual(['follower-2']);
  });
});
