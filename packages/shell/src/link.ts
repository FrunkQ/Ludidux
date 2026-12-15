// A Link moves JSON-able values both ways. Same shape as Nuntidux's Link, so
// its PeerJS and BroadcastChannel transports drop in when they land there.

export interface Link {
  send(value: unknown): void;
  onReceive(handler: (value: unknown) => void): () => void;
  close(): void;
}

/** Two linked ends in memory, delivering asynchronously like a real channel. */
export function memoryLinkPair(opts: { sync?: boolean } = {}): [Link, Link] {
  const handlers = { a: new Set<(v: unknown) => void>(), b: new Set<(v: unknown) => void>() };
  let open = true;
  const make = (me: 'a' | 'b', other: 'a' | 'b'): Link => ({
    send(value) {
      if (!open) return;
      const copy = JSON.parse(JSON.stringify(value)) as unknown;
      const deliver = () => handlers[other].forEach((h) => h(copy));
      if (opts.sync) deliver();
      else queueMicrotask(deliver);
    },
    onReceive(h) {
      handlers[me].add(h);
      return () => handlers[me].delete(h);
    },
    close() {
      open = false;
    },
  });
  return [make('a', 'b'), make('b', 'a')];
}
