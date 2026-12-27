// The interactive rules manual at the table and on phones (Hoyle, the rules
// helper). A "Rules" button opens a panel with "What can I do now?" at the top
// and every rule of the pack below it. Turning on "Click for rules" outlines
// every zone by kind; clicking a zone, a card or piece, or a counter then shows
// what it is and every rule that touches it, with its rulebook reference,
// instead of playing it. Everything comes from the rule pack itself (see
// packages/core/src/manual.ts); no model is involved.

import {
  aboutComponent, aboutZone, buildManual, nice, ruleById, searchManual, whatNow, zoneNameOf,
  type CompView, type GamePack, type Manual, type ManualRule, type SeatView,
} from '@ludidux/core';
import { bundled } from '@ludidux/library';
import { describeComponent, h, inColours } from './render.js';
import { levelsReader, ruleInWords } from './levels.js';
import '../manual.css';

type Focus =
  | { k: 'now' }
  | { k: 'zone'; id: string }
  | { k: 'comp'; id: string; zone?: string }
  | { k: 'counter'; key: string }
  | { k: 'rule'; id: string };

const OPEN_KEY = 'ludidux.manual.open';
const CLICK_KEY = 'ludidux.manual.click';

const manuals = new Map<string, Manual>();
/** The manual of a pack, built once per pack. */
export function manualFor(pack: GamePack): Manual {
  let m = manuals.get(pack.id);
  if (!m) manuals.set(pack.id, (m = buildManual(pack)));
  return m;
}


export interface RulesHelperOptions {
  /** The pack of the game on show (none while no game is open). */
  pack: () => GamePack | undefined;
  /** Display names per seat. */
  names?: () => Record<string, string>;
  /** The colours players picked, by seat: the rules are worded in them. */
  colours?: () => Record<string, string>;
  /** Redraw the page (the helper's state changed). */
  onChange: () => void;
  /** Where open/closed is remembered (per device by default). */
  store?: Storage;
}

export class RulesHelper {
  open: boolean;
  /** Click for rules: clicks explain instead of playing, and zones are outlined. */
  clicking: boolean;
  private focus: Focus = { k: 'now' };
  private query = '';
  private store: Storage;
  /** The rules text of the pack on show, kept between redraws so a playing example carries on. */
  private reader?: { key: string; el: HTMLElement };
  private readerOpen = false;
  /** Puts rules text in this table's colours (set for each view). */
  private words = (t: string) => t;
  private seats: string[] = [];

  constructor(private o: RulesHelperOptions) {
    this.store = o.store ?? localStorage;
    this.open = this.store.getItem(OPEN_KEY) === '1';
    this.clicking = this.store.getItem(CLICK_KEY) === '1';
  }

  private set(p: Partial<Pick<RulesHelper, 'open' | 'clicking'>>) {
    if (p.open !== undefined) this.store.setItem(OPEN_KEY, (this.open = p.open) ? '1' : '0');
    if (p.clicking !== undefined) this.store.setItem(CLICK_KEY, (this.clicking = p.clicking) ? '1' : '0');
    this.o.onChange();
  }

  private go(f: Focus) {
    this.focus = f;
    this.open = true;
    this.store.setItem(OPEN_KEY, '1');
    this.o.onChange();
  }

  private name = (s: string) => this.o.names?.()[s] ?? s;

  /** Close the panel without redrawing (another panel is taking its place). */
  hide(): void {
    this.open = false;
    this.store.setItem(OPEN_KEY, '0');
  }

  /** The button that opens and closes the panel. */
  button(): HTMLElement {
    const b = h('button', { class: 'manual-toggle', 'aria-pressed': String(this.open), title: 'Rules: what can I do now, and what is this?' }, this.open ? 'Close rules' : 'Rules');
    b.onclick = () => this.set({ open: !this.open });
    return b;
  }

  /**
   * Hook the helper onto a freshly drawn view: in click-for-rules mode zones and
   * components become explainable (by click, Enter or Space) and the zones the
   * panel is talking about light up.
   */
  attach(root: HTMLElement, view: SeatView): void {
    const pack = this.o.pack();
    if (!pack) return;
    root.classList.toggle('manual-on', this.clicking);
    const lit = this.litZones(manualFor(pack), view);
    for (const el of root.querySelectorAll<HTMLElement>('[data-zone]')) if (lit.has(zoneNameOf(el.dataset.zone!))) el.classList.add('manual-lit');
    if (!this.clicking) return;
    const explain = (t: EventTarget | null): boolean => {
      if (!(t instanceof Element)) return false;
      const comp = t.closest<HTMLElement>('[data-comp]');
      const zoneEl = t.closest<HTMLElement>('[data-zone]');
      const counter = t.closest<HTMLElement>('[data-counter]');
      if (comp?.dataset.comp) this.go({ k: 'comp', id: comp.dataset.comp, zone: zoneEl?.dataset.zone });
      else if (zoneEl?.dataset.zone) this.go({ k: 'zone', id: zoneEl.dataset.zone });
      else if (counter?.dataset.counter) this.go({ k: 'counter', key: counter.dataset.counter });
      else return false;
      return true;
    };
    root.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('.manual-panel, summary')) return;
      if (explain(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, { capture: true });
    root.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && explain(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, { capture: true });
    for (const el of root.querySelectorAll<HTMLElement>('[data-zone], [data-comp], [data-counter]')) {
      if (el.tabIndex < 0) el.tabIndex = 0;
      el.classList.add('manual-target');
    }
  }

  private litZones(m: Manual, view: SeatView): Set<string> {
    const f = this.focus;
    if (f.k === 'zone') return new Set([zoneNameOf(f.id)]);
    if (f.k === 'rule') return new Set(ruleById(m, f.id)?.zones ?? []);
    if (f.k === 'now') return new Set(whatNow(m, view).items.flatMap((i) => i.zones.map(zoneNameOf)));
    return new Set();
  }

  /** The panel for this view, or null when closed or no game is open. */
  panel(view: SeatView | null | undefined): HTMLElement | null {
    const pack = this.o.pack();
    if (!this.open || !pack || !view) return null;
    this.seats = view.seats;
    this.words = inColours(pack.id, view.seats, this.o.colours?.());
    const m = manualFor(pack);
    const click = h('button', { class: 'manual-click', 'aria-pressed': String(this.clicking), title: 'When on, clicking a zone, card, piece or score explains it instead of playing it' }, this.clicking ? 'Click for rules: on' : 'Click for rules: off');
    click.onclick = () => this.set({ clicking: !this.clicking });
    const close = h('button', { class: 'manual-close', 'aria-label': 'close the rules' }, '×');
    close.onclick = () => this.set({ open: false });
    const search = h('input', { type: 'search', class: 'manual-search', placeholder: 'Search the rules', 'aria-label': 'search the rules' }) as HTMLInputElement;
    search.value = this.query;
    search.oninput = () => {
      this.query = search.value;
      const at = search.selectionStart;
      this.o.onChange();
      // The page redraws: put the cursor back in the new box.
      const again = document.querySelector<HTMLInputElement>('.manual-search');
      again?.focus();
      if (again && at !== null) again.setSelectionRange(at, at);
    };
    const body = this.query.trim() ? this.searchResults(m) : this.focused(m, pack, view);
    const tabs = h('div', { class: 'manual-tabs' });
    if (this.focus.k !== 'now' || this.query) {
      const back = h('button', {}, 'What can I do now?');
      back.onclick = () => {
        this.query = '';
        this.go({ k: 'now' });
      };
      tabs.append(back);
    }
    return h(
      'aside',
      { class: 'manual-panel', 'aria-label': 'Rules helper' },
      h('div', { class: 'manual-head' }, h('strong', {}, 'Rules'), h('span', { class: 'manual-by' }, 'Hoyle, from this game’s own rules'), close),
      h('div', { class: 'manual-controls' }, click, search),
      tabs,
      body,
      this.readRules(pack),
      this.allRules(m),
    );
  }

  /** The whole rules at the reader's level, for games that have them written. */
  private readRules(pack: GamePack): HTMLElement | null {
    const learn = bundled(pack.id)?.learn;
    if (!learn?.levels) return null;
    const table = { seats: this.seats, colours: this.o.colours?.() };
    const key = `${pack.id} ${JSON.stringify(table)}`;
    if (this.reader?.key !== key) {
      this.reader?.el.querySelectorAll('.example').forEach((e) => e.dispatchEvent(new Event('example-stop')));
      this.reader = { key, el: levelsReader(pack, learn, { table }) };
    }
    const fold = h('details', { class: 'manual-all' }, h('summary', {}, 'Read the rules: beginner, regular or advanced'), this.reader.el);
    fold.open = this.readerOpen;
    fold.addEventListener('toggle', () => (this.readerOpen = fold.open));
    return fold;
  }

  private ruleChip(m: Manual, id: string | undefined): HTMLElement {
    const r = ruleById(m, id);
    const b = h('button', { class: 'manual-chip rule', title: r ? this.words(r.ref) : 'no rule id' }, r ? (r.id || 'flow') : 'flow');
    b.onclick = () => this.go({ k: 'rule', id: id ?? '' });
    return b;
  }
  private zoneChip(id: string): HTMLElement {
    const b = h('button', { class: 'manual-chip zone' }, nice(zoneNameOf(id)));
    b.onclick = () => this.go({ k: 'zone', id });
    return b;
  }
  private ruleLine(m: Manual, r: ManualRule): HTMLElement {
    const b = h('button', { class: 'manual-rule-link' }, this.words(r.id ? `${r.id}: ${r.ref}` : r.ref));
    b.onclick = () => this.go({ k: 'rule', id: r.id });
    return h('li', {}, b);
  }
  /** Rules by id; the untagged general flow only where asked for (the full list). */
  private rulesList(m: Manual, ids: string[], none: string, withFlow = false): HTMLElement {
    const rules = ids.filter((id) => withFlow || id !== '').map((id) => ruleById(m, id)).filter((r): r is ManualRule => !!r);
    return rules.length ? h('ul', { class: 'manual-rules' }, ...rules.map((r) => this.ruleLine(m, r))) : h('p', { class: 'manual-none' }, none);
  }

  private focused(m: Manual, pack: GamePack, view: SeatView): HTMLElement {
    const f = this.focus;
    const box = h('section', { class: 'manual-focus', 'aria-live': 'polite' });
    if (f.k === 'now') {
      const now = whatNow(m, view, this.name);
      box.append(h('h3', {}, 'What can I do now?'), h('p', {}, now.summary));
      for (const it of now.items) {
        const rule = it.rule;
        box.append(
          h(
            'div',
            { class: 'manual-now' },
            h('p', {}, h('strong', {}, it.ask), ' ', it.how),
            rule ? h('p', { class: 'manual-why' }, 'Rule ', this.ruleChip(m, rule.id), ' ', this.words(rule.ref)) : null,
            ...ruleInWords(rule && bundled(pack.id)?.learn, rule?.id ?? '').map((t) => h('p', {}, this.words(t))),
            rule?.does.length && !ruleInWords(bundled(pack.id)?.learn, rule.id).length ? h('ul', { class: 'manual-does' }, ...rule.does.slice(0, 6).map((d) => h('li', {}, this.words(d)))) : null,
            it.zones.length ? h('p', {}, 'From: ', ...it.zones.map((z) => this.zoneChip(z))) : null,
          ),
        );
      }
      if (!now.items.length && !view.result) box.append(h('p', { class: 'manual-tip' }, 'Turn on “Click for rules”, then tap anything on the table to see what it is and which rules use it.'));
      return box;
    }
    if (f.k === 'rule') {
      const r = ruleById(m, f.id);
      if (!r) return h('p', {}, 'That rule is not in this game.');
      box.append(h('h3', {}, r.id ? `Rule ${r.id}` : 'General flow'), h('p', { class: 'manual-ref' }, r.id ? `Rulebook: ${this.words(r.ref)}` : 'Blocks of the game’s flow that the pack does not tie to one rulebook section.'));
      const said = ruleInWords(bundled(pack.id)?.learn, r.id);
      if (said.length) box.append(...said.map((t) => h('p', {}, this.words(t))));
      box.append(h('h4', {}, said.length ? 'In the rule pack' : 'What it does'), r.does.length ? h('ul', { class: 'manual-does' }, ...r.does.map((d) => h('li', {}, this.words(d)))) : h('p', { class: 'manual-none' }, 'The blocks for this rule do not say more than the reference above (it may be worked out inside a script block, or it only limits what other rules allow).'));
      if (r.zones.length) box.append(h('h4', {}, 'Where'), h('p', {}, ...r.zones.map((z) => this.zoneChip(z))));
      if (r.counters.length) box.append(h('h4', {}, 'Scores and counters'), h('p', {}, r.counters.map(nice).join(', ')));
      if (r.asks.length) box.append(h('h4', {}, 'Choices it asks for'), h('p', {}, r.asks.map(nice).join(', ')));
      if (r.effects.length) box.append(h('h4', {}, 'Components with this effect'), h('p', {}, `${r.effects.length}: ${r.effects.slice(0, 12).join(', ')}${r.effects.length > 12 ? ', …' : ''}`));
      if (r.on.length) box.append(h('h4', {}, 'Happens when'), h('p', {}, r.on.map(nice).join(', ')));
      const related = m.rules.filter((x) => x !== r && x.id && x.zones.some((z) => r.zones.includes(z)));
      if (related.length) box.append(h('h4', {}, 'Related rules (same places)'), this.rulesList(m, related.map((x) => x.id), ''));
      return box;
    }
    if (f.k === 'zone') {
      const z = aboutZone(m, f.id);
      const zv = view.zones[f.id];
      if (!z) return h('p', {}, 'The rules don’t name this area.');
      const owner = zv?.owner ? ` (${this.name(zv.owner)})` : zv?.owners ? ` (${zv.owners.map(this.name).join(' and ')})` : '';
      box.append(h('h3', {}, `${cap(nice(z.name))}${owner}`), h('p', {}, z.what), zv ? h('p', {}, `Holds ${zv.count} now.`) : '');
      if (z.starts.length) box.append(h('p', {}, `At the start: ${z.starts.map((s) => `${s.count} ${nice(s.type)}${s.count === 1 ? '' : 's'}`).join(', ')}.`));
      if (z.chosenIn.length) box.append(h('h4', {}, 'Players choose here under'), this.rulesList(m, z.chosenIn, ''));
      box.append(h('h4', {}, 'Rules that use it'), this.rulesList(m, z.rules, 'No rule names this area directly. The rules don’t say more here; it may be handled inside a script block.'));
      return box;
    }
    if (f.k === 'counter') {
      const [name, seat] = f.key.split('@');
      const c = m.counters[name];
      box.append(h('h3', {}, `${cap(nice(name))}${seat ? ` (${this.name(seat)})` : ''}`), h('p', {}, `Now ${view.counters[f.key] ?? 0}.${pack.scoreCounter === name ? ` This is the score${pack.lowScoreWins ? '; lower is better' : ''}.` : ''}`));
      box.append(h('h4', {}, 'Rules that use it'), this.rulesList(m, c?.rules ?? [], 'No rule names this counter directly.'));
      return box;
    }
    // A component the viewer can see.
    let comp: CompView | undefined;
    let zoneId = f.zone;
    for (const [zid, z] of Object.entries(view.zones)) {
      const hit = z.items?.find((i) => !('hidden' in i) && i.id === f.id) as CompView | undefined;
      if (hit) {
        comp = hit;
        zoneId = zid;
        break;
      }
    }
    if (!comp) return h('p', {}, 'That piece has moved or is hidden now.');
    const a = aboutComponent(m, pack, comp, zoneId);
    const title = describeComponent(comp);
    box.append(h('h3', {}, title), title.includes(a.what) ? '' : h('p', { class: 'manual-ref' }, a.what));
    if (zoneId) box.append(h('p', {}, 'In ', this.zoneChip(zoneId), a.zone ? ` ${a.zone.what}` : ''));
    const legal = view.prompts.find((p) => p.options.some((o) => o === comp!.id || (Array.isArray(o) && o.includes(comp!.id))));
    if (legal) box.append(h('p', { class: 'manual-why' }, `You can choose it now (${nice(legal.label ?? legal.kind)}), under rule `, this.ruleChip(m, legal.rule), '. Turn off “Click for rules” to play it.'));
    if (a.does.length) box.append(h('h4', {}, 'Its own effect'), h('ul', { class: 'manual-does' }, ...a.does.map((d) => h('li', {}, this.words(d)))), a.effect.length ? this.rulesList(m, a.effect.map((r) => r.id), '') : '');
    box.append(h('h4', {}, 'Rules that apply to it'), this.rulesList(m, a.rules.map((r) => r.id), 'No rule names this piece or what is printed on it. The rules don’t say more here.'));
    return box;
  }

  private searchResults(m: Manual): HTMLElement {
    const found = searchManual(m, this.query);
    const box = h('section', { class: 'manual-focus' }, h('h3', {}, `Search: “${this.query.trim()}”`));
    if (!found.rules.length && !found.zones.length && !found.counters.length) {
      box.append(h('p', { class: 'manual-none' }, 'Nothing in this game’s rules matches. The rules don’t cover this, or it is worded differently: try another word.'));
      return box;
    }
    if (found.zones.length) box.append(h('h4', {}, 'Places'), h('p', {}, ...found.zones.map((z) => this.zoneChip(z.name))));
    if (found.counters.length) box.append(h('h4', {}, 'Counters'), h('p', {}, found.counters.map(nice).join(', ')));
    if (found.rules.length) box.append(h('h4', {}, 'Rules'), this.rulesList(m, found.rules.map((r) => r.id), '', true));
    return box;
  }

  private allRules(m: Manual): HTMLElement {
    const fold = h('details', { class: 'manual-all' }, h('summary', {}, `All rules (${m.rules.filter((r) => r.id).length}), in rulebook order`));
    fold.append(this.rulesList(m, m.rules.map((r) => r.id), 'This game lists no rules.', true));
    fold.append(h('p', { class: 'manual-tip' }, `For ${m.players.min === m.players.max ? m.players.min : `${m.players.min} to ${m.players.max}`} players. References point to sections of the rulebook; the plain-words lines are read from the rule pack’s own blocks.`));
    return fold;
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
