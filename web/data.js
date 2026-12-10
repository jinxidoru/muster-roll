// Per-game access to the Wahapedia-format CSV stores + their built DBs. A store
// (web/csv-store.js) and its built DB are each created once per game and memoized
// so the manager and the preview don't rebuild them. Invalidated after a sync.

import { makeCsvStore } from './csv-store.js';
import { GAMES } from '../src/games.js';

const stores = {};
// The cache-backed CSV store for a game ('w40k' | 'spearhead' | …).
export function storeFor(gameId = 'w40k') {
  return (stores[gameId] ||= makeCsvStore(GAMES[gameId]));
}

const cache = {};
const pending = {};

export async function getDB(gameId = 'w40k') {
  if (cache[gameId]) return cache[gameId];
  if (!pending[gameId]) {
    pending[gameId] = storeFor(gameId).loadDB().then((db) => {
      cache[gameId] = db; pending[gameId] = null; return db;
    });
  }
  return pending[gameId];
}

// Drop one game's built-DB cache, or all of them when called with no argument.
export function invalidateDB(gameId) {
  if (gameId) { delete cache[gameId]; delete pending[gameId]; return; }
  for (const k of Object.keys(cache)) delete cache[k];
  for (const k of Object.keys(pending)) delete pending[k];
}

// Ensure a game's DB is available: sync its CSVs into the on-device cache if not
// already there (reporting progress), then build and return the DB. Throws if it
// can't be loaded. onProgress(done, total, name) drives a loading UI.
export async function ensureDB(gameId, onProgress) {
  const store = storeFor(gameId);
  if (!(await store.isCached())) {
    await store.sync({ onProgress });
    invalidateDB(gameId);
  }
  const db = await getDB(gameId);
  if (!db) throw new Error('data unavailable');
  return db;
}
