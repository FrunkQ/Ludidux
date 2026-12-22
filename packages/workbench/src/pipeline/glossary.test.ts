import { describe, expect, it } from 'vitest';
import { GENERIC_NOTE, GLOSSARY_ASK, glossaryRows, glossaryTable, mergeGlossary, parseGlossary, rowCalls, synonymsFor, unusedHelpers, type GlossaryEntry } from './glossary.js';

// A neutral worker-placement game: goals held and completed, workers on action spaces, a face-up row.
const reply = `Brief ...
\`\`\`glossary
[
 {"id": "goals", "names": ["contract", "contract card", "urgent contract"], "concept": "goals a player holds and completes for a reward", "mechanism": "taken from a face-up row; completed by paying the needs printed on it; one per turn", "component": "cards", "rows": ["goals.held", "market.row", "not-a-row"], "zones": ["open", "done"]},
 {"id": "action-spaces", "names": ["location", "site"], "concept": "places a seat sends a worker to for an action", "mechanism": "one worker each; workers come home at round end", "component": "board spaces", "rows": ["workers"]},
 {"id": "glory", "names": ["glory", "points"], "concept": "score", "mechanism": "gained, never spent", "rows": []},
 {"bad": true}
]
\`\`\``;

describe('game glossary', () => {
  const g = parseGlossary(reply);

  it('reads entries, dropping unknown helper rows and entries with no id', () => {
    expect(g.map((e) => e.id)).toEqual(['goals', 'action-spaces', 'glory']);
    expect(g[0].rows).toEqual(['goals.held', 'market.row']);
    expect(g[0].zones).toEqual(['open', 'done']);
    expect(parseGlossary('no block')).toEqual([]);
    expect(glossaryRows(g)).toEqual(['goals.held', 'market.row', 'workers']);
  });

  it('asks by role, not by component, and says so in every table', () => {
    expect(GLOSSARY_ASK).toContain('Concepts are not tied to components');
    const t = glossaryTable(g);
    expect(t).toContain('- goals: goals a player holds and completes for a reward');
    expect(t).toContain('Called: contract, contract card, urgent contract');
    expect(t).toContain('Helper: goals.held, market.row');
    expect(t).toContain('Helper: none (own code, with a scriptNotes entry)');
    expect(t).toContain(GENERIC_NOTE);
    expect(glossaryTable([])).toBe('');
  });

  it('card reading adds names and new entries without losing any', () => {
    const more: GlossaryEntry[] = [{ id: 'goals', names: ['Contract', 'job'], concept: '', mechanism: '', rows: ['goals.progress'] }, { id: 'favours', names: ['favour'], concept: 'a one-off bonus', mechanism: 'played once', rows: [] }];
    const m = mergeGlossary(g, more);
    expect(m.find((e) => e.id === 'goals')!.names).toEqual(['contract', 'contract card', 'urgent contract', 'job']);
    expect(m.find((e) => e.id === 'goals')!.rows).toEqual(['goals.held', 'market.row', 'goals.progress']);
    expect(m.map((e) => e.id)).toEqual(['goals', 'action-spaces', 'glory', 'favours']);
    expect(g[0].names).toHaveLength(3);
  });

  it('tells a judge which names are the same thing', () => {
    expect(synonymsFor(g, 'Take an urgent contract.', 'you gain 1 goal')).toBe('\n(Same thing, other names: contract = contract card = urgent contract.)');
    expect(synonymsFor(g, 'Gain 2 coins.')).toBe('');
  });

  it("knows each row's calls: a namespace, or a core builder's call", () => {
    expect(rowCalls('workers')).toEqual(['workers.']);
    expect(rowCalls('goals.held')).toEqual(['objectives.']);
    expect(rowCalls('market.row')).toEqual(['market.']);
    expect(rowCalls('transfer')).toEqual(['transfer(']);
    expect(rowCalls('no-such-row')).toEqual([]);
  });

  it('lists mapped helpers a pack never calls, unless a scriptNotes entry names the row', () => {
    const handRolled = `const take = (s) => seq(move(top(cards(zone('row'))), zone('open', s)));\nexport default definePack({ flow: seq(take('s1')) });`;
    expect(unusedHelpers(handRolled, g)).toEqual([{ id: 'goals', rows: ['goals.held', 'market.row'] }, { id: 'action-spaces', rows: ['workers'] }]);
    const helped = `import { objectives, workers } from '@ludidux/kit'; const Q = objectives.held({}); const W = workers.define({});`;
    expect(unusedHelpers(helped, g)).toEqual([]);
    const explained = `${handRolled}\nscriptNotes: [{ block: 'place', closest: 'workers', whyNot: 'a worker may go onto an occupied space here' }]`;
    expect(unusedHelpers(explained, g)).toEqual([{ id: 'goals', rows: ['goals.held', 'market.row'] }]);
    const commented = `${handRolled}\n// goals.held not used: contracts here are completed by another seat`;
    expect(unusedHelpers(commented, g)).toEqual([{ id: 'action-spaces', rows: ['workers'] }]);
    expect(unusedHelpers(`${handRolled}\n// see goals.held`, g)).toHaveLength(2);
  });
});
