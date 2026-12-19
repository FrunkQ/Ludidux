import { describe, expect, it } from 'vitest';
import { brokenFiles, firstLocation, sheetDiff, unchanged } from './repair.js';

describe('repair helpers', () => {
  it('sheet check: lists zones, counters and components that differ', () => {
    const sheet = { zones: [{ name: 'deck' }, { name: 'hand' }], counters: [{ name: 'vp' }], components: [{ slot: 'card-1', count: 2 }, { slot: 'card-2' }] };
    const pack = { zones: [{ name: 'deck', shape: 'stack', visibility: 'hidden' }, { name: 'myHand', shape: 'set', visibility: 'owner' }], counters: [], components: [{ slot: 'card-1', type: 'card', count: 3 }] } as never;
    const d = sheetDiff(sheet, pack);
    expect(d.join('\n')).toMatch(/Zones on the sheet but not in the pack: hand/);
    expect(d.join('\n')).toMatch(/Zones in the pack but not on the sheet: myHand/);
    expect(d.join('\n')).toMatch(/Counters on the sheet but not in the pack: vp/);
    expect(d.join('\n')).toMatch(/not in the pack: card-2/);
    expect(d.join('\n')).toMatch(/card-1 \(sheet 2, pack 3\)/);
    expect(sheetDiff(sheet, { zones: [{ name: 'deck' }, { name: 'hand' }], counters: [{ name: 'vp' }], components: [{ slot: 'card-1', count: 2 }, { slot: 'card-2', count: 1 }] } as never)).toEqual([]);
  });
  it('a broken tests file must come back in the repair reply', () => {
    expect(brokenFiles(['Type check:\nruns/x/candidate/tests/rules.test.ts(361,2): error TS1110: Type expected.'])).toEqual(['rules.test.ts']);
    expect(brokenFiles(['Type check:\nruns/x/candidate/pack.ts(84,16): error TS2304: Cannot find name \'clockwise\'.'])).toEqual(['pack.ts']);
    expect(brokenFiles(['Referee playouts at 2 seats: 3 failing games.'])).toEqual([]);
  });
  it('a failure that comes back unchanged is pointed out with its place', () => {
    const f = 'Type check:\nruns/x/candidate/tests/rules.test.ts(361,2): error TS1110: Type expected.';
    expect(firstLocation(f)).toBe('rules.test.ts(361,2): error TS1110: Type expected.');
    const head = (x: string) => x.split('\n')[0];
    expect(unchanged([f], [f], head)).toEqual(['Your last fix did not change this: rules.test.ts(361,2): error TS1110: Type expected.']);
    expect(unchanged([f], [f.replace('361', '362')], head)).toEqual([]);
  });
});
