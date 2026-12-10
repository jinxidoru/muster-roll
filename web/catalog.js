// The AoS Spearhead catalogue: the Spearhead-mode landing view. A static,
// read-only browse of every Spearhead box (no import/paste/storage), grouped by
// faction. Built from the Wahapedia AoS data, which is synced on first visit.
//
// Each card has a favorite star; favorites collect into a "Favorites" section at
// the top and are persisted to localStorage (device-local; not Firebase-synced).

import { goSpearhead } from './router.js';
import { ensureDB } from './data.js';

const $ = (id) => document.getElementById(id);

const FAV_KEY = 'muster-roll/spearhead-favorites';
function loadFavs() {
  try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY)) || []); } catch { return new Set(); }
}
function saveFavs(set) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...set])); } catch { /* quota/ignore */ }
}

let els = null;
export function initCatalog() {
  els = { loading: $('catalog-loading'), status: $('catalog-status'), list: $('catalog-list') };
}

let spearheads = [];
let loaded = false;

// Load (syncing on first visit) and render the catalogue.
export async function showCatalog() {
  if (loaded) { renderAll(); return; }
  els.loading.hidden = false;
  els.list.hidden = true;
  els.status.hidden = true;
  const label = els.loading.querySelector('.list-loading-text');
  try {
    const db = await ensureDB('spearhead', (done, total) => {
      if (label) label.textContent = `Loading Spearhead data… (${done}/${total})`;
    });
    spearheads = db.spearheads();
    loaded = true;
    renderAll();
  } catch (err) {
    els.loading.hidden = true;
    els.status.hidden = false;
    els.status.classList.add('error');
    els.status.textContent = `Couldn't load Spearhead data: ${err.message}`;
  }
}

function renderAll() {
  els.loading.hidden = true;
  els.status.hidden = true;
  els.list.hidden = false;
  els.list.innerHTML = '';

  const favs = loadFavs();
  const faved = spearheads.filter((s) => favs.has(s.id));
  const rest = spearheads.filter((s) => !favs.has(s.id));

  // Favorites first (across factions, so each card names its faction).
  if (faved.length) {
    els.list.appendChild(group('★ Favorites', faved, { showFaction: true, favorites: true }));
  }

  // The rest, grouped by faction (preserving the DB's (faction, box) sort).
  const byFaction = new Map();
  for (const s of rest) {
    const g = byFaction.get(s.faction);
    if (g) g.push(s); else byFaction.set(s.faction, [s]);
  }
  for (const [faction, boxes] of byFaction) {
    els.list.appendChild(group(faction, boxes, { showFaction: false }));
  }
}

function group(title, boxes, opts) {
  const section = document.createElement('section');
  section.className = 'catalog-group' + (opts.favorites ? ' catalog-favorites' : '');
  const h = document.createElement('h3');
  h.className = 'catalog-faction';
  h.textContent = title;
  section.appendChild(h);

  const grid = document.createElement('div');
  grid.className = 'catalog-grid';
  for (const s of boxes) grid.appendChild(card(s, opts));
  section.appendChild(grid);
  return section;
}

function card(s, opts) {
  const fav = !!opts.favorites;
  const wrap = document.createElement('div');
  wrap.className = 'catalog-card';

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'catalog-open';
  open.addEventListener('click', () => goSpearhead(s.id));
  const name = document.createElement('div');
  name.className = 'catalog-box';
  name.textContent = s.box;
  const meta = document.createElement('div');
  meta.className = 'catalog-meta';
  const units = `${s.units.length} warscroll${s.units.length === 1 ? '' : 's'}`;
  meta.textContent = opts.showFaction ? `${s.faction} · ${units}` : units;
  open.append(name, meta);

  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'catalog-star' + (fav ? ' on' : '');
  star.textContent = fav ? '★' : '☆';
  star.title = fav ? 'Remove from favorites' : 'Add to favorites';
  star.setAttribute('aria-label', star.title);
  star.setAttribute('aria-pressed', String(fav));
  star.addEventListener('click', (e) => { e.stopPropagation(); toggleFav(s.id); });

  wrap.append(open, star);
  return wrap;
}

function toggleFav(id) {
  const favs = loadFavs();
  if (favs.has(id)) favs.delete(id); else favs.add(id);
  saveFavs(favs);
  renderAll();
}
