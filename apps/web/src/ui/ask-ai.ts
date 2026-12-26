// "Ask my AI": advice from whatever chat app the player already uses. The phone
// writes the question (what this seat can see, the numbered choices, the rules);
// the player sends it from their own app and pastes the reply back; nothing is
// played until they press the button. Ludidux talks to no AI service here.
//
// Like the notepad, the panel lives outside the part of the page that is redrawn.

import type { GamePack, SeatView } from '@ludidux/core';
import { bundled } from '@ludidux/library';
import type { Json } from '@ludidux/graph';
import { askCode, askMessage, readReply, rulesInWords, type AskWords } from '@ludidux/referee';
import { describeComponent, h } from './render.js';
import '../notepad.css';

export interface AskAiOptions {
  view: () => SeatView | null;
  pack: () => GamePack | undefined;
  names: () => Record<string, string>;
  notes: () => string;
  play: (prompt: string, choice: Json) => void;
  onToggle: () => void;
}

const ABOUT_KEY = 'ludidux.ask.about.';

export class AskAi {
  open = false;
  private el: HTMLElement | null = null;
  private turn = h('p', { class: 'notepad-rule', role: 'status' });
  private withRules = h('input', { type: 'checkbox' }) as HTMLInputElement;
  private withNotes = h('input', { type: 'checkbox' }) as HTMLInputElement;
  private about = h('textarea', { rows: '2', maxlength: '4000', 'aria-label': 'about this game', placeholder: 'The game’s name, or rules it should know' }) as HTMLTextAreaElement;
  private reply = h('textarea', { rows: '3', 'aria-label': 'the reply', placeholder: 'Paste its reply here' }) as HTMLTextAreaElement;
  private said = h('div', { class: 'ask-said', role: 'status' });
  private copied = h('span', { class: 'notepad-who', role: 'status' });
  private send: HTMLButtonElement[] = [];
  /** The decision the panel was last drawn for. */
  private code = '';
  private game = '';

  constructor(private o: AskAiOptions) {
    this.withRules.checked = true;
    this.about.oninput = () => localStorage.setItem(ABOUT_KEY + this.game, this.about.value);
    this.reply.oninput = () => this.read();
  }

  button(): HTMLElement {
    const b = h('button', { class: 'notepad-toggle', 'aria-pressed': String(this.open), title: 'Ask the AI app you already use for advice on this move' }, this.open ? 'Close Ask my AI' : 'Ask my AI');
    b.onclick = () => this.toggle();
    return b;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.open = open;
    this.update();
    this.o.onToggle();
  }

  get typing(): boolean {
    return document.activeElement instanceof HTMLTextAreaElement && !!this.el?.contains(document.activeElement);
  }

  update(): void {
    const v = this.o.view();
    if (!this.open || !v) {
      this.el?.remove();
      return;
    }
    const game = this.o.pack()?.id ?? '';
    if (game !== this.game || !this.el) {
      this.game = game;
      this.about.value = localStorage.getItem(ABOUT_KEY + game) ?? '';
      this.withRules.checked = true;
    }
    this.el ??= this.build();
    if (!this.el.isConnected) document.body.append(this.el);
    const mine = v.prompts.length > 0;
    for (const b of this.send) b.disabled = !mine;
    this.reply.disabled = !mine;
    this.turn.textContent = v.result ? 'The game is over.' : mine ? 'Your turn. Send the question to your own AI app, then paste its reply below.' : 'You can ask when it is your turn.';
    const code = mine ? askCode(v) : '';
    if (code === this.code) return;
    // A new decision: the old question and reply no longer apply.
    this.code = code;
    this.copied.textContent = '';
    this.reply.value = '';
    this.said.replaceChildren();
  }

  private words(): AskWords {
    const id = this.o.pack()?.id;
    return { names: this.o.names(), comp: describeComponent, option: id ? bundled(id)?.optionLabel : undefined };
  }

  question(): string {
    const v = this.o.view()!;
    const pack = this.o.pack();
    const written = pack && bundled(pack.id)?.learn?.levels?.regular.map((s) => `${s.heading}\n${s.paras.map((p) => p.text).join('\n')}`).join('\n\n');
    const about = this.about.value.trim();
    const rules = [about && `About this game, from me: ${about}`, pack ? rulesInWords(pack, written) : 'Not available here.'].filter(Boolean).join('\n\n');
    return askMessage(v, pack, { ...this.words(), rules: this.withRules.checked ? rules : undefined, notes: this.withNotes.checked ? this.o.notes() : undefined });
  }

  private asked(how: string): void {
    this.copied.textContent = how;
    // The same chat has the rules from now on.
    this.withRules.checked = false;
  }

  private build(): HTMLElement {
    const close = h('button', { class: 'notepad-close', 'aria-label': 'close Ask my AI' }, '×');
    close.onclick = () => this.toggle(false);
    const copy = h('button', {}, 'Copy the question') as HTMLButtonElement;
    copy.onclick = async () => {
      const text = this.question();
      try {
        await navigator.clipboard.writeText(text);
        this.asked('Copied. Paste it into your AI app.');
      } catch {
        // No clipboard on this page (plain http, or refused): show the text to copy by hand.
        const box = h('textarea', { rows: '6', readonly: '', 'aria-label': 'the question' }) as HTMLTextAreaElement;
        box.value = text;
        this.said.replaceChildren(h('p', { class: 'notepad-rule' }, 'This browser would not copy it. Select all of this and copy it:'), box);
        box.select();
      }
    };
    this.send = [copy];
    if (typeof navigator.share === 'function') {
      const share = h('button', {}, 'Share…') as HTMLButtonElement;
      share.onclick = () => void navigator.share({ text: this.question() }).then(() => this.asked('Sent to your app.'), () => undefined);
      this.send.push(share);
    }
    return h(
      'aside',
      { class: 'notepad ask-ai', 'aria-label': 'Ask my AI' },
      h('div', { class: 'notepad-head' }, h('strong', {}, 'Ask my AI'), close),
      this.turn,
      h('div', { class: 'notepad-row' }, ...this.send, this.copied),
      h('div', { class: 'notepad-row' }, h('label', {}, this.withRules, ' Include the rules (first question in a chat)'), h('label', {}, this.withNotes, ' Include my notes')),
      h('details', {}, h('summary', {}, 'Tell it about the game'), this.about, h('p', { class: 'notepad-rule' }, 'Kept on this device. A photo of the board, added in your AI app, helps too.')),
      h('h3', {}, 'Its reply'),
      this.reply,
      this.said,
      h('p', { class: 'notepad-rule' }, 'The question holds only what you can see, your own hand included. It goes to the AI app you choose, under your own account there.'),
    );
  }

  private read(): void {
    const v = this.o.view();
    if (!v || !this.reply.value.trim()) return this.said.replaceChildren();
    const r = readReply(v, this.reply.value, this.words());
    if (!r.ok) return this.said.replaceChildren(h('p', {}, r.problem));
    const code = askCode(v);
    const go = h('button', {}, 'Play this');
    go.onclick = () => {
      // The table may have moved on since the reply was read.
      const now = this.o.view();
      if (!now || askCode(now) !== code) return this.said.replaceChildren(h('p', {}, 'The table has moved on. Ask again.'));
      this.o.play(r.option.prompt, r.option.choice);
    };
    this.said.replaceChildren(h('p', {}, 'It suggests: ', h('strong', {}, r.option.words)), go, r.why ? h('p', {}, r.why) : '');
    // On a phone the sheet is short: bring the button into sight.
    go.scrollIntoView({ block: 'nearest' });
  }
}
