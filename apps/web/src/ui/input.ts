// Input plug-ins. Every input maps onto one small action vocabulary, and the
// choice navigator moves only between legal choices (elements with class
// "choice"), so any device that can say next / previous / select / back can
// play any game. Touch needs no plug-in: choices are ordinary buttons.

export type Action = 'next' | 'previous' | 'select' | 'back' | 'confirm';

export interface InputPlugin {
  name: string;
  /** Start listening; returns a stop function. */
  start(dispatch: (a: Action) => void): () => void;
}

/** Moves focus among the legal choices inside a root element. */
export class ChoiceNavigator {
  private index = -1;
  constructor(private root: HTMLElement) {}

  private choices(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('.choice')].filter((e) => !(e as HTMLButtonElement).disabled && !e.closest('details:not([open])'));
  }

  act(a: Action): void {
    const list = this.choices();
    if (!list.length) return;
    const current = list.indexOf(document.activeElement as HTMLElement);
    this.index = current >= 0 ? current : this.index;
    if (a === 'next') this.index = (this.index + 1) % list.length;
    else if (a === 'previous') this.index = (this.index - 1 + list.length) % list.length;
    else if (a === 'select' || a === 'confirm') {
      (list[this.index] ?? list[0]).click();
      return;
    } else if (a === 'back') {
      (document.activeElement as HTMLElement | null)?.blur();
      this.index = -1;
      return;
    }
    list[this.index]?.focus();
  }
}

export const keyboardPlugin: InputPlugin = {
  name: 'keyboard',
  start(dispatch) {
    const onKey = (e: KeyboardEvent) => {
      const map: Record<string, Action> = {
        ArrowRight: 'next', ArrowDown: 'next', ArrowLeft: 'previous', ArrowUp: 'previous', Enter: 'select', ' ': 'select', Escape: 'back',
      };
      const a = map[e.key];
      if (!a) return;
      // Leave form controls (selects, the timeline slider, text fields) alone.
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      // Let Enter and Space press the focused button natively.
      if ((a === 'select') && document.activeElement?.classList.contains('choice')) return;
      e.preventDefault();
      dispatch(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  },
};

/** Standard gamepads, including adaptive controllers and big-button boxes that appear as gamepads. */
export const gamepadPlugin: InputPlugin = {
  name: 'gamepad',
  start(dispatch) {
    let raf = 0;
    const was = new Map<string, boolean>();
    const edge = (key: string, now: boolean, a: Action) => {
      if (now && !was.get(key)) dispatch(a);
      was.set(key, now);
    };
    const poll = () => {
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        const b = (i: number) => !!pad.buttons[i]?.pressed;
        const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
        edge(`${pad.index}:next`, b(15) || b(13) || x > 0.6 || y > 0.6, 'next');
        edge(`${pad.index}:prev`, b(14) || b(12) || x < -0.6 || y < -0.6, 'previous');
        edge(`${pad.index}:select`, b(0), 'select');
        edge(`${pad.index}:back`, b(1), 'back');
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  },
};

/**
 * Single-switch scanning: focus steps through the legal choices on a timer and
 * the switch (any key or button mapped to Space or Enter, as most switch
 * interfaces are) presses the focused one. Two-switch users can use the
 * keyboard plug-in instead (one switch as Tab or arrow, one as Enter).
 */
export function scanPlugin(intervalMs = 1500): InputPlugin {
  return {
    name: 'switch',
    start(dispatch) {
      const timer = setInterval(() => dispatch('next'), intervalMs);
      return () => clearInterval(timer);
    },
  };
}

/** What this client can do, reported to the table when it joins. */
export function detectCapabilities() {
  const inputs: ('touch' | 'keyboard' | 'gamepad')[] = ['keyboard'];
  if (navigator.maxTouchPoints > 0) inputs.push('touch');
  if ((navigator.getGamepads?.() ?? []).some(Boolean)) inputs.push('gamepad');
  return {
    screen: { width: window.innerWidth, height: window.innerHeight },
    inputs,
    outputs: ['screen' as const],
  };
}
