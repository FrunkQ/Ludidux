// Core types. A Game Pack's rules are a block graph (plain JSON data) plus an
// optional set of script blocks (typed TypeScript hooks). State is one plain
// JSON tree; it changes only through primitive operations, each logged.

import type { Json } from '@ludidux/graph';

export type SeatId = string; // "s1".."sN"
export const TABLE = 'table' as const; // pseudo-seat that sees public information only
export type Viewer = SeatId | typeof TABLE;

export type ZoneId = string; // "deck" or "hand@s2"
export type CompId = string;

// ---------------------------------------------------------------- manifest

export type ZoneShape = 'stack' | 'set' | 'row' | 'grid' | 'hex' | 'graph' | 'track' | 'slot';
/**
 * public: everyone. owner: only the owning seat. hidden: nobody (decks).
 * countOnly: owner sees contents, others only the count. topPublic: top item public, rest hidden.
 * others: every seat but the owner (a hand held facing away from its owner).
 */
export type Visibility = 'public' | 'owner' | 'hidden' | 'countOnly' | 'topPublic' | 'others';

export interface ZoneDef {
  name: string;
  shape: ZoneShape;
  visibility: Visibility;
  /** One instance per seat ("hand@s1"); the seat is the owner. */
  perSeat?: boolean;
  /**
   * The rules fix the order of this zone's items (a hand that must stay in the
   * order dealt). Players may then not rearrange it on their own screen; by
   * default a player can arrange their own hand however they like.
   */
  fixedOrder?: boolean;
  /**
   * One zone per component of these types, belonging to that component: cards
   * tucked under it, tokens or dice sitting on it, pieces riding on a board
   * tile. Its id is "name@<component>"; reach it with zone(name, { of: comp }).
   * What is in it stays with its component wherever that component goes.
   */
  on?: string[];
  /**
   * What a component keeps when it moves into this zone from another. By
   * default it is straightened and its tokens come off (a used card is
   * discarded upright). List 'turn' and/or 'marks' to keep them here, e.g. a
   * tableau where cards are laid crosswise, or units that keep their damage.
   * 'side' matters only for a component that resetsFace.
   */
  keep?: ('turn' | 'marks' | 'side')[];
  /**
   * One zone shared by a set of seats: 'neighbours' gives one for each pair of
   * seats sitting next to each other (a board between two players), 'pairs'
   * one for every pair. Its id is "name@s1+s2"; reach it with
   * zone(name, { seats: [a, b] }). Every seat in the set is an owner.
   */
  shared?: 'neighbours' | 'pairs';
  rule?: string;
}

/**
 * Outline of a component. Cards and tiles are one kind of thing: a tile is a
 * thick card. The shape only matters to helpers that place things and to the
 * screen. card = a rectangle (turns in quarters, so sideways is turn 1).
 */
export type ComponentShape = 'card' | 'square' | 'hex' | 'triangle' | 'polyomino' | 'token' | 'die' | 'piece';

/**
 * Something running to the edge of a component (a road, a wall, a river, a
 * path on a card), or a feature in its middle (ports empty). Each side has
 * three edge points, numbered clockwise from the start of the first side: on a
 * square or card, north 0 1 2, east 3 4 5, south 6 7 8, west 9 10 11; on a hex
 * (pointy top), north-east 0 1 2, east 3 4 5, south-east, south-west, west,
 * north-west up to 17. The middle point of a side is its centre.
 */
export interface EdgeDef {
  kind: string;
  /** Edge points this feature touches (empty for an inner feature such as a cloister). */
  ports: number[];
  /** Integer attributes, e.g. { shield: 1 }. */
  props?: Record<string, number>;
  /** For areas: indices of the features on this side they border (fields next to walls). */
  borders?: number[];
}

/**
 * One space printed on a component: a square or hex of a map tile, a room, a
 * board section. Spaces on placed components are stitched into one map by the
 * Kit's maps helper; within a component, neighbouring spaces join unless a side
 * says otherwise, and across components they join where the sides allow it
 * (doorways). Sides are numbered clockwise: on squares 0 north, 1 east, 2 south,
 * 3 west; on hexes (pointy top) 0 north-east, 1 east, 2 south-east, 3 south-west,
 * 4 west, 5 north-west.
 */
export interface SpaceDef {
  /** Cell on the component's own grid, before any turn: [x, y] on squares (y grows towards the bottom edge), axial [q, r] on hexes. */
  at: [number, number];
  /** Integer props of the space: terrain, cost, obstacle, trap, a start marker. */
  props?: Record<string, number>;
  /** What is on a side, by side number: 'wall', 'door', 'doorway', or any kind the pack names. Unlisted sides are open inside the component and plain edge on its border. */
  sides?: Record<number, string>;
}

/** One face of a component (its back, or a die's face). Props here replace the base props of the same name; edges replace the base edges; spaces replace the base spaces. */
export interface SideDef {
  props?: Record<string, number | string>;
  edges?: EdgeDef[];
  spaces?: SpaceDef[];
}

export interface ComponentDef {
  /** Neutral slot id, e.g. "card-17". Names, text and art belong to asset packs. */
  slot: string;
  type: string;
  count: number;
  /** Integer or short-code attributes the rules use. */
  props?: Record<string, number | string>;
  /** Zone the components start in (default "box"). */
  zone?: string;
  /** Tier-2 effect for this component, as blocks. Run with { k: 'runEffect' }. */
  effect?: Stmt;
  /** Outline (default card). */
  shape?: ComponentShape;
  /** Polyomino squares as [x, y] pairs, before any turn. */
  cells?: [number, number][];
  /** Edges and inner features on the front, for edge matching (any shape with sides). */
  edges?: EdgeDef[];
  /** Spaces printed on the front (map tiles, rooms, board sections), for the maps helper. */
  spaces?: SpaceDef[];
  /** The grid the spaces sit on (default square; hex for a component of hex spaces). */
  grid?: 'square' | 'hex';
  /** The back, for components with two playable sides. Only components with a back or faces can be flipped. */
  back?: SideDef;
  /**
   * Every face, in order, for a component with more than two (a die: six faces,
   * each with its pips as a prop). Face 0 shows at the start. Use instead of
   * back; rollFace shows a random one, flip(c, n) a given one.
   */
  faces?: SideDef[];
  /**
   * Shows face 0 again whenever it moves to another zone, unless that zone
   * keeps 'side'. For cards whose use is chosen as they are played (split
   * cards): back in a hand or deck every use is open again. Without it a
   * component keeps the side it shows.
   */
  resetsFace?: true;
  rule?: string;
}

export interface CounterDef {
  name: string;
  perSeat?: boolean;
  initial?: number;
  min?: number;
  max?: number;
  /**
   * quantity (the default): points, resources, money, tokens. Changed only by transfer, which names where it
   * comes from and where it goes. bookkeeping: round numbers, markers, flags, which adjust and setCounter may change.
   */
  kind?: 'quantity' | 'bookkeeping';
  /** For a per-seat quantity: the global counter that holds its supply ('supply' in transfer). None: an unlimited supply. */
  supply?: string;
}

/** One end of a transfer: a seat's counter, the counter's supply, tokens piled on a component (its marks, named as the counter unless mark says), or nowhere (the rule creates or destroys the amount). */
export type TransferEnd = { seat: Expr } | { place: 'supply' | 'nowhere' } | { comp: Expr; mark?: string };

export interface VarDef {
  name: string;
  perSeat?: boolean;
  initial?: Json;
  /** Seat vars marked owner are only visible to their seat. Default public. */
  visibility?: 'public' | 'owner';
}

export interface RuleRef {
  /** Rule id, e.g. "R14". */
  id: string;
  /** Rulebook pointer by page/section only. Never quoted text. */
  ref: string;
}

export interface TriggerDef {
  on: string;
  when?: Expr;
  do: Stmt;
  rule?: string;
}

export interface PackGraph {
  /** Neutral pack id, e.g. "ldx.eight-ranks". */
  id: string;
  version: string;
  players: { min: number; max: number };
  rules: RuleRef[];
  components: ComponentDef[];
  zones: ZoneDef[];
  counters?: CounterDef[];
  vars?: VarDef[];
  triggers?: TriggerDef[];
  /** The whole game, setup included. */
  flow: Stmt;
  /** Counter holding each seat's final score (shown in results). */
  scoreCounter?: string;
  /** Lower score wins (for reporting only; winners come from endGame). */
  lowScoreWins?: boolean;
  /** Players win or lose together against the game: endGame(list()) is a shared loss, not a missing winner. */
  cooperative?: boolean;
  /** Seat evaluation for greedy bots, with $seat bound. Higher is better. */
  evaluate?: Expr;
}

/**
 * Read-only access a script block gets. It may read state and evaluate
 * expressions, and returns blocks (statements) or a value. It never mutates.
 */
export interface HookApi {
  readonly state: Readonly<GameState>;
  readonly pack: Readonly<PackGraph>;
  eval(e: Expr): Json;
  zoneItems(zone: ZoneId): readonly CompId[];
  prop(comp: CompId, name: string): number | string | null;
}
export type StmtHook = (api: HookApi, ...args: Json[]) => Stmt | Stmt[] | null;
export type ExprHook = (api: HookApi, ...args: Json[]) => Json;

/**
 * Why a script block exists: the rule it serves, what kind of code it is, the
 * closest helper on the helper menu and why that did not fit. Every script
 * block a pack writes itself needs one (helpers' own script blocks do not).
 * The engine ignores notes; the pack checker reads them for the gap report.
 */
export interface ScriptNote {
  /** The rule id it implements, or 'glue' for a few lines that only join helpers. */
  rule: string;
  /** Game logic is always fine. Component handling (moving, shuffling, dealing, placing, finding or counting components) should have been a helper. */
  kind: 'game logic' | 'component handling';
  /** What it does, in plain words. */
  does: string;
  /** The closest helper-menu row id, 'none' (no helper fits) or 'unknown' (not sure which fits). */
  closest: string;
  /** Why that helper did not fit: missing, too narrow, would need a change. 'glue' for glue. */
  whyNot: string;
}

export interface GamePack extends PackGraph {
  /** Script blocks (tier-3 hooks), by name. The only free code in a pack. */
  hooks?: Record<string, StmtHook | ExprHook>;
  /** A note per script block the pack writes itself, keyed by hook name. */
  scriptNotes?: Record<string, ScriptNote>;
}

// ---------------------------------------------------------------- blocks

export interface BlockBase {
  id?: string;
  rule?: string;
}

/** Expressions (logic blocks). Pure; evaluated against state and bindings. */
export type Expr =
  | (BlockBase & { k: 'lit'; v: Json })
  | (BlockBase & { k: 'get'; name: string })
  | (BlockBase & { k: 'var'; name: string; seat?: Expr })
  | (BlockBase & { k: 'counter'; name: string; seat?: Expr })
  | (BlockBase & { k: 'zone'; name: string; seat?: Expr; of?: Expr; seats?: Expr })
  | (BlockBase & { k: 'cards'; zone: Expr })
  | (BlockBase & { k: 'top'; zone: Expr })
  | (BlockBase & { k: 'bottom'; zone: Expr })
  | (BlockBase & { k: 'prop'; comp: Expr; name: string })
  | (BlockBase & { k: 'zoneOf'; comp: Expr })
  /** The face showing: 0 for the front, 1 for the back, or a die's face index. */
  | (BlockBase & { k: 'sideOf'; comp: Expr })
  /** The seats sharing a zone (its owner, or the set of a shared zone; empty for table zones). */
  | (BlockBase & { k: 'ownersOf'; zone: Expr })
  /** The zones of this name a seat owns or shares (in table order). */
  | (BlockBase & { k: 'zonesOf'; name: string; seat: Expr })
  /** Turns from upright, in steps of the shape (quarters for cards and squares, sixths for hexes). */
  | (BlockBase & { k: 'turnOf'; comp: Expr })
  /** Tokens of a kind sitting on a component (a number, not pieces). */
  | (BlockBase & { k: 'marksOf'; comp: Expr; name: string })
  /** The component a zone made with `on` belongs to, or null. */
  | (BlockBase & { k: 'hostOf'; zone: Expr })
  /** Position of a placed component, or null. */
  | (BlockBase & { k: 'posOf'; comp: Expr })
  /** The component in a zone whose position starts with the given coordinates, or null. */
  | (BlockBase & { k: 'at'; zone: Expr; coords: Expr })
  | (BlockBase & { k: 'seats'; from?: 'all' | 'active' | 'notOut' })
  | (BlockBase & { k: 'seatCount'; from?: 'all' | 'active' | 'notOut' })
  | (BlockBase & { k: 'status'; seat: Expr })
  | (BlockBase & { k: 'nextSeat'; seat: Expr; dir?: 1 | -1; skipOut?: boolean })
  | (BlockBase & { k: 'op'; op: Op; args: Expr[] })
  | (BlockBase & { k: 'cond'; c: Expr; a: Expr; b: Expr })
  | (BlockBase & { k: 'list'; items: Expr[] })
  | (BlockBase & { k: 'range'; from: Expr; to: Expr })
  | (BlockBase & { k: 'count'; of: Expr })
  | (BlockBase & { k: 'filter'; list: Expr; as: string; where: Expr })
  | (BlockBase & { k: 'map'; list: Expr; as: string; to: Expr })
  | (BlockBase & { k: 'agg'; fn: 'sum' | 'min' | 'max'; list: Expr; as?: string; of?: Expr })
  | (BlockBase & { k: 'sortBy'; list: Expr; as: string; key: Expr; desc?: boolean })
  | (BlockBase & { k: 'first'; list: Expr })
  /** Item i of a list, counting from 0 (null when there is none). */
  | (BlockBase & { k: 'nth'; list: Expr; i: Expr })
  | (BlockBase & { k: 'last'; list: Expr })
  | (BlockBase & { k: 'has'; list: Expr; item: Expr })
  | (BlockBase & { k: 'any'; list: Expr; as: string; where: Expr })
  /** The list with repeats taken out (first one kept). */
  | (BlockBase & { k: 'distinct'; list: Expr })
  /** A component's type, as declared on its row. */
  | (BlockBase & { k: 'typeOf'; comp: Expr })
  /** One named value out of a record, such as a trigger's event data (null when it has none). */
  | (BlockBase & { k: 'field'; of: Expr; name: string })
  /** A list of lists joined into one list, in order. */
  | (BlockBase & { k: 'flat'; list: Expr })
  | (BlockBase & { k: 'scriptValue'; name: string; args?: Expr[] });

export type Op =
  | '+' | '-' | '*' | 'div' | 'mod'
  | '==' | '!=' | '<' | '<=' | '>' | '>='
  | 'and' | 'or' | 'not' | 'isNull';

/** What a prompt asks for. Every legal answer is enumerable. */
export type ChoiceSpec =
  | { k: 'chooseComponent'; from: Expr; min?: number; max?: number }
  | { k: 'chooseSeat'; from: Expr }
  | { k: 'chooseZone'; from: Expr }
  | { k: 'chooseOption'; from: Expr }
  | { k: 'chooseNumber'; min: Expr; max: Expr }
  | { k: 'confirm' };

export type Order =
  | { k: 'clockwise'; from?: Expr }
  | { k: 'counterClockwise'; from?: Expr }
  | { k: 'byKey'; key: Expr; desc?: boolean }
  | { k: 'list'; seats: Expr };

/** Statements: flow blocks, effect blocks and script blocks. */
export type Stmt =
  // flow
  | (BlockBase & { k: 'seq'; body: Stmt[] })
  | (BlockBase & { k: 'loop'; label?: string; body: Stmt; while?: Expr; until?: Expr; max?: number })
  | (BlockBase & { k: 'break'; label?: string })
  | (BlockBase & { k: 'phase'; name: string; body: Stmt })
  | (BlockBase & { k: 'eachSeat'; order: Order; as?: string; body: Stmt; skip?: SeatStatus[]; untilAllPassed?: boolean })
  | (BlockBase & { k: 'allSeats'; seats?: Expr; as?: string; body: Stmt })
  | (BlockBase & { k: 'prompt'; seat: Expr; choice: ChoiceSpec; bind: string; ifNone?: 'skip'; label?: string })
  | (BlockBase & { k: 'race'; seats: Expr; choice: ChoiceSpec; bind: string; winner: string; label?: string })
  | (BlockBase & { k: 'if'; c: Expr; then: Stmt; else?: Stmt })
  | (BlockBase & { k: 'let'; name: string; value: Expr })
  | (BlockBase & { k: 'forEach'; list: Expr; as: string; body: Stmt })
  // effects
  /**
   * Move components to a zone: on top (default) or at the bottom; or at a depth
   * counted from the top (`index`: 0 = on top, past the bottom = at the
   * bottom); or at a random depth from lo to hi, both counted from the top
   * (`between`, one keyed draw per component).
   */
  | (BlockBase & { k: 'move'; comps: Expr; to: Expr; at?: 'top' | 'bottom'; index?: Expr; between?: Expr[] })
  | (BlockBase & { k: 'moveAll'; from: Expr; to: Expr; at?: 'top' | 'bottom' })
  /** Put a component in a zone at a position (a list of integers, e.g. [x, y]), optionally turned (a tile's rotation). */
  | (BlockBase & { k: 'place'; comp: Expr; to: Expr; pos: Expr; turn?: Expr })
  /** Turn a component to a face (given), else a two-sided one to its other side. */
  | (BlockBase & { k: 'flip'; comps: Expr; side?: Expr })
  /** Roll components with faces: each shows a random face (keyed draw). */
  | (BlockBase & { k: 'rollFace'; comps: Expr })
  /** Turn components: to a turn, or by some steps (sideways for a used card is turn 1). */
  | (BlockBase & { k: 'turn'; comps: Expr; to?: Expr; by?: Expr })
  /** Add (or with a negative number take) tokens of a kind on components. Never below zero. */
  | (BlockBase & { k: 'mark'; comps: Expr; name: string; by: Expr })
  | (BlockBase & { k: 'gather'; zones: string[]; to: Expr })
  /** Shuffle a zone; or only `top` items of it, starting `skip` items down from the top. */
  | (BlockBase & { k: 'shuffle'; zone: Expr; top?: Expr; skip?: Expr })
  | (BlockBase & { k: 'reveal'; comps: Expr })
  | (BlockBase & { k: 'peek'; comps: Expr; seats: Expr })
  | (BlockBase & { k: 'adjust'; counter: string; seat?: Expr; by: Expr })
  /** Move an amount of a quantity from one end to another in one step. short: when the source has too little, move nothing (skip, the default), what there is (partial), or stop the game (error). */
  | (BlockBase & { k: 'transfer'; counter: string; amount: Expr; from: TransferEnd; to: TransferEnd; short?: 'skip' | 'partial' | 'error' })
  | (BlockBase & { k: 'setCounter'; counter: string; seat?: Expr; value: Expr })
  | (BlockBase & { k: 'setVar'; name: string; seat?: Expr; value: Expr })
  | (BlockBase & { k: 'setStatus'; seat: Expr; status: SeatStatus })
  | (BlockBase & { k: 'emit'; event: string; data?: Record<string, Expr> })
  | (BlockBase & { k: 'roll'; dice: string; bind: string; stream?: string })
  | (BlockBase & { k: 'endGame'; winners: Expr })
  | (BlockBase & { k: 'runEffect'; comp: Expr })
  | (BlockBase & { k: 'script'; name: string; args?: Expr[] })
  /**
   * A legacy change: it takes effect now and goes into the permanent log kept
   * between games, so every later game starts with it (see LegacyEntry).
   * destroy, retire, unlock, move: components go to zone `to` and start there
   * from now on. edit: a saved change to a prop (a sticker): `value` (null
   * takes it off) or `by` (a tally). set: a counter or var starts at `value`;
   * add: a counter starts `by` higher.
   */
  | (BlockBase & {
      k: 'legacy';
      op: LegacyOp;
      comps?: Expr;
      to?: Expr;
      name?: string;
      value?: Expr;
      by?: Expr;
      counter?: string;
      var?: string;
      seat?: Expr;
    });

export type LegacyOp = 'destroy' | 'retire' | 'unlock' | 'move' | 'edit' | 'set' | 'add';

/**
 * One entry of the permanent log a legacy game keeps between games, as the
 * engine applies it (component and zone ids of this pack version). A campaign
 * file stores the same entries with components named by slot (see campaign.ts).
 */
export type LegacyEntry =
  /** The component starts in this zone from now on (destroyed, retired, unlocked into play, kept by a character). */
  | { op: 'destroy' | 'retire' | 'unlock' | 'move'; comp: CompId; to: ZoneId; rule?: string }
  /** A saved prop over the printed one, whatever face shows (null takes the change off). */
  | { op: 'edit'; comp: CompId; name: string; value: number | string | null; rule?: string }
  /** A counter or var starts at this value. */
  | { op: 'set'; counter?: string; var?: string; seat?: SeatId; value: Json; rule?: string }
  /** A counter starts this much higher. */
  | { op: 'add'; counter: string; seat?: SeatId; by: number; rule?: string };

export type SeatStatus = 'active' | 'passed' | 'out';

// ---------------------------------------------------------------- state

export interface Component {
  id: CompId;
  slot: string;
  type: string;
  props: Record<string, number | string>;
  /** Per-component knowledge override: 'all' when face up, or seats who have seen it. */
  known: 'all' | SeatId[];
  /** The face showing when not the first: 1 for a back, or a die's face index (props then include that face's). */
  side?: number;
  /** Turns from upright in steps of its shape. Absent when upright. */
  turn?: number;
  /** Tokens sitting on it, by kind. Absent when none. */
  marks?: Record<string, number>;
  /**
   * Saved changes to its props that outlast a game (stickers, writing on it),
   * laid over the printed props of whatever face shows. Only the legacy block
   * and a legacy start set them. Absent when none.
   */
  edits?: Record<string, number | string>;
}

export interface Zone {
  id: ZoneId;
  name: string;
  shape: ZoneShape;
  visibility: Visibility;
  owner: SeatId | null;
  /** Seats sharing the zone (a zone declared `shared`); owner is then null. */
  owners?: SeatId[];
  /** Component ids, index 0 = bottom, last = top. */
  items: CompId[];
}

export type NodeRef = string | { inline: Stmt };

export interface Frame {
  node: NodeRef;
  pc: number;
  env: Record<string, Json>;
  /** Rule in force: the block's own rule, else inherited from the block that started it. */
  rule?: string;
  data?: Record<string, Json>;
}

export interface Prompt {
  id: string;
  seat: SeatId;
  /** Seat key of the allSeats branch this prompt lives in, or null for the main stack. */
  branch: SeatId | null;
  kind: ChoiceSpec['k'];
  options: Json[];
  label?: string;
  /** Block id that asked. */
  block: string;
  rule?: string;
  race?: boolean;
}

export interface LogEvent {
  i: number;
  op: string;
  /** Full detail; redacted per viewer by `viewEvent`. */
  data: Record<string, Json>;
  /** Seats that may see the full detail; 'all' for public events. */
  vis: 'all' | SeatId[];
  /** Keys of `data` everyone may see even when `vis` is restricted. */
  pub?: string[];
  /** Block and rule that caused it (move tracing). */
  block?: string;
  rule?: string;
}

export interface GameResult {
  winners: SeatId[];
  scores: Record<SeatId, number>;
}

export interface GameState {
  pack: string;
  packVersion: string;
  /** Version: number of answers applied. */
  v: number;
  /** Secret table seed. Never leaves the host; never in a view. */
  seed: string;
  /** Keyed draw counters per stream. Secret. */
  draws: Record<string, number>;
  seats: SeatId[];
  status: Record<SeatId, SeatStatus>;
  components: Record<CompId, Component>;
  zones: Record<ZoneId, Zone>;
  /** Which zone each component is in (kept in step with zone items). */
  where: Record<CompId, ZoneId>;
  /** Position of components placed on a grid-like zone: integers such as [x, y] (rotation is the component's turn). Cleared when they move. */
  pos: Record<CompId, number[]>;
  counters: Record<string, number>;
  vars: Record<string, Json>;
  stack: Frame[];
  prompts: Prompt[];
  nextPromptId: number;
  log: LogEvent[];
  /** Log index of the last event that revealed information or used randomness. Take-backs cannot cross it. */
  lastIrreversible: number;
  /** Answer version at which lastIrreversible was set. */
  irreversibleAtV: number;
  /** Execution counter (blocks run), for termination checks. */
  steps: number;
  /** Times each rule-tagged block was entered: rulebook coverage for the referee. */
  fired: Record<string, number>;
  result: GameResult | null;
}

export interface Answer {
  seat: SeatId;
  prompt: string;
  choice: Json;
}
