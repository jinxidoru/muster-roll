// Game registry: every dataset the app can fetch, cache, and render. Each game
// is a Wahapedia-format CSV export (identical format — see src/wahapedia-csv.js)
// plus the builder that turns it into renderer-ready data. The web layer wraps
// each entry in a cache-backed store (web/csv-store.js), keyed by `id`.
//
// Adding a game = ONE entry here (+ its builder, + a forwarding route on the
// production pass-through worker for its `editionPath`). Nothing else changes.

import { buildWahapediaDB, USED_FILES as W40K_FILES } from './wahapedia-index.js';
import { buildSpearheadDB, USED_FILES as SPEARHEAD_FILES } from './aos-index.js';

export const GAMES = {
  w40k: {
    id: 'w40k',
    label: '40k Armies',
    editionPath: 'wh40k11ed', // wahapedia.ru/<editionPath> and the worker's /<editionPath> route
    devDir: 'wahapedia',      // local dev CSVs under data/<devDir>/ (fetch script target)
    files: W40K_FILES,        // CSV subset the builder parses (+ Last_update for sync)
    build: buildWahapediaDB,  // (filesMap) -> DB
    catalog: false,           // 40k: the user imports/pastes their own lists
  },
  spearhead: {
    id: 'spearhead',
    label: 'Spearhead',
    editionPath: 'aos4',
    devDir: 'aos',
    files: SPEARHEAD_FILES,
    build: buildSpearheadDB,
    catalog: true,            // Spearhead: a fixed, browsable catalog (no import)
  },
};

export const gameList = Object.values(GAMES);
export function gameById(id) { return GAMES[id] || null; }
