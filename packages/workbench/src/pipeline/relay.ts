// Lets an AI app on this computer sit at a table that is open in this computer's
// browser. The table page keeps a stream open to the local workbench; each seat
// connector (packages/seat) does the same; the relay passes messages between
// them, exactly those a phone would send and get. It reads none of them. The
// table stays the single writer and sends a connector only its own seat's view.
//
//   GET  /api/relay                      { rooms: [...] }   (also: "is there a relay?")
//   GET  /api/relay/table?room=R         stream to the table page
//   POST /api/relay/table  {room,to,msg}
//   GET  /api/relay/seat?room=R&id=G     stream to a connector
//   POST /api/relay/seat   {room,id,msg}

import type { IncomingMessage, ServerResponse } from 'node:http';

interface Room {
  table: ServerResponse | null;
  seats: Map<string, ServerResponse>;
}

const MAX_BODY = 5_000_000;
const ID = /^[\w-]{1,80}$/;

export class Relay {
  private rooms = new Map<string, Room>();

  /** `origins`: the addresses of this server's own pages; a request from any other website is refused. */
  constructor(private origins: string[]) {}

  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (url.pathname !== '/api/relay' && !url.pathname.startsWith('/api/relay/')) return false;
    const reply = (code: number, data: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
      return true;
    };
    // Browsers name the page a request comes from; programs on this computer do not. The host check stops a website
    // that points its own name at this address.
    const hosts = this.origins.map((o) => new URL(o).host);
    if (!hosts.includes(req.headers.host ?? '') || (req.headers.origin && !this.origins.includes(req.headers.origin)) || req.headers['sec-fetch-site'] === 'cross-site') return reply(403, { error: 'only this computer may use the relay' });

    const who = url.pathname.slice('/api/relay/'.length);
    if (req.method === 'GET' && !who) return reply(200, { rooms: [...this.rooms].filter(([, r]) => r.table).map(([name]) => name) });
    if (who !== 'table' && who !== 'seat') return reply(404, { error: 'unknown' });

    if (req.method === 'GET') {
      const name = url.searchParams.get('room') ?? '';
      const id = url.searchParams.get('id') ?? '';
      if (!ID.test(name) || (who === 'seat' && !ID.test(id))) return reply(400, { error: 'give the room code' });
      let room = this.rooms.get(name);
      if (who === 'seat' && !room?.table) return reply(404, { error: 'no such table is open in this computer’s browser' });
      if (!room) this.rooms.set(name, (room = { table: null, seats: new Map() }));
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': hello\n\n');
      const beat = setInterval(() => res.write(': beat\n\n'), 20_000);
      beat.unref();
      if (who === 'table') this.openTable(name, room, req, res, beat);
      else this.openSeat(name, room, id, req, res, beat);
      return true;
    }
    if (req.method !== 'POST') return reply(405, { error: 'GET or POST' });

    let b: { room?: unknown; to?: unknown; id?: unknown; msg?: unknown };
    try {
      b = JSON.parse(await read(req)) as typeof b;
    } catch (e) {
      return reply(400, { error: (e as Error).message });
    }
    const room = this.rooms.get(String(b.room));
    const target = who === 'table' ? room?.seats.get(String(b.to)) : room?.seats.has(String(b.id)) ? room.table : null;
    if (!target) return reply(409, { error: 'not connected' });
    send(target, who === 'table' ? { t: 'msg', msg: b.msg } : { t: 'msg', id: String(b.id), msg: b.msg });
    return reply(200, { ok: true });
  }

  private openTable(name: string, room: Room, req: IncomingMessage, res: ServerResponse, beat: NodeJS.Timeout) {
    room.table?.end();
    room.table = res;
    // The table page was opened again: every connector says hello again and gets its seat back.
    for (const [id, seat] of room.seats) {
      send(res, { t: 'open', id });
      send(seat, { t: 'table' });
    }
    req.on('close', () => {
      clearInterval(beat);
      if (room.table !== res) return;
      room.table = null;
      for (const seat of room.seats.values()) send(seat, { t: 'gone' });
      if (!room.seats.size) this.rooms.delete(name);
    });
  }

  private openSeat(name: string, room: Room, id: string, req: IncomingMessage, res: ServerResponse, beat: NodeJS.Timeout) {
    room.seats.get(id)?.end();
    room.seats.set(id, res);
    send(room.table!, { t: 'open', id });
    send(res, { t: 'table' });
    req.on('close', () => {
      clearInterval(beat);
      if (room.seats.get(id) !== res) return;
      room.seats.delete(id);
      if (room.table) send(room.table, { t: 'close', id });
      else if (!room.seats.size) this.rooms.delete(name);
    });
  }
}

const send = (res: ServerResponse, data: unknown) => void res.write(`data: ${JSON.stringify(data)}\n\n`);

const read = (req: IncomingMessage) =>
  new Promise<string>((ok, bad) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => {
      s += c;
      if (s.length > MAX_BODY) {
        bad(new Error('too long'));
        req.destroy();
      }
    });
    req.on('end', () => ok(s));
    req.on('error', bad);
  });
