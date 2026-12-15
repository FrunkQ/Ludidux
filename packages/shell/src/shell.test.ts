import { describe, expect, it } from 'vitest';
import { keyedInt } from '@ludidux/graph';
import { canSee, Session, unseal, view, type SaveFile } from '@ludidux/core';
import pack from '../../../packs/eight-ranks/pack.js';
import { memoryLinkPair, SeatClient, TableHost, type HostMsg, type Link } from './index.js';

/** Connect a client to the host over a synchronous in-memory link, recording what it receives. */
function join(host: TableHost, peerId: string, playerId: string, received: HostMsg[] = []) {
  const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
  clientEnd.onReceive((m) => received.push(m as HostMsg));
  host.connect(peerId, hostEnd);
  const client = new SeatClient(clientEnd, { playerId, name: playerId });
  client.start();
  return { client: client as SeatClient, received, link: clientEnd as Link };
}

describe('table host and seat clients', () => {
  it('gives each player a seat and only their own view', () => {
    const host = new TableHost({ pack, seats: 3, seed: 'shell' });
    const a = join(host, 'peer-a', 'alice');
    const b = join(host, 'peer-b', 'bob');
    const c = join(host, 'peer-c', 'cara');
    expect([a.client.seat, b.client.seat, c.client.seat]).toEqual(['s1', 's2', 's3']);
    const s = host.session.state;
    for (const { client } of [a, b, c]) {
      const v = client.view!;
      expect(v.viewer).toBe(client.seat);
      for (const [zid, z] of Object.entries(v.zones)) {
        z.items?.forEach((item, i) => {
          if (!('hidden' in item)) expect(canSee(s, client.seat!, s.zones[zid].items[i])).toBe(true);
        });
      }
    }
    expect(a.client.view!.prompts).toHaveLength(1);
    expect(b.client.view!.prompts).toHaveLength(0);
  });

  it('plays a whole game through the clients, never sending a device what it may not see', () => {
    const persisted: SaveFile[] = [];
    const host = new TableHost({ pack, seats: 3, seed: 'full' }, { persist: (f) => persisted.push(f) });
    const players = ['alice', 'bob', 'cara'].map((p, i) => join(host, `peer-${i}`, p));
    let n = 0;
    while (!host.session.over && n < 3000) {
      const who = players.find((p) => p.client.view?.prompts.length);
      expect(who).toBeDefined();
      const prompt = who!.client.view!.prompts[0];
      who!.client.answer(prompt.id, prompt.options[keyedInt('bots', 'pick', n++, prompt.options.length)]);
      // Every view a device holds equals the host's filtered view for its seat.
      for (const p of players) expect(p.client.view).toEqual(host.session.view(p.client.seat!));
    }
    expect(host.session.over).toBe(true);
    expect(persisted.length).toBe(host.session.history.length);
    for (const p of players) {
      const text = JSON.stringify(p.received);
      expect(text).not.toContain(host.session.state.seed);
      expect(p.client.hashMismatches).toBe(0);
    }
  });

  it('gives a reconnecting phone its seat back with the current view', () => {
    const host = new TableHost({ pack, seats: 2, seed: 'sleep' });
    const a = join(host, 'peer-a', 'alice');
    join(host, 'peer-b', 'bob');
    const p = a.client.view!.prompts[0];
    a.client.answer(p.id, p.options[0]);
    // Alice's phone sleeps: the connection drops, then she comes back on a new connection.
    host.disconnect('peer-a');
    expect(host.seats().find((s) => s.seat === 's1')!.connected).toBe(false);
    const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
    host.connect('peer-a2', hostEnd);
    a.client.reconnect(clientEnd);
    expect(a.client.seat).toBe('s1');
    expect(a.client.view).toEqual(host.session.view('s1'));
    expect(host.seats().find((s) => s.seat === 's1')!.connected).toBe(true);
  });

  it('rejects an answer to a prompt that has closed, without changing the game', () => {
    const host = new TableHost({ pack, seats: 2, seed: 'stale' });
    const a = join(host, 'peer-a', 'alice');
    join(host, 'peer-b', 'bob');
    const old = a.client.view!.prompts[0];
    a.client.answer(old.id, old.options[0]);
    const v = host.session.state.v;
    a.client.answer(old.id, old.options[0]);
    expect(a.client.lastRejection).toMatch(/no open prompt/);
    expect(host.session.state.v).toBe(v);
  });

  it('seats extra devices as spectators with the table view', () => {
    const host = new TableHost({ pack, seats: 2, seed: 'watch' });
    join(host, 'peer-a', 'alice');
    join(host, 'peer-b', 'bob');
    const d = join(host, 'peer-d', 'dan');
    expect(d.client.seat).toBeNull();
    expect(d.client.view!.viewer).toBe('table');
    expect(d.client.view!.prompts).toEqual([]);
    d.client.answer('p1', 'c1');
    expect(d.client.lastRejection).toMatch(/watching/);
  });

  it('keeps seats and names across a table restart', () => {
    const host = new TableHost({ pack, seats: 3, seed: 'restart' });
    join(host, 'peer-a', 'alice');
    join(host, 'peer-b', 'bob');
    const saved = host.session.save();
    const owners = host.exportOwners();
    // The table reloads: same game, same owners, phones reconnect in a different order.
    const again = new TableHost(Session.load(pack, saved), { owners });
    const b = join(again, 'peer-b2', 'bob');
    const a = join(again, 'peer-a2', 'alice');
    const c = join(again, 'peer-c2', 'cara');
    expect([a.client.seat, b.client.seat, c.client.seat]).toEqual(['s1', 's2', 's3']);
    expect(c.client.names).toEqual({ s1: 'alice', s2: 'bob', s3: 'cara' });
  });

  it('sends a device that runs the Core its sealed state, which unseals to its own view', () => {
    const host = new TableHost({ pack, seats: 3, seed: 'sealed' });
    const [hostEnd, clientEnd] = memoryLinkPair({ sync: true });
    host.connect('peer-a', hostEnd);
    const a = new SeatClient(clientEnd, { playerId: 'alice', name: 'alice' }, { screen: { width: 1, height: 1 }, inputs: ['touch'], outputs: ['screen'], engine: true });
    a.start();
    const b = join(host, 'peer-b', 'bob');
    expect(b.client.sealed).toBeNull();
    const rt = host.session.rt;
    const u = unseal(rt, a.sealed!, 'phone');
    expect({ ...view(rt, u, 's1'), log: [] }).toEqual({ ...a.view!, log: [] });
    expect(a.game!.packHash).toBe(rt.hash);
  });
});
