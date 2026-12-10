// Firebase backend: Google sign-in + a Firestore-backed army store with the
// SAME interface as the local store (web/storage.js). This module is imported
// lazily by web/main.js, so if the SDK CDN is unreachable the app still runs
// local-only.
//
// The web config below is a PUBLIC identifier, not a secret — security is
// enforced by the Firestore rules (each user may only read/write their own
// users/{uid}/armies). Wahapedia data is never stored here; only army records
// (the original New Recruit / GW export plus display metadata).

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc, query, orderBy, runTransaction,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js';
import { armiesCacheKey } from './storage.js';

const firebaseConfig = {
  apiKey: 'AIzaSyCvRMYgF0kGGz8bdUqS-DaQ2SW7FHkogM8',
  authDomain: 'muster-roll-wh.firebaseapp.com',
  projectId: 'muster-roll-wh',
  storageBucket: 'muster-roll-wh.firebasestorage.app',
  messagingSenderId: '45241899972',
  appId: '1:45241899972:web:a13ca3823f1a847220a291',
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

export function signIn() { return signInWithPopup(auth, provider); }
export function signOutUser() { return fbSignOut(auth); }
export function onAuthChange(cb) { return onAuthStateChanged(auth, cb); }

function uuid() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'a' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// A Firestore-backed army store (same shape as armyStore in web/storage.js),
// scoped to users/{uid}/armies. `source` (whose NR `data` can contain nested
// arrays Firestore won't store directly) is JSON-stringified on write and parsed
// back on read; the display metadata is stored as plain fields.
//
// LIST MANIFEST: the full roster export lives in each per-army doc, but listing
// those would download every export just to show a metadata list. Instead a
// single manifest doc, users/{uid}/meta/armies = { rev, list: [metadata…] },
// mirrors every army's card metadata plus a revision counter. The manager reads
// just that one small doc; a per-army doc is fetched only when a list is opened.
// Every put/remove updates the army doc AND the manifest in one transaction, so
// `rev` bumps atomically and the manifest stays authoritative across devices.
// `rev` is cached locally too, so a warm load can confirm "nothing changed"
// without re-rendering (requires the meta rule in the Firestore security rules).
export function makeFirestoreStore(uid) {
  const col = () => collection(db, 'users', uid, 'armies');
  const ref = (id) => doc(db, 'users', uid, 'armies', id);
  const metaRef = doc(db, 'users', uid, 'meta', 'armies');
  const fromDoc = (d) => {
    const { sourceJson, ...rest } = d.data();
    return { ...rest, id: d.id, source: sourceJson ? JSON.parse(sourceJson) : rest.source };
  };

  const CACHE_KEY = armiesCacheKey(uid);
  const META_FIELDS = ['id', 'name', 'format', 'faction', 'detachment', 'points', 'unitCount', 'createdAt', 'updatedAt'];
  // Firestore rejects `undefined` field values, so missing fields become null.
  const metaOf = (rec) => { const m = {}; for (const k of META_FIELDS) m[k] = rec[k] === undefined ? null : rec[k]; return m; };
  const byUpdatedDesc = (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '');
  const sortedMeta = (list) => (list || []).map(metaOf).sort(byUpdatedDesc);

  // Local mirror of the manifest: { rev, list }. Tolerates a legacy bare-array
  // cache (pre-manifest) by treating it as rev-less.
  const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; } };
  const cacheList = () => { const c = readCache(); return c ? (Array.isArray(c) ? c : c.list || null) : null; };
  const writeCache = (rev, list) => {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ rev, list: sortedMeta(list) })); } catch { /* quota/ignore */ }
  };

  // Apply one change to the manifest (and the army doc) atomically, bumping rev.
  // mutate(list) returns the new metadata list; writes is a callback given the
  // transaction to stage the per-army doc write/delete. Mirrors the result into
  // the local cache and returns the new list.
  const commit = async (mutate, writes) => {
    const { rev, list } = await runTransaction(db, async (tx) => {
      const snap = await tx.get(metaRef);
      const cur = snap.exists() ? snap.data() : { rev: 0, list: [] };
      const list = mutate(cur.list || []);
      const rev = (cur.rev || 0) + 1;
      writes(tx);
      tx.set(metaRef, { rev, list });
      return { rev, list };
    });
    writeCache(rev, list);
    return list;
  };

  return {
    // Cached list metadata for an instant first paint (null if nothing cached).
    cachedList() { return cacheList(); },
    async list() {
      // One cheap read of the manifest. A thrown error means the meta/ path
      // isn't allowed by the security rules yet — fall back to the per-doc query
      // so the list still loads (the optimization just stays off until rules
      // are updated).
      let snap = null;
      try { snap = await getDoc(metaRef); } catch { /* fall through to rebuild */ }
      if (snap && snap.exists()) {
        const { rev = 0, list = [] } = snap.data();
        writeCache(rev, list);
        return sortedMeta(list);
      }
      // No manifest yet (a pre-manifest account, or a brand-new one): build it
      // once from the per-army docs so every later load is a single cheap read.
      const docsSnap = await getDocs(query(col(), orderBy('updatedAt', 'desc')));
      const list = sortedMeta(docsSnap.docs.map(fromDoc));
      try { await setDoc(metaRef, { rev: 1, list }); writeCache(1, list); } catch { /* read-only / rules — fine */ }
      return list;
    },
    async get(id) {
      const d = await getDoc(ref(id));
      return d.exists() ? fromDoc(d) : null;
    },
    async put(record, now = new Date().toISOString()) {
      const rec = { ...record };
      if (!rec.id) rec.id = uuid();
      if (!rec.createdAt) rec.createdAt = now;
      rec.updatedAt = now;
      const { source, ...meta } = rec;
      await commit(
        (list) => [...list.filter((a) => a.id !== rec.id), metaOf(rec)],
        (tx) => tx.set(ref(rec.id), { ...meta, sourceJson: JSON.stringify(source) }),
      );
      return rec;
    },
    async remove(id) {
      await commit(
        (list) => list.filter((a) => a.id !== id),
        (tx) => tx.delete(ref(id)),
      );
    },
    async rename(id, name) {
      const rec = await this.get(id);
      if (!rec) return null;
      rec.name = name;
      return this.put(rec);
    },
  };
}

export { firebaseConfig };
