// A Link from this program to a table page open in this computer's browser,
// through the local workbench (packages/workbench/src/pipeline/relay.ts).

import type { Link } from '@ludidux/shell';

export const WORKBENCH = 'http://localhost:5199';

export async function openTables(workbench = WORKBENCH): Promise<string[]> {
  let r: Response;
  try {
    r = await fetch(`${workbench}/api/relay`);
  } catch {
    throw new Error(`The Ludidux workbench is not running at ${workbench}. Start it with "npm run workbench" in the Ludidux folder, then open ${workbench}/table.html and start a game.`);
  }
  if (!r.ok) throw new Error(`The workbench at ${workbench} refused: HTTP ${r.status}. It may be an older version.`);
  return ((await r.json()) as { rooms: string[] }).rooms;
}

export interface RelayState {
  /** The table is there (again): say who you are. */
  onTable: () => void;
  /** The table page was closed or reloaded, or the workbench stopped. */
  onGone: () => void;
}

export async function relayLink(o: { room: string; id: string; workbench?: string } & RelayState): Promise<Link> {
  const base = o.workbench ?? WORKBENCH;
  const stop = new AbortController();
  const handlers = new Set<(v: unknown) => void>();
  const r = await fetch(`${base}/api/relay/seat?room=${encodeURIComponent(o.room)}&id=${encodeURIComponent(o.id)}`, { signal: stop.signal });
  if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
  void (async () => {
    let buf = '';
    try {
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += value;
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const data = buf.slice(0, i).replace(/^data: /, '');
          buf = buf.slice(i + 2);
          if (data.startsWith(':')) continue;
          const m = JSON.parse(data) as { t: 'table' | 'gone' | 'msg'; msg?: unknown };
          if (m.t === 'table') o.onTable();
          else if (m.t === 'gone') o.onGone();
          else for (const h of handlers) h(m.msg);
        }
      }
    } catch {
      /* closed below */
    }
    if (!stop.signal.aborted) o.onGone();
  })();
  let sending: Promise<unknown> = Promise.resolve();
  return {
    send(msg) {
      const body = JSON.stringify({ room: o.room, id: o.id, msg });
      sending = sending.then(() => fetch(`${base}/api/relay/seat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).catch(() => undefined);
    },
    onReceive(h) {
      handlers.add(h);
      return () => handlers.delete(h);
    },
    close: () => stop.abort(),
  };
}
