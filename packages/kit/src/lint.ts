// Kit lints: catch at build time the mistakes models (and people) make most,
// before a single game is played. Errors block a pack; warnings are reported.

import { walkBlocks, type Block } from '@ludidux/graph';
import type { GamePack } from '@ludidux/core';

export interface LintIssue {
  level: 'error' | 'warn';
  code: string;
  message: string;
  where?: string;
}

const BINDERS: Record<string, string[]> = {
  prompt: ['bind'], race: ['bind', 'winner'], let: ['name'], roll: ['bind'],
  forEach: ['as'], eachSeat: ['as'], allSeats: ['as'], filter: ['as'], any: ['as'], map: ['as'], agg: ['as'], sortBy: ['as'],
};

export function lintPack(pack: GamePack): LintIssue[] {
  const issues: LintIssue[] = [];
  const err = (code: string, message: string, where?: string) => issues.push({ level: 'error', code, message, where });
  const warn = (code: string, message: string, where?: string) => issues.push({ level: 'warn', code, message, where });

  const zones = new Map(pack.zones.map((z) => [z.name, z]));
  if (!zones.has('box')) zones.set('box', { name: 'box', shape: 'set', visibility: 'hidden' });
  const counters = new Set((pack.counters ?? []).map((c) => c.name));
  const vars = new Set((pack.vars ?? []).map((v) => v.name));
  const ruleIds = new Set(pack.rules.map((r) => r.id));
  const hooks = new Set(Object.keys(pack.hooks ?? {}));
  const usedRules = new Set<string>();
  const usedHooks = new Set<string>();
  const bound = new Set<string>(['self', 'event', 'seat']);
  const gets: { name: string; where: string }[] = [];
  const labels = new Set<string>();
  const breaks: { label?: string; where: string }[] = [];
  let endGames = 0;

  const roots: [string, unknown][] = [['flow', pack.flow]];
  pack.components.forEach((c) => {
    if (c.effect) roots.push([`effect ${c.slot}`, c.effect]);
  });
  (pack.triggers ?? []).forEach((t, i) => roots.push([`trigger ${i}`, t.do], [`trigger ${i} when`, t.when]));
  if (pack.evaluate) roots.push(['evaluate', pack.evaluate]);

  for (const [rootName, root] of roots) {
    walkBlocks(root, (b: Block, path) => {
      const where = `${rootName}${path}`;
      if (b.rule) {
        usedRules.add(b.rule);
        if (!ruleIds.has(b.rule)) err('unknown-rule', `block uses rule "${b.rule}", which is not in the rules list`, where);
      }
      for (const field of BINDERS[b.k] ?? []) if (typeof b[field] === 'string') bound.add(b[field] as string);
      switch (b.k) {
        case 'get':
          gets.push({ name: b.name as string, where });
          break;
        case 'zone': {
          const z = zones.get(b.name as string);
          if (!z) err('unknown-zone', `zone "${b.name}" is not declared`, where);
          else if (z.perSeat && !b.seat) err('zone-needs-seat', `zone "${b.name}" is per seat; give a seat`, where);
          else if (!z.perSeat && b.seat) err('zone-not-per-seat', `zone "${b.name}" is not per seat; drop the seat`, where);
          break;
        }
        case 'gather':
          for (const n of b.zones as string[]) if (!zones.has(n)) err('unknown-zone', `gather names unknown zone "${n}"`, where);
          break;
        case 'counter':
        case 'adjust':
        case 'setCounter': {
          const n = (b.k === 'counter' ? b.name : b.counter) as string;
          if (!counters.has(n)) err('unknown-counter', `counter "${n}" is not declared`, where);
          break;
        }
        case 'var':
        case 'setVar':
          if (!vars.has(b.name as string)) err('unknown-var', `var "${b.name}" is not declared`, where);
          break;
        case 'script':
        case 'scriptValue':
          usedHooks.add(b.name as string);
          if (!hooks.has(b.name as string)) err('unknown-script', `script block "${b.name}" is not in the pack's hooks`, where);
          break;
        case 'loop':
          if (b.label) labels.add(b.label as string);
          if (!b.until && !b.while && b.max === undefined && !hasExit(b, b.label as string | undefined)) {
            err('loop-no-exit', 'loop has no until, while, max, matching break or endGame: it can never end', where);
          }
          break;
        case 'break':
          breaks.push({ label: b.label as string | undefined, where });
          break;
        case 'allSeats': {
          let nested = false;
          walkBlocks(b.body, (inner) => {
            if (inner.k === 'allSeats') nested = true;
          });
          if (nested) err('nested-allseats', 'allSeats inside allSeats is not supported', where);
          break;
        }
        case 'prompt': {
          const ch = b.choice as { k: string };
          if (!b.ifNone && ch.k !== 'confirm' && ch.k !== 'chooseNumber') {
            warn('prompt-may-be-empty', 'prompt has no "ifNone: skip" path; the referee reports it if it is ever empty', where);
          }
          break;
        }
        case 'endGame':
          endGames++;
          break;
      }
    });
  }

  for (const g of gets) if (!bound.has(g.name)) err('unbound-name', `"$${g.name}" is used but never bound by a prompt, let, roll or loop`, g.where);
  for (const b of breaks) if (b.label && !labels.has(b.label)) err('unknown-label', `break "${b.label}" has no loop with that label`, b.where);
  if (endGames === 0) err('no-end', 'the flow has no endGame block: the game can never finish');
  for (const id of ruleIds) if (!usedRules.has(id)) warn('rule-not-encoded', `rule ${id} is listed but no block implements it`);
  for (const h of hooks) if (!usedHooks.has(h)) warn('script-unused', `script block "${h}" is never used`);

  for (const c of pack.components) {
    const z = zones.get(c.zone ?? 'box');
    if (!z) err('unknown-zone', `component ${c.slot} starts in unknown zone "${c.zone}"`);
    else if (z.perSeat) err('zone-needs-seat', `component ${c.slot} cannot start in per-seat zone "${c.zone}"`);
    for (const [k, val] of Object.entries(c.props ?? {})) {
      if (typeof val === 'string' && (val.length > 24 || /\s/.test(val))) {
        warn('raw-rules-only', `component ${c.slot} prop "${k}" looks like text; rule packs hold raw rules only (names and text go in asset packs)`);
      }
      if (typeof val === 'number' && !Number.isSafeInteger(val)) err('non-integer', `component ${c.slot} prop "${k}" must be an integer`);
    }
  }
  if (pack.players.min < 1 || pack.players.max < pack.players.min) err('players', 'players.min/max are invalid');
  return issues;
}

function hasExit(loop: Block, label?: string): boolean {
  let found = false;
  walkBlocks(loop.body, (b) => {
    if (b.k === 'endGame') found = true;
    if (b.k === 'break' && (!b.label || b.label === label)) found = true;
  });
  return found;
}

export class PackLintError extends Error {
  constructor(public readonly issues: LintIssue[]) {
    super(
      'pack has lint errors:\n' +
        issues
          .filter((i) => i.level === 'error')
          .map((i) => `  [${i.code}] ${i.message}${i.where ? ` at ${i.where}` : ''}`)
          .join('\n'),
    );
  }
}

/** Declare a pack. Runs the Kit lints and throws on any error, so a broken pack never loads. */
export function definePack(pack: GamePack): GamePack {
  const issues = lintPack(pack);
  if (issues.some((i) => i.level === 'error')) throw new PackLintError(issues);
  return pack;
}
