// Plays a scripted example (packages/library: Example) through the real engine
// and cuts what happened into pictures: one view per change, in the order the
// engine's own log gives them. No drawing here (see ui/example.ts), and no game
// code: any pack's example runs the same way.

import { viewEvent, type CompView, type EventView, type GamePack, type HiddenView, type SeatView, type ZoneView } from '@ludidux/core';
import { bundled, type Example, type ExampleStep } from '@ludidux/library';
import { Scenario } from '@ludidux/referee';

/** One component changing place: its id when the viewer may know it. */
export interface Flight {
  comp: string;
  from: string;
  to: string;
}
/** One visible change: the view after it, and what moved. */
export interface Beat {
  view: SeatView;
  op: 'move' | 'counter' | 'change';
  /** Zone moved into (moves only). */
  to?: string;
  flights: Flight[];
}
export interface StepRun {
  say: string;
  beats: Beat[];
  /** The view once the step is over. */
  rest: SeatView;
  /** Component ids the viewer may choose now, when the step shows them; null otherwise. */
  can: string[] | null;
  /** Board games: squares the moves in `can` end on. */
  targets: string[];
  squares: string[];
  lit: string[];
  /** Who put each component in a shared zone, by component id. */
  by: Record<string, string>;
}
export interface ExampleRun {
  start: SeatView;
  steps: StepRun[];
}

type Item = CompView | HiddenView;
const zoneName = (id: string) => id.split('@')[0];

function findItem(v: SeatView, id: string): CompView | undefined {
  for (const z of Object.values(v.zones)) for (const i of z.items ?? []) if (!('hidden' in i) && i.id === id) return i;
  return undefined;
}

/** Apply one logged move to a view: enough to draw the moment between two answers. */
function moveInView(pack: GamePack, v: SeatView, e: EventView, after: SeatView): SeatView {
  const { from, to, comp, at, pos } = e.data as { from: string; to: string; comp?: string; at?: unknown; pos?: number[] };
  const zones: Record<string, ZoneView> = { ...v.zones };
  // Either end may be a zone the example leaves out of the picture.
  const src = zones[from] as ZoneView | undefined, dst = zones[to] as ZoneView | undefined;
  let item: Item | undefined;
  if (src?.items) {
    let i = comp ? src.items.findIndex((x) => !('hidden' in x) && x.id === comp) : -1;
    if (i < 0) i = src.items.reduce((last, x, k) => ('hidden' in x ? k : last), -1);
    item = src.items[i];
    zones[from] = { ...src, count: src.count - 1, items: src.items.filter((_, k) => k !== i) };
  } else if (src) zones[from] = { ...src, count: src.count - 1 };
  if (!dst) return { ...v, zones };
  // What the viewer sees of it in its new place.
  const sees = pack.zones.find((z) => z.name === zoneName(to))?.visibility;
  const open = sees === 'public' || (dst.owner === v.viewer && (sees === 'owner' || sees === 'countOnly'));
  const known = comp ? findItem(after, comp) ?? findItem(v, comp) : undefined;
  const type = item?.type ?? known?.type ?? 'card';
  const landed: Item = open && known ? { ...known, ...(pos ? { at: pos } : {}) } : { hidden: true, type };
  const items = zones[to].items;
  zones[to] = { ...zones[to], count: zones[to].count + 1, ...(items ? { items: at === 'bottom' ? [landed, ...items] : [...items, landed] } : {}) };
  return { ...v, zones };
}

/** Cut the changes between two views into beats: moves between the same two zones go together. */
function beatsOf(pack: GamePack, before: SeatView, events: EventView[], after: SeatView): Beat[] {
  const beats: Beat[] = [];
  const board = bundled(pack.id)?.board?.zone;
  let v: SeatView = { ...before, prompts: [], result: null };
  let last: { op: string; from?: string } = { op: '' };
  for (const e of events) {
    if (e.op === 'move') {
      const { from, to, comp } = e.data as { from: string; to: string; comp?: string };
      v = moveInView(pack, v, e, after);
      const b = beats[beats.length - 1];
      const flight = { comp: comp ?? '', from, to };
      // On a drawn board a piece leaves as the one that takes its place arrives (a capture, a promotion).
      const swap = !!board && last.from === board && to === board && b?.to !== board;
      if (b && last.op === 'move' && ((last.from === from && b.to === to) || swap)) {
        b.view = v;
        b.flights.push(flight);
      } else beats.push({ view: v, op: 'move', to, flights: [flight] });
      last = { op: 'move', from };
    } else if (e.op === 'counter') {
      v = { ...v, counters: { ...v.counters, [e.data.key as string]: e.data.to as number } };
      if (last.op === 'counter') beats[beats.length - 1].view = v;
      else beats.push({ view: v, op: 'counter', flights: [] });
      last = { op: 'counter' };
    }
  }
  // The engine has the last word: the final picture is always its own view.
  if (!beats.length) beats.push({ view: after, op: 'change', flights: [] });
  beats[beats.length - 1].view = after;
  return beats;
}

/** Play an example. Throws if a scripted move is illegal or a `can` list is not what the engine allows. */
export function runExample(pack: GamePack, ex: Example): ExampleRun {
  const g = Scenario.given(pack, { seats: Object.keys(ex.names).length, seed: `example-${ex.id}` }).arrange(ex.setup, ex.spill);
  const auto = (n: number) => {
    for (let i = 0; i < n; i++) {
      const p = g.state.prompts[0];
      if (!p) throw new Error(`example ${ex.id}: nobody is left to move`);
      g.session.answer({ seat: p.seat, prompt: p.id, choice: p.options[0] });
    }
  };
  const slotIds = (slots: string[]) => Object.values(g.state.components).filter((c) => slots.includes(c.slot)).map((c) => c.id);
  const look = (): SeatView => {
    const v = g.view(ex.viewer);
    const zones = Object.fromEntries(Object.entries(v.zones).filter(([id]) => !ex.hide?.includes(zoneName(id))));
    return { ...v, zones, log: [] };
  };
  const by = () => {
    const who: Record<string, string> = {};
    for (const e of g.state.log) {
      if (e.op !== 'move' || e.vis !== 'all') continue;
      const seat = String(e.data.from).split('@')[1];
      if (seat && g.state.seats.includes(seat) && !String(e.data.to).includes('@')) who[e.data.comp as string] = seat;
    }
    return who;
  };

  for (const [seat, slot] of ex.before ?? []) g.play(seat, slot);
  auto(ex.beforeAuto ?? 0);
  let now = look();
  const start = now;
  const steps: StepRun[] = [];
  for (const s of ex.steps) {
    const step: StepRun = { say: s.say, beats: [], rest: now, can: null, targets: [], squares: s.squares ?? [], lit: s.lit ? slotIds(s.lit) : [], by: by() };
    if (s.from) {
      const prev = steps[steps.length - 1];
      const cut = prev?.beats.findIndex((b) => (s.from === 'counter' ? b.op === 'counter' : b.to !== undefined && zoneName(b.to) === s.from)) ?? -1;
      if (cut < 1) throw new Error(`example ${ex.id}: nothing left for the step from "${s.from}"`);
      step.beats = prev.beats.splice(cut);
      prev.rest = prev.beats[cut - 1].view;
    }
    const one = (move: () => void) => {
      const seen = g.state.log.length;
      move();
      const next = look();
      step.beats.push(...beatsOf(pack, now, g.state.log.slice(seen).map((e) => viewEvent(e, ex.viewer)), next));
      now = next;
    };
    for (const [seat, slot] of s.play ?? []) one(() => g.play(seat, slot));
    for (let i = 0; i < (s.auto ?? 0); i++) one(() => auto(1));
    step.rest = now;
    step.by = by();
    if (s.can) Object.assign(step, allowed(pack, g, ex, s));
    steps.push(step);
  }
  return { start, steps };
}

/** The viewer's legal choices, checked against the script. */
function allowed(pack: GamePack, g: Scenario, ex: Example, s: ExampleStep): { can: string[]; targets: string[] } {
  const p = g.prompt(ex.viewer);
  if (!p) throw new Error(`example ${ex.id}: "${s.say}": ${ex.viewer} has nothing to choose`);
  const agree = (engine: string[], script: string[]) => {
    if (JSON.stringify([...engine].sort()) !== JSON.stringify([...script].sort())) throw new Error(`example ${ex.id}: "${s.say}": the engine allows ${engine.join(' ')}, the script says ${script.join(' ')}`);
  };
  const board = bundled(pack.id)?.board;
  const read = board?.moveSquares;
  if (board && read && p.options.every((o) => read(o))) {
    const sq = ([x, y]: [number, number]) => `${String.fromCharCode(97 + x)}${y + 1}`;
    const moves = (p.options as string[]).map((o) => ({ o, from: sq(read(o)!.from), to: sq(read(o)!.to) })).filter((m) => !s.canFrom || m.from === s.canFrom);
    agree(moves.map((m) => m.o), s.can as string[]);
    const starts = new Set(s.canFrom ? [s.canFrom] : moves.map((m) => m.from));
    const at = Object.entries(g.state.pos).filter(([id, q]) => g.state.where[id] === board.zone && starts.has(sq([q[0], q[1]])));
    return { can: at.map(([id]) => id), targets: [...new Set(moves.map((m) => m.to))] };
  }
  const ids = p.options.filter((o): o is string => typeof o === 'string' && o in g.state.components);
  agree(ids.map((id) => g.state.components[id].slot), s.can === 'all' ? g.slots(`hand@${ex.viewer}`) : (s.can as string[]));
  return { can: ids, targets: [] };
}
