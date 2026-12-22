import { describe, expect, it } from 'vitest';
import { bindingAsk, bindingTable, OWN, parseBindings, resolveBindings, unboundCalls, type Binding } from './binding.js';
import { termsAsk, undefinedTerms, unknownTerms, unlistedQuestions, untiedTypes, type GlossaryEntry } from './glossary.js';

const g: GlossaryEntry[] = [
  { id: 'goals', kind: 'component', names: ['contract', 'contract card'], concept: 'goals a player holds and completes for a reward', mechanism: 'completed by paying the needs printed on it', rows: ['goals.held'], types: ['contract'] },
  { id: 'sites', kind: 'space', names: ['site'], concept: 'places a worker goes for an action', mechanism: 'one worker each', rows: ['workers'], types: ['site'] },
];

describe('binding plan', () => {
  it('asks for component + mechanism -> row for every rule and item', () => {
    const a = bindingAsk(['R1', 'card-3']);
    expect(a).toContain('Rules and items: R1, card-3');
    expect(a).toContain('"row": "own"');
  });

  it('reads the plan and resolves it in the lookup order', () => {
    const plan = parseBindings('```bindings\n[{"ref": "R1", "component": "goals", "mechanism": "complete a goal", "row": "goals.held"}, {"ref": "card-3", "component": "sites", "mechanism": "place a worker on an occupied space", "row": "no-such-row"}, {"ref": "card-4", "component": "favours", "mechanism": "xyzzy", "row": "own", "lookedFor": "a frobnicate helper"}]\n```');
    expect(plan).toHaveLength(3);
    const search = (w: string) => (w.includes('worker') ? ['workers.bump'] : []);
    const r = resolveBindings(plan, ['R1', 'card-3', 'card-4', 'card-5'], g, search);
    expect(r.bindings.map((b) => [b.ref, b.row, b.via])).toEqual([['R1', 'goals.held', 'named'], ['card-3', 'workers.bump', 'search'], ['card-4', OWN, 'own']]);
    expect(r.bindings[2].lookedFor).toBe('a frobnicate helper');
    expect(r.unknownComponents).toEqual(['favours']);
    expect(r.searched).toEqual(['workers.bump']);
    expect(r.missing).toEqual(['card-5']);
    expect(parseBindings('none')).toEqual([]);
  });

  it('shows the plan grouped by row, own code last', () => {
    const bs: Binding[] = [{ ref: 'card-4', component: 'x', mechanism: 'm', row: OWN, via: 'own' }, { ref: 'R1', component: 'goals', mechanism: 'complete', row: 'goals.held', via: 'named' }];
    const t = bindingTable(bs);
    expect(t.indexOf('- goals.held: R1 (goals: complete)')).toBeLessThan(t.indexOf('- own: card-4'));
    expect(bindingTable([])).toBe('');
  });

  it('holds the pack to its plan: a bound helper must be called or a comment must say why not', () => {
    const bs: Binding[] = [{ ref: 'R1', component: 'goals', mechanism: 'complete', row: 'goals.held' }, { ref: 'R2', component: 'sites', mechanism: 'place', row: 'workers' }, { ref: 'R3', component: 'x', mechanism: 'm', row: OWN }];
    expect(unboundCalls('const Q = objectives.held({});', bs)).toEqual([{ row: 'workers', refs: ['R2'] }]);
    expect(unboundCalls('const Q = objectives.held({});\n// workers not used: a site may hold any number here', bs)).toEqual([]);
    // A row the second search suggested is offered, not enforced.
    expect(unboundCalls('', [{ ref: 'R4', component: 'x', mechanism: 'm', row: 'market.row', via: 'search' }])).toEqual([]);
    expect(bindingTable([{ ref: 'R4', component: 'x', mechanism: 'm', row: 'market.row', via: 'search' }])).toContain('suggested by a second search');
  });
});

describe('components list and unknown terms', () => {
  it('ties every sheet type to a listed set', () => {
    expect(untiedTypes({ components: [{ type: 'contract' }, { type: 'site' }, { type: 'coin' }] }, g)).toEqual(['coin']);
  });

  it('counts the spec questions about things not on the list', () => {
    expect(unlistedQuestions([{ question: 'Not on the components list: the "harbour"' }, { question: 'Who goes first?' }])).toHaveLength(1);
  });

  it('reads UNKNOWN TERM lines, asks the glossary step, and reads what the sources do not define', () => {
    const t = unknownTerms('Some code\nUNKNOWN TERM: harbour (spec R7)\n- UNKNOWN TERM: `Harbour` (card-3)\nUNKNOWN TERM: lieutenant');
    expect(t).toEqual([{ term: 'harbour', where: 'spec R7' }, { term: 'lieutenant', where: '' }]);
    expect(termsAsk(t, g)).toContain('- harbour (seen in: spec R7)');
    expect(termsAsk(t, g)).toContain('goals (contract, contract card)');
    expect(undefinedTerms('UNDEFINED: lieutenant - the rulebook never says what it does\nother')).toEqual([{ term: 'lieutenant', why: 'the rulebook never says what it does' }]);
  });
});
