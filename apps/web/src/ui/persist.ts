// Table persistence: the host saves after every move, so a reload, crash or a
// browser killing the tab resumes exactly where it was. Plus a wake lock so the
// table screen does not sleep mid-game.

import type { Campaign, SaveFile } from '@ludidux/core';

const DB = 'ludidux';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveGame(key: string, file: SaveFile): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(file, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadGame(key: string): Promise<SaveFile | null> {
  const db = await open();
  const file = await new Promise<SaveFile | null>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as SaveFile | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return file;
}

export async function forgetGame(key: string): Promise<void> {
  const db = await open();
  db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key);
  db.close();
}

/** Keep the screen awake while the page is visible (re-acquired when the page comes back). */
export function keepAwake(): void {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<unknown> } };
  if (!nav.wakeLock) return;
  const take = () => {
    if (document.visibilityState === 'visible') nav.wakeLock!.request('screen').catch(() => {});
  };
  take();
  document.addEventListener('visibilitychange', take);
}

// Campaigns of legacy games: the permanent log, kept in a place of its own
// (one per pack, outside any one game's save) so it is there next time.
const campaignKey = (packId: string) => `ludidux.campaign.${packId}`;

export function loadCampaign(packId: string): Campaign | null {
  const raw = localStorage.getItem(campaignKey(packId));
  return raw ? (JSON.parse(raw) as Campaign) : null;
}

export function saveCampaign(c: Campaign): void {
  localStorage.setItem(campaignKey(c.pack), JSON.stringify(c));
}

export function forgetCampaign(packId: string): void {
  localStorage.removeItem(campaignKey(packId));
}
