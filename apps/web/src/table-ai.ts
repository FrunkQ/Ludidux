// AI players for the table page. Built-in ones are free and run in a worker.
// Model players appear only when the page is served by the local workbench
// (npm run workbench), which holds the person's own keys; the public site has none.

import { playerKinds, type MoveReply, type MoveRequest } from '@ludidux/referee';
import type { SeatPlayer } from '@ludidux/shell';

export interface AiKind {
  id: string;
  label: string;
  about: string;
  /** Reads its notepad before each move, so suggestions typed there reach it. */
  readsNotes: boolean;
  /** Each move costs money on the person's own key. */
  paid: boolean;
}

const builtIn = (): AiKind[] => playerKinds().filter((k) => k.sync && !k.paid).map((k) => ({ id: k.id, label: k.label, about: k.about, readsNotes: false, paid: false }));

/** The players that can sit at this table. */
export async function aiKinds(): Promise<AiKind[]> {
  try {
    const r = await fetch('/api/players');
    if (!r.ok || !r.headers.get('content-type')?.includes('json')) return builtIn();
    const models = (await r.json()) as Omit<AiKind, 'paid'>[];
    return [...builtIn(), ...models.map((m) => ({ ...m, paid: true }))];
  } catch {
    return builtIn();
  }
}

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { ok: (r: MoveReply) => void; bad: (e: Error) => void }>();

function askWorker(pack: string, q: MoveRequest): Promise<MoveReply> {
  if (!worker) {
    worker = new Worker(new URL('./table-ai.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; reply?: MoveReply; error?: string }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.reply) w?.ok(e.data.reply);
      else w?.bad(new Error(e.data.error ?? 'no answer'));
    };
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.bad(new Error(e.message || 'the AI player stopped'));
      waiting.clear();
      worker = null;
    };
  }
  const id = ++asked;
  return new Promise((ok, bad) => {
    waiting.set(id, { ok, bad });
    worker!.postMessage({ id, pack, q });
  });
}

async function askWorkbench(pack: string, q: MoveRequest): Promise<MoveReply> {
  const r = await fetch('/api/move', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...q, pack, approved: true }) }).catch(() => null);
  if (!r || !r.headers.get('content-type')?.includes('json')) throw new Error('model players need the local workbench (npm run workbench)');
  const d = (await r.json()) as MoveReply & { error?: string };
  if (!r.ok) throw new Error(d.error ?? r.statusText);
  return d;
}

/** A player of this kind for a table running this pack (its name in packs.ts). */
export function seatPlayerOf(kind: AiKind, pack: string, name: string): SeatPlayer {
  return {
    kind: kind.id,
    name,
    readsNotes: kind.readsNotes,
    decide: (session, seat, notes) => (kind.paid ? askWorkbench : askWorker)(pack, { file: session.save(), seat, kind: kind.id, notes }),
  };
}
