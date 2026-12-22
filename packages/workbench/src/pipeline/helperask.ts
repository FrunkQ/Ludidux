// Helpers on request. A builder that finds no fitting helper among the files it was shown may
// answer "NEED HELPERS: <row id>, ... - why" instead of code; those rows' files are added to its
// context and it is asked again, at most `max` times per stage (owner, 22 Dec: serve more on
// request before it hand-codes a workaround).

import { helperRequests } from './context.js';
import { namedBlocks } from './model.js';

export interface HelperRequest {
  rows: string[];
  unknown: string[];
  why: string;
  /** Rows whose files were added (none when they were already in the context, or it holds every file). */
  added: string[];
}

export async function askWithHelpers<R extends { text: string }>(o: {
  prompt: string;
  /** One model call; `more` counts the helper rounds before it (0 for the first call). */
  call: (prompt: string, more: number) => Promise<R>;
  /** Helper rounds this stage has used already. */
  used: number;
  max: number;
  /** The rows the context is narrowed to (undefined: every helper file is in already). */
  rows: () => string[] | undefined;
  /** Rebuild the context with these rows' files. */
  widen?: (rows: string[]) => void;
  onRequest?: (r: HelperRequest) => void;
}): Promise<{ reply: R; used: number; requests: HelperRequest[] }> {
  const requests: HelperRequest[] = [];
  let used = o.used;
  let prompt = o.prompt;
  for (let more = 0; ; more++) {
    const reply = await o.call(prompt, more);
    const req = namedBlocks(reply.text)['pack.ts'] ? null : helperRequests(reply.text);
    if (!req || used >= o.max) return { reply, used, requests };
    used++;
    const now = o.rows();
    const had = new Set(now ?? []);
    const added = now ? req.rows.filter((x) => !had.has(x)) : [];
    if (added.length && o.widen) o.widen([...had, ...added]);
    const r: HelperRequest = { ...req, added };
    requests.push(r);
    o.onRequest?.(r);
    const last = used >= o.max;
    prompt = `${o.prompt}\n\nYou asked for helpers: ${req.rows.join(', ') || 'none that are on the menu'}.${added.length ? ' Their Kit files are now in the context above.' : req.rows.length ? ' Their files were already in the context above.' : ''}${req.unknown.length ? ` Not menu row ids: ${req.unknown.join(', ')}.` : ''}${last ? ' Now write the code: no more helper requests in this step.' : ''}`;
  }
}
