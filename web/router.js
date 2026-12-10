// Tiny hash router so the browser back/forward buttons move between the landing
// views (40k army manager, AoS Spearhead catalogue) and a list's print preview,
// and deep-link to a specific list/box.
//   #/                 -> { view: 'manager' }           (40k armies)
//   #/army/<id>        -> { view: 'army', id }           (40k preview)
//   #/spearhead        -> { view: 'catalog' }            (Spearhead browse)
//   #/spearhead/<id>   -> { view: 'spearhead', id }      (Spearhead preview)

export function parseRoute(hash = location.hash) {
  let m = /^#\/army\/(.+)$/.exec(hash);
  if (m) return { view: 'army', id: decodeURIComponent(m[1]) };
  m = /^#\/spearhead\/(.+)$/.exec(hash);
  if (m) return { view: 'spearhead', id: decodeURIComponent(m[1]) };
  if (/^#\/spearhead\/?$/.test(hash)) return { view: 'catalog' };
  return { view: 'manager' };
}

// Register a handler fired on load and on every hash change.
export function onRoute(handler) {
  const fire = () => handler(parseRoute());
  window.addEventListener('hashchange', fire);
  fire();
}

// Navigation helpers (push a new history entry).
export function goManager() { location.hash = '#/'; }
export function goArmy(id) { location.hash = `#/army/${encodeURIComponent(id)}`; }
export function goCatalog() { location.hash = '#/spearhead'; }
export function goSpearhead(id) { location.hash = `#/spearhead/${encodeURIComponent(id)}`; }
