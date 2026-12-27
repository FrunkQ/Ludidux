// Kit lints: catch at build time the mistakes models (and people) make most,
// before a single game is played. Errors block a pack; warnings are reported.

import { walkBlocks, type Block } from '@ludidux/graph';
import { lookProblems, portCount, shapeOf, type ComponentDef, type GamePack } from '@ludidux/core';
import { helperOf, noteProblems } from './scripts.js';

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
  // Reading packs written before transfer existed (saved model runs): LUDIDUX_ALLOW_ADJUST=1 makes that one rule a warning.
  const oldPacks = typeof process !== 'undefined' && process.env?.LUDIDUX_ALLOW_ADJUST === '1';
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
          else if (z.shared && !b.seats) err('zone-needs-seats', `zone "${b.name}" is shared by seats; use zone("${b.name}", { seats: [a, b] })`, where);
          else if (!z.shared && b.seats) err('zone-not-shared', `zone "${b.name}" is not shared; drop "seats" or declare it with shared`, where);
          else if (z.on && !b.of) err('zone-needs-component', `zone "${b.name}" belongs to a component; use zone("${b.name}", { of: comp })`, where);
          else if (!z.on && b.of) err('zone-not-on-component', `zone "${b.name}" does not belong to components; drop "of" or declare it with on: [types]`, where);
          else if (z.perSeat && !b.seat) err('zone-needs-seat', `zone "${b.name}" is per seat; give a seat`, where);
          else if (!z.perSeat && b.seat) err('zone-not-per-seat', `zone "${b.name}" is not per seat; drop the seat`, where);
          break;
        }
        case 'flip':
          if (!pack.components.some((c) => c.back || c.faces)) err('flip-one-sided', 'flip needs a component with a back or faces; give the two-sided components a back', where);
          break;
        case 'rollFace':
          if (!pack.components.some((c) => (c.faces?.length ?? (c.back ? 2 : 0)) >= 2)) err('roll-no-faces', 'rollFace needs a component with faces (a die lists its faces)', where);
          break;
        case 'gather':
          for (const n of b.zones as string[]) if (!zones.has(n)) err('unknown-zone', `gather names unknown zone "${n}"`, where);
          break;
        case 'counter':
        case 'adjust':
        case 'setCounter':
        case 'transfer': {
          const n = (b.k === 'counter' ? b.name : b.counter) as string;
          if (!counters.has(n)) err('unknown-counter', `counter "${n}" is not declared`, where);
          // Quantities (points, resources, money, tokens) change only by transfer, which says where they come from and go.
          const def = (pack.counters ?? []).find((c) => c.name === n);
          if (def && def.kind !== 'bookkeeping' && (b.k === 'adjust' || b.k === 'setCounter')) (oldPacks ? warn : err)('counter-needs-transfer', `counter "${n}" is a quantity: change it with transfer(amount, '${n}', from, to), saying where it comes from and where it goes ('supply' or 'nowhere' when the rule creates or destroys it); declare it kind: 'bookkeeping' only for round numbers, markers and flags`, where);
          if (b.k === 'transfer' && def?.kind === 'bookkeeping') err('transfer-bookkeeping', `counter "${n}" is bookkeeping: set it with setCounter, not transfer`, where);
          if (b.k === 'transfer' && def?.supply && !counters.has(def.supply)) err('unknown-counter', `counter "${n}" names supply counter "${def.supply}", which is not declared`, where);
          break;
        }
        case 'var':
        case 'setVar':
          if (!vars.has(b.name as string)) err('unknown-var', `var "${b.name}" is not declared`, where);
          break;
        case 'legacy': {
          if (b.counter && !counters.has(b.counter as string)) err('unknown-counter', `counter "${b.counter}" is not declared`, where);
          if (b.var && !vars.has(b.var as string)) err('unknown-var', `var "${b.var}" is not declared`, where);
          const moves = ['destroy', 'retire', 'unlock', 'move'].includes(b.op as string);
          if (moves && (!b.comps || !b.to)) err('legacy-shape', `legacy ${b.op} needs components and a zone`, where);
          if (b.op === 'edit' && (!b.comps || !b.name || (!b.value && !b.by))) err('legacy-shape', 'legacy edit needs components, a prop name and a value (or by)', where);
          if (b.op === 'set' && (!b.value || !b.counter === !b.var)) err('legacy-shape', 'legacy set needs one counter or var, and a value', where);
          if (b.op === 'add' && (!b.counter || !b.by)) err('legacy-shape', 'legacy add needs a counter and by', where);
          break;
        }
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
  // A name bound inside a nested block is gone once that block ends (two packs lost three repair rounds to this).
  // Card effects run with their caller's bindings, so only names the effect binds itself (and the flow never does) are checked there.
  const flowNames = new Set<string>();
  walkBlocks(pack.flow, (b: Block) => { for (const f of STMT_BINDS[b.k] ?? []) if (typeof b[f] === 'string') flowNames.add(b[f] as string); });
  const lostAll = [...lostBindings(pack.flow).map((l) => ({ ...l, where: `flow${l.where}` })), ...pack.components.flatMap((c) => (c.effect ? lostBindings(c.effect, flowNames).map((l) => ({ ...l, where: `effect ${c.slot}${l.where}` })) : []))];
  for (const lost of lostAll) if (bound.has(lost.name))
    err('binding-out-of-scope', `"$${lost.name}" is used here, but it is bound only inside a nested block (${lost.boundAt}) that has ended by then: a name bound by a prompt, let or roll reaches only the later blocks of the seq it sits in, and the blocks inside them. Move this use inside that seq, or bind the name one level up (put the prompt or let directly in the outer seq).`, lost.where);
  for (const b of breaks) if (b.label && !labels.has(b.label)) err('unknown-label', `break "${b.label}" has no loop with that label`, b.where);
  if (endGames === 0) err('no-end', 'the flow has no endGame block: the game can never finish');
  for (const id of ruleIds) if (!usedRules.has(id)) warn('rule-not-encoded', `rule ${id} is listed but no block implements it`);
  for (const h of hooks) if (!usedHooks.has(h)) warn('script-unused', `script block "${h}" is never used`);
  // Every script block the pack writes itself carries a note: which rule, what kind of code, the
  // closest helper on the menu and why it did not fit (docs/ENCODING.md, "Script blocks need a reason").
  const notes = pack.scriptNotes ?? {};
  for (const [h, fn] of Object.entries(pack.hooks ?? {})) {
    if (helperOf(fn)) continue;
    for (const p of noteProblems(notes[h], ruleIds)) err('script-note', `script block "${h}" ${p.startsWith('has no') ? p : `: ${p}`}`);
  }
  for (const h of Object.keys(notes)) if (!hooks.has(h)) warn('script-note-unused', `scriptNotes has "${h}", which is not a script block`);

  for (const c of pack.components) {
    const z = zones.get(c.zone ?? 'box');
    if (!z) err('unknown-zone', `component ${c.slot} starts in unknown zone "${c.zone}"`);
    else if (z.perSeat) err('zone-needs-seat', `component ${c.slot} cannot start in per-seat zone "${c.zone}"`);
    else if (z.shared) err('zone-needs-seats', `component ${c.slot} cannot start in zone "${c.zone}", which is shared by seats`);
    else if (z.on) err('zone-needs-component', `component ${c.slot} cannot start in zone "${c.zone}", which belongs to other components`);
    lintShape(c, err);
    if (c.look) for (const p of lookProblems(c.look)) err('look', `component ${c.slot}: ${p}`);
    for (const [k, val] of Object.entries(c.props ?? {})) {
      if (typeof val === 'string' && (val.length > 24 || /\s/.test(val))) {
        warn('raw-rules-only', `component ${c.slot} prop "${k}" looks like text; rule packs hold raw rules only (names and text go in asset packs)`);
      }
      if (typeof val === 'number' && !Number.isSafeInteger(val)) err('non-integer', `component ${c.slot} prop "${k}" must be an integer`);
    }
  }
  const types = new Set(pack.components.map((c) => c.type));
  for (const z of pack.zones) {
    if (z.shared && (z.perSeat || z.on)) err('zone-shared-and-more', `zone "${z.name}" is shared by seats; it cannot also be per seat or on components`);
    if (z.shared && z.shared !== 'neighbours' && z.shared !== 'pairs') err('zone-shared', `zone "${z.name}": shared must be "neighbours" or "pairs"`);
    for (const k of z.keep ?? []) if (k !== 'turn' && k !== 'marks') err('zone-keep', `zone "${z.name}" keeps "${k}"; only "turn" and "marks" can be kept`);
    if (!z.on) continue;
    if (z.perSeat) err('zone-on-and-per-seat', `zone "${z.name}" cannot be both per seat and on components`);
    for (const t of z.on) if (!types.has(t)) err('unknown-type', `zone "${z.name}" is on type "${t}", which no component has`);
  }
  if (pack.players.min < 1 || pack.players.max < pack.players.min) err('players', 'players.min/max are invalid');
  return issues;
}

function lintShape(c: ComponentDef, err: (code: string, message: string) => void): void {
  const shape = shapeOf(c);
  if (shape === 'polyomino' && !c.cells?.length) err('polyomino-cells', `component ${c.slot} is a polyomino; list its squares in cells`);
  if (c.faces && c.back) err('faces-and-back', `component ${c.slot} has both faces and a back; list the back as face 1 instead`);
  if (c.faces && c.faces.length < 2) err('faces-one', `component ${c.slot} lists ${c.faces.length} face; faces are for two or more`);
  if (c.cells && shape !== 'polyomino') err('cells-not-polyomino', `component ${c.slot} has cells but is not shape "polyomino"`);
  const ports = portCount(shape);
  for (const [side, edges] of [['front', c.edges], ['back', c.back?.edges], ...(c.faces ?? []).map((f, i) => [`face ${i}`, f.edges] as const)] as const) {
    if (!edges) continue;
    if (!ports) {
      err('edges-no-sides', `component ${c.slot} has edges but shape "${shape}" has no sides to match`);
      continue;
    }
    const seen = new Set<number>();
    edges.forEach((e, i) => {
      for (const p of e.ports) {
        if (!Number.isInteger(p) || p < 0 || p >= ports) err('edge-port', `component ${c.slot} ${side} edge ${i} (${e.kind}): point ${p} is not 0 to ${ports - 1} on a ${shape}`);
        if (seen.has(p)) err('edge-port-twice', `component ${c.slot} ${side}: point ${p} belongs to two edges`);
        seen.add(p);
      }
      for (const b of e.borders ?? []) if (!edges[b]) err('edge-border', `component ${c.slot} ${side} edge ${i} borders edge ${b}, which does not exist`);
    });
  }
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

const STMT_KINDS = new Set(['transfer', 'seq', 'loop', 'break', 'phase', 'eachSeat', 'allSeats', 'prompt', 'race', 'if', 'let', 'forEach', 'move', 'moveAll', 'place', 'flip', 'rollFace', 'turn', 'mark', 'gather', 'shuffle', 'reveal', 'peek', 'adjust', 'setCounter', 'setVar', 'setStatus', 'emit', 'roll', 'endGame', 'runEffect', 'script', 'legacy']);
const STMT_BINDS: Record<string, string[]> = { prompt: ['bind'], race: ['bind', 'winner'], let: ['name'], roll: ['bind'] };
const FRAME_NAMES: Record<string, string[]> = { forEach: ['as'], eachSeat: ['as'], allSeats: ['as'] };

/**
 * Uses of a name bound by a prompt, let, roll or race that is not in reach at run time.
 * A binding lands in the frame holding the binder (the seq it sits in; an if is
 * transparent) and is gone when that frame ends; expression lambdas (filter, map...)
 * bind their own names for their body only.
 */
export function lostBindings(flow: unknown, inherited: ReadonlySet<string> = new Set()): { name: string; where: string; boundAt: string }[] {
  const boundAt = new Map<string, string>();
  walkBlocks(flow, (b: Block, path) => {
    for (const f of STMT_BINDS[b.k] ?? []) if (typeof b[f] === 'string' && !boundAt.has(b[f] as string)) boundAt.set(b[f] as string, path);
  });
  const out: { name: string; where: string; boundAt: string }[] = [];
  const always = new Set(['self', 'event', 'seat']);
  const visible = (name: string, scopes: Set<string>[]) => always.has(name) || scopes.some((s) => s.has(name));
  const expr = (e: unknown, path: string, scopes: Set<string>[]): void => {
    if (Array.isArray(e)) return e.forEach((x, i) => expr(x, `${path}.${i}`, scopes));
    if (!e || typeof e !== 'object') return;
    const o = e as Record<string, unknown>;
    if (o.k === 'get' && typeof o.name === 'string') {
      if (!visible(o.name, scopes) && boundAt.has(o.name) && !inherited.has(o.name)) out.push({ name: o.name, where: path, boundAt: boundAt.get(o.name)! });
      return;
    }
    const inner = typeof o.as === 'string' ? [...scopes, new Set([o.as])] : scopes;
    for (const [k, v] of Object.entries(o)) if (k !== 'k' && k !== 'id' && k !== 'rule' && typeof v === 'object') expr(v, `${path}.${k}`, inner);
  };
  // target: the frame a binder directly here binds into.
  const stmt = (n: unknown, path: string, scopes: Set<string>[], target: Set<string>): void => {
    if (!n || typeof n !== 'object') return;
    const o = n as Record<string, unknown>;
    const k = o.k as string;
    if (k === 'seq') {
      const s = new Set<string>();
      (o.body as unknown[]).forEach((c, i) => stmt(c, `${path}.body.${i}`, [...scopes, s], s));
      return;
    }
    if (k === 'if') {
      expr(o.c, `${path}.c`, scopes);
      stmt(o.then, `${path}.then`, scopes, target);
      if (o.else) stmt(o.else, `${path}.else`, scopes, target);
      return;
    }
    const frame = new Set<string>((FRAME_NAMES[k] ?? []).map((f) => o[f] as string).filter(Boolean));
    for (const [key, v] of Object.entries(o)) {
      if (key === 'k' || key === 'id' || key === 'rule' || typeof v !== 'object' || v === null) continue;
      if (!Array.isArray(v) && STMT_KINDS.has((v as { k?: string }).k ?? '')) stmt(v, `${path}.${key}`, [...scopes, frame], frame);
      else expr(v, `${path}.${key}`, [...scopes, frame]);
    }
    for (const f of STMT_BINDS[k] ?? []) if (typeof o[f] === 'string') target.add(o[f] as string);
  };
  const top = new Set<string>();
  stmt(flow, '', [top], top);
  return out;
}
