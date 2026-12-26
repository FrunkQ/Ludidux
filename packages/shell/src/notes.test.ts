import { describe, expect, it } from 'vitest';
import { Session } from '@ludidux/core';
import { SeatedPlayers, registerPlayer } from '@ludidux/referee';
import pack from '../../../packs/eight-ranks/pack.js';
import { memoryLinkPair, mergeNote, SeatClient, TableHost, type HostMsg, type SeatPlayer } from './index.js';

function join(host: TableHost, playerId: string) {
  const received: HostMsg[] = [];
  const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
  clientEnd.onReceive((m) => received.push(m as HostMsg));
  host.connect(`peer-${playerId}-${Math.random()}`, hostEnd);
  const client = new SeatClient(clientEnd, { playerId, name: playerId });
  client.start();
  return { client, received };
}

/** An AI that takes the first legal move and writes down what it read. */
function ai(o: Partial<SeatPlayer> & { reads?: string[]; gate?: () => Promise<void> } = {}): SeatPlayer {
  return {
    kind: 'test',
    name: 'Robo',
    readsNotes: true,
    async decide(s, seat, pad) {
      o.reads?.push(pad);
      await o.gate?.();
      return { answer: s.legal(seat)[0], notes: `PLAN secret-plan ${s.history.length}`, why: 'It looked best.' };
    },
    ...o,
  };
}
const settle = () => new Promise((ok) => setTimeout(ok, 20));
/** Play this person's whole turn (a card may ask a second question). */
const act = (c: SeatClient) => {
  while (c.view!.prompts.length) c.answer(c.view!.prompts[0].id, c.view!.prompts[0].options[0]);
};

describe('notepads', () => {
  it("keeps a person's notes from every other device and the table, whatever the kind of game", () => {
    for (const mode of ['learning', 'competition'] as const) {
      const host = new TableHost({ pack, seats: 3, seed: 'notes' }, { mode });
      const [a, b, w] = ['alice', 'bob', 'cara'].map((p) => join(host, p));
      const watcher = join(host, 'dan');
      a.client.writeNotes('my-private-plan');
      act(a.client);
      expect(host.exportNotes().people.alice.text).toBe('my-private-plan');
      expect(a.client.notes!.own!.text).toBe('my-private-plan');
      for (const x of [b, w, watcher]) expect(JSON.stringify(x.received)).not.toContain('my-private-plan');
      expect(host.notesFor(null).others).toEqual([]);
      expect(JSON.stringify(host.session.save())).not.toContain('my-private-plan');
    }
  });

  it('opens notes when their owner shares them, closes them again, and never in a competition game', () => {
    const host = new TableHost({ pack, seats: 2, seed: 'share' });
    const [a, b] = ['alice', 'bob'].map((p) => join(host, p));
    a.client.writeNotes('hello');
    a.client.shareNotes(true);
    expect(b.client.notes!.others).toEqual([{ seat: 's1', ai: false, text: 'hello', editable: false }]);
    b.client.editNotes('s1', 'vandalised', 'hello');
    expect(a.client.notes!.own!.text).toBe('hello');
    a.client.shareNotes(false);
    expect(b.client.notes!.others).toEqual([]);
    a.client.shareNotes(true);
    host.setMode('competition');
    expect(b.client.notes!.others).toEqual([]);
    a.client.shareNotes(true);
    expect(b.client.notes!.others).toEqual([]);
    // Back to learning (nothing played yet): still closed until the owner shares again.
    expect(host.setMode('learning')).toBe(true);
    expect(b.client.notes!.others).toEqual([]);
  });

  it("follows the person, not the seat, across a reconnect, a table restart and a freed seat", () => {
    const host = new TableHost({ pack, seats: 2, seed: 'move' });
    join(host, 'alice').client.writeNotes('from alice');
    expect(join(host, 'alice').client.notes!.own!.text).toBe('from alice');
    const again = new TableHost(Session.load(pack, host.session.save()), { owners: host.exportOwners(), notes: host.exportNotes() });
    expect(join(again, 'alice').client.notes!.own!.text).toBe('from alice');
    again.releaseSeat('s1');
    const eve = join(again, 'eve');
    expect(eve.client.seat).toBe('s1');
    expect(eve.client.notes!.own!.text).toBe('');
    expect(JSON.stringify(eve.received)).not.toContain('from alice');
  });

  it('sends typing again that was lost with the connection', () => {
    const host = new TableHost({ pack, seats: 2, seed: 'lost' });
    const a = join(host, 'alice').client;
    for (const p of [...(host as unknown as { peers: Map<string, unknown> }).peers.keys()]) host.disconnect(p);
    a.writeNotes('typed offline');
    expect(host.exportNotes().people.alice?.text ?? '').toBe('');
    const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
    host.connect('back', hostEnd);
    a.reconnect(clientEnd);
    expect(host.exportNotes().people.alice.text).toBe('typed offline');
    expect(a.notes!.own!.text).toBe('typed offline');
  });

  it("opens an AI player's notes in a learning game and it reads a person's edit on its next turn", async () => {
    const host = new TableHost({ pack, seats: 2, seed: 'ai' });
    const a = join(host, 'alice');
    const reads: string[] = [];
    expect(host.seatPlayer('s2', ai({ reads }))).toBe(true);
    expect(host.seatPlayer('s1', ai())).toBe(false);
    act(a.client);
    await settle();
    const pad = a.client.notes!.others[0];
    expect(pad).toMatchObject({ seat: 's2', ai: true, editable: true });
    expect(pad.text).toContain('secret-plan');
    const n = reads.length;
    a.client.editNotes('s2', `${pad.text}\nTry the low cards`, pad.text);
    for (let i = 0; i < 20 && reads.length === n && !host.session.over; i++) {
      if (a.client.view!.prompts.length) act(a.client);
      await settle();
    }
    expect(reads[n]).toContain('Try the low cards');
  });

  it("never sends an AI player's notes in a competition game, refuses edits, and cannot be reopened mid-game", async () => {
    const host = new TableHost({ pack, seats: 2, seed: 'ai' }, { mode: 'competition' });
    const a = join(host, 'alice');
    host.seatPlayer('s2', ai());
    act(a.client);
    await settle();
    expect(host.exportNotes().ai.s2).toContain('secret-plan');
    a.client.editNotes('s2', 'nudge', '');
    expect(host.exportNotes().ai.s2).not.toContain('nudge');
    expect(host.setMode('learning')).toBe(false);
    expect(JSON.stringify(a.received)).not.toContain('secret-plan');
    expect(host.notesFor(null).others).toEqual([]);
  });

  it('keeps lines a person adds while the AI is thinking', async () => {
    let release = () => {};
    const host = new TableHost({ pack, seats: 2, seed: 'ai' });
    const a = join(host, 'alice');
    host.seatPlayer('s2', ai({ gate: () => new Promise<void>((ok) => (release = ok)) }));
    act(a.client);
    await settle();
    expect(host.seats()[1].ai!.thinking).toBe(true);
    a.client.editNotes('s2', 'watch the deck', '');
    release();
    await settle();
    expect(host.exportNotes().ai.s2).toMatch(/secret-plan[^]*watch the deck/);
    expect(mergeNote('a\nb', 'a\nb\nmine', 'c')).toBe('c\nmine');
  });

  it('drops an answer to a position that was taken back, and stops playing when the table closes', async () => {
    let release = () => {};
    const host = new TableHost({ pack, seats: 2, seed: 'ai' });
    const a = join(host, 'alice');
    host.seatPlayer('s2', ai({ gate: () => new Promise<void>((ok) => (release = ok)) }));
    act(a.client);
    await settle();
    const played = host.session.history.length;
    expect(host.takeBack(true)).toBe(true);
    const back = host.session.history.length;
    expect(back).toBeLessThan(played);
    release();
    await settle();
    expect(host.session.history.length).toBe(back);
    act(a.client);
    await settle();
    const n = host.session.history.length;
    host.close();
    release();
    await settle();
    expect(host.session.history.length).toBe(n);
  });

  it('shows an error and waits for a retry; a player without a notepad leaves its reasons', async () => {
    let fail = true;
    const host = new TableHost({ pack, seats: 2, seed: 'ai' });
    const a = join(host, 'alice');
    host.seatPlayer('s2', { kind: 'x', name: 'X', readsNotes: false, decide: async (s, seat) => {
      if (fail) throw new Error('no key');
      return { answer: s.legal(seat)[0], why: 'Only one legal move.' };
    } });
    act(a.client);
    await settle();
    expect(host.seats()[1].ai).toMatchObject({ error: 'no key', thinking: false });
    fail = false;
    host.retryPlayer('s2');
    await settle();
    expect(a.client.notes!.others[0]).toMatchObject({ editable: false });
    expect(a.client.notes!.others[0].text).toMatch(/^Move \d+: Only one legal move\./);
    a.client.editNotes('s2', 'nope', a.client.notes!.others[0].text);
    expect(host.exportNotes().ai.s2).not.toContain('nope');
  });

  it('hands a registered player its notepad from the save file and brings back what it wrote', async () => {
    registerPlayer({ id: 'pad-test', label: 'Pad', about: '', sync: true, make: () => {
      let pad = '';
      return { name: 'pad', notepad: { get: () => pad, set: (t) => void (pad = t) }, decide: (_rt, s, seat) => {
        const p = s.prompts.find((x) => x.seat === seat)!;
        pad += '!';
        return { answer: { seat, prompt: p.id, choice: p.options[0] } };
      } };
    } });
    const s = new Session(pack, 'move', 2);
    const r = await new SeatedPlayers().move(pack, { file: s.save(), seat: 's1', kind: 'pad-test', notes: 'idea' });
    expect(r.notes).toBe('idea!');
    s.answer(r.answer);
  });

  it("treats an AI that joined from its own app like any AI player, and merges ideas into what it rewrites", () => {
    const host = new TableHost({ pack, seats: 3, seed: 'notes' });
    const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
    host.connect('app', hostEnd);
    const app = new SeatClient(clientEnd, { playerId: 'app', name: 'App (AI)', ai: true });
    app.start();
    const bob = join(host, 'bob');
    app.writeNotes('PLAN go low');
    expect(bob.client.notes!.others).toEqual([{ seat: app.seat, ai: true, text: 'PLAN go low', editable: true }]);
    const base = app.notes!.own!.text;
    bob.client.editNotes(app.seat!, 'PLAN go low\nwatch cara', 'PLAN go low');
    app.rewriteNotes('PLAN go high', base);
    expect(app.notes!.own!.text).toContain('PLAN go high');
    expect(app.notes!.own!.text).toContain('watch cara');
    // The app's seat is the only person's notepad anyone else may write to.
    app.editNotes(bob.client.seat!, 'hello', '');
    expect(host.exportNotes().people.bob?.text ?? '').toBe('');

    const strict = new TableHost({ pack, seats: 3, seed: 'notes' }, { mode: 'competition' });
    const [h2, c2] = memoryLinkPair({ sync: true });
    strict.connect('app', h2);
    const shut = new SeatClient(c2, { playerId: 'app', name: 'App (AI)', ai: true });
    shut.start();
    const eve = join(strict, 'eve');
    shut.writeNotes('closed-plan');
    expect(JSON.stringify(eve.received)).not.toContain('closed-plan');
    eve.client.editNotes(shut.seat!, 'nope', '');
    expect(shut.notes!.own!.text).toBe('closed-plan');
  });
});
