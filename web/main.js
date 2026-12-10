// App entry point: boots the manager, wires hash routing between the army
// manager (landing) and a list's print preview, and builds the renderer-ready
// army model when a list is opened. The heavy typst engine loads lazily on the
// first preview (see web/app.js).

import { onRoute, parseRoute } from './router.js';
import { initManager, refreshList, showMigration, hideMigration, showListLoading, showCachedArmies } from './manager.js';
import { initCatalog, showCatalog } from './catalog.js';
import { showArmy } from './app.js';
import { armyStore, localArmyStore, setActiveStore, lastKnownUid, cachedCloudList, rememberUid, forgetUid } from './storage.js';
import { armyFromRecord } from './build-army.js';
import { spearheadToArmy } from '../src/aos-index.js';
import { getDB, invalidateDB, storeFor, ensureDB } from './data.js';
import { isDevHost } from './csv-store.js';

const $ = (id) => document.getElementById(id);
const views = { manager: $('manager'), catalog: $('catalog'), preview: $('preview-view') };
const modeSwitch = $('mode-switch');
const backLink = $('back-link');
const appEl = $('app');
const loadingEl = $('loading');

// Show exactly one top-level view; the mode switch rides on the two landing
// views and is hidden in the preview.
function showView(name) {
  views.manager.hidden = name !== 'manager';
  views.catalog.hidden = name !== 'catalog';
  views.preview.hidden = name !== 'preview';
  modeSwitch.hidden = name === 'preview';
}
function setMode(mode) {
  for (const a of modeSwitch.querySelectorAll('.mode-tab')) {
    a.classList.toggle('active', a.dataset.mode === mode);
  }
}
// The preview's back crumb points at whichever landing we came from.
function setCrumb(text, href) { backLink.textContent = text; backLink.setAttribute('href', href); }

// Bundled core-keyword definitions (shared by both formats' glossaries). Absent
// file → stays {} and the glossary falls back to export-embedded definitions.
let coreGlossary = {};
(async () => {
  try {
    const res = await fetch('src/keywords.json');
    if (res.ok) coreGlossary = (await res.json()).keywords || {};
  } catch { /* feature simply off */ }
})();

initManager();
initCatalog();

// --- auth (optional) --------------------------------------------------------
// Firebase loads lazily; if its CDN is unreachable the app stays local-only.
// `authReady` lets openArmy wait for the first auth result before choosing a
// backend, so a deep link to a cloud army resolves against the right store.
let resolveAuthReady;
let authSettled = false;
const authReady = new Promise((r) => { resolveAuthReady = r; });
authReady.then(() => { authSettled = true; });
initAuth();

async function initAuth() {
  let fb;
  try { fb = await import('./firebase.js'); }
  catch { resolveAuthReady(); return; } // local-only

  const authEl = $('auth');
  const signInBtn = $('sign-in');
  const signOutBtn = $('sign-out');
  const userEl = $('auth-user');
  const avatar = $('auth-avatar');
  const nameEl = $('auth-name');
  const authToggle = $('auth-toggle');
  const authMenu = $('auth-menu');
  authEl.hidden = false;
  signInBtn.addEventListener('click', () => { signInBtn.disabled = true; fb.signIn().catch(() => {}).finally(() => { signInBtn.disabled = false; }); });

  // Account dropdown (avatar + caret → name / sign out). Closes on outside
  // click, Escape, or after signing out.
  const closeMenu = () => { authMenu.hidden = true; authToggle.setAttribute('aria-expanded', 'false'); };
  authToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = authMenu.hidden;
    authMenu.hidden = !open;
    authToggle.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', (e) => { if (!userEl.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  signOutBtn.addEventListener('click', () => { closeMenu(); fb.signOutUser(); });

  let first = true;
  fb.onAuthChange(async (user) => {
    setActiveStore(user ? fb.makeFirestoreStore(user.uid) : localArmyStore);
    // Remember the uid so the next cold start can paint this user's cached list
    // instantly, before the Firebase SDK reloads (see showManager / storage.js).
    if (user) rememberUid(user.uid); else forgetUid();
    // top-right UI
    signInBtn.hidden = !!user;
    userEl.hidden = !user;
    if (user) { avatar.src = user.photoURL || ''; nameEl.textContent = user.displayName || user.email || 'Signed in'; }
    hideMigration();
    // The backend is now chosen, which is all authReady guarantees — unblock it
    // (and the manager reconcile) immediately. offerMigration below can be slow
    // on a first load (it lists the cloud, building the manifest), and gating
    // authReady on it left openArmy stuck on its loading screen until that
    // finished; it has no reason to block opening a list.
    if (first) { first = false; resolveAuthReady(); }
    if (parseRoute().view === 'manager') refreshList();
    if (user) await offerMigration(); // compare local vs cloud, offer to move
  });
}

// After sign-in, offer to move browser-stored armies that aren't in the account
// yet up to the cloud (moving deletes the local copy).
async function offerMigration() {
  let cloud;
  try { cloud = await armyStore.list(); } catch { return; }
  const cloudIds = new Set(cloud.map((a) => a.id));
  const locals = (await localArmyStore.list()).filter((a) => !cloudIds.has(a.id));
  if (!locals.length) return;
  showMigration(locals.length, async () => {
    for (const rec of locals) { await armyStore.put(rec); await localArmyStore.remove(rec.id); }
    hideMigration();
    await refreshList();
  });
}

onRoute((route) => {
  if (route.view === 'army') openArmy(route.id);
  else if (route.view === 'spearhead') openSpearhead(route.id);
  else if (route.view === 'catalog') showCatalogView();
  else showManager();
});

function showCatalogView() {
  showView('catalog');
  setMode('spearhead');
  showCatalog();
}

function showManager() {
  showView('manager');
  setMode('w40k');
  if (authSettled) { refreshList(); return; }

  // Auth hasn't settled yet (the Firebase SDK is still loading). Paint from what
  // we can read synchronously so the list is near-instant instead of waiting on
  // that CDN download; then reconcile with the authoritative store once auth is in.
  if (!lastKnownUid()) {
    // Signed out last time → the on-device (IndexedDB) store is already fast.
    refreshList();
  } else {
    // Signed in last time → paint the cached cloud list now (empty array = known
    // to have none). Only fall back to the spinner if we've nothing cached yet.
    const cached = cachedCloudList();
    if (cached) showCachedArmies(cached);
    else showListLoading();
  }
  authReady.then(() => { if (parseRoute().view === 'manager') refreshList(); });
}

async function openArmy(id) {
  showView('preview');
  setCrumb('← All armies', '#/');
  // Show the spinner immediately: the steps below (auth settling, a Firestore
  // record fetch, maybe a datasheet-data load) are async, and without this the
  // preview view would sit blank — just the "← All armies" crumb — until one of
  // them resolves, which reads as a broken/empty screen.
  showLoading('Loading…');

  await authReady; // ensure the right backend (local vs cloud) is active first
  const record = await armyStore.get(id);
  if (!record) { location.hash = '#/'; return; }

  let db = null;
  if (record.format === 'gw') {
    try { db = await getDB(); } catch { /* fall through to auto-load */ }
    // A GW list needs the Wahapedia data; if it isn't cached yet, pull it now on
    // the loading screen (rather than sending the user back to the manager).
    if (!db) {
      db = await autoLoadData();
      if (!db) return; // autoLoadData rendered an error with a way back
    }
  }

  let model;
  try {
    model = armyFromRecord(record, { db, coreGlossary });
  } catch (err) {
    previewMessage(err.message, true);
    return;
  }

  try { await showArmy(model); }
  catch { /* engine error already rendered by showArmy */ }
}

// Open one Spearhead box in the print preview. No auth/roster fetch — the box
// comes straight from the (synced-on-demand) AoS catalogue DB.
async function openSpearhead(id) {
  showView('preview');
  setCrumb('← All Spearheads', '#/spearhead');
  showLoading('Loading…');
  let db;
  try {
    db = await ensureDB('spearhead', (done, total) =>
      showLoading(`Loading Spearhead data… (${done}/${total})`));
  } catch (err) {
    previewMessage(
      `Couldn't load Spearhead data: ${err.message}` +
      (isDevHost() ? '' : ' The datasheet-data service isn’t available yet.'),
      true,
    );
    return;
  }
  const sh = db.spearheadById(id);
  if (!sh) { location.hash = '#/spearhead'; return; }
  try { await showArmy(spearheadToArmy(sh)); }
  catch { /* engine error already rendered by showArmy */ }
}

// Download + cache the Wahapedia data onto the loading screen, then return the
// built DB (or null, having shown an error). Shares the preview loading area so
// it flows straight into the engine-loading spinner.
async function autoLoadData() {
  showLoading('Loading datasheet data…');
  try {
    await storeFor('w40k').sync({
      onProgress: (done, total) => showLoading(`Loading datasheet data… (${done}/${total})`),
    });
    invalidateDB('w40k');
    const db = await getDB();
    if (!db) { previewMessage('Datasheet data could not be loaded.', true); return null; }
    return db;
  } catch (err) {
    previewMessage(
      `Couldn't load datasheet data: ${err.message}` +
      (isDevHost() ? '' : ' The datasheet-data service isn’t available yet.'),
      true,
    );
    return null;
  }
}

// Spinner + message in the preview loading area (same screen as engine loading).
function showLoading(msg) {
  appEl.hidden = true;
  loadingEl.hidden = false;
  loadingEl.innerHTML = `<div class="spinner" aria-hidden="true"></div><p>${msg}</p>`;
}

// Show a standalone message in the preview area (e.g. "load the data first"),
// with a way back to the manager.
function previewMessage(msg, isError = false) {
  appEl.hidden = true;
  loadingEl.hidden = false;
  loadingEl.innerHTML =
    `<p class="${isError ? 'error' : ''}">${msg}</p><p><a class="link" href="#/">← Back to armies</a></p>`;
}
