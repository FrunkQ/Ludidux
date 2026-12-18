// Rule pack ldx.seventy-two-tiles: a tile-laying game for 2 to 5 seats with 72
// square tiles (roads, walled areas, cloisters, fields) and 7 followers each.
// See the repo README for which published game it fits. Raw rules only: tile
// geometry and scoring numbers under neutral ids (tile-a ... tile-x follow the
// common community reference letters); no names, text or art.
//
// Each tile's edges are data on its component (ComponentDef.edges); placing,
// turning and connected areas come from the Kit tiles module; scoring is in
// script blocks here, because it is specific to this game.

import type { Json } from '@ludidux/graph';
import type { HookApi, Stmt } from '@ludidux/core';
import {
  $, R, best, brk, cards, chooseOption, clockwise, count, counter, definePack, eachSeat, endGame, gt, isEmpty, let_, loop,
  move, ne, not, nth, place, prompt, scriptValue, script, seats, seq, shuffle, top, when, zone, lit, list,
  tiles as T,
  type Comp, type E, type EdgeDef, type List, type Seat,
} from '@ludidux/kit';

// ---------------------------------------------------------------- tiles

const N = [0, 1, 2], E_ = [3, 4, 5], S = [6, 7, 8], W = [9, 10, 11];
const ALL = [...N, ...E_, ...S, ...W];
const city = (ports: number[], shield = false): EdgeDef => ({ kind: 'city', ports, ...(shield ? { props: { shield: 1 } } : {}) });
const road = (...ports: number[]): EdgeDef => ({ kind: 'road', ports });
const field = (ports: number[], borders: number[] = []): EdgeDef => ({ kind: 'field', ports, ...(borders.length ? { borders } : {}) });
const cloister: EdgeDef = { kind: 'cloister', ports: [] };

const D: { features: EdgeDef[] } = { features: [city(N), road(4, 10), field([3, 11], [0]), field([5, 6, 7, 8, 9])] };

/** Each tile's edges and inner features (they go onto the components below). */
export const TILES: Record<string, { features: EdgeDef[] }> = {
  'tile-a': { features: [cloister, road(7), field([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11])] },
  'tile-b': { features: [cloister, field(ALL)] },
  'tile-c': { features: [city(ALL, true)] },
  'tile-d': D,
  'tile-start': D,
  'tile-e': { features: [city(N), field([...E_, ...S, ...W], [0])] },
  'tile-f': { features: [city([...E_, ...W], true), field(N, [0]), field(S, [0])] },
  'tile-g': { features: [city([...E_, ...W]), field(N, [0]), field(S, [0])] },
  'tile-h': { features: [city(N), city(S), field([...E_, ...W], [0, 1])] },
  'tile-i': { features: [city(N), city(E_), field([...S, ...W], [0, 1])] },
  'tile-j': { features: [city(N), road(4, 7), field([5, 6]), field([3, 8, 9, 10, 11], [0])] },
  'tile-k': { features: [city(N), road(7, 10), field([8, 9]), field([3, 4, 5, 6, 11], [0])] },
  'tile-l': { features: [city(N), road(4), road(7), road(10), field([3, 11], [0]), field([5, 6]), field([8, 9])] },
  'tile-m': { features: [city([...N, ...W], true), field([...E_, ...S], [0])] },
  'tile-n': { features: [city([...N, ...W]), field([...E_, ...S], [0])] },
  'tile-o': { features: [city([...N, ...W], true), road(4, 7), field([5, 6]), field([3, 8], [0])] },
  'tile-p': { features: [city([...N, ...W]), road(4, 7), field([5, 6]), field([3, 8], [0])] },
  'tile-q': { features: [city([...N, ...E_, ...W], true), field(S, [0])] },
  'tile-r': { features: [city([...N, ...E_, ...W]), field(S, [0])] },
  'tile-s': { features: [city([...N, ...E_, ...W], true), road(7), field([6], [0]), field([8], [0])] },
  'tile-t': { features: [city([...N, ...E_, ...W]), road(7), field([6], [0]), field([8], [0])] },
  'tile-u': { features: [road(1, 7), field([2, 3, 4, 5, 6]), field([8, 9, 10, 11, 0])] },
  'tile-v': { features: [road(7, 10), field([8, 9]), field([0, 1, 2, 3, 4, 5, 6, 11])] },
  'tile-w': { features: [road(4), road(7), road(10), field([11, 0, 1, 2, 3]), field([5, 6]), field([8, 9])] },
  'tile-x': { features: [road(1), road(4), road(7), road(10), field([2, 3]), field([5, 6]), field([8, 9]), field([11, 0])] },
};

// Counts in the base set (the start tile is a fourth tile-d).
export const COUNTS: Record<string, number> = {
  'tile-a': 2, 'tile-b': 4, 'tile-c': 1, 'tile-d': 3, 'tile-start': 1, 'tile-e': 5, 'tile-f': 2, 'tile-g': 1, 'tile-h': 3,
  'tile-i': 2, 'tile-j': 3, 'tile-k': 3, 'tile-l': 3, 'tile-m': 2, 'tile-n': 3, 'tile-o': 2, 'tile-p': 3, 'tile-q': 1,
  'tile-r': 3, 'tile-s': 2, 'tile-t': 1, 'tile-u': 8, 'tile-v': 9, 'tile-w': 4, 'tile-x': 1,
};

// ---------------------------------------------------------------- script blocks

const seatOf = (api: HookApi, follower: string) => `s${api.prop(follower, 'owner')}`;

/** Followers on the board, by the feature key they stand on. */
function claims(api: HookApi): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const id of api.zoneItems('claims')) {
    const p = api.state.pos[id];
    const k = `${p[0]},${p[1]}#${p[2]}`;
    out.set(k, [...(out.get(k) ?? []), id]);
  }
  return out;
}

const followersIn = (parts: string[], cl: Map<string, string[]>) => parts.flatMap((k) => cl.get(k) ?? []);

/** Seats with the most followers in a set (all tied seats). */
function majority(api: HookApi, followers: string[]): string[] {
  const n = new Map<string, number>();
  for (const f of followers) n.set(seatOf(api, f), (n.get(seatOf(api, f)) ?? 0) + 1);
  const top = Math.max(0, ...n.values());
  return [...n.entries()].filter(([, v]) => v === top && top > 0).map(([s]) => s).sort();
}

const lit_ = (v: Json) => ({ k: 'lit', v }) as const;
const award = (rule: string, seat: string, points: number): Stmt => ({ k: 'adjust', counter: 'score', seat: lit_(seat), by: lit_(points), rule });
const sendHome = (api: HookApi, rule: string, followers: string[]): Stmt[] =>
  followers.map((f) => ({ k: 'move', comps: lit_(f), to: lit_(`supply@${seatOf(api, f)}`), rule }) as Stmt);

const placedTile = (b: Map<string, T.Placed>, api: HookApi, id: string) => {
  const p = api.state.pos[id];
  return b.get(T.key(p[0], p[1]))!;
};

const hooks = {
  /** Every legal [x, y, rotation] for a tile. */
  placements: (api: HookApi, tile: Json) => T.placements(api, T.board(api, 'board'), tile as string),

  /** Features of the just-placed tile a follower may stand on ('none' first): areas nobody holds yet. */
  claimable: (api: HookApi, tile: Json) => {
    const b = T.board(api, 'board');
    const t = placedTile(b, api, tile as string);
    const rs = T.regions(b);
    const cl = claims(api);
    const out: Json[] = ['none'];
    t.edges.forEach((_, i) => {
      const reg = T.regionOf(rs, T.fkey(t, i))!;
      if (followersIn(reg.parts, cl).length === 0) out.push([t.x, t.y, i]);
    });
    return out;
  },

  /** Score areas the new tile completed: roads (1 a tile), walled areas (2 a tile and shield), cloisters (9). */
  scoreCompleted: (api: HookApi, tile: Json) => {
    const b = T.board(api, 'board');
    const t = placedTile(b, api, tile as string);
    const rs = T.regions(b);
    const cl = claims(api);
    const out: Stmt[] = [];
    const done = new Set<T.Region>();
    t.edges.forEach((f, i) => {
      if (f.kind !== 'road' && f.kind !== 'city') return;
      const reg = T.regionOf(rs, T.fkey(t, i))!;
      if (reg.open > 0 || done.has(reg)) return;
      done.add(reg);
      const fs = followersIn(reg.parts, cl);
      if (!fs.length) return;
      const rule = reg.kind === 'road' ? 'R4' : 'R5';
      const pts = reg.kind === 'road' ? reg.tiles.length : 2 * reg.tiles.length + 2 * (reg.props.shield ?? 0);
      for (const seat of majority(api, fs)) out.push(award(rule, seat, pts));
      out.push(...sendHome(api, 'R7', fs));
    });
    // Cloisters on this tile or around it that are now surrounded.
    for (const n of b.values()) {
      if (Math.abs(n.x - t.x) > 1 || Math.abs(n.y - t.y) > 1) continue;
      n.edges.forEach((f, i) => {
        if (f.kind !== 'cloister' || T.surrounding(b, n) < 8) return;
        const fs = cl.get(T.fkey(n, i)) ?? [];
        if (!fs.length) return;
        out.push(award('R6', seatOf(api, fs[0]), 9), ...sendHome(api, 'R7', fs));
      });
    }
    return out.length ? out : null;
  },

  /** End of game: unfinished roads 1 a tile, walled areas 1 a tile and shield, cloisters 1 + neighbours; fields 3 per finished walled area they touch. */
  finalScoring: (api: HookApi) => {
    const b = T.board(api, 'board');
    const rs = T.regions(b);
    const cl = claims(api);
    const out: Stmt[] = [];
    // Finished walled areas (roots), for the fields.
    const finished = new Set<T.Region>([...rs.values()].filter((r) => r.kind === 'city' && r.open === 0));
    for (const reg of rs.values()) {
      const fs = followersIn(reg.parts, cl);
      if (!fs.length) continue;
      let pts = 0;
      let rule = 'R8';
      if (reg.kind === 'road') pts = reg.tiles.length;
      else if (reg.kind === 'city') pts = reg.tiles.length + (reg.props.shield ?? 0);
      else if (reg.kind === 'cloister') pts = 1 + T.surrounding(b, reg.tiles[0]);
      else if (reg.kind === 'field') {
        rule = 'R9';
        const touched = new Set<T.Region>();
        for (const part of reg.parts) {
          const [xy, idx] = part.split('#');
          const tile = b.get(xy)!;
          for (const c of tile.edges[Number(idx)].borders ?? []) {
            const cr = T.regionOf(rs, T.fkey(tile, c))!;
            if (finished.has(cr)) touched.add(cr);
          }
        }
        pts = 3 * touched.size;
      }
      if (pts > 0) for (const seat of majority(api, fs)) out.push(award(rule, seat, pts));
    }
    return out.length ? out : null;
  },

  /** Each seat takes the 7 followers of its colour. */
  dealFollowers: (api: HookApi) => {
    const out: Stmt[] = [];
    for (const id of api.zoneItems('box')) {
      if (api.state.components[id].type !== 'follower') continue;
      const seat = `s${api.prop(id, 'owner')}`;
      if (api.state.seats.includes(seat)) out.push({ k: 'move', comps: lit_(id), to: lit_(`supply@${seat}`) });
    }
    return out;
  },
};

// ---------------------------------------------------------------- flow

const me = $<Seat>('player');
const bag = zone('bag');
const tileNow = top(zone('current'));
const canPlace = (t: E<Comp> | E<unknown>) => not(isEmpty(scriptValue<List<Json>>('placements', t as never)));

const turn = (s: E<Seat>) =>
  seq(
    let_('player', s),
    // Draw until a tile can be placed (a tile that fits nowhere is put out of the game).
    R('R2', loop(
      seq(
        when(isEmpty(cards(bag)), brk('draw')),
        move(top(bag), zone('current')),
        when(canPlace(tileNow), brk('draw')),
        move(tileNow, zone('unplayable')),
      ),
      { label: 'draw' },
    )),
    when(
      not(isEmpty(cards(zone('current')))),
      seq(
        R('R2', prompt(me, chooseOption(scriptValue<List<Json>>('placements', tileNow as never)), 'spot', { label: 'place-tile' })),
        let_('placed', tileNow),
        R('R2', place(tileNow, zone('board'), list(nth($<List<number>>('spot'), 0), nth($<List<number>>('spot'), 1)), { turn: nth($<List<number>>('spot'), 2) as never })),
        R('R3', when(gt(count(cards(zone('supply', me))), 0), seq(
          prompt(me, chooseOption(scriptValue<List<Json>>('claimable', $('placed'))), 'claim', { label: 'place-follower' }),
          when(ne($('claim'), lit('none')), place(top(zone('supply', me)), zone('claims'), $('claim'))),
        ))),
        R('R4', script('scoreCompleted', $('placed'))),
      ),
    ),
    R('R10', when(isEmpty(cards(bag)), seq(
      R('R8', script('finalScoring')),
      endGame(best(seats(), (x) => counter('score', x))),
    ))),
  );

const flow = seq(
  R('R1', seq(
    place(top(zone('start')), zone('board'), lit([0, 0]) as never),
    shuffle(bag),
    script('dealFollowers'),
  )),
  loop(eachSeat(clockwise(), turn), { label: 'game' }),
);

// ---------------------------------------------------------------- pack

export default definePack({
  id: 'ldx.seventy-two-tiles',
  version: '0.1.0',
  players: { min: 2, max: 5 },
  rules: [
    { id: 'R1', ref: 'Setup' },
    { id: 'R2', ref: 'Placing a tile (and tiles that fit nowhere)' },
    { id: 'R3', ref: 'Placing a follower' },
    { id: 'R4', ref: 'Scoring a finished road' },
    { id: 'R5', ref: 'Scoring a finished walled area' },
    { id: 'R6', ref: 'Scoring a finished cloister' },
    { id: 'R7', ref: 'Returning followers' },
    { id: 'R8', ref: 'Final scoring: unfinished roads, walled areas and cloisters' },
    { id: 'R9', ref: 'Final scoring: fields' },
    { id: 'R10', ref: 'End of the game' },
  ],
  zones: [
    { name: 'start', shape: 'slot', visibility: 'public' },
    { name: 'bag', shape: 'stack', visibility: 'hidden' },
    { name: 'current', shape: 'slot', visibility: 'public' },
    { name: 'unplayable', shape: 'set', visibility: 'public' },
    { name: 'board', shape: 'grid', visibility: 'public' },
    { name: 'claims', shape: 'grid', visibility: 'public' },
    { name: 'supply', shape: 'set', visibility: 'public', perSeat: true },
  ],
  components: [
    ...Object.entries(COUNTS).map(([slot, n]) => ({
      slot, type: 'tile', count: n, props: {}, shape: 'square' as const, edges: TILES[slot].features, zone: slot === 'tile-start' ? 'start' : 'bag',
    })),
    ...[1, 2, 3, 4, 5].map((i) => ({ slot: `follower-${i}`, type: 'follower', count: 7, props: { owner: i }, shape: 'piece' as const })),
  ],
  counters: [{ name: 'score', perSeat: true, min: 0 }],
  flow,
  scoreCounter: 'score',
  hooks,
  scriptNotes: {
    placements: { rule: 'glue', kind: 'game logic', does: 'one-line call to tiles.placements', closest: 'tiles', whyNot: 'glue' },
    claimable: { rule: 'R3', kind: 'game logic', does: 'features of the new tile a follower may stand on: areas nobody holds yet', closest: 'tiles', whyNot: 'tiles finds regions but not who holds them (regions and claims are missing)' },
    scoreCompleted: { rule: 'R4', kind: 'component handling', does: 'scores roads, walled areas and cloisters the new tile finished, and sends followers home', closest: 'tiles', whyNot: 'scoring by majority of followers in a region is missing' },
    finalScoring: { rule: 'R8', kind: 'game logic', does: 'end of game scoring for unfinished areas and fields', closest: 'tiles', whyNot: 'scoring by majority of followers in a region is missing' },
    dealFollowers: { rule: 'R1', kind: 'component handling', does: 'gives each seat the followers of its colour', closest: 'deck-setup', whyNot: 'dealing components to seats by an owner prop is missing' },
  },
});

