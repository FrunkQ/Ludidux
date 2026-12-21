// Rule pack ldx.three-rooms: a small original dungeon game of our own, written to
// prove the maps helpers (map tiles joined at doorways, line of sight, a turn order
// that includes monsters, a first focus-and-path rule). Rules in our own words in
// docs/games/three-rooms.md. Co-operative: 1 to 4 heroes against the monsters.
//
// Three map tiles: a start room, a corridor, and a far room behind a closed door
// with a pillar (blocks movement and sight) and rubble (costs 2 to enter). Each
// round every hero picks a pace (fast: acts early, moves 2; slow: acts late,
// moves 4). Heroes and monsters then act in initiative order (heroes first on a
// tie). A hero moves, then attacks a monster in reach, or else opens a closed door
// next to them, which fills the far room with monsters (more with 3 or 4 heroes).
// A monster goes for the hero it can attack after the fewest moves, moves up to
// its allowance and attacks if it can. Wounds equal to a figure's health take it
// out. The heroes win when the door is open and no monster is left; they lose if
// every hero falls, or when round 15 ends.

import {
  $, R, actors, add, and, cards, chooseComponent, clockwise, chooseOption, counter, definePack, eachSeat, endGame, eq, filter, first,
  ge, has, isEmpty, neg, let_, list, loop, maps, mark, marksOf, move, mul, not, prompt, prop, seats, seq, sortBy, when, zone, zoneOf, adjust,
  type Comp, type ComponentDef, type E, type GamePack, type List, type Seat, type SpaceDef, type Stmt,
} from '@ludidux/kit';

const E_ = 1; // sides: 0 north, 1 east, 2 south, 3 west

/** A w x h tile of square spaces, with printed sides and props by "x,y". */
function tile(slot: string, w: number, h: number, sides: Record<string, Record<number, string>>, props: Record<string, Record<string, number>> = {}): ComponentDef {
  const spaces: SpaceDef[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = `${x},${y}`;
      spaces.push({ at: [x, y], ...(sides[k] ? { sides: sides[k] } : {}), ...(props[k] ? { props: props[k] } : {}) });
    }
  return { slot, type: 'tile', count: 1, shape: 'polyomino', cells: spaces.map((s) => s.at), spaces, zone: 'box', rule: 'R1' };
}

export const TILES: ComponentDef[] = [
  tile('tile-1', 4, 4, { '3,1': { [E_]: 'doorway' } }),
  tile('tile-2', 3, 2, { '2,0': { [E_]: 'door' } }),
  tile('tile-3', 4, 4, {}, { '2,1': { obstacle: 1, blocksSight: 1 } }),
];

/** The scenario, as the map layout editor saves it. */
export const LAYOUT: maps.Layout = {
  grid: 'square',
  tiles: [
    { slot: 'tile-1', at: [0, 0] },
    { slot: 'tile-2', at: [4, 1] },
    { slot: 'tile-3', at: [7, 0] },
  ],
  pieces: [
    { slot: 'hero-1', at: [0, 0] },
    { slot: 'hero-2', at: [0, 1], players: [2, 3, 4] },
    { slot: 'hero-3', at: [0, 2], players: [3, 4] },
    { slot: 'hero-4', at: [0, 3], players: [4] },
    { slot: 'rubble', at: [8, 2], zone: 'overlays' },
    { slot: 'brute', at: [10, 1], group: 'far-room' },
    { slot: 'shooter', at: [10, 3], group: 'far-room' },
    { slot: 'brute', at: [10, 0], group: 'far-room', players: [3, 4] },
    { slot: 'shooter', at: [9, 3], group: 'far-room', players: [3, 4] },
  ],
};

const M = maps.define({ zone: 'map', figures: ['figures'], overlays: ['overlays'], layout: LAYOUT });

const ROUNDS = 15;
const HEROES = 1, MONSTERS = 2;
const MELEE = { range: 1 }, RANGED = { range: 3, sight: true };

const onMap = cards(zone('figures'));
const sideIs = (n: number) => filter(cards(zone('figures')), (c) => eq(prop(c, 'side'), n));
const heroes = sortBy(sideIs(HEROES), (c) => prop(c, 'seat'));
const monsters = sideIs(MONSTERS);
const heroOf = (s: E<Seat>) => first(filter(heroes, (c) => eq(actors.seatOf(c), s)));

/** One figure hits another: wounds equal to its damage; at its health it is out. */
const hit = (attacker: E<Comp>, foe: E<Comp>): Stmt =>
  seq(
    R('R9', mark(foe, 'wound', prop(attacker, 'dmg'))),
    R('R9', when(ge(marksOf(foe, 'wound'), prop(foe, 'hp')), move(foe, zone('fallen')))),
  );

/** By the figure's reach: melee (range 1) or ranged (needs sight). */
const byReach = (fig: E<Comp>, melee: Stmt, ranged: Stmt) => when(eq(prop(fig, 'range'), 1), melee, ranged);

const heroTurn = (seat: E<Seat>, hero: E<Comp>): Stmt =>
  seq(
    R('R4', M.move(seat, hero, add(2, mul(marksOf(hero, 'slow'), 2)))),
    byReach(
      hero,
      let_('reach', M.targets(hero, monsters, MELEE)),
      let_('reach', M.targets(hero, monsters, RANGED)),
    ),
    when(
      not(isEmpty($<List<Comp>>('reach'))),
      seq(R('R5', prompt(seat, chooseComponent($<List<Comp>>('reach')), 'foe', { label: 'attack' })), R('R5', hit(hero, $<Comp>('foe')))),
      when(
        not(isEmpty(M.doorsNear(hero))),
        seq(let_('door', first(M.doorsNear(hero))), R('R6', M.openDoor($('door'))), R('R6', M.reveal('far-room'))),
      ),
    ),
  );

const monsterTurn = (mon: E<Comp>): Stmt =>
  seq(
    R('R7', byReach(mon, M.approach(mon, heroes, MELEE, prop(mon, 'move')), M.approach(mon, heroes, RANGED, prop(mon, 'move')))),
    byReach(mon, let_('reach', M.targets(mon, heroes, MELEE)), let_('reach', M.targets(mon, heroes, RANGED))),
    byReach(mon, let_('aim', M.focus(mon, heroes, MELEE)), let_('aim', M.focus(mon, heroes, RANGED))),
    when(
      not(isEmpty($<List<Comp>>('reach'))),
      R('R8', when(has($<List<Comp>>('reach'), $<Comp>('aim')), hit(mon, $<Comp>('aim')), hit(mon, first($<List<Comp>>('reach')) as E<Comp>))),
    ),
  );

const flow: Stmt = seq(
  R('R1', M.setup()),
  loop(
    seq(
      adjust('round', null, 1),
      // Pace: each hero still standing picks fast or slow.
      eachSeat(clockwise(), (s) =>
        when(
          not(isEmpty(filter(heroes, (c) => eq(actors.seatOf(c), s)))),
          seq(
            let_('hero', heroOf(s)),
            R('R2', prompt(s, chooseOption(list('fast', 'slow')), 'pace', { label: 'pace' })),
            mark($<Comp>('hero'), 'slow', neg(marksOf($<Comp>('hero'), 'slow'))),
            when(eq($('pace'), 'slow'), R('R2', mark($<Comp>('hero'), 'slow', 1))),
          ),
        ),
      ),
      // Everyone acts in initiative order: heroes 10 (fast) or 60 (slow), monsters by their card; heroes first on a tie.
      R('R3', actors.round(onMap, {
        key: (a) => add(prop(a, 'init'), mul(marksOf(a, 'slow'), 50)),
        tieKeys: [(a) => prop(a, 'side')],
        skip: (a) => not(eq(zoneOf(a), zone('figures'))),
        seatTurn: heroTurn,
        autoTurn: monsterTurn,
      })),
      when(isEmpty(heroes), R('R11', endGame(list()))),
      when(and(not(isEmpty(M.openDoors())), isEmpty(monsters)), R('R10', endGame(seats()))),
      when(ge(counter('round'), ROUNDS), R('R11', endGame(list()))),
    ),
    { label: 'game' },
  ),
);

const figure = (slot: string, count: number, props: Record<string, number>): ComponentDef => ({ slot, type: 'figure', count, shape: 'piece', props, zone: 'box', rule: 'R1' });

export const threeRooms: GamePack = definePack({
  id: 'ldx.three-rooms',
  version: '0.1.0',
  players: { min: 1, max: 4 },
  rules: [
    { id: 'R1', ref: 'Setup (three tiles, heroes in the start room by player count, rubble in the far room)' },
    { id: 'R2', ref: 'Pace (each round each hero picks fast or slow)' },
    { id: 'R3', ref: 'Turn order (initiative: fast heroes 10, slow 60, monsters by card; heroes first on a tie)' },
    { id: 'R4', ref: 'Hero move (fast 2, slow 4; walls, closed doors, the pillar and monsters stop you; rubble costs 2)' },
    { id: 'R5', ref: 'Hero attack (a monster next to you, or in sight within 3 for a ranged hero)' },
    { id: 'R6', ref: 'Doors (no one to attack and next to a closed door: open it; the far room fills with monsters)' },
    { id: 'R7', ref: 'Monster move (goes for the hero it can attack after the fewest moves, then the nearest, then seat order)' },
    { id: 'R8', ref: 'Monster attack (its focus if it can, else another hero in reach)' },
    { id: 'R9', ref: 'Wounds (wounds equal to health take a figure out)' },
    { id: 'R10', ref: 'Win (the door is open and no monster is left)' },
    { id: 'R11', ref: 'Lose (every hero has fallen, or round 15 ends)' },
  ],
  zones: [
    { name: 'box', shape: 'set', visibility: 'public' },
    { name: 'map', shape: 'grid', visibility: 'public', keep: ['turn'] },
    { name: 'overlays', shape: 'grid', visibility: 'public' },
    { name: 'figures', shape: 'grid', visibility: 'public', keep: ['marks'] },
    { name: 'fallen', shape: 'set', visibility: 'public' },
  ],
  components: [
    ...TILES,
    // Heroes: odd seats fight next to a monster, even seats shoot.
    ...[1, 2, 3, 4].map((n) => figure(`hero-${n}`, 1, { side: HEROES, seat: n, hp: 6, init: 10, dmg: n % 2 ? 2 : 1, range: n % 2 ? 1 : 3 })),
    figure('brute', 2, { side: MONSTERS, seat: 0, hp: 4, init: 50, move: 2, dmg: 2, range: 1 }),
    figure('shooter', 2, { side: MONSTERS, seat: 0, hp: 2, init: 30, move: 2, dmg: 1, range: 3 }),
    { slot: 'rubble', type: 'overlay', count: 1, shape: 'token', props: { cost: 2 }, zone: 'box', rule: 'R1' },
  ],
  cooperative: true,
  counters: [{ name: 'round', kind: 'bookkeeping', initial: 0, min: 0, max: ROUNDS }],
  vars: [...M.vars],
  flow,
  hooks: M.hooks,
});
export default threeRooms;
