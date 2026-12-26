import type { BoxColour } from '@ludidux/core';
import type { AssetPack } from '@ludidux/intake';
import type { Sides } from './box/index.js';

/** A square board drawn under the pieces, with click-to-move from prompt answers. */
export interface BoardSpec {
  /** The rule pack's grid zone that holds the pieces. */
  zone: string;
  w: number;
  h: number;
  /** Art key of the empty board picture. */
  art: string;
  /** Seats that see the board turned round, and the picture they see (labels the right way up). */
  flipFor?: string[];
  artFlipped?: string;
  /** Reads a prompt answer as a move between squares, [x, y] from the bottom-left. */
  moveSquares?: (choice: unknown) => { from: [number, number]; to: [number, number]; extra?: string } | undefined;
  /** Plain words for a move's extra letter (e.g. "q" is "queen"). */
  extraName?: (extra: string) => string;
}

/** One place in a card spread. */
export interface SpreadCell {
  zone: string;
  label?: string;
  /** top: only the top card (a pile); fan: every card, overlapping downward (a column). */
  show: 'top' | 'fan';
  /** A hidden zone drawn as face-down cards under this one (a column's face-down part). */
  under?: string;
}

/** A card table laid out as a spread (patience), with tap-to-move. */
export interface SpreadSpec {
  rows: SpreadCell[][];
  /** The answer for moving the card at `index` of zone `from` (and those on it) to zone `to`, if any. */
  tap: (from: { zone: string; index: number }, to: string) => string | undefined;
  /** The answers a single tap on a zone may mean (e.g. the stock: draw or turn over), first legal one wins. */
  tapOne?: (zone: string) => string[];
}

/** A public domain game that ships with Ludidux: its own drawn assets, linked to a rule pack. */
export interface BundledGame {
  /** The game's common name (public domain games only). */
  title: string;
  assets: AssetPack;
  /** SVG documents by art key (the asset pack's ImageRef keys). */
  art: Record<string, string>;
  /** Art key for a component, from its rule pack props (none: the table's own drawing, e.g. standard cards). */
  face?: (props: Record<string, unknown>) => string | undefined;
  /** Size of a drawn face in rem, [width, height] (default a small square piece). */
  faceSize?: (props: Record<string, unknown>) => [number, number] | undefined;
  /** Plain words for a prompt answer the table would otherwise show raw (e.g. "s2:7" is "Ask Ben for sevens"). */
  optionLabel?: (option: unknown, seatName: (seat: string) => string, compName: (id: string) => string) => string | undefined;
  /** Plain words for a component, from its props (e.g. "black knight"). */
  name?: (props: Record<string, unknown>) => string | undefined;
  board?: BoardSpec;
  /**
   * What the rules call each side, by seat, and its usual colour. Pieces are drawn in
   * the players' own colours and the rules text follows: "Orange (as White) goes first".
   */
  sides?: Sides;
  /** A component's picture in its player's colour (none: the art in `face`). */
  tint?: (props: Record<string, unknown>, colour: BoxColour) => string | undefined;
  /** Card table drawn as a spread instead of zone boxes. */
  spread?: SpreadSpec;
  /** Zones left out while empty (e.g. eighteen meld places, most unused). */
  hideWhenEmpty?: string[];
  /** Zones the table need not draw (spare pieces, the box), shown folded instead. */
  quietZones?: string[];
  learn?: Learn;
}

/** A piece on a square for a teaching diagram: [art key, square like "e4"]. */
export type Placed = [string, string];

/** One small lesson: a position, squares to light up, and what it shows. */
export interface Lesson {
  title: string;
  /** The idea in one line. */
  idea: string;
  /** Board games: pieces on squares. */
  position?: Placed[];
  /** Squares to light up (where the piece can go, a threat). */
  marks?: string[];
  /** Card games: cards by standard slot ("8s", "Qh"), in labelled rows; `lit` lists the cards to light up. */
  cards?: { label: string; slots: string[] }[];
  lit?: string[];
  /** Plain words, a short paragraph. */
  text: string;
}

/** Strategy in Alex's three layers, plus mistakes, in our own words. */
export interface Strategy {
  /** Where this comes from (always our own general write-up for now). */
  source: string;
  longTerm: string[];
  mediumTerm: string[];
  eachTurn: string[];
  mistakes: string[];
}

/** Who a rules text is written for. */
export type Level = 'beginner' | 'regular' | 'advanced';

/**
 * One exact statement of a game's rules, the checklist every level is held to.
 * `id` starts with the rule pack's rule id ("R4.follow" belongs to rule R4).
 */
export interface RulePoint {
  id: string;
  /** The rule, stated exactly (from docs/games/<game>.md). */
  says: string;
  /** Words a paragraph covering this point must contain: one from each list. */
  must?: string[][];
  /** A false version of the rule: the contradiction check must be able to tell it from `says`. */
  wrong?: string;
}

/** A paragraph of a rules text, tied to the points it covers, so a rule change shows what to rewrite. */
export interface LevelPara {
  text: string;
  covers: string[];
  /** Points covered by a genre term used in the text, not spelled out (advanced level): term -> points. */
  terms?: Record<string, string[]>;
  /** An example that shows this paragraph's idea. */
  example?: string;
}
export interface LevelSection {
  heading: string;
  paras: LevelPara[];
}

/** One step of an animated example: a caption and the moves made under it. */
export interface ExampleStep {
  say: string;
  /** Moves made in this step, as [seat, component slot or the pack's own answer]. The real engine plays them, so an illegal one fails the tests. */
  play?: [string, string][];
  /** Then this many moves by whoever is next, each taking the first legal choice. */
  auto?: number;
  /** Take over what the previous step's moves set off, from the first change to this zone, or from the first "counter" change. */
  from?: string;
  /** What the viewer may choose now, by slot ("all": everything in hand). Checked against the engine, then lit up; the rest is dimmed. */
  can?: string[] | 'all';
  /** Board games: `can` lists moves as the pack's own answers ("g1f3"); with this, only those starting here. */
  canFrom?: string;
  /** Board games: squares to light up ("e4"). */
  squares?: string[];
  /** Components to light up, by slot. */
  lit?: string[];
}

/** A short scripted piece of a real game, played by the engine on the table view. */
export interface Example {
  id: string;
  title: string;
  /** Rule points it shows. */
  covers: string[];
  /** Whose eyes we see through. */
  viewer: string;
  names: Record<string, string>;
  /** The starting deal: zone id -> slots, bottom first. */
  setup: Record<string, string[]>;
  /** Zone that takes whatever the setup displaces. */
  spill: string;
  /** Moves made before the example opens, unseen; then `beforeAuto` first-legal moves. */
  before?: [string, string][];
  beforeAuto?: number;
  /** Zones left out of the picture (empty or beside the point). */
  hide?: string[];
  steps: ExampleStep[];
}

/** Learn to play: rules in plain words, at three levels where written, lessons and strategy. */
export interface Learn {
  /** One paragraph: what the game is and how you win. */
  quick: string;
  /** The full rules, by section. Section names match the rule pack's rule refs where possible. */
  rules: { heading: string; lines: string[] }[];
  lessons: Lesson[];
  strategy: Strategy;
  /** The exact rules as a checklist, and the three texts held to it. */
  points?: RulePoint[];
  levels?: Record<Level, LevelSection[]>;
  examples?: Example[];
}
