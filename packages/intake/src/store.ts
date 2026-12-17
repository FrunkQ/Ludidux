// The device's own store for asset packs (browser IndexedDB). Separate database
// from table saves, so neither one's upgrades touch the other.

import type { AssetPack } from './types.js';

const DB = 'ludidux-assets';
const PACKS = 'packs';
const IMAGES = 'images';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PACKS);
      req.result.createObjectStore(IMAGES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const savePack = (pack: AssetPack) => run(PACKS, 'readwrite', (s) => s.put({ ...pack, updated: new Date().toISOString() }, pack.id)).then(() => undefined);
export const loadPack = (id: string) => run<AssetPack | undefined>(PACKS, 'readonly', (s) => s.get(id));
export const deletePack = (id: string) => run(PACKS, 'readwrite', (s) => s.delete(id)).then(() => undefined);
export async function listPacks(): Promise<AssetPack[]> {
  return (await run<AssetPack[]>(PACKS, 'readonly', (s) => s.getAll())).sort((a, b) => a.title.localeCompare(b.title));
}

/** The asset pack that dresses a rule pack, if the person has one. */
export async function packForRulePack(rulePackId: string): Promise<AssetPack | undefined> {
  return (await listPacks()).find((p) => p.rulePack === rulePackId);
}

export const putImage = (key: string, blob: Blob) => run(IMAGES, 'readwrite', (s) => s.put(blob, key)).then(() => undefined);
export const getImage = (key: string) => run<Blob | undefined>(IMAGES, 'readonly', (s) => s.get(key));
export async function imageKeys(): Promise<Set<string>> {
  return new Set((await run<IDBValidKey[]>(IMAGES, 'readonly', (s) => s.getAllKeys())).map(String));
}
