// Workbench data formats. Every workbench view (build, game health, ambiguity
// board, component explorer, model comparison) reads only these records, so
// the same pattern (run, findings, evidence, fix, rerun, compare) can be
// reused by Ovid. Nothing here is specific to one game.

import type { Json } from '@ludidux/graph';

/** Findings are kept in separate bands and never ranked by alarm. */
export type Band = 'break' | 'ambiguity' | 'observation';

export type FindingStatus = 'open' | 'intended' | 'fixed' | 'wont-fix';

/** Something that backs a finding up. Every kind can be opened from the workbench. */
export type Evidence =
  /** A game that can be replayed exactly: seed, seat count, answers, and the answer index where it matters. */
  | { kind: 'replay'; pack: string; packHash: string; seed: string; seats: number; answers: Json[]; at?: number }
  /** A measured number with its sample size. */
  | { kind: 'stat'; label: string; value: number; n: number; baseline?: number }
  /** A rule of the pack (and its rulebook reference). */
  | { kind: 'rule'; rule: string; ref?: string }
  /** A scenario test (by file and name) and whether it passed. */
  | { kind: 'scenario'; file: string; name: string; passed: boolean; message?: string }
  /** A place in the rulebook. */
  // (Section reference only: the rulebook's text is never copied into Ludidux.)
  | { kind: 'rulebook'; ref: string };

export interface Finding {
  /** Stable id: the same problem found again gets the same id, so "intended" marks stick. */
  id: string;
  band: Band;
  /** Machine kind, e.g. "invariant.secrecy", "coverage.rule-never-fired", "balance.seat-order", "component.win-association". */
  kind: string;
  /** One neutral sentence: what was seen, not a verdict. */
  title: string;
  detail?: string;
  rules: string[];
  /** How strong the evidence is: sample size and, for stats, a standard score (0 for breaks, which are certain). */
  strength: { n: number; z?: number };
  evidence: Evidence[];
  status: FindingStatus;
}

/** One reading of an ambiguous rule. */
export interface Reading {
  id: string;
  text: string;
  /** Pack variant implementing it, when one exists (for variant playouts). */
  variant?: string;
}

export interface Ambiguity {
  id: string;
  /** Rule id(s) in the pack and the rulebook section. */
  rules: string[];
  ref: string;
  question: string;
  readings: Reading[];
  /** Measured stakes per reading from variant playouts (e.g. win-rate shift), when run. */
  stakes?: Record<string, Evidence[]>;
  decision?: Decision;
  /** A web search query in the game's own terms (kept with the run, never in a rule pack). */
  search?: string;
}

export interface Decision {
  /** What was decided: a reading id, "intended", "fix", and so on. */
  choice: string;
  by: 'person' | 'answer-key' | 'agent';
  who?: string;
  reason: string;
  at?: string;
  /** Links the decision rests on (web search results, a forum thread a person read). Links only, never their text. */
  sources?: string[];
}

/** The person's rulings for one game, written once, so every model tier gets the same help. */
export interface AnswerKey {
  pack: string;
  game: string;
  rulings: { ambiguity: string; reading: string; reason: string; ref: string }[];
  /** The ambiguities the rulings answer, with their readings (scored against what a builder model finds). */
  ambiguities: { id: string; question: string; readings: { id: string; text: string }[] }[];
  /** Checkpoint answers the pipeline may ask for (component list sign-off and so on), by checkpoint and question. */
  checkpoints?: Record<string, Record<string, string>>;
  /** Gold counters that are bookkeeping, not play: fidelity leaves them out. */
  fidelityIgnoreCounters?: string[];
}

export type StageName = 'intake' | 'components' | 'spec' | 'scenarios' | 'encode' | 'referee' | 'runthrough';
export const STAGES: StageName[] = ['intake', 'components', 'spec', 'scenarios', 'encode', 'referee', 'runthrough'];

export interface GateResult {
  gate: string;
  pass: boolean;
  metrics: Record<string, number>;
  findings: string[];
}

/** One recorded job (an Ovid-style job): enough to rerun it and to cost it. */
export interface JobRecord {
  id: string;
  stage: StageName;
  role: string;
  /** Model id, or "person" or "none" for jobs without a model. */
  model: string;
  contextPack?: string;
  prompts?: string;
  inputs: string[];
  outputs: string[];
  /** in counts every input token, cached or not; cacheRead and cacheWrite (from the ledger, added at publish) say how many of them were cache hits and writes. */
  tokens?: { in: number; out: number; cacheRead?: number; cacheWrite?: number };
  costUsd?: number;
  ms?: number;
  /** Repair round this job belongs to (0 = first attempt). */
  round: number;
  /** The one change this round made, in words. */
  change?: string;
}

export interface Stage {
  name: StageName;
  status: 'pending' | 'pass' | 'fail' | 'skipped';
  gates: GateResult[];
  jobs: JobRecord[];
  /** Person minutes and corrections at checkpoints 2, 3 and 7. */
  person?: { minutes: number; corrections: number };
}

export interface Run {
  id: string;
  kind: 'referee' | 'pipeline' | 'fidelity';
  pack: { id: string; version: string; hash: string };
  game?: string;
  /** Model tier for pipeline runs; "hand" for hand-encoded packs. */
  tier: string;
  repeat?: number;
  config: Record<string, Json>;
  stages: Stage[];
  findings: Finding[];
  ambiguities: Ambiguity[];
  /** Run this one was rerun from, for before-and-after views. */
  parent?: string;
  /** Summary numbers for the component explorer and health views (referee runs). */
  stats?: Json;
}
