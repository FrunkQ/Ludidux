// A loaded pack: the block graph numbered and indexed, plus lookups the
// interpreter needs. The pack's graph is copied, so loading never changes it.

import { numberBlocks, graphHash, type Block } from '@ludidux/graph';
import type { ComponentDef, CounterDef, GamePack, PackGraph, Stmt, TriggerDef, VarDef, ZoneDef, ExprHook, StmtHook } from './types.js';

export class EngineError extends Error {
  constructor(message: string, public readonly block?: string) {
    super(block ? `${message} (block ${block})` : message);
  }
}

/** Raised when the game cannot continue: a prompt with no legal choice and no "skip" path. */
export class StuckError extends EngineError {}

export interface Ruling {
  /** The single point every applied effect passes through. Ludidux always accepts; a GM-driven program could adjust or skip. */
  (op: { op: string; data: Record<string, unknown> }): 'accept' | 'skip';
}

export interface RuntimeOptions {
  /** Check that script blocks do not mutate state (hash before and after). Slower; the referee turns it on. */
  checkHookPurity?: boolean;
  ruling?: Ruling;
  /** Hard stop on blocks run per answer, to catch infinite loops. */
  maxStepsPerAnswer?: number;
  /**
   * How random results are drawn. 'keyed' (default): per zone and stream, as
   * in play. 'content': a shuffle depends only on which slots are shuffled (and
   * how often that same set was shuffled before), and a roll only on the dice
   * and its count; so two different encodings of one game, given the same seed,
   * deal the same cards. Used by the fidelity check.
   */
  draws?: 'keyed' | 'content';
}

export class Runtime {
  readonly graph: PackGraph;
  readonly hooks: Record<string, StmtHook | ExprHook>;
  readonly index: Map<string, Block>;
  readonly zoneDefs = new Map<string, ZoneDef>();
  readonly counterDefs = new Map<string, CounterDef>();
  readonly varDefs = new Map<string, VarDef>();
  readonly compDefs = new Map<string, ComponentDef>();
  readonly triggers = new Map<string, { def: TriggerDef; id: string }[]>();
  readonly ruleIds = new Set<string>();
  readonly hash: string;
  readonly options: Required<Omit<RuntimeOptions, 'ruling'>> & { ruling?: Ruling };

  constructor(pack: GamePack, options: RuntimeOptions = {}) {
    // Script notes explain code for the pack checker; they are not part of the game, so not of its hash.
    const { hooks, scriptNotes: _notes, ...graph } = pack;
    this.graph = JSON.parse(JSON.stringify(graph)) as PackGraph;
    this.hooks = hooks ?? {};
    this.options = {
      checkHookPurity: options.checkHookPurity ?? false,
      maxStepsPerAnswer: options.maxStepsPerAnswer ?? 200_000,
      draws: options.draws ?? 'keyed',
      ruling: options.ruling,
    };
    // Looks only say how to draw a component: changing one must not orphan saved games.
    this.hash = graphHash({ ...this.graph, components: this.graph.components.map(({ look: _look, ...c }) => c) });

    this.index = numberBlocks(this.graph.flow, 'flow');
    for (const c of this.graph.components) {
      if (this.compDefs.has(c.slot)) throw new EngineError(`duplicate component slot "${c.slot}"`);
      this.compDefs.set(c.slot, c);
      if (c.effect) numberBlocks(c.effect, `fx.${c.slot}`, this.index);
    }
    (this.graph.triggers ?? []).forEach((t, i) => {
      numberBlocks(t.do, `trg.${i}`, this.index);
      const list = this.triggers.get(t.on) ?? [];
      list.push({ def: t, id: `trg.${i}` });
      this.triggers.set(t.on, list);
    });
    for (const z of this.graph.zones) {
      if (this.zoneDefs.has(z.name)) throw new EngineError(`duplicate zone "${z.name}"`);
      this.zoneDefs.set(z.name, z);
    }
    if (!this.zoneDefs.has('box')) this.zoneDefs.set('box', { name: 'box', shape: 'set', visibility: 'hidden' });
    for (const c of this.graph.counters ?? []) this.counterDefs.set(c.name, c);
    for (const v of this.graph.vars ?? []) this.varDefs.set(v.name, v);
    for (const r of this.graph.rules) this.ruleIds.add(r.id);
  }

  block(id: string): Stmt {
    const b = this.index.get(id);
    if (!b) throw new EngineError(`unknown block "${id}"`);
    return b as unknown as Stmt;
  }

  effectBlockId(slot: string): string | null {
    return this.compDefs.get(slot)?.effect ? `fx.${slot}` : null;
  }
}
