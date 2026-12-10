// Persistence for saved army lists. The public surface is a tiny async document
// store (list / get / put / remove) deliberately shaped like a Firestore
// collection, so this IndexedDB backing can later be swapped for Firebase with
// no change to callers.
//
// An army RECORD holds the ORIGINAL export (New Recruit JSON, or GW app text)
// plus cached display metadata — but NEVER the cross-referenced datasheets. For
// a GW list in particular, stats/weapons/abilities are recomputed from Wahapedia
// at view time, so a data refresh keeps every saved list current. Wahapedia data
// itself lives in a separate store (web/wahapedia-store.js) and is intentionally
// NOT part of this (Firebase-bound) layer — it is Games Workshop IP.
//
// Record shape:
//   {
//     id, name, format: 'newrecruit' | 'gw',
//     faction, detachment, points, unitCount,   // cached for the manager list
//     createdAt, updatedAt,                      // ISO strings
//     source: { format, data }                   // data: NR = JSON object; GW = raw text
//   }

import { openDB, idbGet, idbGetAll, idbPut, idbDelete } from './idb.js';

const DB_NAME = 'muster-roll/armies';
const DB_VERSION = 1;
const STORE = 'armies';

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, (d) => {
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
    });
  }
  return dbPromise;
}

function uuid() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'a' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// The on-device (IndexedDB) store — used when signed out, and as the local cache
// that the cloud store can migrate from on sign-in.
export const localArmyStore = {
  // All records, newest-updated first. Records are small (metadata + one export)
  // so loading them all is fine; a Firestore backing would page instead.
  async list() {
    const all = await idbGetAll(await db(), STORE);
    return all.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  },

  async get(id) {
    return (await idbGet(await db(), STORE, id)) || null;
  },

  // Create or update. Assigns id/createdAt on first save and always bumps
  // updatedAt. Returns the stored record.
  async put(record, now = new Date().toISOString()) {
    const rec = { ...record };
    if (!rec.id) rec.id = uuid();
    if (!rec.createdAt) rec.createdAt = now;
    rec.updatedAt = now;
    await idbPut(await db(), STORE, rec);
    return rec;
  },

  async remove(id) {
    await idbDelete(await db(), STORE, id);
  },

  // Convenience: rename, returning the updated record (or null if missing).
  async rename(id, name) {
    const rec = await this.get(id);
    if (!rec) return null;
    rec.name = name;
    return this.put(rec);
  },
};

// The active backend: local by default, swapped to a Firestore store (same
// interface) while signed in. `armyStore` is a stable proxy so callers never
// re-import — they always hit the current backend.
let active = localArmyStore;
export function setActiveStore(store) { active = store || localArmyStore; }

// --- instant-paint cache (shared with the cloud backend) --------------------
// The Firestore store mirrors each user's list metadata into localStorage so the
// manager can paint before the lazily-loaded Firebase SDK is even downloaded.
// These helpers live here — eagerly imported — so main.js can read that cache at
// startup WITHOUT pulling in firebase.js (whose CDN download is the slow part).
export const armiesCacheKey = (uid) => `muster-roll/armies-cache/${uid}`;
const LAST_UID_KEY = 'muster-roll/last-uid';

// The uid of the last signed-in user (persisted across reloads), or null. Lets
// startup tell "signed out" (use the fast local store now) from "signed in,
// cloud list on the way" (paint the cache, then reconcile) before auth settles.
export function lastKnownUid() { try { return localStorage.getItem(LAST_UID_KEY); } catch { return null; } }
export function rememberUid(uid) { try { localStorage.setItem(LAST_UID_KEY, uid); } catch { /* ignore */ } }
export function forgetUid() { try { localStorage.removeItem(LAST_UID_KEY); } catch { /* ignore */ } }

// The last signed-in user's cached list metadata, read synchronously (an empty
// array if they have none; null if never signed in or nothing cached yet). The
// cloud backend stores the cache as { rev, list }; a legacy bare array is still
// honoured so an older cache paints too.
export function cachedCloudList() {
  try {
    const uid = lastKnownUid();
    if (!uid) return null;
    const raw = JSON.parse(localStorage.getItem(armiesCacheKey(uid)));
    if (Array.isArray(raw)) return raw;
    if (raw && Array.isArray(raw.list)) return raw.list;
    return null;
  } catch { return null; }
}

export const armyStore = {
  list: () => active.list(),
  // Synchronous cached list metadata for an instant first paint, or null when
  // the active backend has no cache (the local IndexedDB store is already fast).
  cachedList: () => (active.cachedList ? active.cachedList() : null),
  get: (id) => active.get(id),
  put: (record) => active.put(record),
  remove: (id) => active.remove(id),
  rename: (id, name) => active.rename(id, name),
};
