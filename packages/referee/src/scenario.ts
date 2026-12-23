// Scenario tests: Given / When / Then against a real game.
//   given  - start a game and arrange components by slot (test rigging, outside the rules)
//   when   - seats answer prompts, naming components by slot
//   then   - read zones, counters, status and each seat's view
// The rulebook's worked examples become scenarios before any code is written
// (pipeline stage 4); here they are written by hand for the first two games.

import type { Json } from '@ludidux/graph';
import { Session, type GamePack, type LegacyEntry, type GameState, type Prompt, type SeatId, type SeatView, type Viewer } from '@ludidux/core';

export interface ScenarioOptions {
  seats: number;
  seed?: string;
  /** A legacy campaign's permanent log to lay over the game (campaignStart's result). */
  start?: readonly LegacyEntry[];
}

/** Words packs use for turning an offer down; a test's refusal matches a prompt's only refusal option. */
const DECLINE = new Set<Json>(['no', 'keep', 'decline', 'pass', 'skip', 'refuse', 'none']);

export class Scenario {
  readonly session: Session;

  private constructor(pack: GamePack, opts: ScenarioOptions) {
    this.session = new Session(pack, opts.seed ?? 'scenario', opts.seats, { checkHookPurity: true }, opts.start ?? []);
  }

  static given(pack: GamePack, opts: ScenarioOptions): Scenario {
    return new Scenario(pack, opts);
  }

  get state() {
    return this.session.state;
  }

  /**
   * Put components into zones by slot, bottom first. Listed zones end up holding
   * exactly those slots, except the spill zone, where they go on top of what
   * stays. Displaced components go to the bottom of the spill zone.
   */
  arrange(zones: Record<string, string[]>, spill = 'deck'): this {
    const s = this.session.mutableStateForTests;
    const chosen = new Set<string>();
    const placedIn = new Map<string, string[]>();
    let zoneNow = '';
    const pick = (slot: string): string => {
      const all = Object.values(s.components).filter((c) => c.slot === slot);
      const prefer = all.filter((c) => !chosen.has(c.id));
      if (!all.length) throw new Error(`arrange: no component has slot "${slot}"`);
      if (!prefer.length)
        throw new Error(`arrange: slot "${slot}" is asked for more times than the game has copies (${all.length}); already placed in ${(placedIn.get(slot) ?? []).join(', ')}, now asked for in ${zoneNow}. The same card cannot be in two places: pick a different card for one of them.`);
      chosen.add(prefer[0].id);
      placedIn.set(slot, [...(placedIn.get(slot) ?? []), zoneNow]);
      return prefer[0].id;
    };
    const plan: Record<string, string[]> = {};
    for (const [z, slots] of Object.entries(zones)) {
      if (!s.zones[z]) throw new Error(`arrange: no zone "${z}"`);
      zoneNow = z;
      plan[z] = slots.map(pick);
    }
    for (const z of Object.values(s.zones)) z.items = z.items.filter((id) => !chosen.has(id));
    const displaced: string[] = [];
    for (const [z, ids] of Object.entries(plan)) {
      if (z === spill) continue;
      displaced.push(...s.zones[z].items);
      s.zones[z].items = [...ids];
    }
    s.zones[spill].items = [...displaced, ...s.zones[spill].items, ...(plan[spill] ?? [])];
    for (const z of Object.values(s.zones)) for (const id of z.items) s.where[id] = z.id;
    for (const id of chosen) s.components[id].known = [];
    this.session.reopenPrompts();
    return this;
  }

  /** Change state outside the rules (test rigging), then re-ask open prompts.
   *  Re-asking recomputes only the prompt's own choice spec: choices stored in an earlier block stay as they were. */
  rig(fn: (s: GameState) => void): this {
    fn(this.session.mutableStateForTests);
    this.session.reopenPrompts();
    return this;
  }

  prompt(seat: SeatId): Prompt | undefined {
    return this.session.state.prompts.find((p) => p.seat === seat);
  }

  /** Answer the seat's open prompt. A string naming a slot picks a component with that slot among the options. */
  play(seat: SeatId, choice: Json): this {
    const p = this.prompt(seat);
    if (!p) throw new Error(`${seat} has no open prompt (waiting on ${this.state.prompts.map((x) => x.seat).join(', ') || 'nobody'})`);
    let value = choice;
    if (typeof choice === 'string' && !p.options.some((o) => o === choice)) {
      // A refusal is the same answer whatever a pack calls it ("keep" your gold, "no", "pass"): a test written against one
      // pack's word takes another pack's only refusal option (22 Dec: a correct card failed a held-back test on "keep" vs "no").
      const refusals = DECLINE.has(choice) ? p.options.filter((o) => typeof o === 'string' && DECLINE.has(o)) : [];
      const match = p.options.find((o) => typeof o === 'string' && this.state.components[o]?.slot === choice) ?? (refusals.length === 1 ? refusals[0] : undefined);
      if (match === undefined) throw new Error(`${seat}: "${choice}" is not a legal choice; options ${JSON.stringify(this.describe(p.options))}`);
      value = match;
    }
    if (Array.isArray(choice) && !p.options.some((o) => JSON.stringify(o) === JSON.stringify(choice))) {
      // A list of slots picks a list option holding components with those slots, in order.
      const slotOf = (o: Json) => (typeof o === 'string' && this.state.components[o] ? this.state.components[o].slot : o);
      const match = p.options.find((o) => Array.isArray(o) && o.length === choice.length && o.every((x, i) => x === choice[i] || slotOf(x) === choice[i]));
      if (match === undefined) throw new Error(`${seat}: ${JSON.stringify(choice)} is not a legal choice; options ${JSON.stringify(this.describe(p.options))}`);
      value = match;
    }
    this.session.answer({ seat, prompt: p.id, choice: value });
    return this;
  }

  /** Slots in a zone, bottom first. */
  slots(zone: string): string[] {
    return this.state.zones[zone].items.map((id) => this.state.components[id].slot);
  }

  counter(name: string, seat?: SeatId): number {
    return this.state.counters[seat ? `${name}@${seat}` : name] ?? 0;
  }

  status(seat: SeatId) {
    return this.state.status[seat];
  }

  view(viewer: Viewer): SeatView {
    return this.session.view(viewer);
  }

  /** Slots a viewer can see in a zone (null for hidden items). */
  visibleSlots(viewer: Viewer, zone: string): (string | null)[] | undefined {
    return this.view(viewer).zones[zone].items?.map((i) => ('hidden' in i ? null : i.slot));
  }

  /** Options of a seat's open prompt, with component ids shown as slots. */
  options(seat: SeatId): Json[] {
    const p = this.prompt(seat);
    return p ? this.describe(p.options) : [];
  }

  private describe(options: Json[]): Json[] {
    const one = (o: Json): Json => (typeof o === 'string' && this.state.components[o] ? this.state.components[o].slot : o);
    return options.map((o) => (Array.isArray(o) ? o.map(one) : one(o)));
  }
}
