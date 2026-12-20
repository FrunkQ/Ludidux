// The person's own card pictures in play. An asset pack made on /import.html
// and linked to a rule pack ("Dresses rule pack", items linked to slots) lives
// in this browser's own store; here its faces and backs are looked up by slot
// so the table and seat pages draw them in place of the generated cards.
// Nothing is fetched from or sent to any server: every device uses its own
// store (open the exported pack file on a phone once to see faces there).

import { backSvg, type AssetPack } from '@ludidux/intake';
import { getImage, listPacks } from '@ludidux/intake/store';
import { packs } from '../packs.js';

interface Faces { faces: Map<string, string>; backs: Map<string, string>; defaultBack?: string; /** Back per component type, from the backs of that type's items. */ typeBacks: Map<string, string>; /** Component types that have private pictures (backs apply only to these). */ types: Set<string> }

const loaded = new Map<string, Faces | null>();
const pending = new Set<string>();
const listeners = new Set<() => void>();

/** Call `redraw` when a rule pack's private faces finish loading (once per pack). */
export function onPrivateFaces(redraw: () => void): void {
  listeners.add(redraw);
}

async function urlOf(key: string): Promise<string | undefined> {
  const blob = await getImage(key).catch(() => undefined);
  return blob ? URL.createObjectURL(blob) : undefined;
}

const svgUrl = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));

async function load(packId: string): Promise<Faces | null> {
  if (typeof indexedDB === 'undefined') return null;
  const all = await listPacks().catch(() => [] as AssetPack[]);
  const mine = all.filter((p) => p.rulePack === packId);
  if (!mine.length) return null;
  const out: Faces = { faces: new Map(), backs: new Map(), typeBacks: new Map(), types: new Set() };
  const rule = Object.values(packs).find((p) => p.id === packId);
  const typeOf = new Map((rule?.components ?? []).map((c) => [c.slot, c.type]));
  for (const pack of mine) {
    const backUrl = new Map<string, string>();
    for (const b of pack.backs) {
      const u = b.image ? await urlOf(b.image.key) : b.generated ? svgUrl(backSvg(b.generated)) : undefined;
      if (u) backUrl.set(b.id, u);
    }
    const def = pack.defaultBack ? backUrl.get(pack.defaultBack) : undefined;
    out.defaultBack ??= def;
    for (const it of pack.items) {
      if (!it.slot) continue;
      const t = typeOf.get(it.slot);
      if (t) out.types.add(t);
      if (it.face && it.faceOk !== false && !out.faces.has(it.slot)) {
        const u = await urlOf(it.face.key);
        if (u) out.faces.set(it.slot, u);
      }
      const back = it.backImage ? await urlOf(it.backImage.key) : it.back ? backUrl.get(it.back) : undefined;
      if (back) { out.backs.set(it.slot, back); if (t && !out.typeBacks.has(t)) out.typeBacks.set(t, back); }
    }
  }
  return out.faces.size || out.defaultBack ? out : null;
}

function get(packId: string): Faces | null {
  if (loaded.has(packId)) return loaded.get(packId)!;
  if (!pending.has(packId)) {
    pending.add(packId);
    void load(packId).then((f) => {
      loaded.set(packId, f);
      if (f) for (const l of listeners) l();
    });
  }
  return null;
}

/** Picture for a face-up component, if the person has one for this slot. */
export function privateFace(packId: string, slot: string): string | undefined {
  return get(packId)?.faces.get(slot);
}

/** Picture for a face-down component of a type that has private faces. Hidden components carry no slot, so this is that type's own back, else the pack's default back. */
export function privateBack(packId: string, type: string): string | undefined {
  const f = get(packId);
  return f?.types.has(type) ? f.typeBacks.get(type) ?? f.defaultBack : undefined;
}

/** Forget loaded faces (after the person changes their asset pack). */
export function reloadPrivateFaces(): void {
  for (const f of loaded.values()) if (f) for (const u of [...f.faces.values(), ...f.backs.values()]) URL.revokeObjectURL(u);
  loaded.clear();
  pending.clear();
}
