export * from './builders.js';
export { lintPack, definePack, PackLintError, type LintIssue } from './lint.js';
export type { GamePack, ScriptNote, ZoneDef, ComponentDef, ComponentShape, EdgeDef, SideDef, SpaceDef, CounterDef, VarDef, RuleRef, TriggerDef, Stmt, Expr } from '@ludidux/core';
export * as deckbuilding from './modules/deckbuilding.js';
export * as market from './modules/market.js';
// Resources and costs: kinds held as counters or components, paying with wilds and any-kind, trading, limits, a supply that runs out.
export * as resources from './modules/resources.js';
export * as tiles from './modules/tiles.js';
export * as playingcards from './modules/playingcards.js';
export { rummy } from './modules/rummy.js';
export { tricks } from './modules/tricks.js';
export * as board from './modules/board/index.js';
export * as maps from './modules/maps/index.js';
export * as actors from './modules/maps/actors.js';
// Legacy: the permanent log kept between games, laid over every later game.
export * as legacy from './modules/legacy.js';
// Card and deck helpers: several small ones a builder picks and combines. They
// check what a component can do, never its type, so tiles, boards and dice in a
// stack, hand or bag work the same.
export * as deckSetup from './modules/cards/setup.js';
export * as deckOrder from './modules/cards/order.js';
export * as shuffling from './modules/cards/shuffle.js';
export * as hands from './modules/cards/hand.js';
export * as gaining from './modules/cards/gain.js';
export * as bag from './modules/cards/bag.js';
export * as drafting from './modules/cards/draft.js';
// End of the game and scoring: game end triggers, final rounds, fixed round
// counts, cascading tie-breaks; majorities, scoring tables, sets, per-item
// bonuses. They read numbers and props, never a component's type.
export * as ending from './modules/ending.js';
export * as scoring from './modules/scoring.js';
// Objectives, goals and quests: quests and contracts held with requirements and rewards, secret objectives dealt
// and kept, progress on a goal, shared goals claimed first, by everyone or in order, goal scoring at the end.
export * as objectives from './modules/objectives.js';
// Worker placement: any pieces, dice, cards or tokens placed on any components acting as action spaces; blocking,
// capacity, bumping, later resolution, recall.
export * as workers from './modules/workers.js';
// Tracks: a marker moving along numbered spaces (score, reputation, tech, temperature, turn order), with bonuses
// at spaces, thresholds, every Nth space and past the end. The position is a number, whatever shows it.
export * as tracks from './modules/tracks.js';
// Auctions and bidding: open (raise or pass), once round, sealed, descending; who pays what to whom (second price,
// all pay, to the seller or the other players); bids with money or components; results for turn order.
export * as auction from './modules/auction.js';
// Action and role selection: pick in turn or all at once in secret, then carry out in order (followers, clashes,
// bonuses on roles nobody took, no repeats); a rondel.
export * as selection from './modules/selection.js';
// Triggered abilities: when X happens, do Y, from anything in play; limits, order, reactions, chains, ongoing effects.
export * as abilities from './modules/abilities.js';
// Cards with several uses, one chosen as the card is played (split cards), and cards attached round a host card
// (sides with a limit, sharing, scoring by host and place).
export * as uses from './modules/uses.js';
export * as attach from './modules/attach.js';
// Limits that move and have exceptions (as many as your influence; takes no space; two share one), projects finished
// by putting matching parts under them, and leading an action with your own card for the others to follow.
// What a thing stands for: wilds, two-colour cards and "counts as" are one idea, a set of kinds the player chooses from.
export * as standsFor from './modules/standsfor.js';
export * as limits from './modules/limits.js';
export * as projects from './modules/projects.js';
export * as leadFollow from './modules/leadfollow.js';
// Turn order and the first player: a first player marker that moves, order set by a track, score, bid or passing,
// reversing, skipping, extra turns, passing out of a round, continuous play round the table.
export * as turnOrder from './modules/turnorder.js';
export { HELPER_MENU, MATCHING, SCRIPT_RULES, menuIds, menuFiles, renderMenu, type ComponentRole, type MenuGroup, type MenuRow } from './menu.js';
export { helperHooks, helperOf, noteProblems, scriptSignals, checkedKind, signalWords, type ScriptSignals } from './scripts.js';
