// Asset packs: the private half of a game. A rule pack holds raw rules under
// neutral slot ids; an asset pack holds what the real components look like and
// say (names, text, pictures, backs, shapes). Asset packs are made on the
// person's own device by the import tool and never go into this repository.
//
// An asset pack can exist before any rule pack: digitising a game's components
// is the first step, and its inventory feeds the creation pipeline's component
// stage. Each item may later be linked to a rule pack slot.

export const ASSET_FORMAT = 'ludidux.assets/1' as const;

/** What kind of physical thing an item is. Open-ended: "other" covers the rest. */
export type ItemKind = 'card' | 'tile' | 'board' | 'mat' | 'token' | 'piece' | 'die' | 'other';
export const ITEM_KINDS: ItemKind[] = ['card', 'tile', 'board', 'mat', 'token', 'piece', 'die', 'other'];

/** A picture kept in the store, by key. Bytes live beside the pack, not inside the JSON. */
export interface ImageRef {
  /** Store key, e.g. "img/3f2a…" (content hash). */
  key: string;
  mime: string;
  w?: number;
  h?: number;
  /** Where it came from: file name inside a zip, a photo, a scan. Free text, private. */
  source?: string;
}

/** Outline of a flat item, in millimetres if known, else relative units. */
export type Shape =
  | { k: 'rect'; w: number; h: number; radius?: number }
  | { k: 'hex'; size: number; pointy?: boolean }
  | { k: 'circle'; d: number }
  | { k: 'poly'; points: [number, number][] }
  /** A piece from the Designer's Delight Box (packages/core/src/look.ts). */
  | { k: 'standard'; name: 'cube' | 'disc' | 'meeple' | 'pawn' | 'cylinder' | 'house' | 'wizard' | 'guard' | 'robot' | 'cat' | 'sheep' | 'ship' | 'tower' | 'tree'; colour?: string };

/** A die: one entry per face. Rolls still go through the engine's keyed `roll`. */
export interface DieDef {
  faces: { value?: number; symbol?: string; image?: ImageRef; weight?: number }[];
  colour?: string;
}

/** A back shared by many items (a deck, a card type), or a generated one. */
export interface BackDef {
  id: string;
  image?: ImageRef;
  /** Used to draw a default back when there is no good picture. */
  generated?: { colour: string; pattern: 'plain' | 'stripes' | 'dots' | 'diamonds'; label?: string };
  /** The card type (item group) this back belongs to, e.g. "intrigue". */
  group?: string;
}

export interface AssetItem {
  /** Local id inside this asset pack, e.g. "card-047". Stable once made. */
  id: string;
  kind: ItemKind;
  /** Group within the game: "project", "corporation", "prelude", "hex tile". */
  group?: string;
  /** Printed number or code, if any. The usual key for matching lists to pictures. */
  number?: string;
  name?: string;
  /** Printed text, plain. */
  text?: string;
  /** Other printed values, as read from a list (cost, tags, points). Strings as printed. */
  fields?: Record<string, string>;
  /** How many copies the game has. */
  count: number;
  face?: ImageRef;
  /** A per-item back picture, when the game has one. */
  backImage?: ImageRef;
  /** Shared back by id. Falls back to the pack's defaultBack. */
  back?: string;
  shape?: Shape;
  die?: DieDef;
  /** The rule pack slot this item stands for, once linked. */
  slot?: string;
  /** Picture good enough to show (false: draw a face from text instead). */
  faceOk?: boolean;
}

export interface AssetPack {
  format: typeof ASSET_FORMAT;
  /** Local id of this asset pack. */
  id: string;
  /** The person's own title for the game. Private, like everything here. */
  title: string;
  /** Rule pack this dresses, e.g. "ldx.seventy-two-tiles", once known. */
  rulePack?: string;
  items: AssetItem[];
  backs: BackDef[];
  defaultBack?: string;
  /** Where the content came from, for the person's own records. */
  sources?: { kind: 'list' | 'images' | 'zip' | 'photo' | 'scan' | 'typed'; name: string; note?: string }[];
  updated?: string;
}

export function emptyPack(id: string, title: string): AssetPack {
  return { format: ASSET_FORMAT, id, title, items: [], backs: [], sources: [] };
}
