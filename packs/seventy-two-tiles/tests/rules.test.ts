import { describe, expect, it } from 'vitest';
import { Scenario, simulate } from '@ludidux/referee';
import type { GameState } from '@ludidux/core';
import { tiles as T } from '@ludidux/kit';
import pack, { COUNTS, TILES } from '../pack.js';

/** Take a free component with this slot out of the bag (or box). */
function free(s: GameState, slot: string): string {
  const id = [...s.zones.bag.items, ...s.zones.box.items].find((x) => s.components[x].slot === slot);
  if (!id) throw new Error(`no free ${slot}`);
  return id;
}
function relocate(s: GameState, id: string, zone: string, pos?: number[]) {
  const from = s.zones[s.where[id]];
  from.items.splice(from.items.indexOf(id), 1);
  s.zones[zone].items.push(id);
  s.where[id] = zone;
  if (pos) s.pos[id] = pos;
  else delete s.pos[id];
}
/** Lay tiles on the board directly (test rigging): at [x, y], turned r quarter turns. */
const lay = (g: Scenario, ...placed: [string, number, number, number][]) =>
  g.rig((s) =>
    placed.forEach(([slot, x, y, r]) => {
      const id = free(s, slot);
      relocate(s, id, 'board', [x, y]);
      if (r) s.components[id].turn = r;
    }),
  );
/** Give the seat to move this tile to place. */
const deal = (g: Scenario, slot: string) =>
  g.rig((s) => {
    for (const id of [...s.zones.current.items]) relocate(s, id, 'bag');
    relocate(s, free(s, slot), 'current');
  });

const fresh = () => Scenario.given(pack, { seats: 2, seed: 'tiles' });

describe('tiles (module data)', () => {
  it('has 72 tiles and every tile covers each port exactly once', () => {
    expect(Object.values(COUNTS).reduce((a, b) => a + b, 0)).toBe(72);
    for (const [slot, t] of Object.entries(TILES)) {
      const ports = t.features.flatMap((f) => f.ports).sort((a, b) => a - b);
      expect(ports, slot).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    }
  });
  it('every side is a wall, a field, or a road between two field halves', () => {
    for (const [slot, t] of Object.entries(TILES)) {
      const kind = (p: number) => t.features.find((f) => f.ports.includes(p))!.kind;
      for (let side = 0; side < 4; side++) {
        const k = [0, 1, 2].map((i) => kind(side * 3 + i)).join('-');
        expect(['city-city-city', 'field-field-field', 'field-road-field'], slot).toContain(k);
      }
    }
  });
  it('rotation and facing ports line up', () => {
    expect(T.rotatePort(0, 1)).toBe(3);
    expect(T.unrotatePort(3, 1)).toBe(0);
    expect(T.facingPort(1)).toBe(7); // north centre meets the south centre of the tile above
    expect(T.facingPort(3)).toBe(11); // east side, top half meets the west side, top half
  });
});

describe('placing tiles (R1, R2)', () => {
  it('starts with the start tile on the board and asks the first seat to place a tile', () => {
    const g = fresh();
    expect(g.slots('board')).toEqual(['tile-start']);
    expect(g.prompt('s1')?.label).toBe('place-tile');
  });
  it('only offers places where every touching side matches', () => {
    const g = fresh();
    deal(g, 'tile-c'); // walls on all sides: can only touch the start tile's wall (north side)
    expect(g.options('s1')).toEqual([[0, -1, 0], [0, -1, 1], [0, -1, 2], [0, -1, 3]]);
  });
});

describe('scoring (R4 to R9)', () => {
  it('a finished road scores 1 a tile for the follower on it, who goes home', () => {
    const g = fresh();
    // Start tile road runs west-east through (0,0). Close it with junctions on both ends.
    lay(g, ['tile-w', -1, 0, 0]);
    deal(g, 'tile-w');
    // tile-w rotated 2: roads N, E, W... we need a road end on its west side; r=0 has roads E,S,W.
    g.play('s1', [1, 0, 0]);
    // Put a follower on the road of the start tile? It is already part of the area; claim the new tile's west road.
    const westRoad = TILES['tile-w'].features.findIndex((f) => f.kind === 'road' && f.ports.includes(10));
    g.play('s1', [1, 0, westRoad]);
    expect(g.counter('score', 's1')).toBe(3);
    expect(g.slots('supply@s1')).toHaveLength(7);
  });
  it('a finished walled area scores 2 a tile for the seat holding it', () => {
    const g = fresh();
    // s2 already holds the start tile's wall with a follower; s1 closes it with a shielded cap and joins with nothing.
    g.rig((s) => relocate(s, s.zones['supply@s2'].items[0], 'claims', [0, 0, 0]));
    deal(g, 'tile-e');
    g.play('s1', [0, -1, 2]); // wall facing south, closing the start tile's wall
    g.play('s1', 'none');
    expect(g.counter('score', 's2')).toBe(4);
    expect(g.counter('score', 's1')).toBe(0);
  });
  it('a follower cannot join an area someone already holds', () => {
    const g = fresh();
    g.rig((s) => relocate(s, s.zones['supply@s2'].items[0], 'claims', [0, 0, 1])); // start tile road
    deal(g, 'tile-u');
    g.play('s1', [1, 0, 1]); // straight road continuing east
    const roadIdx = TILES['tile-u'].features.findIndex((f) => f.kind === 'road');
    expect(g.options('s1')).not.toContainEqual([1, 0, roadIdx]);
    expect(g.options('s1')).toContainEqual([1, 0, 1]);
  });
  it('a surrounded cloister scores 9', () => {
    const g = fresh();
    // Cloister at (0,1) south of the start tile, then fill the ring around it.
    lay(g, ['tile-b', 0, 1, 0], ['tile-u', -1, 0, 0], ['tile-u', 1, 0, 0], ['tile-u', -1, 1, 0], ['tile-v', 1, 1, 0], ['tile-u', -1, 2, 0], ['tile-u', 0, 2, 0]);
    g.rig((s) => relocate(s, s.zones['supply@s1'].items[0], 'claims', [0, 1, 0]));
    deal(g, 'tile-v');
    // The last ring cell is (1,2): a curve turned to meet the road above it.
    const spot = (g.prompt('s1')!.options as number[][]).find((o) => o[0] === 1 && o[1] === 2);
    expect(spot).toBeDefined();
    g.play('s1', spot!);
    g.play('s1', 'none');
    expect(g.counter('score', 's1')).toBe(9);
  });
  it('seats tied for most followers in an area all score it in full', () => {
    const g = fresh();
    lay(g, ['tile-w', -1, 0, 0], ['tile-u', 2, 0, 1], ['tile-w', 3, 0, 0]);
    g.rig((s) => {
      relocate(s, s.zones['supply@s2'].items[0], 'claims', [0, 0, 1]); // start tile road
      relocate(s, s.zones['supply@s1'].items[0], 'claims', [2, 0, 0]); // the straight road at (2,0)
    });
    deal(g, 'tile-u');
    g.play('s1', [1, 0, 1]).play('s1', 'none');
    expect([g.counter('score', 's1'), g.counter('score', 's2')]).toEqual([5, 5]);
  });
  it('at the end a field scores 3 for each finished walled area it touches', () => {
    const g = fresh();
    lay(g, ['tile-e', 0, -1, 2]); // closes the start tile's wall
    g.rig((s) => {
      relocate(s, s.zones['supply@s2'].items[0], 'claims', [0, 0, 2]); // field between the wall and the road
    });
    deal(g, 'tile-u');
    // Last tile: the game ends after it.
    g.rig((s) => {
      for (const id of [...s.zones.bag.items]) relocate(s, id, 'unplayable');
    });
    g.play('s1', [0, 1, 1]).play('s1', 'none');
    expect(g.state.result).not.toBeNull();
    expect(g.counter('score', 's2')).toBe(3);
  });
  it('rules all fire over a batch of games, with no failures', () => {
    const r = simulate(pack, { seats: 3, games: 20, seed: 'cover' });
    expect(r.failures).toBe(0);
    // Random bots almost never surround a claimed cloister (R6); its own test above covers it.
    expect(r.stats.rulesNeverFired.filter((x) => x !== 'R6')).toEqual([]);
  });
});
