import { describe, expect, it } from 'vitest';
import { Scenario } from '@ludidux/referee';
import type { GameState } from '@ludidux/core';
import { maps } from '@ludidux/kit';
import pack, { LAYOUT } from '../pack.js';

const idOf = (s: GameState, slot: string, n = 0) => Object.values(s.components).filter((c) => c.slot === slot)[n].id;
/** Put a figure on a space (test rigging). */
function stand(s: GameState, id: string, x: number, y: number, zone = 'figures') {
  const from = s.zones[s.where[id]];
  from.items.splice(from.items.indexOf(id), 1);
  s.zones[zone].items.push(id);
  s.where[id] = zone;
  s.pos[id] = [x, y];
}
const posOf = (g: Scenario, slot: string, n = 0) => g.state.pos[idOf(g.state, slot, n)];
const fresh = (seats = 2) => Scenario.given(pack, { seats, seed: 'rooms' });

describe('three rooms: setup and the map (R1)', () => {
  it('lays the three tiles and the heroes for the player count; monsters wait for the door', () => {
    const g = fresh(2);
    expect(g.slots('map')).toEqual(['tile-1', 'tile-2', 'tile-3']);
    expect(g.slots('figures')).toEqual(['hero-1', 'hero-2']);
    expect(g.slots('overlays')).toEqual(['rubble']);
    expect(g.slots('box').filter((x) => x === 'brute' || x === 'shooter').length).toBe(4);
    expect(fresh(4).slots('figures').length).toBe(4);
  });
  it('the layout is sound: no overlaps, every doorway meets a space, every space can be reached', () => {
    const m = maps.fromState({ state: fresh(1).state, pack }, 'map');
    expect(m.spaces.length).toBe(16 + 6 + 16);
    expect(maps.check(m)).toEqual({ overlaps: [], nowhere: [], blocked: [], unreachable: [] });
    expect(m.doors.map((d) => d.key)).toEqual(['6,1|7,1']);
    expect(LAYOUT.tiles.length).toBe(3);
  });
});

describe('three rooms: a round', () => {
  it('pace sets the order: a fast hero acts before a slow one (R2, R3)', () => {
    const g = fresh(2);
    g.play('s1', 'slow').play('s2', 'fast');
    expect(g.prompt('s2')?.label).toBe('move');
    expect(g.prompt('s1')).toBeUndefined();
  });
  it('a hero moves within its allowance; walls between tiles stop it, the doorway lets it through (R4)', () => {
    const g = fresh(1).rig((s) => stand(s, idOf(s, 'hero-1'), 3, 2));
    g.play('s1', 'fast');
    const opts = g.options('s1') as string[];
    expect(opts[0]).toBe('3,2'); // staying put comes first
    expect(opts).not.toContain('4,2'); // wall: the tiles join only at the doorway
    expect(opts).toContain('4,1'); // through the doorway: up then across
    g.play('s1', '4,1');
    expect(posOf(g, 'hero-1')).toEqual([4, 1]);
  });
  it('with no one to attack, a hero next to the closed door opens it and the far room fills (R6)', () => {
    const g = fresh(2).rig((s) => stand(s, idOf(s, 'hero-1'), 6, 1));
    g.play('s1', 'fast').play('s2', 'slow');
    g.play('s1', '6,1');
    expect(g.state.vars.mapOpen).toEqual(['6,1|7,1']);
    expect(g.slots('figures').filter((x) => x === 'brute' || x === 'shooter').sort()).toEqual(['brute', 'shooter']);
  });
  it('monsters go for the hero they can reach soonest and hit it (R7, R8, R9)', () => {
    const g = fresh(2).rig((s) => {
      stand(s, idOf(s, 'hero-1'), 4, 1);
      stand(s, idOf(s, 'hero-2'), 0, 3);
      stand(s, idOf(s, 'brute'), 6, 1);
      s.vars.mapOpen = ['6,1|7,1'];
    });
    // Both heroes slow (60): the brute (50) acts first, steps next to hero-1 and hits it for 2.
    g.play('s1', 'slow').play('s2', 'slow');
    expect(posOf(g, 'brute')).toEqual([5, 1]);
    expect(g.state.components[idOf(g.state, 'hero-1')].marks?.wound).toBe(2);
    // hero-1 (melee, next to the brute) must attack it.
    g.play('s1', '4,1');
    expect(g.prompt('s1')?.label).toBe('attack');
    g.play('s1', 'brute');
    expect(g.state.components[idOf(g.state, 'brute')].marks?.wound).toBe(2);
  });
  it('a shooter needs sight: the pillar hides a hero behind it (R8)', () => {
    const g = fresh(1).rig((s) => {
      stand(s, idOf(s, 'hero-1'), 8, 1);
      stand(s, idOf(s, 'shooter'), 10, 1);
      s.vars.mapOpen = ['6,1|7,1'];
    });
    g.play('s1', 'slow');
    // The shooter (30) cannot see past the pillar at 9,1, so it moves until it can, and shoots.
    const at = posOf(g, 'shooter');
    expect(at).not.toEqual([10, 1]);
    expect(g.state.components[idOf(g.state, 'hero-1')].marks?.wound).toBe(1);
  });
  it('the heroes win once the door is open and no monster is left (R10)', () => {
    const g = fresh(1).rig((s) => {
      stand(s, idOf(s, 'hero-1'), 9, 2);
      stand(s, idOf(s, 'brute'), 10, 2);
      s.components[idOf(s, 'brute')].marks = { wound: 2 };
      s.vars.mapOpen = ['6,1|7,1'];
    });
    g.play('s1', 'fast').play('s1', '9,2').play('s1', 'brute');
    expect(g.state.result?.winners).toEqual(['s1']);
  });
});
