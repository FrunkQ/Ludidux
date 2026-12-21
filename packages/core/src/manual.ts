// The interactive manual: what each zone, component, counter and rule of a pack
// is, and which rules touch it, read straight from the rule graph by fixed code.
// No model is needed: every rule block already names the zones, counters and
// props it reads or changes, and every rule carries its rulebook reference.
// Hoyle (the rules helper) answers "what is this?" and "what can I do now?"
// from this index.

import type { Json } from '@ludidux/graph';
import type { ChoiceSpec, ComponentDef, Expr, GamePack, PackGraph, Prompt, SeatId, Stmt, Visibility, ZoneDef, ZoneShape } from './types.js';

/** One rule of the pack, with what it touches and what it does in plain words. */
export interface ManualRule {
  id: string;
  /** Rulebook reference by section (the pack's own words; never quoted text). */
  ref: string;
  /** What the rule's blocks do, in plain words, written by fixed code from the blocks. */
  does: string[];
  /** Zone names (no seat or component suffix) the rule reads or changes. */
  zones: string[];
  /** Zones whose contents the rule changes (moves, shuffles, places, flips). */
  changes: string[];
  /** Zones players choose from, or choose between, under this rule. */
  chooses: string[];
  counters: string[];
  vars: string[];
  /** Component props the rule reads. */
  props: string[];
  /** Component slots or types the rule names. */
  names: string[];
  /** The choices it asks players for (prompt labels, or the kind of choice). */
  asks: string[];
  /** Events it listens for (triggers). */
  on: string[];
  /** Script blocks it runs. */
  scripts: string[];
  /** Components whose own effect belongs to this rule. */
  effects: string[];
}

export interface ManualZone {
  name: string;
  shape: ZoneShape;
  visibility: Visibility;
  /** One per player, two neighbours, or riding on components. */
  belongs: 'table' | 'each player' | 'neighbours' | 'pairs' | 'component';
  /** What the zone is, in plain words (shape, who sees it, whose it is). */
  what: string;
  /** Components that start here, by type with counts. */
  starts: { type: string; count: number }[];
  /** Every rule that touches it, in rulebook order. */
  rules: string[];
  /** Rules that change what is in it. */
  changedBy: string[];
  /** Rules that ask a player to choose from it or choose it. */
  chosenIn: string[];
  /** The rule that declares the zone itself, if the pack names one. */
  rule?: string;
}

export interface ManualType {
  type: string;
  count: number;
  /** Prop names components of this type carry. */
  props: string[];
  /** Zones they start in. */
  startsIn: string[];
  /** Rules that read their props or name them. */
  rules: string[];
}

export interface Manual {
  pack: string;
  players: { min: number; max: number };
  /** Rules in rulebook order (as the pack lists them), then any found only in blocks. */
  rules: ManualRule[];
  zones: Record<string, ManualZone>;
  types: Record<string, ManualType>;
  /** Counters with the rules that change or read them. */
  counters: Record<string, { name: string; perSeat: boolean; rules: string[] }>;
  /** Blocks with no rule id: shown as the game's general flow. */
  untagged: string[];
  /** What each component's own effect does, in plain words, by slot (components with an effect only). */
  effects: Record<string, string[]>;
}

const GENERAL = '';

// ---------------------------------------------------------------- words

/** A neutral id in plain words: "row1" is "row 1", "drawPile" is "draw pile", "a-c3" stays. */
export function nice(id: string): string {
  return id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-zA-Z])(\d)/g, '$1 $2').replace(/[_]/g, ' ').toLowerCase();
}

/** The zone name of a zone id: "hand@s2" is "hand", "under@x3" is "under". */
export const zoneNameOf = (id: string) => id.split('@')[0];

const SHAPE_WORDS: Record<ZoneShape, string> = {
  stack: 'a pile (the top matters)',
  set: 'a group (order does not matter)',
  row: 'a row (order matters)',
  grid: 'a grid of places',
  hex: 'a hex map',
  graph: 'connected spaces',
  track: 'a numbered track',
  slot: 'a single place (holds one)',
};

const SEE_WORDS: Record<Visibility, string> = {
  public: 'everyone sees it',
  owner: 'only its owner sees it',
  hidden: 'nobody sees its contents, only how many',
  countOnly: 'its owner sees it, others see only how many',
  topPublic: 'everyone sees the top one, the rest are hidden',
  others: 'everyone but its owner sees it',
};

function zoneWhat(z: ZoneDef): string {
  const whose = z.perSeat ? 'Each player has one. ' : z.shared === 'neighbours' ? 'One between each pair of neighbours. ' : z.shared === 'pairs' ? 'One for every pair of players. ' : z.on ? `Each ${z.on.map(nice).join(' or ')} has one of its own (things tucked under or sitting on it). ` : '';
  const fixed = z.fixedOrder ? ' Its order is fixed by the rules.' : '';
  return `${whose}${cap(SHAPE_WORDS[z.shape])}; ${SEE_WORDS[z.visibility]}.${fixed}`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Plain words for an expression, enough to say what a block acts on. */
function words(e: Expr | undefined): string {
  if (!e) return 'something';
  switch (e.k) {
    case 'zone': {
      const base = nice(e.name);
      return e.of ? `the ${base} of a component` : e.seat ? `a player's ${base}` : e.seats ? `the shared ${base}` : `the ${base}`;
    }
    case 'cards':
      return `the things in ${words(e.zone)}`;
    case 'top':
      return `the top of ${words(e.zone)}`;
    case 'bottom':
      return `the bottom of ${words(e.zone)}`;
    case 'get':
      // Names bound earlier (by a prompt or let) are quoted, so they read as the pack's own labels.
      return /^seat\d*$/.test(e.name) ? 'a player' : /^it\d+$/.test(e.name) ? 'each one' : `“${nice(e.name)}”`;
    case 'list':
      if (!e.items.length) return 'nothing';
      return e.items.every((i) => i.k === 'zone') ? `one of ${e.items.map((i) => words(i).replace(/^the /, '')).join(', ')}` : e.items.map(words).join(' and ');
    case 'filter':
    case 'sortBy':
    case 'distinct':
    case 'flat':
      return words(e.list);
    case 'first':
    case 'last':
    case 'nth':
      return `one of ${words(e.list)}`;
    case 'map':
      return words(e.list);
    case 'seats':
      return 'the players';
    case 'lit':
      return typeof e.v === 'string' ? nice(e.v) : JSON.stringify(e.v);
    case 'zoneOf':
      return `where ${words(e.comp)} is`;
    case 'scriptValue':
      return `what the script block "${e.name}" works out`;
    default:
      return 'some components';
  }
}

const num = (e: Expr | undefined): number | null => (e && e.k === 'lit' && typeof e.v === 'number' ? e.v : null);

function choiceWords(c: ChoiceSpec): string {
  switch (c.k) {
    case 'chooseComponent': {
      const n = c.min === undefined && c.max === undefined ? 'one of' : c.min === c.max ? `${c.max} of` : `${c.min ?? 0} to ${c.max ?? 'any'} of`;
      return `${n} ${words(c.from)}`.replace(/of one of /, 'of the things in one of ');
    }
    case 'chooseZone':
      return words(c.from).replace(/^the /, 'one of the ');
    case 'chooseSeat':
      return 'a player';
    case 'chooseOption':
      return 'an option';
    case 'chooseNumber':
      return `a number${num(c.min) !== null && num(c.max) !== null ? ` from ${num(c.min)} to ${num(c.max)}` : ''}`;
    case 'confirm':
      return 'to go ahead';
  }
}

function stmtWords(s: Stmt, notes: GamePack['scriptNotes']): string | null {
  switch (s.k) {
    case 'move':
      return `Moves ${words(s.comps)} to ${words(s.to)}${s.at === 'bottom' ? ' (at the bottom)' : s.between ? ' (at a random depth)' : s.index ? ' (at a set depth)' : ''}`;
    case 'moveAll':
      return `Moves everything in ${words(s.from)} to ${words(s.to)}`;
    case 'place':
      return `Places ${words(s.comp)} on ${words(s.to)} at a chosen position`;
    case 'gather':
      return `Gathers everything from ${s.zones.map(nice).join(', ')} into ${words(s.to)}`;
    case 'shuffle':
      return `Shuffles ${words(s.zone)}${s.top ? ' (part of it)' : ''}`;
    case 'reveal':
      return `Turns ${words(s.comps)} face up for everyone`;
    case 'peek':
      return `Lets a player look at ${words(s.comps)}`;
    case 'flip':
      return `Flips ${words(s.comps)}`;
    case 'turn':
      return `Turns ${words(s.comps)}`;
    case 'mark': {
      const by = num(s.by);
      return `${by !== null && by < 0 ? 'Takes' : 'Puts'} ${nice(s.name)} tokens ${by !== null && by < 0 ? 'off' : 'on'} ${words(s.comps)}`;
    }
    case 'rollFace':
      return `Rolls ${words(s.comps)}`;
    case 'roll':
      return `Rolls ${s.dice}`;
    case 'adjust': {
      const by = num(s.by);
      const whose = s.seat ? "a player's " : '';
      return by === null ? `Changes ${whose}${nice(s.counter)}` : by < 0 ? `Takes ${-by} from ${whose}${nice(s.counter)}` : `Adds ${by} to ${whose}${nice(s.counter)}`;
    }
    case 'transfer': {
      const by = num(s.amount);
      const place = (e: { seat?: unknown; place?: string; comp?: unknown }) => (e.place === 'supply' ? 'the supply' : e.place === 'nowhere' ? 'nowhere' : e.comp ? 'a component' : "a player's");
      return `Moves ${by ?? 'some'} ${nice(s.counter)} from ${place(s.from)} to ${place(s.to)}`;
    }
    case 'setCounter':
      return `Sets ${s.seat ? "a player's " : ''}${nice(s.counter)}`;
    case 'setVar':
      return `Notes ${s.seat ? "a player's " : ''}${nice(s.name)}`;
    case 'setStatus':
      return s.status === 'out' ? 'Puts a player out' : s.status === 'passed' ? 'Marks a player as passed' : 'Brings a player back in';
    case 'endGame':
      return 'Ends the game and names the winners';
    case 'prompt':
      return `Asks ${s.seat.k === 'get' && !/^(seat|it)\d*$/.test(s.seat.name) ? `the ${nice(s.seat.name)}` : 'a player'} to choose ${choiceWords(s.choice)}`;
    case 'race':
      return `The first player to choose ${choiceWords(s.choice)} wins the race`;
    case 'allSeats':
      return 'Everyone does this at the same time';
    case 'eachSeat':
      return s.untilAllPassed ? 'Players take turns until everyone has passed' : s.order.k === 'byKey' ? 'Each player in turn, in an order the game works out' : 'Each player in turn';
    case 'loop':
      return s.max !== undefined && !s.while && !s.until ? `Repeats ${s.max} times` : null;
    case 'script':
      return notes?.[s.name]?.does ? cap(notes[s.name].does) : `Runs the script block "${s.name}"`;
    case 'runEffect':
      return "Carries out the component's own effect";
    case 'legacy':
      return 'Makes a lasting change kept for later games';
    default:
      return null;
  }
}

/** Effect statements: the zones they name have their contents changed. */
const CHANGING = new Set(['move', 'moveAll', 'place', 'gather', 'shuffle', 'reveal', 'flip', 'turn', 'mark', 'rollFace', 'legacy']);

// ---------------------------------------------------------------- index

interface Acc {
  rule: ManualRule;
  does: Set<string>;
}

function emptyRule(id: string, ref: string): ManualRule {
  return { id, ref, does: [], zones: [], changes: [], chooses: [], counters: [], vars: [], props: [], names: [], asks: [], on: [], scripts: [], effects: [] };
}
const add = (list: string[], v: string) => {
  if (!list.includes(v)) list.push(v);
};

/** Build the manual of a pack: every rule with what it touches, every zone and type with its rules. */
export function buildManual(pack: GamePack | PackGraph): Manual {
  const notes = (pack as GamePack).scriptNotes;
  const acc = new Map<string, Acc>();
  for (const r of pack.rules) acc.set(r.id, { rule: emptyRule(r.id, r.ref), does: new Set() });
  const get = (id: string): Acc => {
    let a = acc.get(id);
    if (!a) acc.set(id, (a = { rule: emptyRule(id, id === GENERAL ? 'General flow' : 'Not listed in the rulebook references'), does: new Set() }));
    return a;
  };
  const types = new Set(pack.components.map((c) => c.type));
  const slots = new Set(pack.components.map((c) => c.slot));

  /** Walk any block: `rule` is the rule in force, `mode` what zones met here mean. */
  const walk = (node: unknown, rule: string, mode: 'reads' | 'changes' | 'chooses'): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, rule, mode);
      return;
    }
    if (!isObj(node)) return;
    const r = typeof node.rule === 'string' ? node.rule : rule;
    const a = get(r);
    const k = node.k;
    if (typeof k === 'string') {
      const said = stmtWords(node as unknown as Stmt, notes);
      if (said) a.does.add(said);
      switch (k) {
        case 'zone':
          add(a.rule.zones, node.name as string);
          if (mode === 'changes') add(a.rule.changes, node.name as string);
          if (mode === 'chooses') add(a.rule.chooses, node.name as string);
          break;
        case 'gather':
          for (const z of node.zones as string[]) {
            add(a.rule.zones, z);
            add(a.rule.changes, z);
          }
          break;
        case 'counter':
        case 'adjust':
        case 'transfer':
        case 'setCounter':
          add(a.rule.counters, (node.name ?? node.counter) as string);
          break;
        case 'var':
        case 'setVar':
          add(a.rule.vars, node.name as string);
          break;
        case 'prop':
          add(a.rule.props, node.name as string);
          break;
        case 'lit':
          if (typeof node.v === 'string' && (types.has(node.v) || slots.has(node.v))) add(a.rule.names, node.v);
          break;
        case 'prompt':
        case 'race':
          add(a.rule.asks, typeof node.label === 'string' ? node.label : (node.choice as ChoiceSpec).k);
          break;
        case 'script':
        case 'scriptValue':
          add(a.rule.scripts, node.name as string);
          break;
      }
      // Zones inside an effect are changed; inside a prompt's choice they are chosen from.
      for (const [key, v] of Object.entries(node)) {
        if (key === 'rule' || key === 'id') continue;
        const m = CHANGING.has(k) ? 'changes' : (k === 'prompt' || k === 'race') && key === 'choice' ? 'chooses' : key === 'c' || key === 'while' || key === 'until' ? 'reads' : mode;
        walk(v, r, m);
      }
      return;
    }
    for (const v of Object.values(node)) walk(v, r, mode);
  };

  walk(pack.flow, GENERAL, 'reads');
  for (const t of pack.triggers ?? []) {
    const a = get(t.rule ?? GENERAL);
    add(a.rule.on, t.on);
    walk(t.when, t.rule ?? GENERAL, 'reads');
    walk(t.do, t.rule ?? GENERAL, 'reads');
  }
  // A component's effect belongs to its own rule, else to the rule that carries effects out.
  const carrier = [...acc.values()].find((a) => a.does.has("Carries out the component's own effect"))?.rule.id ?? GENERAL;
  const effects: Record<string, string[]> = {};
  for (const c of pack.components) {
    if (!c.effect) continue;
    const r = c.rule ?? (typeof c.effect.rule === 'string' ? c.effect.rule : carrier);
    add(get(r).rule.effects, c.slot);
    walk(c.effect, r, 'reads');
    const said = new Set<string>();
    const tell = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(tell);
      if (!isObj(n)) return;
      const w = typeof n.k === 'string' ? stmtWords(n as unknown as Stmt, notes) : null;
      if (w) said.add(w);
      for (const [k, v] of Object.entries(n)) if (k !== 'rule' && k !== 'id') tell(v);
    };
    tell(c.effect);
    effects[c.slot] = [...said];
  }
  for (const [name, n] of Object.entries(notes ?? {})) add(get(n.rule === 'glue' ? GENERAL : n.rule).rule.scripts, name);
  for (const z of pack.zones) if (z.rule) add(get(z.rule).rule.zones, z.name);
  for (const c of pack.components) if (c.rule) add(get(c.rule).rule.names, c.slot);

  const listed = pack.rules.map((r) => r.id);
  const rules = [...acc.values()]
    .map(({ rule, does }) => ({ ...rule, does: [...does] }))
    .filter((r) => r.id !== GENERAL || r.does.length || r.zones.length)
    .sort((x, y) => order(listed, x.id) - order(listed, y.id));

  const zones: Record<string, ManualZone> = {};
  for (const z of pack.zones) {
    const starts = new Map<string, number>();
    for (const c of pack.components) if ((c.zone ?? 'box') === z.name) starts.set(c.type, (starts.get(c.type) ?? 0) + c.count);
    const touching = rules.filter((r) => r.zones.includes(z.name));
    zones[z.name] = {
      name: z.name,
      shape: z.shape,
      visibility: z.visibility,
      belongs: z.perSeat ? 'each player' : z.shared ?? (z.on ? 'component' : 'table'),
      what: zoneWhat(z),
      starts: [...starts].map(([type, count]) => ({ type, count })),
      rules: touching.map((r) => r.id),
      changedBy: touching.filter((r) => r.changes.includes(z.name)).map((r) => r.id),
      chosenIn: touching.filter((r) => r.chooses.includes(z.name)).map((r) => r.id),
      ...(z.rule ? { rule: z.rule } : {}),
    };
  }

  const typeRows: Record<string, ManualType> = {};
  for (const c of pack.components) {
    const t = (typeRows[c.type] ??= { type: c.type, count: 0, props: [], startsIn: [], rules: [] });
    t.count += c.count;
    for (const p of Object.keys(c.props ?? {})) add(t.props, p);
    add(t.startsIn, c.zone ?? 'box');
  }
  for (const t of Object.values(typeRows))
    t.rules = rules.filter((r) => r.names.includes(t.type) || r.props.some((p) => t.props.includes(p)) || pack.components.some((c) => c.type === t.type && (r.names.includes(c.slot) || r.effects.includes(c.slot)))).map((r) => r.id);

  const counters: Manual['counters'] = {};
  for (const c of pack.counters ?? []) counters[c.name] = { name: c.name, perSeat: !!c.perSeat, rules: rules.filter((r) => r.counters.includes(c.name)).map((r) => r.id) };

  return {
    pack: pack.id,
    players: pack.players,
    rules,
    zones,
    types: typeRows,
    counters,
    untagged: rules.find((r) => r.id === GENERAL)?.does ?? [],
    effects,
  };
}

const order = (listed: string[], id: string) => (id === GENERAL ? -1 : listed.includes(id) ? listed.indexOf(id) : listed.length);

export const ruleById = (m: Manual, id: string | undefined): ManualRule | undefined => m.rules.find((r) => r.id === (id ?? GENERAL));

// ---------------------------------------------------------------- questions

/** One line of "what can I do now?": an open choice, the rule that asks it, and what picking means. */
export interface NowItem {
  prompt: string;
  /** The choice label in plain words. */
  ask: string;
  /** "Pick 1 of 10", "Choose one of 4 places". */
  how: string;
  options: number;
  rule?: ManualRule;
  /** Zones the options come from (component choices) or are (zone choices). */
  zones: string[];
}

export interface NowAnswer {
  /** One line on where the game stands for this viewer. */
  summary: string;
  items: NowItem[];
  waiting: SeatId[];
}

/** What a viewer may do now: their open prompts (they only ever get their own), or who the game waits on. */
export function whatNow(m: Manual, v: { viewer: string; prompts: Prompt[]; waiting: SeatId[]; result: { winners: SeatId[] } | null; zones: Record<string, { items?: ({ id: string } | { hidden: true })[] }> }, seatName: (s: SeatId) => string = (s) => s): NowAnswer {
  if (v.result) return { summary: `The game is over: ${v.result.winners.map(seatName).join(' and ') || 'nobody'} won.`, items: [], waiting: [] };
  const where = (id: string): string | undefined => {
    for (const [zid, z] of Object.entries(v.zones)) if (z.items?.some((i) => 'id' in i && i.id === id)) return zid;
    return undefined;
  };
  const items = v.prompts.map((p): NowItem => {
    const rule = ruleById(m, p.rule);
    const zones = new Set<string>();
    if (p.kind === 'chooseZone') for (const o of p.options) typeof o === 'string' && zones.add(o);
    if (p.kind === 'chooseComponent')
      for (const o of p.options as Json[]) for (const id of Array.isArray(o) ? o : [o]) if (typeof id === 'string') {
        const z = where(id);
        if (z) zones.add(z);
      }
    const n = p.options.length;
    const how =
      p.kind === 'chooseComponent' ? `Pick ${n === 1 ? 'the only choice' : `one of ${n} choices`}${zones.size ? ` from ${[...zones].map((z) => nice(zoneNameOf(z))).join(', ')}` : ''}.`
      : p.kind === 'chooseZone' ? `Choose one of ${n} places: ${[...zones].map((z) => nice(zoneNameOf(z))).join(', ')}.`
      : p.kind === 'chooseSeat' ? `Choose one of ${n} players.`
      : p.kind === 'chooseNumber' ? `Choose a number (${n} allowed).`
      : p.kind === 'confirm' ? 'Confirm to go on.'
      : `Choose one of ${n} options.`;
    return { prompt: p.id, ask: cap(nice(p.label ?? p.kind.replace(/^choose/, 'choose '))), how, options: n, rule, zones: [...zones] };
  });
  const others = v.waiting.filter((s) => s !== v.viewer);
  const summary = items.length
    ? `It is your move: ${items.length === 1 ? 'one choice' : `${items.length} choices`} to make.${others.length ? ` Also waiting for ${others.map(seatName).join(', ')}.` : ''}`
    : others.length
      ? `Nothing for ${v.viewer === 'table' ? 'the table' : 'you'} to do right now. Waiting for ${others.map(seatName).join(', ')}.`
      : 'Nothing to do right now.';
  return { summary, items, waiting: others };
}

/** What a zone is and every rule that touches it. */
export function aboutZone(m: Manual, zoneId: string): ManualZone | undefined {
  return m.zones[zoneNameOf(zoneId)];
}

export interface ComponentAbout {
  /** "card card-17: value 17, heads 1". */
  what: string;
  type?: ManualType;
  zone?: ManualZone;
  /** Rules that read this component's props or name it, then rules of the zone it is in. */
  rules: ManualRule[];
  /** Rules of its own effect. */
  effect: ManualRule[];
  /** What its own effect does, in plain words (empty when it has none). */
  does: string[];
}

/** What a component is, where it lies, and the rules that apply to it. Hidden ones only say their type. */
export function aboutComponent(m: Manual, pack: PackGraph, c: { type: string; slot?: string; props?: Record<string, number | string> }, zoneId?: string): ComponentAbout {
  const def: ComponentDef | undefined = c.slot ? pack.components.find((d) => d.slot === c.slot) : undefined;
  const props = Object.entries(c.props ?? {});
  const what = c.slot ? `${c.slot.startsWith(c.type) ? '' : `${nice(c.type)} `}${c.slot}${props.length ? `: ${props.map(([k, v]) => `${nice(k)} ${v}`).join(', ')}` : ''}` : `A face-down ${nice(c.type)}. You cannot see what it is.`;
  const type = m.types[c.type];
  const zone = zoneId ? aboutZone(m, zoneId) : undefined;
  const own = new Set(props.map(([k]) => k));
  const byProps = m.rules.filter((r) => r.props.some((p) => own.has(p)) || r.names.includes(c.type) || (c.slot && r.names.includes(c.slot)));
  const effect = c.slot ? m.rules.filter((r) => r.effects.includes(c.slot!) || (def?.rule && r.id === def.rule)) : [];
  const ids = new Set([...byProps, ...effect].map((r) => r.id));
  const fromZone = (zone?.rules ?? []).filter((id) => !ids.has(id)).map((id) => ruleById(m, id)!).filter(Boolean);
  return { what, type, zone, rules: [...byProps.filter((r) => !effect.includes(r)), ...fromZone], effect, does: c.slot ? m.effects[c.slot] ?? [] : [] };
}

/** Rules, zones and counters whose words match a search (rule refs, ids, zone and counter names, plain-words lines). */
export function searchManual(m: Manual, query: string): { rules: ManualRule[]; zones: ManualZone[]; counters: string[] } {
  const q = query.trim().toLowerCase();
  if (!q) return { rules: [], zones: [], counters: [] };
  const hit = (s: string) => s.toLowerCase().includes(q) || nice(s).includes(q);
  return {
    rules: m.rules.filter((r) => hit(r.id) || hit(r.ref) || r.does.some(hit) || r.zones.some(hit) || r.counters.some(hit)),
    zones: Object.values(m.zones).filter((z) => hit(z.name) || hit(z.what)),
    counters: Object.keys(m.counters).filter(hit),
  };
}
