// AI apps on this computer (through the seat connector, packages/seat) join a
// table page that the local workbench serves. The public site has no relay, so
// this does nothing there. Each connector gets a Link like any phone's.

import type { Link } from '@ludidux/shell';

export interface RelayEvents {
  onGuestOpen: (g: { id: string; link: Link }) => void;
  onGuestClose: (id: string) => void;
  /** The relay is there, so an AI app can join. */
  onReady: () => void;
}

export class RelayHost {
  private stream: EventSource | null = null;
  private guests = new Map<string, Set<(v: unknown) => void>>();
  private sending: Promise<unknown> = Promise.resolve();
  private over = false;

  constructor(private room: string, private events: RelayEvents) {}

  async start(): Promise<void> {
    const r = await fetch('/api/relay').catch(() => null);
    if (this.over || !r?.ok || !r.headers.get('content-type')?.includes('json')) return;
    const s = (this.stream = new EventSource(`/api/relay/table?room=${encodeURIComponent(this.room)}`));
    // The browser reconnects by itself, and the relay then opens every connector again.
    s.onmessage = (e) => this.receive(JSON.parse(e.data as string) as { t: 'open' | 'close' | 'msg'; id: string; msg?: unknown });
    this.events.onReady();
  }

  destroy(): void {
    this.over = true;
    this.stream?.close();
    for (const id of this.guests.keys()) this.events.onGuestClose(id);
    this.guests.clear();
  }

  private receive(m: { t: 'open' | 'close' | 'msg'; id: string; msg?: unknown }): void {
    if (m.t === 'msg') return this.guests.get(m.id)?.forEach((h) => h(m.msg));
    if (m.t === 'close') {
      if (this.guests.delete(m.id)) this.events.onGuestClose(m.id);
      return;
    }
    const handlers = new Set<(v: unknown) => void>();
    this.guests.set(m.id, handlers);
    this.events.onGuestOpen({ id: m.id, link: { send: (v) => this.send(m.id, v), onReceive: (h) => (handlers.add(h), () => handlers.delete(h)), close: () => void this.guests.delete(m.id) } });
  }

  /** One at a time, so views arrive in order. */
  private send(id: string, msg: unknown): void {
    const body = JSON.stringify({ room: this.room, to: id, msg });
    this.sending = this.sending.then(() => fetch('/api/relay/table', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).catch(() => undefined);
  }
}
