// The AoS Spearhead catalogue: the Spearhead-mode landing view. A static,
// read-only browse of every Spearhead box (no import/paste/storage), grouped by
// faction. Built from the Wahapedia AoS data, which is synced on first visit.

import { goSpearhead } from './router.js';
import { ensureDB } from './data.js';

const $ = (id) => document.getElementById(id);

let els = null;
export function initCatalog() {
  els = { loading: $('catalog-loading'), status: $('catalog-status'), list: $('catalog-list') };
}

let built = false;
// Load (syncing on first visit) and render the catalogue. Safe to call on every
// visit to the view; it only rebuilds the DOM once.
export async function showCatalog() {
  if (built) return;
  els.loading.hidden = false;
  els.list.hidden = true;
  els.status.hidden = true;
  const label = els.loading.querySelector('.list-loading-text');
  try {
    const db = await ensureDB('spearhead', (done, total) => {
      if (label) label.textContent = `Loading Spearhead data… (${done}/${total})`;
    });
    render(db.spearheads());
  } catch (err) {
    els.loading.hidden = true;
    els.status.hidden = false;
    els.status.classList.add('error');
    els.status.textContent = `Couldn't load Spearhead data: ${err.message}`;
  }
}

function render(spearheads) {
  built = true;
  els.loading.hidden = true;
  els.status.hidden = true;
  els.list.hidden = false;
  els.list.innerHTML = '';

  // Group by faction, preserving the DB's (faction, box) sort.
  const byFaction = new Map();
  for (const s of spearheads) {
    const g = byFaction.get(s.faction);
    if (g) g.push(s); else byFaction.set(s.faction, [s]);
  }

  for (const [faction, boxes] of byFaction) {
    const group = document.createElement('section');
    group.className = 'catalog-group';
    const h = document.createElement('h3');
    h.className = 'catalog-faction';
    h.textContent = faction;
    group.appendChild(h);

    const grid = document.createElement('div');
    grid.className = 'catalog-grid';
    for (const s of boxes) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'catalog-card';
      card.addEventListener('click', () => goSpearhead(s.id));
      const name = document.createElement('div');
      name.className = 'catalog-box';
      name.textContent = s.box;
      const meta = document.createElement('div');
      meta.className = 'catalog-meta';
      meta.textContent = `${s.units.length} warscroll${s.units.length === 1 ? '' : 's'}`;
      card.append(name, meta);
      grid.appendChild(card);
    }
    group.appendChild(grid);
    els.list.appendChild(group);
  }
}
