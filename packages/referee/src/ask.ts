// One seat's decision put into words for an AI outside Ludidux (the person's own
// chat app, or their own AI app through the seat connector), and its reply read
// back into a legal answer. Works from the seat's own view and nothing else, so
// it can never say more than that player may see. No model is called here.

import { hashOf, type Json } from '@ludidux/graph';
import { buildManual, nice, whatNow, type CompView, type GamePack, type HiddenView, type Manual, type SeatId, type SeatView } from '@ludidux/core';

export interface AskWords {
  /** Players' names by seat. */
  names?: Record<SeatId, string>;
  /** Plain words for a component the seat can see (default: its slot and attributes). */
  comp?: (c: CompView) => string;
  /** Plain words for an answer that is not a component (a bundled game's own labels). */
  option?: (choice: Json, seatName: (s: string) => string, compName: (id: string) => string) => string | undefined;
}

export interface AskOption {
  /** What the reply names it by: "1", "2", ... across every open prompt. */
  id: string;
  prompt: string;
  choice: Json;
  words: string;
}

const attributes = (p: Record<string, unknown>) =>
  Object.entries(p)
    .filter(([, v]) => v !== 0 && v !== '' && v !== null && v !== false)
    .map(([k, v]) => `${nice(k)} ${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join(', ');

/** A component's slot and attributes, for games with no names of their own. */
export function plainComp(c: CompView): string {
  const a = attributes(c.props);
  return a ? `${c.slot} (${a})` : c.slot;
}

function speaker(v: SeatView, w: AskWords) {
  const comp = w.comp ?? plainComp;
  const seen = new Map<string, { c: CompView; zone: string }>();
  for (const [zone, z] of Object.entries(v.zones)) for (const i of z.items ?? []) if (!('hidden' in i)) seen.set(i.id, { c: i, zone });
  const seat = (s: string) => (s === v.viewer ? 'you' : w.names?.[s] ? `${w.names[s]} (${s})` : s);
  /** "row1", "hand (yours)", "discard (Ben)": zone ids carry their owner after "@". */
  const place = (id: string) => {
    const [name, owner] = id.split('@');
    if (!owner) return nice(name);
    if (owner === v.viewer) return `your ${nice(name)}`;
    if (v.seats.includes(owner)) return `${nice(name)} of ${seat(owner)}`;
    const host = seen.get(owner);
    return host ? `${nice(name)} on ${comp(host.c)}` : `${nice(name)} ${owner}`;
  };
  const say = (x: Json): string => {
    if (Array.isArray(x)) return x.length ? x.map(say).join(' + ') : 'nothing';
    if (x === null) return 'pass';
    if (x === true) return 'yes';
    if (x === false) return 'no';
    if (typeof x === 'object') return Object.entries(x).map(([k, y]) => `${nice(k)}: ${say(y as Json)}`).join(', ');
    if (typeof x === 'string') {
      const hit = seen.get(x);
      if (hit) return comp(hit.c);
      if (v.zones[x]) return place(x);
      if (v.seats.includes(x)) return seat(x);
    }
    return String(x);
  };
  const lies = (i: CompView | HiddenView) =>
    [
      i.turn ? 'turned' : '',
      'side' in i && i.side ? 'showing its back' : '',
      'at' in i && i.at ? `at ${i.at.join(',')}` : '',
      i.marks ? Object.entries(i.marks).map(([k, n]) => `${n} ${nice(k)}`).join(', ') : '',
    ].filter(Boolean).join('; ');
  const item = (i: CompView | HiddenView) => {
    const l = lies(i);
    return `${'hidden' in i ? `face-down ${nice(i.type)}` : comp(i)}${l ? ` [${l}]` : ''}`;
  };
  return { seen, seat, place, say, item };
}

/** Everything this seat may choose now, numbered. */
export function askOptions(v: SeatView, w: AskWords = {}): AskOption[] {
  const s = speaker(v, w);
  const out: AskOption[] = [];
  for (const p of v.prompts) {
    // Where each choice lies matters only when the choices are in more than one place.
    const zones = new Set(p.options.map((o) => (typeof o === 'string' ? s.seen.get(o)?.zone : undefined)).filter(Boolean));
    for (const choice of p.options) {
      const own = w.option?.(choice, s.seat, (id) => s.say(id));
      const zone = zones.size > 1 && typeof choice === 'string' ? s.seen.get(choice)?.zone : undefined;
      out.push({ id: String(out.length + 1), prompt: p.id, choice, words: `${own ?? s.say(choice)}${zone ? `, in ${s.place(zone)}` : ''}` });
    }
  }
  return out;
}

/** A short code for this exact set of choices. A reply that carries another code was written for an earlier turn. */
export const askCode = (v: SeatView): string => hashOf(v.prompts.map((p) => [p.id, p.options])).replace(/[^a-z0-9]/gi, '').slice(-4).toLowerCase();

const joined = (xs: string[]) => {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([x, k]) => (k > 1 ? `${k} x ${x}` : x)).join('; ');
};

/** The table as this seat sees it. */
export function viewInWords(v: SeatView, w: AskWords = {}): string {
  const s = speaker(v, w);
  const out = [v.viewer === 'table' ? 'You are watching.' : `You are ${w.names?.[v.viewer] ? `${w.names[v.viewer]}, ` : ''}seat ${v.viewer}. Players in order: ${v.seats.map(s.seat).join(', ')}.`];
  const counters = Object.entries(v.counters).filter(([, n]) => n !== 0);
  if (counters.length) out.push(`Scores and counters: ${counters.map(([k, n]) => `${s.place(k)} ${n}`).join(', ')}.`);
  const vars = Object.entries(v.vars).filter(([, x]) => x !== null && x !== '' && !(Array.isArray(x) && !x.length));
  if (vars.length) out.push(`Also: ${vars.map(([k, x]) => `${s.place(k)} = ${s.say(x)}`).join(', ')}.`);
  for (const [id, z] of Object.entries(v.zones)) {
    if (!z.count) continue;
    out.push(`- ${s.place(id)} (${z.count}): ${z.items ? joined(z.items.map(s.item)) : 'face down'}`);
  }
  return out.join('\n');
}

/** What happened lately, as this seat saw it: events after `since` (a log index), the last `most` of them. */
export function lately(v: SeatView, w: AskWords = {}, since = -1, most = 15): string {
  const s = speaker(v, w);
  const skip = new Set(['prompt', 'slot', 'at']);
  const lines: { text: string; n: number }[] = [];
  for (const e of v.log) {
    if (e.i <= since) continue;
    const said = Object.entries(e.data).filter(([k]) => !skip.has(k)).map(([k, x]) => (k === 'comp' ? s.say(x) : `${nice(k)} ${s.say(x)}`)).join(', ');
    if (!said) continue;
    const text = `${nice(e.op)}: ${said}`;
    const last = lines[lines.length - 1];
    if (last?.text === text) last.n++;
    else lines.push({ text, n: 1 });
  }
  return lines.slice(-most).map((l) => `- ${l.text}${l.n > 1 ? ` (${l.n} times)` : ''}`).join('\n');
}

/** The decision to make: what is asked, under which rule, and every legal choice. */
export function choicesInWords(v: SeatView, manual: Manual | undefined, w: AskWords = {}): string {
  const now = manual ? whatNow(manual, v, (s) => w.names?.[s] ?? s) : undefined;
  const options = askOptions(v, w);
  return v.prompts
    .map((p) => {
      const it = now?.items.find((x) => x.prompt === p.id);
      return [`${it?.ask ?? nice(p.label ?? p.kind)}${it?.rule ? ` (rule: ${it.rule.ref})` : ''}. Legal choices:`, ...options.filter((o) => o.prompt === p.id).map((o) => `${o.id}. ${o.words}`)].join('\n');
    })
    .join('\n\n');
}

const manuals = new WeakMap<GamePack, Manual>();
export function manualOf(pack: GamePack): Manual {
  let m = manuals.get(pack);
  if (!m) manuals.set(pack, (m = buildManual(pack)));
  return m;
}

/** The rules as the pack states them: each rulebook section and what it does. `own` replaces them (a game with its rules written out, or the person's own text). */
export function rulesInWords(pack: GamePack, own?: string): string {
  if (own?.trim()) return own.trim();
  const m = manualOf(pack);
  const goal = pack.scoreCounter ? `The score is "${nice(pack.scoreCounter)}"; ${pack.lowScoreWins ? 'the lowest' : 'the highest'} wins.` : '';
  return [
    'A summary read from the game file. It may leave out detail; the numbered choices below are always the legal ones.',
    ...(goal ? [goal] : []),
    ...m.rules.filter((r) => r.id).map((r) => `- ${r.ref}${r.does.length ? `: ${r.does.join('; ')}` : ''}`),
  ].join('\n');
}

export interface AskOptions extends AskWords {
  /** Put the rules in (the first message of a chat; after that the chat already has them). */
  rules?: string;
  /** This player's own notes to send along. */
  notes?: string;
}

/** The whole message for a chat app. */
export function askMessage(v: SeatView, pack: GamePack | undefined, o: AskOptions = {}): string {
  const code = askCode(v);
  const recent = lately(v, o);
  return [
    o.rules ? `I am playing a board game and would like your advice on my move. You only see what I can see; do not guess at hidden cards as if you knew them.\n\nTHE RULES\n${o.rules}` : 'Same game, my next decision.',
    `THE TABLE NOW\n${viewInWords(v, o)}`,
    recent ? `JUST HAPPENED (oldest first)\n${recent}` : '',
    o.notes?.trim() ? `MY NOTES\n${o.notes.trim()}` : '',
    `MY DECISION\n${choicesInWords(v, pack && manualOf(pack), o)}`,
    `Which choice is best for me, and why? Start your reply with one line exactly like this, with the number you pick: MOVE 1 CODE ${code}\nThen give the reason in one or two plain sentences. If the rules above do not settle something, say so rather than guess.`,
  ].filter(Boolean).join('\n\n');
}

/**
 * Finds the option a model meant: its id first, then (models often answer with what the option says, such as a space or
 * card name, instead of its id) an option whose words are exactly the reply, then the one option whose words contain it.
 * Ambiguous replies match nothing, so the caller's fallback still applies.
 */
export function matchOption<O extends { id: string; words: string }>(options: O[], choice: unknown): O | undefined {
  if (choice == null) return undefined;
  const raw = String(choice).trim();
  const byId = options.find((o) => o.id === raw) ?? options.find((o) => o.id.toLowerCase() === raw.toLowerCase());
  if (byId) return byId;
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const r = norm(raw.replace(/^[^:]{1,6}:\s*/, (m) => (options.some((o) => norm(o.id) === norm(m.slice(0, -1))) ? '' : m)));
  if (!r) return undefined;
  const exact = options.filter((o) => norm(o.words) === r);
  if (exact.length === 1) return exact[0];
  const within = options.filter((o) => ` ${norm(o.words)} `.includes(` ${r} `));
  return within.length === 1 ? within[0] : undefined;
}

export type ReadReply = { ok: true; option: AskOption; why: string } | { ok: false; problem: string };

/**
 * Reads a pasted reply. It must name one choice plainly: a "MOVE n" line, or the whole reply being a number or a
 * choice's own words. Numbers inside prose are never taken for a move, and a reply written for an earlier turn is refused.
 */
export function readReply(v: SeatView, text: string, w: AskWords = {}): ReadReply {
  if (!v.prompts.length) return { ok: false, problem: 'It is not your turn now.' };
  const options = askOptions(v, w);
  const code = askCode(v);
  // Chat apps like to add bold, quotes or a colon: "**MOVE: 7 CODE ab12**".
  const plain = text.replace(/[*_`#>]/g, '').trim();
  if (!plain) return { ok: false, problem: 'Paste the reply first.' };
  const line = /\bMOVE\s*:?\s*(?:number\s*)?(\d+)\b\.?(?:[\s,;(]*CODE\s*:?\s*([a-z0-9]{4})\b\)?)?/gi;
  const moves = [...plain.matchAll(line)];
  if (moves.length) {
    if (moves.some((m) => m[2] && m[2].toLowerCase() !== code)) return { ok: false, problem: 'That reply is for a different turn. Copy the question again and ask for this one.' };
    const picks = new Set(moves.map((m) => m[1]));
    if (picks.size > 1) return { ok: false, problem: `The reply names more than one move (${[...picks].join(', ')}). Ask it to settle on one, or play it yourself.` };
    const option = options.find((o) => o.id === [...picks][0]);
    if (!option) return { ok: false, problem: `There is no choice ${[...picks][0]} now (1 to ${options.length}).` };
    return { ok: true, option, why: plain.replace(line, '').replace(/^[\s.,;:)-]+/, '').trim() };
  }
  const option = matchOption(options, plain.replace(/\.$/, ''));
  return option ? { ok: true, option, why: '' } : { ok: false, problem: 'No move found in that reply. It should have a line like "MOVE 1".' };
}
