// Preview controller: given a renderer-ready army model, render the SVG
// preview, options, and (lazily) the print PDF — entirely client-side. The
// heavy typst.ts engine is imported dynamically behind a loading spinner the
// first time a preview is opened; the PDF regenerates on option changes.
//
// Parsing, storage, Wahapedia cross-reference, and routing live elsewhere
// (web/main.js, web/manager.js, web/build-army.js). This module just takes an
// `army` object (same shape src/parse.js emits) via showArmy().

import { renderers, byId, defaultRenderer } from '../src/render.js';
import { profileFor } from '../src/renderers/profiles.js';

// The game of the army currently shown; drives per-game option filtering and the
// faction color palette. Set in showArmy().
let currentGame = 'w40k';

const TYPST_VERSION = '0.7.0';
const CDN = `https://cdn.jsdelivr.net/npm`;
const WASM = {
  compiler: `${CDN}/@myriaddreamin/typst-ts-web-compiler@${TYPST_VERSION}/pkg/typst_ts_web_compiler_bg.wasm`,
  renderer: `${CDN}/@myriaddreamin/typst-ts-renderer@${TYPST_VERSION}/pkg/typst_ts_renderer_bg.wasm`,
};
const FONTS = ['Arimo-Regular.ttf', 'Arimo-Bold.ttf', 'Arimo-Italic.ttf', 'Arimo-BoldItalic.ttf', 'Anton.ttf']
  .map((f) => new URL(`assets/fonts/${f}`, document.baseURI).href);
const LS_KEY = 'muster-roll/settings';

const SPINNER_HTML = '<div class="spinner" aria-hidden="true"></div><p>Loading the PDF engine…</p>';

const $ = (id) => document.getElementById(id);
const els = {
  loading: $('loading'), app: $('app'),
  rendererTabs: $('renderer-tabs'), renderOptions: $('render-options'), options: $('options'), status: $('status'),
  warnings: $('warnings'),
  summary: $('summary'), print: $('print'), download: $('download'), resetOptions: $('reset-options'),
  viewer: $('viewer'), printFrame: $('print-frame'), selectAll: $('select-all'),
};

// Reset ALL renderers' options to their defaults (not just the visible ones).
els.resetOptions.addEventListener('click', () => {
  settings.options = {};
  saveSettings();
  buildOptions(); // repopulates the current renderer's defaults into settings.options
  regenerate();
});

// Select/unselect all cards (per-card renderers only).
els.selectAll.addEventListener('click', () => {
  if (!currentRenderer || !currentRenderer.perCardPreview) return;
  const units = currentRenderer.unitList(army);
  const aux = auxCards();
  const allSelected = units.every((u) => cardSelection.has(u.index)) && aux.every((c) => !auxDeselected.has(c.key));
  cardSelection.clear();
  auxDeselected.clear();
  if (!allSelected) units.forEach((u) => cardSelection.add(u.index)); // select all
  else aux.forEach((c) => auxDeselected.add(c.key)); // unselect all
  els.viewer.querySelectorAll('.card-item').forEach((item) => {
    const cb = item.querySelector('input');
    if (!cb) return;
    cb.checked = cb.dataset.aux ? !auxDeselected.has(cb.dataset.aux) : cardSelection.has(Number(cb.dataset.idx));
    item.classList.toggle('unchecked', !cb.checked);
  });
  syncSelectAllLabel();
  invalidatePdf();
});

// The current renderer's aux cards (summary/rules), or [] if it has none.
function auxCards() {
  if (!army || !currentRenderer || !currentRenderer.auxCards) return [];
  return currentRenderer.auxCards(army, currentOptions);
}

// Preview is SVG (fast). The PDF is compiled lazily — only when the user
// actually downloads or prints — so toggling options only pays for the SVG.
els.print.onclick = async () => {
  try {
    const url = await ensurePdf();
    track('print');
    if (els.printFrame.src === url) {
      els.printFrame.contentWindow?.focus();
      els.printFrame.contentWindow?.print();
    } else {
      els.printFrame.onload = () => {
        els.printFrame.onload = null;
        els.printFrame.contentWindow?.focus();
        els.printFrame.contentWindow?.print();
      };
      els.printFrame.src = url;
    }
  } catch (err) {
    setStatus(`Couldn't build PDF: ${err.message || err}`, true);
  }
};
els.download.addEventListener('click', async (e) => {
  e.preventDefault();
  try {
    const url = await ensurePdf();
    const suffix = currentRenderer && currentRenderer.pdfSuffix ? ` (${currentRenderer.pdfSuffix})` : '';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${army.meta.name}${suffix}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    setStatus(`Couldn't build PDF: ${err.message || err}`, true);
  }
});

const MODULES = {
  snippet: `${CDN}/@myriaddreamin/typst.ts@${TYPST_VERSION}/contrib/snippet/+esm`,
  options: `${CDN}/@myriaddreamin/typst.ts@${TYPST_VERSION}/options.init/+esm`,
};

let worker = null;
let ready = false;
let enginePromise = null; // memoized lazy engine init (first preview only)
let army = null;
let currentRenderer = null;
let currentOptions = {};
let previewToken = 0; // supersedes stale single-preview renders
const cardSelection = new Set(); // selected card-group indices (perCardPreview renderers)
const auxDeselected = new Set(); // aux-card keys (summary/rules) the user unchecked
let currentContent = ''; // Typst source of the single-doc preview (non-card renderers)
let pdfUrl = null; // cached PDF blob URL, or null if stale
let reqId = 0; // shared id space for render + pdf worker requests
const renderWaiters = new Map(); // id -> { resolve, reject } for render -> svg
const pdfWaiters = new Map(); // id -> { resolve, reject } for pdf -> bytes

// Send Typst source to the worker; resolves with the rendered SVG string.
function renderSvg(mainContent) {
  const id = ++reqId;
  return new Promise((resolve, reject) => {
    renderWaiters.set(id, { resolve, reject });
    worker.postMessage({ type: 'render', id, mainContent });
  });
}

function invalidatePdf() {
  if (pdfUrl) { URL.revokeObjectURL(pdfUrl); pdfUrl = null; }
}

// Compile (or reuse) the print PDF on demand. For per-card renderers this
// imposes only the selected cards.
function ensurePdf() {
  if (pdfUrl) return Promise.resolve(pdfUrl);
  let printContent;
  try {
    const opts = { ...currentOptions };
    if (currentRenderer && currentRenderer.perCardPreview) {
      opts.selected = [...cardSelection].sort((a, b) => a - b);
      const aux = currentRenderer.auxCards ? currentRenderer.auxCards(army, opts) : [];
      opts.auxSelected = aux.filter((c) => !auxDeselected.has(c.key)).map((c) => c.key);
    }
    printContent = currentRenderer.render(army, opts, 'print');
  } catch (err) {
    return Promise.reject(err);
  }
  const id = ++reqId;
  return new Promise((resolve, reject) => {
    pdfWaiters.set(id, { resolve, reject });
    worker.postMessage({ type: 'pdf', id, mainContent: printContent });
  }).then((bytes) => {
    pdfUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    return pdfUrl;
  });
}

// --- persisted settings ----------------------------------------------------
function loadSettings() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { return {}; }
}
function saveSettings() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
}
const settings = loadSettings();
settings.options ||= {};

// First-visit page-size default from the user's region (timezone proxy; no
// permission prompt): UK/Europe -> A4, otherwise US Letter.
function defaultPaper() {
  try {
    if (/^Europe\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '')) return 'a4';
  } catch { /* ignore */ }
  return 'us-letter';
}

// --- renderer picker (tab buttons: Sheets | Cards) -------------------------
// Only renderers that support the current game are shown (a renderer with no
// `games` list supports all). If the persisted choice isn't available for this
// game it falls back to the first one; a single choice hides the picker.
function buildRendererTabs(game = 'w40k') {
  const avail = renderers.filter((r) => !r.games || r.games.includes(game));
  const shown = avail.length ? avail : [defaultRenderer];
  if (!shown.some((r) => r.id === settings.renderer)) settings.renderer = shown[0].id;
  els.rendererTabs.innerHTML = '';
  els.rendererTabs.hidden = shown.length <= 1;
  for (const r of shown) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.rid = r.id;
    b.className = 'tab' + (r.id === settings.renderer ? ' active' : '');
    b.textContent = r.name;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', r.id === settings.renderer ? 'true' : 'false');
    b.addEventListener('click', () => {
      if (settings.renderer === r.id) return;
      settings.renderer = r.id;
      els.rendererTabs.querySelectorAll('.tab').forEach((t) => {
        const on = t.dataset.rid === settings.renderer;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      buildOptions();
      saveSettings();
      regenerate();
    });
    els.rendererTabs.appendChild(b);
  }
}

// --- options UI (from the renderer's schema, values persisted) -------------

// Circular-i glyph carrying an option's longer explanation as a hover/focus
// tooltip (native title). Kept a sibling of the label so it never toggles the
// control it explains.
function infoIcon(text) {
  const span = document.createElement('span');
  span.className = 'info';
  span.title = text;
  span.tabIndex = 0;
  span.setAttribute('aria-label', text);
  span.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>';
  return span;
}

function buildOptions() {
  const r = byId[settings.renderer] || defaultRenderer;
  els.options.innerHTML = '';
  // Only options that apply to the current game (an option with no `games` list
  // applies to all).
  const opts = (r.options || []).filter((o) => !o.games || o.games.includes(currentGame));
  for (const opt of opts) {
    let val = settings.options[opt.key];
    if (val === undefined) val = (opt.key === 'paper' || opt.key === 'cardPaper') ? defaultPaper() : opt.default;
    settings.options[opt.key] = val;

    const row = document.createElement('div');
    row.className = 'opt';
    const id = `opt-${opt.key}`;

    const name = document.createElement('div');
    name.className = 'opt-name';
    const lbl = document.createElement('label');
    lbl.htmlFor = id;
    lbl.textContent = opt.label;
    name.appendChild(lbl);
    if (opt.help) name.appendChild(infoIcon(opt.help));
    row.appendChild(name);

    if (opt.type === 'select') {
      const sel = document.createElement('select');
      sel.id = id;
      for (const c of opt.choices) {
        const o = document.createElement('option');
        o.value = c.value;
        o.textContent = c.label;
        sel.appendChild(o);
      }
      // A persisted value that's no longer a valid choice (e.g. an old boolean
      // for an option that became a dropdown) falls back to the default.
      if (!opt.choices.some((c) => c.value === val)) {
        val = opt.default;
        settings.options[opt.key] = val;
      }
      sel.value = val;
      sel.addEventListener('change', () => {
        settings.options[opt.key] = sel.value;
        saveSettings();
        regenerate();
      });
      row.appendChild(sel);
    } else if (opt.type === 'bool') {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = id;
      cb.checked = !!val;
      cb.addEventListener('change', () => {
        settings.options[opt.key] = cb.checked;
        saveSettings();
        regenerate();
      });
      row.appendChild(cb);
    } else if (opt.type === 'color') {
      row.appendChild(colorControl(opt, id, val));
    }
    // future option types (number/…) get their controls here
    els.options.appendChild(row);
  }
}

const RECENT_COLORS_KEY = 'muster-roll/recent-colors';
function loadRecentColors() {
  try { return JSON.parse(localStorage.getItem(RECENT_COLORS_KEY)) || []; } catch { return []; }
}
function addRecentColor(hex) {
  hex = String(hex).toLowerCase();
  const list = [hex, ...loadRecentColors().filter((c) => c.toLowerCase() !== hex)].slice(0, 5);
  try { localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

// The faction's default accent color (for the swatch when "Default" is chosen),
// resolved against the current game's palette.
function factionDefaultColor() {
  const p = profileFor(army);
  const f = army && army.meta && army.meta.faction;
  return p.paletteColorFor(f) || p.accentFor(f) || '#c8102e';
}

// Color option: a dropdown of Default / recent colors / faction palette, plus a
// swatch that both shows the current color and (when clicked) picks a custom one.
// Value is 'faction' or a #hex.
function colorControl(opt, id, val) {
  const wrap = document.createElement('div');
  wrap.className = 'color-control';
  const sel = document.createElement('select');
  sel.id = id;
  const addOpt = (value, label, parent = sel) => {
    const o = document.createElement('option');
    o.value = value; o.textContent = label; parent.appendChild(o);
  };
  addOpt('faction', 'Default (faction)');
  const isHex = /^#[0-9a-fA-F]{6}$/.test(val);
  const recents = loadRecentColors();
  if (recents.length) {
    const g = document.createElement('optgroup'); g.label = 'Recent';
    recents.forEach((hex) => addOpt(hex, hex, g));
    sel.appendChild(g);
  }
  const g2 = document.createElement('optgroup'); g2.label = 'Factions';
  profileFor(army).palette.forEach((e) => addOpt(e.color, e.name, g2));
  sel.appendChild(g2);
  const has = (v) => [...sel.querySelectorAll('option')].some((o) => o.value.toLowerCase() === String(v).toLowerCase());
  // A custom hex (not one of the presets) shows as its own selected entry.
  if (isHex && !has(val)) {
    const o = document.createElement('option'); o.value = val; o.textContent = `Custom (${val})`;
    sel.insertBefore(o, sel.children[1] || null);
  }
  sel.value = isHex ? val : 'faction';

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'color-swatch';
  picker.title = 'Pick a custom color';
  // The swatch reflects the selection: the faction color for Default, else the hex.
  picker.value = isHex ? val : factionDefaultColor();

  const apply = (v) => { settings.options[opt.key] = v; saveSettings(); regenerate(); };
  sel.addEventListener('change', () => {
    picker.value = sel.value === 'faction' ? factionDefaultColor() : sel.value;
    apply(sel.value);
  });
  picker.addEventListener('change', () => { addRecentColor(picker.value); apply(picker.value); buildOptions(); });
  wrap.append(sel, picker);
  return wrap;
}

// --- public preview API (called by the router/main) ------------------------

// Render a renderer-ready army model (same shape src/parse.js emits). Shows the
// engine-loading spinner the first time, then the SVG preview. Resolves once the
// preview is up (or rejects if the engine fails to load).
export async function showArmy(model) {
  army = model;
  cardSelection.clear();
  army.units.forEach((_u, i) => cardSelection.add(i)); // default: all cards selected
  auxDeselected.clear(); // default: all aux cards (summary/rules) included
  invalidatePdf();
  els.renderOptions.hidden = false;
  currentGame = army.meta.game || 'w40k';
  // Each army opens on its faction's default color. The color picker is a
  // per-view override, so a color chosen for one army no longer bleeds onto the
  // next (which previously left e.g. a Blades of Khorne list showing a prior
  // army's color). saveSettings() clears any stale explicit color from storage.
  settings.options.accent = 'faction';
  saveSettings();
  buildRendererTabs(currentGame); // only this game's renderers (may switch/hide)
  buildOptions(); // refresh controls (e.g. color swatch now reflects the faction)
  const sub = [
    army.meta.faction, army.meta.detachment, army.meta.battleSize,
    army.meta.points != null ? `${army.meta.points} pts` : '',
  ].filter(Boolean).join(' · ');
  const noun = army.meta.game === 'spearhead' ? 'warscrolls' : 'datasheets';
  els.summary.textContent = `${army.meta.name} — ${sub} · ${army.units.length} ${noun}`;
  showWarnings(army.warnings);

  if (!ready) {
    els.loading.innerHTML = SPINNER_HTML; // restore (a prior error may have replaced it)
    els.loading.hidden = false;
    els.app.hidden = true;
  }
  try {
    await ensureEngine();
  } catch (err) {
    els.loading.hidden = false;
    els.loading.innerHTML = `<p class="error">Couldn't load the PDF engine: ${err.message || err}</p>`;
    throw err;
  }
  els.loading.hidden = true;
  els.app.hidden = false;
  // One anonymous event per opened army (not per re-render), plus the faction.
  track('pdf-generated');
  track(`faction/${slug(army.meta.faction) || 'unknown'}`);
  regenerate();
}

// Lazily initialize the typst engine once; subsequent calls reuse the promise.
export function ensureEngine() {
  if (ready) return Promise.resolve();
  if (!enginePromise) enginePromise = initEngine();
  return enginePromise;
}

function showWarnings(warnings) {
  if (!warnings || !warnings.length) { els.warnings.hidden = true; els.warnings.textContent = ''; return; }
  els.warnings.hidden = false;
  els.warnings.textContent = warnings.length === 1
    ? `⚠ ${warnings[0]}`
    : `⚠ ${warnings.length} notes — ${warnings[0]}`;
  els.warnings.title = warnings.join('\n');
}

// --- typst engine (in a worker) + generation --------------------------------
function initEngine() {
  return new Promise((resolve, reject) => {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onerror = (e) => { console.error('worker.onerror', e); reject(new Error(e.message || 'worker failed to load')); };
    worker.onmessageerror = (e) => console.error('worker.onmessageerror', e);
    const watchdog = setTimeout(() => {
      const p = els.loading.querySelector('p');
      if (p) p.textContent = 'Still loading… open the console (F12) if this persists.';
    }, 20000);
    worker.onmessage = (e) => {
      const m = e.data;
      console.debug('worker →', m.type, m.message || '');
      if (m.type === 'ready') { clearTimeout(watchdog); ready = true; resolve(); return; }
      if (m.type === 'init-error') { clearTimeout(watchdog); reject(new Error(m.message)); return; }
      // On-demand PDF replies (own id space; not tied to the latest preview).
      if (m.type === 'pdf-result') {
        const w = pdfWaiters.get(m.id);
        if (w) { pdfWaiters.delete(m.id); w.resolve(m.bytes); }
        return;
      }
      if (m.type === 'pdf-error') {
        const w = pdfWaiters.get(m.id);
        if (w) { pdfWaiters.delete(m.id); w.reject(new Error(m.message)); }
        return;
      }
      if (m.type === 'result') {
        const w = renderWaiters.get(m.id);
        if (w) { renderWaiters.delete(m.id); w.resolve(m.svg); }
        return;
      }
      if (m.type === 'error') {
        const w = renderWaiters.get(m.id);
        if (w) { renderWaiters.delete(m.id); w.reject(new Error(m.message)); }
        return;
      }
    };
    worker.postMessage({ type: 'init', modules: MODULES, fonts: FONTS, wasm: WASM });
  });
}

// Rendering the Typst source is cheap (main thread); the compile runs in the
// worker. previewToken supersedes stale single-preview renders.
function regenerate() {
  if (!army || !ready) return;
  currentRenderer = byId[settings.renderer] || defaultRenderer;
  currentOptions = { ...settings.options };
  invalidatePdf();
  const token = ++previewToken;
  if (currentRenderer.perCardPreview) renderCards(token);
  else renderSingle(token);
}

// Single-document preview (Standard): one SVG filling the viewer. The previous
// SVG stays in place until the new one is ready, then it's swapped in one shot
// (the `cards` class is cleared at swap time too, so switching from the card
// grid doesn't jump the layout before the new SVG arrives).
function renderSingle(token) {
  els.selectAll.hidden = true;
  let mainContent;
  try { mainContent = currentRenderer.render(army, currentOptions); }
  catch (err) { setStatus(`Render error: ${err.message || err}`, true); return; }
  currentContent = mainContent;
  const y = els.viewer.scrollTop;
  renderSvg(mainContent).then((svg) => {
    if (token !== previewToken) return;
    els.viewer.classList.remove('cards');
    els.viewer.innerHTML = svg;
    markPageBreaks();
    els.viewer.scrollTop = y;
    els.download.hidden = false;
    els.print.hidden = false;
    setStatus('');
  }).catch((err) => { if (token === previewToken) setStatus(`Failed to render: ${err.message || err}`, true); });
}

// Per-card preview (Cards): a grid of individual cards, each with a checkbox.
// Unchecked cards are excluded from the PDF. Double-buffered: the whole grid is
// built and all its card SVGs rendered in a DETACHED container, then swapped
// into the live viewer in one shot — so the previous preview stays put until the
// new one is fully ready (no clear-then-repopulate flicker or pop-in).
function renderCards(token) {
  const units = currentRenderer.unitList(army);
  els.selectAll.hidden = false;
  syncSelectAllLabel();
  els.download.hidden = false;
  els.print.hidden = false;
  setStatus('');
  const aux = auxCards();
  const buf = document.createElement('div');
  const tasks = [];
  // Top aux cards (army summary, army rules), then the unit cards, then any
  // trailing aux cards (stratagems) at the END of the collection.
  for (const c of aux) if (!c.atEnd) tasks.push(appendAuxCard(buf, c, token));
  for (const u of units) tasks.push(appendUnitCard(buf, u, token));
  for (const c of aux) if (c.atEnd) tasks.push(appendAuxCard(buf, c, token));
  const y = els.viewer.scrollTop;
  Promise.allSettled(tasks).then(() => {
    if (token !== previewToken) return; // a newer render superseded this one
    els.viewer.classList.add('cards');
    els.viewer.replaceChildren(...buf.childNodes);
    els.viewer.scrollTop = y;
  });
}

// A selectable preview cell for an aux card (summary / rules / stratagems),
// appended to `parent`. Returns a promise that settles when its SVG is rendered.
function appendAuxCard(parent, { key, name, doc, wide }, token) {
  if (!doc) return Promise.resolve();
  const item = document.createElement('div');
  item.className = wide ? 'card-item summary' : 'card-item'; // .summary = wider landscape cell
  const label = document.createElement('label');
  label.className = 'card-check';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = !auxDeselected.has(key);
  cb.dataset.aux = key;
  const nm = document.createElement('span');
  nm.className = 'card-name';
  nm.textContent = name;
  label.append(cb, nm);
  const out = document.createElement('div');
  out.className = 'card-out';
  out.textContent = '…';
  item.append(label, out);
  item.classList.toggle('unchecked', !cb.checked);
  parent.appendChild(item);
  cb.addEventListener('change', () => {
    if (cb.checked) auxDeselected.delete(key); else auxDeselected.add(key);
    item.classList.toggle('unchecked', !cb.checked);
    syncSelectAllLabel();
    invalidatePdf();
  });
  return renderSvg(doc)
    .then((svg) => { out.innerHTML = svg; })
    .catch((err) => { out.innerHTML = `<pre class="err">${err.message || err}</pre>`; });
}

// A selectable preview cell for one unit (datasheet group), appended to
// `parent`. Returns a promise that settles when its SVG is rendered.
function appendUnitCard(parent, { index, name }, token) {
  const item = document.createElement('div');
  item.className = 'card-item';
  const label = document.createElement('label');
  label.className = 'card-check';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = cardSelection.has(index);
  cb.dataset.idx = String(index);
  const nm = document.createElement('span');
  nm.className = 'card-name';
  nm.textContent = name;
  label.append(cb, nm);
  const out = document.createElement('div');
  out.className = 'card-out';
  out.textContent = '…';
  item.append(label, out);
  item.classList.toggle('unchecked', !cb.checked);
  parent.appendChild(item);
  cb.addEventListener('change', () => {
    if (cb.checked) cardSelection.add(index); else cardSelection.delete(index);
    item.classList.toggle('unchecked', !cb.checked);
    syncSelectAllLabel();
    invalidatePdf();
  });
  return renderSvg(currentRenderer.previewUnit(army, index, currentOptions))
    .then((svg) => { out.innerHTML = svg; })
    .catch((err) => { out.innerHTML = `<pre class="err">${err.message || err}</pre>`; });
}

function syncSelectAllLabel() {
  if (!army || !currentRenderer || !currentRenderer.perCardPreview) return;
  const units = currentRenderer.unitList(army);
  const aux = auxCards();
  const all = units.every((u) => cardSelection.has(u.index)) && aux.every((c) => !auxDeselected.has(c.key));
  const label = all ? 'Unselect all' : 'Select all';
  els.selectAll.title = label;
  els.selectAll.setAttribute('aria-label', label);
}

// Paper dimensions in points (Typst's SVG user units), for locating page breaks.
const PAGE_PT = {
  'us-letter': [612, 792],
  'half-letter': [396, 612],
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
};

// typst.ts returns one combined SVG for the whole document, so page boundaries
// aren't visually distinct. Overlay a dashed "Page N" separator at each break,
// positioned from the paper height (purely cosmetic — never touches the render).
function addSep(topPx, label) {
  const sep = document.createElement('div');
  sep.className = 'page-sep';
  sep.style.top = `${topPx}px`;
  sep.dataset.label = label;
  els.viewer.appendChild(sep);
}
function markPageBreaks() {
  els.viewer.querySelectorAll('.page-sep').forEach((e) => e.remove());
  if (els.viewer.classList.contains('cards')) return; // no page markers in card mode
  const svgs = [...els.viewer.querySelectorAll('svg')];
  const base = els.viewer.getBoundingClientRect().top - els.viewer.scrollTop;
  if (svgs.length > 1) {
    // One <svg> per page: a break at the top of each page after the first.
    for (let i = 1; i < svgs.length; i++) {
      addSep(svgs[i].getBoundingClientRect().top - base, `Page ${i + 1}`);
    }
  } else if (svgs.length === 1) {
    // One combined <svg>: split the rendered height by the page count, which we
    // get from the aspect ratio (unit-independent).
    const svg = svgs[0];
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const rect = svg.getBoundingClientRect();
    const [pw, ph] = PAGE_PT[settings.options.paper] || PAGE_PT['us-letter'];
    const pages = vb.length === 4 && vb[2]
      ? Math.max(1, Math.round((vb[3] / vb[2]) / (ph / pw)))
      : 1;
    for (let i = 1; i < pages; i++) {
      addSep(rect.top - base + (i * rect.height) / pages, `Page ${i + 1}`);
    }
  }
}
// Reposition markers when the preview width changes (scale depends on it).
let pageBreakTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(pageBreakTimer);
  pageBreakTimer = setTimeout(markPageBreaks, 150);
});

function setStatus(msg, isError = false) {
  els.status.textContent = msg;
  els.status.classList.toggle('error', isError);
}

// Fire an anonymous GoatCounter event (no-op on localhost, where the script
// isn't loaded, so local runs are never counted).
function track(path) {
  if (window.goatcounter && window.goatcounter.count) {
    window.goatcounter.count({ path, title: path, event: true });
  }
}

function slug(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// Build the renderer tabs + (hidden) option controls up front so they're ready
// when the first army is shown. The engine itself loads lazily on first showArmy().
buildRendererTabs();
buildOptions();
