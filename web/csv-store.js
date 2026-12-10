// Fetch, cache, and build ANY game's Wahapedia-format CSV dataset on-device.
// `makeCsvStore(game)` returns a store instance for one game (see src/games.js);
// web/data.js creates one per game, on demand. Replaces the old single-game
// web/wahapedia-store.js.
//
// Source resolution (identical for every game):
//   • Dev (localhost / private-LAN): load the CSVs the fetch script dropped in
//     data/<devDir>/ (served by the local dev server). Fast, offline.
//   • Production: fetch through the pass-through worker, which forwards
//     /<editionPath>/*.csv from wahapedia.ru with CORS + an edge cache (a browser
//     can't fetch wahapedia.ru directly — it sends no CORS headers).
//
// Each game's cached CSV text lives in its OWN IndexedDB database, deliberately
// separate from the army store (web/storage.js) and never Firebase-bound: it is
// Games Workshop IP mirrored by Wahapedia, kept only on the user's device.

import { openDB, idbGet, idbPut, idbClear } from './idb.js';

const FILES_STORE = 'files'; // key = csv name, value = text
const META_STORE = 'meta';   // key 'meta' -> { lastUpdate, syncedAt, base }

// Production pass-through origin. Each game adds a /<editionPath>/* forwarding
// route on this Cloudflare Worker (CORS + 1h edge cache).
const WORKER_ORIGIN = 'https://muster-roll-data.jinxidoru.workers.dev';

export function isDevHost() {
  const h = location.hostname;
  return (
    /^(localhost|127\.|0\.0\.0\.0|::1|\[::1\])/.test(h) ||
    /^10\./.test(h) || /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h.endsWith('.local') || location.protocol === 'file:'
  );
}

// Parse "YYYY-MM-DD HH:MM:SS" out of Last_update.csv text.
function parseLastUpdate(text) {
  const m = String(text).replace(/^﻿/, '').match(/\d{4}-\d{2}-\d{2}[ T][\d:]+/);
  return m ? m[0] : '';
}

// Build a cache-backed store for one game config { id, editionPath, devDir,
// files, build }. The returned surface mirrors the old wahapedia-store exports.
export function makeCsvStore(game) {
  const DB_NAME = `muster-roll/csv/${game.id}`;
  const DB_VERSION = 1;
  const used = game.files;

  let dbPromise = null;
  const db = () => (dbPromise ||= openDB(DB_NAME, DB_VERSION, (d) => {
    if (!d.objectStoreNames.contains(FILES_STORE)) d.createObjectStore(FILES_STORE);
    if (!d.objectStoreNames.contains(META_STORE)) d.createObjectStore(META_STORE);
  }));

  // Where CSVs are fetched this run. Dev: the local files the fetch script wrote
  // under data/<devDir>/. Prod: the worker pass-through for this edition.
  const sourceBase = () => (isDevHost()
    ? new URL(`data/${game.devDir}`, document.baseURI).href
    : `${WORKER_ORIGIN}/${game.editionPath}`);

  const fetchCsv = async (base, name) => {
    const res = await fetch(`${base}/${name}.csv`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${name}.csv → HTTP ${res.status}`);
    return res.text();
  };

  const getMeta = async () => (await idbGet(await db(), META_STORE, 'meta')) || null;

  const isCached = async () => {
    const d = await db();
    for (const name of used) {
      if ((await idbGet(d, FILES_STORE, name)) == null) return false;
    }
    return true;
  };

  // Peek the remote Last_update without touching the cache. '' on failure (CORS /
  // no pass-through) so the caller can still offer a sync.
  const remoteLastUpdate = async () => {
    try { return parseLastUpdate(await fetchCsv(sourceBase(), 'Last_update')); } catch { return ''; }
  };

  // Download the data set and cache it. Skips work when already current unless
  // `force`. onProgress(done, total, label) drives a UI. -> { updated, lastUpdate }.
  const sync = async ({ force = false, onProgress } = {}) => {
    const base = sourceBase();
    const d = await db();
    const lastUpdate = parseLastUpdate(await fetchCsv(base, 'Last_update'));
    const meta = await getMeta();
    if (!force && meta && meta.lastUpdate && meta.lastUpdate === lastUpdate && (await isCached())) {
      return { updated: false, lastUpdate };
    }
    const total = used.length;
    let done = 0;
    for (const name of used) {
      const text = await fetchCsv(base, name);
      await idbPut(d, FILES_STORE, text, name);
      done += 1;
      if (onProgress) onProgress(done, total, name);
    }
    await idbPut(d, META_STORE, { lastUpdate, syncedAt: new Date().toISOString(), base }, 'meta');
    return { updated: true, lastUpdate };
  };

  // Build this game's DB from the cached CSVs, or null if not fully cached.
  const loadDB = async () => {
    const d = await db();
    const files = {};
    for (const name of used) {
      const text = await idbGet(d, FILES_STORE, name);
      if (text == null) return null;
      files[name] = text;
    }
    return game.build(files);
  };

  const clear = async () => {
    const d = await db();
    await idbClear(d, FILES_STORE);
    await idbClear(d, META_STORE);
  };

  return { id: game.id, sourceBase, getMeta, isCached, remoteLastUpdate, sync, loadDB, clear };
}
