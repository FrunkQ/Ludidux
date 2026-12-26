import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { SeatedPlayers } from '@ludidux/referee';
import { Seat } from '@ludidux/seat';
import { TableHost, type Link } from '@ludidux/shell';
import pack from '../../../../packs/hundred-four/pack.js';
import { Relay } from './relay.js';

let server: Server | null = null;
const stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
  server?.closeAllConnections();
  server?.close();
});

async function start(): Promise<string> {
  let relay: Relay;
  server = createServer((req, res) => void relay.handle(req, res, new URL(req.url!, 'http://x')).then((done) => done || res.writeHead(404).end()));
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  relay = new Relay([base]);
  return base;
}

/** What the table page does (apps/web/src/ui/relay-host.ts), without a browser. */
async function tablePage(base: string, room: string, host: TableHost) {
  const stop = new AbortController();
  const guests = new Map<string, Set<(v: unknown) => void>>();
  const seen: string[] = [];
  const r = await fetch(`${base}/api/relay/table?room=${room}`, { signal: stop.signal });
  let out: Promise<unknown> = Promise.resolve();
  void (async () => {
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buf += value;
      const parts = buf.split('\n\n');
      buf = parts.pop()!;
      for (const p of parts.filter((x) => x.startsWith('data: '))) {
        const m = JSON.parse(p.slice(6)) as { t: string; id: string; msg: unknown };
        if (m.t === 'msg') guests.get(m.id)?.forEach((h) => h(m.msg));
        else if (m.t === 'close') host.disconnect(m.id);
        else {
          const hs = new Set<(v: unknown) => void>();
          guests.set(m.id, hs);
          const link: Link = {
            send: (msg) => {
              const body = JSON.stringify({ room, to: m.id, msg });
              seen.push(body);
              out = out.then(() => fetch(`${base}/api/relay/table`, { method: 'POST', body })).catch(() => undefined);
            },
            onReceive: (h) => (hs.add(h), () => hs.delete(h)),
            close: () => undefined,
          };
          host.connect(m.id, link);
        }
      }
    }
  })().catch(() => undefined);
  const close = () => stop.abort();
  stops.push(close);
  return { close, seen };
}

const table = () => new TableHost({ pack, seats: 3, seed: 'secret-seed-77' });
const fill = (host: TableHost) => {
  const minds = new SeatedPlayers();
  for (const s of host.seats().filter((x) => !x.playerId)) host.seatPlayer(s.seat, { kind: 'random', name: 'Bot', readsNotes: false, decide: (session, seat, notes) => minds.move(pack, { file: session.save(), seat, kind: 'random', notes }) });
};
const seat = (base: string) => {
  const s = new Seat({ packs: { 'hundred-four': pack }, workbench: base, waitMs: 3000 });
  stops.push(() => s.leave());
  return s;
};
const code = (text: string) => /code ([a-z0-9]{4})/.exec(text)![1];

describe('relay', () => {
  it('lets an AI app take a seat, play moves, and get the same seat back after the table page reloads', async () => {
    const base = await start();
    const host = table();
    const page = await tablePage(base, 'amber-otter', host);
    const ai = seat(base);
    let text = await ai.join({ name: 'Claude' });
    expect(text).toContain('YOUR DECISION');
    const mine = host.seats().find((s) => s.name === 'Claude (AI)')!.seat;
    fill(host);
    text = await ai.play({ move: 1, code: code(text), notes: 'PLAN stay low' });
    expect(text).toContain('Played:');
    expect(text).toContain('YOUR DECISION');
    expect(page.seen.join('')).not.toContain('secret-seed-77');

    // Its notes are open to the others in a learning game, and their ideas reach it.
    const other = host.seats().find((s) => s.seat !== mine)!.seat;
    expect(host.notesFor(other).others.find((n) => n.seat === mine)).toMatchObject({ ai: true, editable: true, text: 'PLAN stay low' });

    page.close();
    await new Promise((ok) => setTimeout(ok, 100));
    expect(await ai.turn()).toContain('closed or reloading');
    await tablePage(base, 'amber-otter', host);
    await new Promise((ok) => setTimeout(ok, 300));
    expect(await ai.turn()).toContain('YOUR DECISION');
    expect(host.seats().find((s) => s.name === 'Claude (AI)')!.seat).toBe(mine);
  });

  it('says what is wrong when there is no table, no such room or no free seat', async () => {
    const base = await start();
    await expect(seat(base).join()).rejects.toThrow('No table is open');
    const host = table();
    fill(host);
    await tablePage(base, 'full-house', host);
    await expect(seat(base).join({ room: 'nope' })).rejects.toThrow('full-house');
    await expect(seat(base).join()).rejects.toThrow('Every seat');
    await expect(seat('http://127.0.0.1:1').join()).rejects.toThrow('not running');
  });

  it('refuses other websites', async () => {
    const base = await start();
    expect((await fetch(`${base}/api/relay`, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    // A website that points its own name at this computer.
    const status = await new Promise((ok) => request(`${base}/api/relay`, { headers: { host: 'evil.example' } }, (r) => (r.resume(), ok(r.statusCode))).end());
    expect(status).toBe(403);
  });
});
