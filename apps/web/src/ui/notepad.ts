// The notepad: a private scratch pad for every seat, on the phone and (for notes
// that are open to everyone) on the table screen. What may be read is decided by
// the table (packages/shell/src/notes.ts); this only shows what it was sent.
//
// The panel lives outside the part of the page that is redrawn on every move, so
// nobody loses their place while typing.

import { MAX_NOTE, type NotesView, type OpenNote } from '@ludidux/shell';
import { h } from './render.js';
import '../notepad.css';

export interface NotepadOptions {
  /** The notepads this screen may read (null while there is no game). */
  notes: () => NotesView | null;
  names: () => Record<string, string>;
  /** Save this player's own notes (phones only). */
  write?: (text: string) => void;
  share?: (shared: boolean) => void;
  /** Type over an AI player's notes; `base` is the text the edit started from. */
  edit: (seat: string, text: string, base: string) => void;
  /** Opened or closed. */
  onToggle: () => void;
}

interface Other {
  el: HTMLElement;
  show(n: OpenNote): void;
}

const SAVE_AFTER_MS = 400;

export class Notepad {
  open = false;
  private el: HTMLElement | null = null;
  private own: { box: HTMLElement; text: HTMLTextAreaElement; share: HTMLInputElement; who: HTMLElement } | null = null;
  private list = h('div', { class: 'notepad-others' });
  private rule = h('p', { class: 'notepad-rule' });
  private others = new Map<string, Other>();
  private timer = 0;

  constructor(private o: NotepadOptions) {
    // A phone may be locked or closed mid-thought: save what is typed first.
    const flush = () => this.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
  }

  button(): HTMLElement {
    const b = h('button', { class: 'notepad-toggle', 'aria-pressed': String(this.open), title: 'Your private notes: plans, ideas for later turns, what the others are up to' }, this.open ? 'Close notes' : 'Notes');
    b.onclick = () => this.toggle();
    return b;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.flush();
    this.open = open;
    this.update();
    if (open) this.own?.text.focus();
    this.o.onToggle();
  }

  /** True while someone is typing in the panel (switch scanning and gamepads must not steal the focus). */
  get typing(): boolean {
    return document.activeElement instanceof HTMLTextAreaElement && !!this.el?.contains(document.activeElement);
  }

  private flush(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = 0;
    if (this.own) this.o.write?.(this.own.text.value);
  }

  /** Bring the panel up to date with the notes the table sent. */
  update(): void {
    const v = this.o.notes();
    if (!this.open || !v) {
      this.el?.remove();
      return;
    }
    this.el ??= this.build();
    if (!this.el.isConnected) document.body.append(this.el);
    if (this.own) {
      this.own.box.hidden = !v.own;
      if (v.own) {
        if (!this.timer && this.own.text.value !== v.own.text) this.own.text.value = v.own.text;
        this.own.share.checked = v.own.shared;
        this.own.share.disabled = v.mode === 'competition';
        this.own.who.textContent = v.own.shared ? 'Everyone at the table can read these.' : 'Only you can read these.';
      }
    }
    this.rule.textContent =
      v.mode === 'competition'
        ? 'Competition game: every notepad stays private, the AI players’ too.'
        : v.others.length
          ? 'Learning game: AI players’ notes are open to everyone.'
          : 'Learning game: AI players’ notes are open to everyone, and people can share theirs. None are open right now.';
    const seen = new Set(v.others.map((n) => `${n.seat}:${n.ai}:${n.editable}`));
    for (const [k, x] of this.others) {
      if (seen.has(k)) continue;
      x.el.remove();
      this.others.delete(k);
    }
    for (const n of v.others) {
      const k = `${n.seat}:${n.ai}:${n.editable}`;
      let x = this.others.get(k);
      if (!x) {
        this.others.set(k, (x = n.editable ? this.editable(n) : this.readOnly()));
        this.list.append(x.el);
      }
      x.show(n);
    }
  }

  private name = (seat: string) => this.o.names()[seat] ?? seat;

  private build(): HTMLElement {
    const close = h('button', { class: 'notepad-close', 'aria-label': 'close the notes' }, '×');
    close.onclick = () => this.toggle(false);
    if (this.o.write) {
      const text = h('textarea', { rows: '7', maxlength: String(MAX_NOTE), 'aria-label': 'my notes', placeholder: 'Your plan, what to do on later turns, what the others seem to be after…' }) as HTMLTextAreaElement;
      text.oninput = () => {
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.flush(), SAVE_AFTER_MS);
      };
      text.onblur = () => this.flush();
      const share = h('input', { type: 'checkbox' }) as HTMLInputElement;
      share.onchange = () => {
        this.flush();
        this.o.share?.(share.checked);
      };
      const who = h('span', { class: 'notepad-who', role: 'status' });
      this.own = { text, share, who, box: h('section', {}, h('h3', {}, 'My notes'), text, h('div', { class: 'notepad-row' }, h('label', {}, share, ' Let the others read them'), who)) };
    }
    return h('aside', { class: 'notepad', 'aria-label': 'Notes' }, h('div', { class: 'notepad-head' }, h('strong', {}, 'Notes'), close), this.own?.box ?? null, this.rule, this.list);
  }

  private readOnly(): Other {
    const title = h('h3', {});
    const text = h('pre', {});
    const about = h('p', { class: 'notepad-rule' });
    return {
      el: h('section', {}, title, text, about),
      show: (n) => {
        title.textContent = `${this.name(n.seat)}’s notes`;
        text.textContent = n.text || 'Nothing yet.';
        about.textContent = n.ai ? 'This player only keeps a record of its reasons. It cannot read suggestions.' : '';
      },
    };
  }

  /** An AI player's notes: type over them or add lines, then send. Nothing half-typed ever reaches it. */
  private editable(first: OpenNote): Other {
    let base = first.text;
    let latest = first.text;
    const title = h('h3', {});
    const text = h('textarea', { rows: '9', maxlength: String(MAX_NOTE) }) as HTMLTextAreaElement;
    text.value = base;
    const send = h('button', {}, 'Send');
    const undo = h('button', {}, 'Undo my changes');
    const status = h('p', { class: 'notepad-rule', role: 'status' });
    const idle = 'Type over these or add a line to suggest a strategy. It reads them on its next turn and may disagree.';
    let sent = false;
    const dirty = () => text.value !== base;
    const refresh = () => {
      send.toggleAttribute('disabled', !dirty());
      undo.toggleAttribute('disabled', !dirty());
      status.textContent = dirty()
        ? latest !== base
          ? 'It has rewritten its notes since you started typing. Send adds your lines to the new notes.'
          : 'Not sent yet.'
        : sent
          ? 'Sent. It reads this on its next turn.'
          : idle;
    };
    text.oninput = () => {
      sent = false;
      refresh();
    };
    send.onclick = () => {
      const [mine, from] = [text.value, base];
      // What the table sends back becomes the new starting point.
      base = mine;
      sent = true;
      this.o.edit(first.seat, mine, from);
      refresh();
    };
    undo.onclick = () => {
      base = latest;
      text.value = latest;
      refresh();
    };
    return {
      el: h('section', {}, title, text, h('div', { class: 'notepad-row' }, send, undo), status),
      show: (n) => {
        title.textContent = `${this.name(n.seat)}’s notes`;
        text.setAttribute('aria-label', `${this.name(n.seat)}’s notes`);
        if (n.text !== latest) {
          latest = n.text;
          if (!dirty()) {
            if (n.text !== base) sent = sent && n.text.includes(base);
            base = n.text;
            text.value = n.text;
          }
        }
        refresh();
      },
    };
  }
}
