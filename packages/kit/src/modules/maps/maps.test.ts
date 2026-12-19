import { describe, expect, it } from 'vitest';
import type { ComponentDef, SpaceDef } from '@ludidux/core';
import { approach, check, focus, moves, passes, sight, steps, stitch, turnCell, type PlacedTile } from './index.js';

/** A w x h room of square spaces, with printed sides by "x,y". */
function room(slot: string, w: number, h: number, sides: Record<string, Record<number, string>> = {}, props: Record<string, Record<string, number>> = {}): ComponentDef {
  const spaces: SpaceDef[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) spaces.push({ at: [x, y], ...(sides[`${x},${y}`] ? { sides: sides[`${x},${y}`] } : {}), ...(props[`${x},${y}`] ? { props: props[`${x},${y}`] } : {}) });
  return { slot, type: 'tile', count: 1, shape: 'polyomino', spaces };
}
const put = (def: ComponentDef, at: [number, number], turn = 0, side = 0): PlacedTile => ({ id: def.slot, slot: def.slot, def, at, turn, side });
const E = 1, S = 2, W = 3;

describe('map tiles joined at doorways', () => {
  const a = room('a', 3, 2, { '2,0': { [E]: 'door' } });
  const b = room('b', 2, 2);
  const m = stitch([put(a, [0, 0]), put(b, [3, 0])]);
  const at = (x: number, y: number) => m.cellAt([x, y]);

  it('stitches spaces in reading order and joins only at the door', () => {
    expect(m.spaces.length).toBe(10);
    expect(m.spaces.map((s) => s.name).slice(0, 5)).toEqual(['0,0', '1,0', '2,0', '3,0', '4,0']);
    expect(m.link(at(2, 0), E)).toBe('door');
    expect(m.link(at(2, 1), E)).toBe('wall');
    expect(m.link(at(0, 0), E)).toBe('open');
    expect(m.link(at(0, 0), W)).toBe('edge');
    expect(m.doors.map((d) => d.key)).toEqual(['2,0|3,0']);
  });

  it('a closed door stops movement; an open one lets it through', () => {
    expect(passes(m, at(2, 0), E, 'move')).toBe(false);
    const shut = moves(m, [], at(0, 0), { max: 9 });
    expect(shut.has(at(3, 0))).toBe(false);
    const open = moves(m, [], at(0, 0), { max: 9, open: new Set(['2,0|3,0']) });
    expect(open.get(at(4, 1))).toBe(5);
  });

  it('border: open joins plain edges along the whole side', () => {
    const o = stitch([put(a, [0, 0]), put(b, [3, 0])], { border: 'open' });
    expect(o.link(o.cellAt([2, 1]), E)).toBe('open');
  });

  it('a door that starts open is a pack kind change', () => {
    const o = stitch([put(a, [0, 0]), put(b, [3, 0])], { kinds: { door: { move: true, sight: true } } });
    expect(o.doors).toEqual([]);
    expect(moves(o, [], o.cellAt([0, 0]), { max: 3 }).has(o.cellAt([3, 0]))).toBe(true);
  });

  it('turns a tile clockwise about its origin, sides and all', () => {
    expect(turnCell('square', [1, 0], 1)).toEqual([0, 1]);
    expect(turnCell('hex', [1, 0], 1)).toEqual([0, 1]);
    expect(turnCell('hex', [1, 0], 6)).toEqual([1, 0]);
    // The door on a's east side faces south after one turn: (2,0) -> (0,2).
    const t = stitch([put(a, [0, 0], 1)]);
    expect(t.cellAt([0, 2])).toBeGreaterThanOrEqual(0);
    expect(t.spaces[t.cellAt([0, 2])].sides[S]).toBe('door');
  });

  it('checks a layout: overlaps, doorways to nowhere, doorways into a wall, cut-off spaces', () => {
    expect(check(stitch([put(a, [0, 0]), put(b, [2, 0])])).overlaps.length).toBe(2);
    expect(check(stitch([put(a, [0, 0])])).nowhere).toEqual(['2,0 e']);
    const walled = room('w', 2, 2, { '0,0': { [W]: 'wall' } });
    const c = check(stitch([put(a, [0, 0]), put(walled, [3, 0])]));
    expect(c.blocked).toEqual(['2,0 e']);
    expect(c.unreachable.length).toBe(4);
    expect(check(m)).toEqual({ overlaps: [], nowhere: [], blocked: [], unreachable: [] });
  });

  it('back side spaces replace the front ones when flipped', () => {
    const two: ComponentDef = { ...room('t', 1, 1), back: { spaces: [{ at: [0, 0] }, { at: [1, 0] }] } };
    expect(stitch([put(two, [0, 0], 0, 1)]).spaces.length).toBe(2);
  });
});

describe('line of sight and range', () => {
  // A 5 x 3 room with a pillar in the middle that blocks sight.
  const r = room('r', 5, 3, {}, { '2,1': { blocksSight: 1, obstacle: 1 } });
  const m = stitch([put(r, [0, 0])]);
  const at = (x: number, y: number) => m.cellAt([x, y]);
  const blocks = (c: number) => (m.spaces[c].props.blocksSight ?? 0) > 0;

  it('a pillar blocks a straight line; corners can see round it', () => {
    expect(sight(m, { blocks }).sees(at(0, 1), at(4, 1))).toBe(false);
    expect(sight(m, { blocks }).sees(at(0, 0), at(4, 0))).toBe(true);
    expect(sight(m, { blocks, from: 'corners' }).sees(at(1, 1), at(3, 1))).toBe(true);
    expect(sight(m, { blocks, from: 'corners', grazing: 'blocks' }).sees(at(1, 1), at(3, 1))).toBe(false);
  });

  it('a line through a pillar corner to corner is blocked; a line through a wall joint is blocked', () => {
    expect(sight(m, { blocks, from: 'corners' }).sees(at(1, 0), at(3, 2))).toBe(true); // corner lines go round
    expect(sight(m, { blocks }).sees(at(1, 0), at(3, 2))).toBe(false); // centre line passes through the pillar's middle
    const w = room('w', 4, 2, { '1,0': { [E]: 'wall' }, '1,1': { [E]: 'wall' } });
    const t = stitch([put(w, [0, 0])]);
    expect(sight(t).sees(t.cellAt([0, 0]), t.cellAt([3, 1]))).toBe(false);
    expect(sight(t, { from: 'corners' }).sees(t.cellAt([0, 0]), t.cellAt([3, 1]))).toBe(false);
  });

  it('walls block, closed doors block, open doors let sight through', () => {
    const a = room('a', 3, 2, { '2,0': { [E]: 'door' } });
    const b = room('b', 2, 2);
    const t = stitch([put(a, [0, 0]), put(b, [3, 0])]);
    const c = (x: number, y: number) => t.cellAt([x, y]);
    expect(sight(t).sees(c(0, 0), c(4, 0))).toBe(false);
    expect(sight(t, { open: new Set(['2,0|3,0']) }).sees(c(0, 0), c(4, 0))).toBe(true);
    expect(sight(t, { open: new Set(['2,0|3,0']) }).sees(c(0, 1), c(4, 1))).toBe(false);
    expect(steps(t, c(0, 1), c(4, 1), { open: new Set(['2,0|3,0']) })).toBe(6);
    expect(steps(t, c(0, 1), c(4, 1), { through: 'walls' })).toBe(4);
    expect(steps(t, c(0, 1), c(4, 1))).toBe(Infinity);
  });

  it('hex tiles: neighbours, walls and sight on hexes', () => {
    const hexes: ComponentDef = { slot: 'h', type: 'tile', count: 1, grid: 'hex', shape: 'polyomino', spaces: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1]].map(([q, r]) => ({ at: [q, r] as [number, number] })) };
    const h = stitch([put(hexes, [0, 0])]);
    expect(h.grid).toBe('hex');
    expect(moves(h, [], h.cellAt([0, 0]), { max: 1 }).size).toBe(3); // itself, (1,0), (0,1)
    expect(sight(h).sees(h.cellAt([0, 0]), h.cellAt([2, 0]))).toBe(true);
    expect(steps(h, h.cellAt([0, 1]), h.cellAt([2, 0]))).toBe(2);
  });
});

describe('figures moving and hunting', () => {
  const r = room('r', 5, 3, {}, { '2,1': { obstacle: 1 } });
  const m = stitch([put(r, [0, 0])]);
  const at = (x: number, y: number) => m.cellAt([x, y]);
  const canEnter = (c: number) => !m.spaces[c].props.obstacle;

  it('friends can be passed but not ended on; enemies block', () => {
    const figs = [{ id: 'me', cell: at(0, 1), side: 1 }, { id: 'pal', cell: at(1, 1), side: 1 }, { id: 'foe', cell: at(1, 0), side: 2 }, { id: 'foe2', cell: at(1, 2), side: 2 }];
    const reach = moves(m, figs, at(0, 1), { max: 2, canEnter });
    expect(reach.has(at(1, 1))).toBe(false);
    expect(reach.has(at(2, 1))).toBe(false); // obstacle
    expect([...reach.keys()].sort((x, y) => x - y)).toEqual([at(0, 0), at(0, 1), at(0, 2)]);
    expect(moves(m, figs, at(0, 1), { max: 2, canEnter, passFriends: false }).size).toBe(3);
    expect(moves(m, figs, at(0, 1), { max: 3, canEnter, over: true }).has(at(2, 0))).toBe(true);
    expect(moves(m, figs, at(0, 1), { max: 3, canEnter }).has(at(2, 0))).toBe(false);
  });

  it('focus: fewest moves to attack, then nearest, then list order; approach moves towards it', () => {
    const monster = { id: 'm', cell: at(4, 1), side: 2 };
    const near = { id: 'h1', cell: at(0, 0), side: 1 }, far = { id: 'h2', cell: at(0, 2), side: 1 };
    const figs = [monster, near, far];
    const f = focus(m, figs, monster.cell, [near.cell, far.cell], { range: 1 }, { canEnter });
    expect(f && f.target).toBe(0); // a tie on moves goes to the first listed
    expect(f!.travel).toBe(4);
    const go = approach(m, figs, monster.cell, [near.cell, far.cell], { range: 1 }, { canEnter, max: 2 });
    expect(go.cell === at(3, 0) || go.cell === at(2, 0) || go.cell === at(4, 0)).toBe(true);
    expect(steps(m, go.cell, f!.goal)).toBe(2);
    // A ranged attacker that already sees a target stays where it is.
    const ranged = approach(m, figs, monster.cell, [near.cell], { range: 5 }, { canEnter, max: 2 });
    expect(ranged.cell).toBe(monster.cell);
  });
});
