// The legacy helper: changes kept between games, laid over the next game
// before its flow runs. Cross-use: a sticker on a two-sided card shows through
// a flip; a character keeps items in a zone of its own; a hidden card torn up
// is seen only by its holder.
import { describe, expect, it } from 'vitest';
import {
  Runtime, Session, addGame, applyAnswer, campaignStart, describeEntry, newCampaign, newGame, recordedEntries, view,
  type ComponentDef, type GamePack, type Stmt, type ZoneDef,
} from '@ludidux/core';
import {
  $, cards, chooseComponent, endGame, first, flip, let_, lintPack, lit, move, prompt, seats, seq, top, zone, legacy, definePack, type Comp, type E, type Seat,
} from '../index.js';

const Z = (name: string, extra: Partial<ZoneDef> = {}): ZoneDef => ({ name, shape: 'set', visibility: 'public', ...extra });

function packOf(flow: Stmt, extra: { zones?: ZoneDef[]; components?: ComponentDef[] } = {}): GamePack {
  return definePack({
    id: 'ldx.test-legacy', version: '0', players: { min: 1, max: 4 }, rules: [{ id: 'R1', ref: 'test' }],
    zones: [Z('deck', { shape: 'stack', visibility: 'hidden' }), Z('hand', { perSeat: true, visibility: 'owner' }), Z('items', { on: ['hero'] }), ...legacy.zones(), ...(extra.zones ?? [])],
    components: extra.components ?? [
      { slot: 'card', type: 'card', count: 3, props: { power: 2 }, back: { props: { power: 5 } }, zone: 'deck' },
      { slot: 'hero', type: 'hero', count: 1, zone: 'box' },
      { slot: 'sword', type: 'item', count: 1, props: { box: 2 }, zone: 'sealed' },
    ],
    counters: [{ name: 'fame', min: 0 }, { name: 'xp', perSeat: true }],
    vars: [{ name: 'oath', perSeat: true, visibility: 'owner' }],
    flow: seq(flow, endGame(seats())),
  });
}

describe('legacy entries in play', () => {
  it('a sticker changes a prop for good and shows through a flip', () => {
    const rt = new Runtime(packOf(seq(legacy.edit(top(zone('deck')), 'power', 4), flip(top(zone('deck'))))));
    const s = newGame(rt, 'x', 1);
    const card = s.zones.deck.items.at(-1)!;
    expect(s.components[card].edits).toEqual({ power: 4 });
    expect(s.components[card].props.power).toBe(4); // the back says 5, the sticker says 4
    expect(recordedEntries(s)).toEqual([{ op: 'edit', comp: card, name: 'power', value: 4, vis: [] }]);
  });

  it('tally counts up from the printed value, or from 0', () => {
    const rt = new Runtime(packOf(seq(legacy.tally(top(zone('deck')), 'power', 3), legacy.tally(top(zone('deck')), 'scars'))));
    const s = newGame(rt, 'x', 1);
    expect(s.components[s.zones.deck.items.at(-1)!].props).toMatchObject({ power: 5, scars: 1 });
  });

  it('a card torn up from a hidden hand is seen only by its holder', () => {
    const me = $<Seat>('me');
    const pack = packOf(seq(
      let_('me', 's2'),
      move(top(zone('deck')), zone('hand', me)),
      prompt(me, chooseComponent(cards(zone('hand', me))), 'gone'),
      legacy.destroy($<Comp>('gone'), zone('hand', me)),
    ));
    const rt = new Runtime(pack);
    const s = newGame(rt, 'x', 2);
    applyAnswer(rt, s, { seat: 's2', prompt: s.prompts[0].id, choice: s.prompts[0].options[0] });
    const e = s.log.find((x) => x.op === 'legacy')!;
    expect(e.vis).toEqual(['s2']);
    const forS1 = view(rt, s, 's1').log.find((x) => x.op === 'legacy')!;
    expect(forS1.redacted).toBe(true);
    expect(Object.keys(forS1.data).sort()).toEqual(['op', 'where']);
  });

  it('campaign counters and owner-only vars', () => {
    const me = $<Seat>('me');
    const rt = new Runtime(packOf(seq(let_('me', 's1'), legacy.addCounter('fame', 2), legacy.setCounter('xp', 7, me), legacy.setVar('oath', 'vengeance', me))));
    const s = newGame(rt, 'x', 2);
    expect(s.counters.fame).toBe(2);
    expect(s.counters['xp@s1']).toBe(7);
    const rec = recordedEntries(s);
    expect(rec.map((e) => e.vis)).toEqual(['all', 'all', ['s1']]);
  });
});

describe('the campaign file and the overlay', () => {
  it('names components by slot (slot#n for copies) and component zones by slot, and reads back to ids', () => {
    const pack = packOf(seq(
      legacy.destroy(top(zone('deck'))),
      legacy.unlock(cards(zone('sealed')), zone('deck')),
      legacy.keepIn(top(zone('deck')), zone('items', { of: first(cards(zone('box'))) })),
      legacy.edit(top(zone('deck')), 'power', 9),
      legacy.addCounter('fame', 1),
    ));
    const rt = new Runtime(pack);
    const s = newGame(rt, 'x', 2);
    const camp = addGame(rt, newCampaign(rt), { seed: 'x', seats: 2, state: s });
    const destroyed = camp.entries[0];
    expect(destroyed.comp).toMatch(/^card#[123]$/);
    expect(camp.entries.find((e) => e.op === 'move')).toMatchObject({ comp: 'sword', to: 'items@hero' });
    expect(camp.entries.map((e) => describeEntry(e))).toContain('sword starts in items@hero from now on (game 1)');

    // The next game starts with all of it laid over the pack, before its flow runs.
    const start = campaignStart(rt, camp);
    const plain = new Runtime(packOf(seq()));
    expect(() => campaignStart(plain, camp)).toThrow(/another version/);
    const next = newGame(plain, 'y', 2, { start: campaignStart(plain, camp, { allowOtherVersion: true }) });
    const id = (slot: string) => Object.values(next.components).find((c) => c.slot === slot)!.id;
    expect(next.zones.destroyed.items).toHaveLength(1);
    expect(next.where[id('sword')]).toBe(`items@${id('hero')}`);
    expect(next.counters.fame).toBe(1);
    expect(next.log.filter((e) => e.op !== 'event')).toEqual([]); // the overlay is how the game starts, not something that happens in it
    expect(start).toHaveLength(5);
  });

  it('skips entries for a seat not at the table; refuses components the pack lacks', () => {
    const rt = new Runtime(packOf(seq()));
    const s = newGame(rt, 'x', 2, { start: [{ op: 'set', counter: 'xp', seat: 's4', value: 3 }, { op: 'add', counter: 'fame', by: 2 }] });
    expect(s.counters).toMatchObject({ fame: 2, 'xp@s1': 0, 'xp@s2': 0 });
    expect(() => newGame(rt, 'x', 2, { start: [{ op: 'destroy', comp: 'c99', to: 'destroyed' }] })).toThrow(/no component "c99"/);
    expect(() => newGame(rt, 'x', 2, { start: [{ op: 'move', comp: 'c1', to: 'hand@s3' }] })).toThrow(/no zone "hand@s3"/);
  });

  it('a save of a game laid over a campaign replays exactly', () => {
    const rt = new Runtime(packOf(seq(prompt(lit('s1') as E<Seat>, chooseComponent(cards(zone('deck'))), 'c'), legacy.edit($<Comp>('c'), 'power', 1))));
    const start = [{ op: 'edit' as const, comp: 'c2', name: 'power', value: 7 }];
    const g = new Session(rt, 'seed', 1, {}, start);
    expect(g.state.components.c2.props.power).toBe(7);
    g.answer({ seat: 's1', prompt: g.state.prompts[0].id, choice: 'c1' });
    const file = g.save();
    expect(file.start).toEqual(start);
    expect(Session.load(rt, file).hash()).toBe(g.hash());
  });

  it('lints a legacy block that names nothing declared', () => {
    const codes = (p: Partial<GamePack>) => lintPack({ ...packOf(seq()), ...p }).filter((i) => i.level === 'error').map((i) => i.code);
    expect(codes({ flow: seq(legacy.addCounter('nope', 1), endGame(seats())) })).toContain('unknown-counter');
    expect(codes({ flow: seq(legacy.setVar('nope', 1), endGame(seats())) })).toContain('unknown-var');
    expect(codes({ flow: seq({ k: 'legacy', op: 'destroy' } as Stmt, endGame(seats())) })).toContain('legacy-shape');
    expect(codes({ flow: seq(legacy.destroy(top(zone('deck'))), endGame(seats())), zones: [Z('deck')] })).toContain('unknown-zone');
  });
});
