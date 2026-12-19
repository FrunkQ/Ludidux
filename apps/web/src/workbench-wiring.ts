// "Keys and models" on the local workbench: bring your own key, add models from
// other providers, and join an Ovid server so its keys and local models are used
// without the keys ever coming to this machine. Same wiring as Ovid
// (packages/links). Keys typed here go once to the local workbench, which keeps
// them in ~/.ludidux/keys.json; they are never sent back, so this panel shows
// only "set".

import { h } from './ui/render.js';

interface Ready { ok: boolean; via?: string; why?: string }
export interface LinkView { id: string; title: string; provider: string; model: string; base?: string; builtIn?: boolean; ready: Ready; priced: boolean; settings?: { price?: { in: number; out: number } } }
interface KeyView { name: string; set: boolean; where: string | null; lent: boolean }
interface Provider { id: string; title: string; base: string; key: 'needed' | 'none'; local: boolean; keyUrl?: string }
interface Wiring { links: LinkView[]; keys: KeyView[]; providers: Provider[]; ovid: { via: string; device: string; lent: string[] } | null; joining: { state: string; message?: string } | null }

let wiring: Wiring | null = null;
let msg = '';
let open = false;
let poll: ReturnType<typeof setTimeout> | null = null;
let wasWaiting = false;
const add = { provider: 'openrouter', id: '', title: '', model: '', base: '', pin: '', pout: '' };
const join = { via: 'http://127.0.0.1:8767', code: '', device: 'Ludidux workbench' };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json' } });
  const d = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(d.error ?? r.statusText);
  return d;
}

export const VIA: Record<string, string> = { direct: 'straight to the provider, key on this computer', 'ovid-hosted': 'through your Ovid server, its key', 'ovid-local': 'through your Ovid server' };

function keyLabel(name: string, providers: Provider[], links: LinkView[]): string {
  if (name.startsWith('provider:')) return `${providers.find((p) => `provider:${p.id}` === name)?.title ?? name} key`;
  const id = name.slice(5);
  return `Key for ${links.find((l) => l.id === id)?.title ?? id} only`;
}

export function wiringPanel(rerender: () => void, changed: () => void): HTMLElement {
  const load = async () => {
    try {
      wiring = await call<Wiring>('/api/wiring');
    } catch (e) {
      msg = (e as Error).message;
    }
    const waiting = wiring?.joining?.state === 'waiting';
    if (waiting && !poll) poll = setTimeout(() => ((poll = null), void load()), 2000);
    if (wasWaiting && !waiting) changed();
    wasWaiting = waiting;
    rerender();
  };
  const act = async (path: string, body: unknown, done?: () => void) => {
    msg = '';
    try {
      await call(path, { method: 'POST', body: JSON.stringify(body) });
      done?.();
    } catch (e) {
      msg = (e as Error).message;
    }
    await load();
  };

  const details = h('details', { class: 'band wiring' }) as HTMLDetailsElement;
  details.open = open;
  details.ontoggle = () => {
    open = details.open;
    if (open && !wiring) void load();
  };
  const ready = wiring?.links.filter((l) => l.ready.ok).length ?? 0;
  details.append(h('summary', {}, h('strong', {}, 'Keys and models'), h('span', { class: 'muted' }, wiring ? ` · ${ready} model${ready === 1 ? '' : 's'} ready${wiring.ovid ? ' · Ovid server joined' : ''}` : ' · bring your own key, or use an Ovid server')));
  if (!open) return details;
  if (!wiring) {
    details.append(h('p', { class: 'muted' }, 'Loading…'));
    return details;
  }
  const w = wiring;
  details.append(
    h('p', { class: 'muted' }, 'Model calls use your own keys. A key typed here goes to this computer\'s workbench only and is kept in your home folder (.ludidux/keys.json), outside every repository; it is never shown again. With an Ovid server joined, its keys and local models are used through it and the keys stay there. The public Ludidux site holds no keys.'),
    msg ? h('p', { class: 'rejected' }, msg) : '',
  );

  // Ovid server
  const ovid = h('div', { class: 'wiring-ovid' }, h('h4', {}, 'Ovid server'));
  if (w.ovid) {
    const leave = h('button', {}, 'Leave');
    leave.onclick = () => void act('/api/ovid/leave', {}, changed);
    ovid.append(h('p', {}, `Joined ${w.ovid.via} as "${w.ovid.device}". `, w.ovid.lent.length ? `It lends: ${w.ovid.lent.map((n) => keyLabel(n, w.providers, w.links)).join(', ')}.` : 'It lends no keys yet (lend them in Ovid\'s settings).', ' ', leave));
  } else if (w.joining?.state === 'waiting') {
    ovid.append(h('p', {}, 'Waiting for a yes on the Ovid server…'));
  } else {
    const inp = (label: string, k: keyof typeof join, width: string) => {
      const i = h('input', { 'aria-label': label, placeholder: label, value: join[k], style: `width:${width}` }) as HTMLInputElement;
      i.oninput = () => (join[k] = i.value);
      return i;
    };
    const go = h('button', {}, 'Join');
    go.onclick = () => void act('/api/ovid/join', join);
    ovid.append(
      h('p', { class: 'muted' }, 'Not joined. Optional: join to use the keys and local models of your Ovid server. Ovid shows a join code under its network settings.'),
      w.joining?.state === 'failed' ? h('p', { class: 'rejected' }, w.joining.message ?? 'joining failed') : '',
      h('div', { class: 'controls' }, inp('Ovid server address', 'via', '16rem'), inp('Join code', 'code', '8rem'), inp('Name for this computer', 'device', '12rem'), go),
    );
  }

  // Keys
  const keys = h(
    'table',
    { class: 'table' },
    h('tr', {}, h('th', {}, 'Key'), h('th', {}, 'State'), h('th', {}, '')),
    ...w.keys.map((k) => {
      const i = h('input', { type: 'password', autocomplete: 'off', placeholder: k.set ? 'replace' : 'paste key', 'aria-label': keyLabel(k.name, w.providers, w.links), style: 'width:14rem' }) as HTMLInputElement;
      const save = h('button', {}, 'Save');
      save.onclick = () => {
        const v = i.value;
        i.value = '';
        if (v.trim()) void act('/api/keys', { name: k.name, key: v }, changed);
      };
      const del = h('button', {}, 'Remove');
      del.onclick = () => void act('/api/keys', { name: k.name, key: '' }, changed);
      const p = w.providers.find((x) => `provider:${x.id}` === k.name);
      return h(
        'tr',
        {},
        h('td', {}, keyLabel(k.name, w.providers, w.links), p?.keyUrl ? h('span', { class: 'muted' }, ' · ', h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener' }, 'get one')) : ''),
        h('td', {}, k.set ? `set (${k.where})` : k.lent ? 'lent by your Ovid server' : h('span', { class: 'muted' }, 'not set')),
        h('td', {}, i, ' ', save, ' ', k.where === 'keys file' ? del : ''),
      );
    }),
  );

  // Models
  const models = h(
    'table',
    { class: 'table' },
    h('tr', {}, h('th', {}, 'Model'), h('th', {}, 'Provider'), h('th', {}, 'How calls go'), h('th', {}, '')),
    ...w.links.map((l) => {
      const rm = h('button', {}, 'Remove');
      rm.onclick = () => void act('/api/links', { remove: l.id }, changed);
      return h(
        'tr',
        {},
        h('td', {}, l.title, h('div', { class: 'muted' }, l.model)),
        h('td', {}, w.providers.find((p) => p.id === l.provider)?.title ?? l.provider, l.base ? h('div', { class: 'muted' }, l.base) : ''),
        h('td', {}, l.ready.ok ? VIA[l.ready.via ?? ''] ?? l.ready.via : h('span', { class: 'muted' }, /^no key/.test(l.ready.why ?? '') ? `needs a ${w.providers.find((p) => p.id === l.provider)?.title ?? ''} key` : (l.ready.why ?? 'not ready')), l.priced ? '' : h('div', { class: 'rejected' }, 'no price: runs refuse it until it has one')),
        h('td', {}, l.builtIn ? h('span', { class: 'muted' }, 'built in') : rm),
      );
    }),
  );
  const field = (label: string, k: keyof typeof add, width: string) => {
    const i = h('input', { 'aria-label': label, placeholder: label, value: add[k], style: `width:${width}` }) as HTMLInputElement;
    i.oninput = () => (add[k] = i.value);
    return i;
  };
  const prov = h('select', { 'aria-label': 'Provider' }, ...w.providers.map((p) => h('option', { value: p.id }, p.title))) as HTMLSelectElement;
  prov.value = add.provider;
  prov.onchange = () => (add.provider = prov.value);
  const addBtn = h('button', {}, 'Add model');
  addBtn.onclick = () => {
    const id = add.id || add.model.replace(/[^\w.-]+/g, '-').slice(0, 64);
    const price = add.pin !== '' && add.pout !== '' ? { in: Number(add.pin), out: Number(add.pout) } : undefined;
    void act('/api/links', { link: { id, title: add.title || add.model, provider: add.provider, model: add.model, base: add.base || undefined, settings: price ? { price } : undefined } }, () => {
      Object.assign(add, { id: '', title: '', model: '', base: '', pin: '', pout: '' });
      changed();
    });
  };
  details.append(
    ovid,
    h('h4', {}, 'Your keys'),
    keys,
    h('h4', {}, 'Models'),
    models,
    h('div', { class: 'controls' }, prov, field('Model id (e.g. anthropic/claude-sonnet-5.5)', 'model', '18rem'), field('Name (optional)', 'title', '10rem'), field('Address (optional)', 'base', '12rem'), field('$/M in', 'pin', '4rem'), field('$/M out', 'pout', '4rem'), addBtn),
    h('p', { class: 'muted' }, 'OpenRouter reports what each call cost; for other providers give a price per million tokens (0 for a free local model) so the spending cap can count it.'),
  );
  return details;
}
