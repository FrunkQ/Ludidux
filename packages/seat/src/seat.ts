// One seat played by the person's own AI app. It holds a SeatClient, the same as
// a phone, so it only ever has that seat's view; everything the AI is told comes
// from that view. Two ways in: a table open in this computer's browser (through
// the local workbench), or a practice game against built-in players, run here.

import { randomUUID } from 'node:crypto';
import type { GamePack, GameResult, SaveFile, SeatView } from '@ludidux/core';
import { bundled } from '@ludidux/library';
import { askCode, askOptions, choicesInWords, lately, manualOf, playerKinds, readReply, rulesInWords, SeatedPlayers, viewInWords, type AskWords } from '@ludidux/referee';
import { memoryLinkPair, SeatClient, TableHost, type Link } from '@ludidux/shell';
import { openTables, relayLink, WORKBENCH } from './relay-link.js';

export interface PracticeRecord {
  at: string;
  game: string;
  seat: string;
  /** Who played each seat: the AI's own name for itself, and the built-in kinds. */
  players: Record<string, string>;
  /** The model as the AI reports it. Not checked: only the person can confirm it. */
  modelAsReported: string;
  moves: number;
  result: GameResult;
  /** Seed and answers, to replay the game. Written only once the game is over. */
  file: SaveFile;
}

export interface SeatOptions {
  packs: Record<string, GamePack>;
  workbench?: string;
  /** The person's own rules text, sent instead of the pack's summary. */
  rules?: string;
  /** The person's own names for components by slot (private packs), with the component's words if wanted. */
  names?: Record<string, string | { name: string; text?: string }>;
  /** Longest wait inside one call, in milliseconds (AI apps give up on slow tools, many after a minute). */
  waitMs?: number;
  onFinished?: (r: PracticeRecord) => void;
}

interface Playing {
  client: SeatClient;
  link: Link;
  pack?: GamePack;
  gone: boolean;
  /** Log index already told, so news is told once. */
  told: number;
  moves: number;
  host?: TableHost;
  close(): void;
}

export class Seat {
  private now: Playing | null = null;

  constructor(private readonly o: SeatOptions) {}

  games(): string {
    return Object.entries(this.o.packs)
      .map(([k, p]) => `${k}${bundled(p.id)?.title ? ` (${bundled(p.id)!.title})` : ''}: ${p.players.min === p.players.max ? p.players.min : `${p.players.min} to ${p.players.max}`} players`)
      .join('\n');
  }

  /** Sit down at a table open in this computer's browser. */
  async join(a: { room?: string; name?: string } = {}): Promise<string> {
    this.leave();
    const workbench = this.o.workbench ?? WORKBENCH;
    const rooms = await openTables(workbench);
    const room = a.room?.trim().toLowerCase() || (rooms.length === 1 ? rooms[0] : '');
    if (!rooms.length) throw new Error(`No table is open. Open ${workbench}/table.html on this computer and start a game first.`);
    if (!room) throw new Error(`More than one table is open. Say which: ${rooms.join(', ')}.`);
    if (!rooms.includes(room)) throw new Error(`No table called "${room}" is open here. Open now: ${rooms.join(', ')}.`);
    const id = `ai-${randomUUID()}`;
    let playing: Playing | null = null;
    let early = false;
    const link = await relayLink({
      room,
      id,
      workbench,
      onTable: () => {
        if (!playing) return void (early = true);
        playing.gone = false;
        playing.client.start();
      },
      onGone: () => {
        if (playing) playing.gone = true;
        this.wake();
      },
    });
    playing = this.sit(link, id, a.name ?? 'AI app', undefined);
    if (early) playing.client.start();
    await this.until(() => !!playing!.client.view, 10_000);
    if (!playing.client.view) return this.fail('The table did not answer. Is its page still open?');
    if (!playing.client.seat) return this.fail('Every seat at that table is taken. Free one on the table page, then join again.');
    playing.pack = Object.values(this.o.packs).find((p) => p.id === playing!.client.game?.pack);
    return this.turn(true);
  }

  /** A game here against built-in players: no page, no cost beyond the AI's own thinking. */
  async practice(a: { game: string; seats?: number; opponents?: string; name?: string; model?: string }): Promise<string> {
    const pack = this.o.packs[a.game];
    if (!pack) throw new Error(`There is no game "${a.game}". Games: ${Object.keys(this.o.packs).join(', ')}.`);
    const seats = a.seats ?? Math.min(Math.max(3, pack.players.min), pack.players.max);
    if (seats < pack.players.min || seats > pack.players.max) throw new Error(`${a.game} is for ${pack.players.min} to ${pack.players.max} players.`);
    const kinds = playerKinds().filter((k) => k.sync && !k.paid);
    const kind = kinds.find((k) => k.id === (a.opponents ?? 'greedy'));
    if (!kind) throw new Error(`Opponents can be: ${kinds.map((k) => `${k.id} (${k.label})`).join(', ')}.`);
    this.leave();
    const host = new TableHost({ pack, seats, seed: randomUUID() });
    const [table, mine] = memoryLinkPair();
    host.connect('ai', table);
    const playing = this.sit(mine, `ai-${randomUUID()}`, a.name ?? 'AI app', pack, host);
    playing.client.start();
    await this.until(() => !!playing.client.view, 5000);
    const minds = new SeatedPlayers();
    host.session.state.seats.forEach((seat, i) => {
      if (seat !== playing.client.seat) host.seatPlayer(seat, { kind: kind.id, name: `${kind.label} ${i}`, readsNotes: false, decide: (session, s, notes) => minds.move(pack, { file: session.save(), seat: s, kind: kind.id, notes }) });
    });
    let kept = false;
    host.onChange(() => {
      const r = host.session.state.result;
      if (!r || kept) return;
      kept = true;
      const players = Object.fromEntries(host.seats().map((s) => [s.seat, s.ai ? s.ai.kind : (s.name ?? 'AI app')]));
      this.o.onFinished?.({ at: new Date().toISOString(), game: a.game, seat: playing.client.seat!, players, modelAsReported: a.model ?? 'not given', moves: playing.moves, result: r, file: host.session.save() });
    });
    return this.turn(true);
  }

  private sit(link: Link, playerId: string, name: string, pack?: GamePack, host?: TableHost): Playing {
    const client = new SeatClient(link, { playerId, name: `${name.slice(0, 40)} (AI)`, ai: true });
    client.onUpdate(() => this.wake());
    client.onNotes(() => this.wake());
    this.now = { client, link, pack, gone: false, told: -1, moves: 0, host, close: () => (client.close(), host?.close()) };
    return this.now;
  }

  leave(): string {
    this.now?.close();
    this.now = null;
    return 'Left the game.';
  }

  private fail(why: string): never {
    this.leave();
    throw new Error(why);
  }

  private get playing(): Playing {
    if (!this.now) throw new Error('Not at a table yet. Use join_table (a table open on this computer) or start_practice.');
    return this.now;
  }

  // ---- waiting -------------------------------------------------------------------

  private waiters = new Set<() => void>();
  private wake(): void {
    for (const w of [...this.waiters]) w();
  }
  private until(done: () => boolean, ms: number): Promise<void> {
    if (done()) return Promise.resolve();
    return new Promise((ok) => {
      const check = () => {
        if (!done()) return;
        end();
      };
      const end = () => {
        clearTimeout(timer);
        this.waiters.delete(check);
        ok();
      };
      const timer = setTimeout(end, ms);
      this.waiters.add(check);
    });
  }

  // ---- what the AI is told ---------------------------------------------------------

  private words(p: Playing): AskWords {
    const book = p.pack && bundled(p.pack.id);
    const own = this.o.names ?? {};
    return {
      names: p.client.names,
      option: book?.optionLabel,
      comp: (c) => {
        const n = own[c.slot];
        const name = typeof n === 'string' ? n : n?.name;
        const said = book?.name?.(c.props) ?? (name ? `${name} [${c.slot}]` : c.slot);
        const props = Object.entries(c.props).filter(([, v]) => v !== 0 && v !== '');
        return `${said}${book?.name?.(c.props) || !props.length ? '' : ` (${props.map(([k, v]) => `${k} ${v}`).join(', ')})`}${typeof n === 'object' && n.text ? ` "${n.text}"` : ''}`;
      },
    };
  }

  rules(): string {
    const p = this.playing;
    if (this.o.rules?.trim()) return this.o.rules.trim();
    if (!p.pack) return 'This table runs a game this connector does not have, so there is no rules text. The numbered choices are still always legal.';
    const levels = bundled(p.pack.id)?.learn?.levels?.regular;
    return rulesInWords(p.pack, levels?.map((s) => `${s.heading}\n${s.paras.map((x) => x.text).join('\n')}`).join('\n\n'));
  }

  private get myTurn(): boolean {
    const p = this.playing;
    return p.gone || !!p.client.view?.result || !!p.client.view?.prompts.length;
  }

  /** A decision with one choice is no decision: play it here and save the AI a call. */
  private async forced(p: Playing): Promise<string[]> {
    const said: string[] = [];
    const end = Date.now() + (this.o.waitMs ?? 45_000);
    for (;;) {
      await this.until(() => this.now !== p || this.myTurn, end - Date.now());
      const v = p.client.view;
      if (this.now !== p || p.gone || !v || v.result) return said;
      const options = askOptions(v, this.words(p));
      if (options.length !== 1) return said;
      p.client.answer(options[0].prompt, options[0].choice);
      await this.until(() => this.now !== p || p.gone || p.client.view !== v || !!p.client.lastRejection, 10_000);
      if (p.client.view === v) return said;
      p.moves++;
      said.push(options[0].words);
    }
  }

  /** The position now. Waits for this seat's turn first, up to the limit. */
  async turn(first = false): Promise<string> {
    const p = this.playing;
    const forced = await this.forced(p);
    if (this.now !== p) return 'That game was left.';
    if (p.gone) return 'The table page is closed or reloading. Call wait_for_turn to carry on when it is back.';
    const v = p.client.view!;
    const w = this.words(p);
    const news = lately(v, w, p.told, 30);
    p.told = v.log[v.log.length - 1]?.i ?? p.told;
    const parts = [first ? `You have seat ${v.viewer}.` : '', forced.length ? `Played for you, as the only choice: ${forced.join('; then ')}.` : '', news ? `SINCE YOU LAST LOOKED (oldest first)\n${news}` : ''];
    if (v.result) return [...parts, `GAME OVER\n${this.result(v)}`].filter(Boolean).join('\n\n');
    if (!v.prompts.length) return [...parts, `Not your turn yet. Waiting for ${v.waiting.map((s) => p.client.names[s] ?? s).join(', ')}. Call wait_for_turn again.`].filter(Boolean).join('\n\n');
    const pad = p.client.notes?.own?.text;
    parts.push(`THE TABLE NOW\n${viewInWords(v, w)}`, pad ? `YOUR NOTEPAD (someone at the table may have added ideas: weigh them)\n${pad}` : '', `YOUR DECISION, code ${askCode(v)}\n${choicesInWords(v, p.pack && manualOf(p.pack), w)}`);
    return parts.filter(Boolean).join('\n\n');
  }

  private result(v: SeatView): string {
    const names = this.playing.client.names;
    const say = (s: string) => (s === v.viewer ? 'you' : (names[s] ?? s));
    const scores = Object.entries(v.result!.scores).map(([s, n]) => `${say(s)} ${n}`).join(', ');
    return `Won by ${v.result!.winners.map(say).join(' and ') || 'nobody'}.${scores ? ` Scores: ${scores}.` : ''}`;
  }

  /** Play a numbered choice, keep the notes, then wait for the next turn and show it. */
  async play(a: { move: number; code: string; notes?: string }): Promise<string> {
    const p = this.playing;
    const v = p.client.view;
    if (p.gone) throw new Error('The table page is closed or reloading. Call wait_for_turn.');
    if (!v?.prompts.length) throw new Error(v?.result ? `The game is over. ${this.result(v)}` : 'It is not your turn. Call wait_for_turn.');
    const r = readReply(v, `MOVE ${a.move} CODE ${a.code}`, this.words(p));
    if (!r.ok) throw new Error(a.code.toLowerCase() !== askCode(v) ? 'That code is for a different decision. Call wait_for_turn and choose again.' : `There is no choice ${a.move} now (1 to ${askOptions(v).length}).`);
    if (a.notes !== undefined) this.notes(a.notes);
    const before = v;
    p.client.answer(r.option.prompt, r.option.choice);
    await this.until(() => p.gone || p.client.view !== before || !!p.client.lastRejection, 10_000);
    if (p.client.lastRejection) throw new Error(`The table refused: ${p.client.lastRejection}. Call wait_for_turn and choose again.`);
    if (p.client.view === before) throw new Error('The table has not confirmed the move. Call wait_for_turn to see where the game is.');
    p.moves++;
    return `Played: ${r.option.words}.\n\n${await this.turn()}`;
  }

  /** Rewrite this seat's notepad; ideas a person added meanwhile are kept. */
  notes(text: string): string {
    const p = this.playing;
    p.client.rewriteNotes(text, p.client.notes?.own?.text ?? '');
    return p.client.notes?.mode === 'competition' ? 'Saved. No one else can read it.' : 'Saved. In a learning game the others can read it and add ideas.';
  }
}
