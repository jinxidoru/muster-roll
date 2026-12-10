// Shared helpers for Typst-emitting renderers. Pure JS (browser-safe): no
// Node imports, no I/O — renderers return a Typst source string.

// Faction accent colors (header bar / borders). Chosen dark enough that white
// bold text stays readable on them. Matched case-insensitively; the first key
// found as a substring of the army's faction wins, else DEFAULT_ACCENT.
export const FACTION_COLORS = {
  orks: '#4c7a2c',                 // Goff green
  'imperial fists': '#c8102e',     // (their yellow is unreadable under white text)
  'blood angels': '#8f1a1a',
  'dark angels': '#1f3d2b',
  'space wolves': '#3a5566',
  ultramarines: '#1f3a6e',
  'grey knights': '#3b4a52',
  necrons: '#2f6b4f',
  aeldari: '#2b6b8f',
  drukhari: '#3a2b4f',
  tyranids: '#5a2b6b',
  "t'au empire": '#8a5a1f',
  tau: '#8a5a1f',
  'adepta sororitas': '#6b1f2b',
  'astra militarum': '#4a5230',
  'adeptus custodes': '#7a5a12',
  'adeptus mechanicus': '#7a1f1f',
  'chaos space marines': '#3f2b2b',
  'death guard': '#5a5f2a',
  'thousand sons': '#1f6b6b',
  'world eaters': '#7a1f1f',
  'leagues of votann': '#7a5a1f',
  'genestealer cults': '#6b2b5a',
};
export const DEFAULT_ACCENT = '#c8102e';

export function accentFor(faction) {
  const f = (faction || '').toLowerCase();
  if (FACTION_COLORS[f]) return FACTION_COLORS[f];
  for (const key of Object.keys(FACTION_COLORS)) {
    if (f.includes(key)) return FACTION_COLORS[key];
  }
  return DEFAULT_ACCENT;
}

// A palette of faction / sub-faction "true" colors for the card color picker.
// Cards use contrast-aware text, so light colors (e.g. Imperial Fists yellow)
// stay readable — unlike accentFor(), which is tuned for white-on-color headers.
// Ordered for the dropdown; longer/more-specific names first so substring
// matching prefers a chapter over its parent.
export const FACTION_PALETTE = [
  { name: 'Ultramarines', color: '#0d407f' },
  { name: 'Imperial Fists', color: '#f0c018' },
  { name: 'Crimson Fists', color: '#2b3a6b' },
  { name: 'Blood Angels', color: '#9a1115' },
  { name: 'Dark Angels', color: '#14432a' },
  { name: 'Space Wolves', color: '#5f7686' },
  { name: 'Salamanders', color: '#1c5b3a' },
  { name: 'Raven Guard', color: '#20242a' },
  { name: 'White Scars', color: '#c9ccce' },
  { name: 'Iron Hands', color: '#2b2f33' },
  { name: 'Black Templars', color: '#141414' },
  { name: 'Deathwatch', color: '#26292e' },
  { name: 'Grey Knights', color: '#49585f' },
  { name: 'Adeptus Custodes', color: '#b8912b' },
  { name: 'Adepta Sororitas', color: '#6b1f2b' },
  { name: 'Astra Militarum', color: '#4a5230' },
  { name: 'Adeptus Mechanicus', color: '#7a1f1f' },
  { name: 'Imperial Knights', color: '#3a3f57' },
  { name: 'Space Marines', color: '#0d407f' },
  { name: 'Death Guard', color: '#6b6f39' },
  { name: 'Thousand Sons', color: '#1f6b6b' },
  { name: "World Eaters", color: '#8a1a1a' },
  { name: "Emperor's Children", color: '#7a2b6b' },
  { name: 'Word Bearers', color: '#6b1f1f' },
  { name: 'Black Legion', color: '#1a1a1a' },
  { name: 'Chaos Knights', color: '#2b2b3a' },
  { name: 'Chaos Space Marines', color: '#3f2b2b' },
  { name: 'Chaos Daemons', color: '#5a2b2b' },
  { name: 'Orks', color: '#4c7a2c' },
  { name: 'Drukhari', color: '#3a2b4f' },
  { name: 'Aeldari', color: '#2b6b8f' },
  { name: 'Ynnari', color: '#4a2b5a' },
  { name: 'Necrons', color: '#2f6b4f' },
  { name: 'Tyranids', color: '#5a2b6b' },
  { name: 'Genestealer Cults', color: '#6b2b5a' },
  { name: "T'au Empire", color: '#8a5a1f' },
  { name: 'Leagues of Votann', color: '#7a5a1f' },
];

// The true palette color for a faction (substring match), or null if unknown.
export function paletteColorFor(faction) {
  const f = (faction || '').toLowerCase();
  const hit = FACTION_PALETTE.find((e) => f.includes(e.name.toLowerCase()));
  return hit ? hit.color : null;
}

// Accent resolution shared by all renderers: an explicit #hex from the color
// option wins, else the faction's true palette color, else the readability-tuned
// faction accent. Renderers that put white-on-accent text should pair this with
// a contrast-aware text color (see `onaccent` in the preambles).
export function resolveAccent(options, army, profile = null) {
  const a = options && options.accent;
  if (typeof a === 'string' && /^#[0-9a-fA-F]{6}$/.test(a)) return a;
  const faction = army && army.meta && army.meta.faction;
  const pal = (profile && profile.paletteColorFor) || paletteColorFor;
  const acc = (profile && profile.accentFor) || accentFor;
  return pal(faction) || acc(faction);
}

// --- roster/summary table helpers (shared by Standard + Cards summary) ------
// Unit keywords worth surfacing next to the name in the roster/summary tables.
export const SUBSET_KEYWORDS = [
  'infantry', 'swarm', 'beast', 'monster', 'vehicle', 'psyker',
  'character', 'fly', 'titanic', 'mounted',
];
export function subsetKeywords(keywords, list = SUBSET_KEYWORDS) {
  const seen = new Set();
  const out = [];
  for (const k of keywords || []) {
    const lc = String(k).toLowerCase();
    if (list.includes(lc) && !seen.has(lc)) { seen.add(lc); out.push(k); }
  }
  return out;
}

// Characteristics that make a profile a real statline (as opposed to, e.g., a
// Transport "Capacity" profile that carries only descriptive text).
const STATLINE_KEYS = ['M', 'T', 'Sv', 'InSv', 'W', 'LD', 'OC'];
function hasStatline(chars, keys = STATLINE_KEYS) {
  return keys.some((k) => String(chars[k] ?? '').trim() !== '');
}

// The main profile is the bulk trooper, whose name matches the unit (e.g.
// "Warbiker" for "Warbikers"); leader/variant profiles are secondary. Match
// exact, then singular, then name-is-a-prefix, else first. Alternate profiles
// whose characteristics are identical to the main profile (e.g. a "Warbiker
// Nob" statted the same as "Warbiker") are dropped — they add nothing to the
// list — as are duplicate alternates. Non-statline profiles (e.g. a Transport
// "Capacity" line) are dropped too: they'd otherwise show as an all-dashes row.
export function splitProfiles(u, statlineKeys = STATLINE_KEYS) {
  if (!u.stats || !u.stats.length) return { main: null, secondary: [] };
  const lines = u.stats.filter((s) => hasStatline(s.chars, statlineKeys));
  const pool = lines.length ? lines : u.stats; // fall back if nothing has stats
  const nameLc = u.name.toLowerCase();
  const singular = nameLc.replace(/s$/, '');
  const main =
    pool.find((s) => s.name.toLowerCase() === nameLc) ||
    pool.find((s) => s.name.toLowerCase() === singular) ||
    pool.find((s) => nameLc.startsWith(s.name.toLowerCase())) ||
    pool[0];
  const mainSig = JSON.stringify(main.chars);
  const seen = new Set([mainSig]);
  const secondary = [];
  for (const s of pool) {
    if (s === main) continue;
    const sig = JSON.stringify(s.chars);
    if (seen.has(sig)) continue; // identical to the main (or an earlier) profile
    seen.add(sig);
    secondary.push(s);
  }
  return { main, secondary };
}

// Group units that share a datasheet identity but differ only by enhancement
// into one entry, merging their enhancements. Units are identical in every
// other respect (name, models, stats, weapons, abilities, keywords) — parse.js
// has already collapsed fully-identical units (with a count), so this mainly
// merges enhancement variants of the same datasheet. Order is preserved.
export function datasheetGroups(units) {
  const map = new Map();
  const order = [];
  for (const u of units) {
    const sig = JSON.stringify({
      name: u.name, models: u.models, stats: u.stats,
      ranged: u.ranged, melee: u.melee, abilities: u.abilities,
      keywords: u.keywords, core: u.core, faction: u.faction,
    });
    const enh = u.enhancement ? [u.enhancement] : [];
    const g = map.get(sig);
    if (g) {
      g.count += u.count || 1;
      for (const e of enh) if (!g.enhancements.some((x) => x.name === e.name)) g.enhancements.push(e);
    } else {
      const ng = { unit: u, count: u.count || 1, enhancements: [...enh] };
      map.set(sig, ng);
      order.push(ng);
    }
  }
  return order;
}

// The army's stratagems to show, per options: detachment stratagems and/or the
// universal Core stratagems (army.coreStratagems). De-duplicated by name so a
// stratagem that is both never doubles. Detachment ones come first.
export function armyStratagems(army, { detachment = true, core = false } = {}) {
  const out = [];
  const seen = new Set();
  const add = (s) => { const k = String(s.name).toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(s); } };
  if (detachment) for (const s of army.stratagems || []) add(s);
  if (core) for (const s of army.coreStratagems || []) add(s);
  return out;
}

// Split a stratagem's body into labeled steps. A line beginning with an
// ALL-CAPS label + colon (WHEN: / TARGET: / EFFECT: / RESTRICTIONS: …) starts a
// new step; following unlabeled lines continue it. Returns [{ label, body }]
// (label '' for any leading unlabeled text). Shared by both renderers.
export function stratagemSteps(text) {
  const steps = [];
  let cur = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([A-Z][A-Z0-9'’/ -]{1,22}):\s*(.*)$/.exec(line);
    if (m) { cur = { label: m[1].trim(), body: m[2].trim() }; steps.push(cur); }
    else if (cur) { cur.body += (cur.body ? ' ' : '') + line; }
    else { cur = { label: '', body: line }; steps.push(cur); }
  }
  return steps;
}

// A stratagem's title line text: "Name (Phase)" or just "Name".
export function stratagemTitle(s) {
  return s.phase ? `${s.name} (${s.phase})` : s.name;
}

// Army-wide + detachment rules for the whole army, de-duplicated by name.
// parse.js attaches the collected rules to the first unit; older/other shapes
// may spread them across units, so scan them all. Returns [{ name, text }].
export function armyRules(army) {
  const seen = new Set();
  const out = [];
  for (const u of (army && army.units) || []) {
    for (const r of u.rules || []) {
      if (r && r.name && !seen.has(r.name)) { seen.add(r.name); out.push(r); }
    }
  }
  return out;
}

// Group units that render identically in a table (same name/models/points/
// stats), summing their counts.
export function rosterGroups(units) {
  const map = new Map();
  const order = [];
  for (const u of units) {
    const sig = JSON.stringify({ name: u.name, models: u.models, points: u.points, stats: u.stats });
    const g = map.get(sig);
    if (g) g.count += u.count || 1;
    else { const ng = { unit: u, count: u.count || 1 }; map.set(sig, ng); order.push(ng); }
  }
  return order;
}

// Clean rules/ability text: drop nbsp, strip the dataset's **/^^ markup, strip
// wrapping quotes, collapse whitespace.
export function clean(s) {
  return String(s ?? '')
    .replace(/ /g, ' ')
    .replace(/[\^*~]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim()
    // Keep a stat modifier glued to its single-letter characteristic so text
    // never wraps between the number and the letter (e.g. "+1 A", "-1 S", "+2 D").
    // Uses a non-breaking space; must be LAST — the whitespace steps above would
    // otherwise collapse it back to a normal space.
    .replace(/([+-]\d+) ([A-Za-z])(?![A-Za-z])/g, '$1 $2');
}

// Like clean(), but PRESERVES line structure: newlines survive (horizontal
// whitespace is still collapsed, blank-line runs capped at one). For the
// expanded-layout option, where bullet lines and paragraph breaks need to stay
// on their own lines instead of being flattened into one paragraph.
export function cleanMultiline(s) {
  return String(s ?? '')
    .replace(/ /g, ' ')          // nbsp -> normal space
    .replace(/[\^*~]/g, '')
    .replace(/[^\S\n]+/g, ' ')        // collapse spaces/tabs, but keep newlines
    .replace(/ *\n */g, '\n')         // trim spaces hugging a newline
    .replace(/\n{3,}/g, '\n\n')       // cap blank-line runs at one
    .trim()
    .replace(/^["'“”‘’]+/, '')
    .replace(/["'“”‘’]+$/, '')
    // Keep a stat modifier glued to its single-letter characteristic (see clean()).
    .replace(/([+-]\d+) ([A-Za-z])(?![A-Za-z])/g, '$1 $2');
}

// De-shout ALL-CAPS words (2+ letters) to Title Case; leave already-cased words
// and tokens like "D6" untouched (some catalogues author keywords in caps).
export function deShout(s) {
  return String(s ?? '').replace(/[A-Za-z]+/g, (w) =>
    /^[A-Z]{2,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w,
  );
}

// Format a weapon Keywords string: de-shout casing and turn the data's
// conditional shorthand "Lethal Hits: non-Monster/Vehicle" into the clearer
// "Lethal Hits (vs non-Monster/Vehicle)".
export function formatKeywords(raw) {
  const s = deShout(clean(raw));
  if (!s) return s;
  return s
    .split(',')
    .map((part) => {
      const t = part.trim();
      const i = t.indexOf(':');
      if (i === -1) return t;
      return `${t.slice(0, i).trim()} (vs ${t.slice(i + 1).trim()})`;
    })
    .join(', ');
}

// A Typst string LITERAL, e.g. `"foo"`. Use in code/argument positions
// (function args, table cells) where a bare string is a value.
export function ts(s) {
  return '"' + clean(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

// Text as MARKUP CONTENT via an evaluated string, e.g. `#"foo"`. Use inside
// `[ ... ]` blocks: a bare `"foo"` there renders its quote characters, but
// `#"foo"` evaluates to the string and renders the text without quotes.
export function mk(s) {
  return '#' + ts(s);
}

// A characteristic value, or null when blank.
export function statVal(chars, key) {
  const v = (chars[key] ?? '').trim();
  return v === '' ? null : v;
}

// --- "build your own" QR promo ---------------------------------------------
// Precomputed QR module matrix (29×29, ECC level M) for the app's public URL,
// https://jinxidoru.github.io/muster-roll/ . Kept as a constant so the renderers
// stay dependency-free and deterministic; drawn as plain filled boxes below,
// which renders identically on the CLI Typst and the older browser typst.ts
// (unlike inline-SVG/image decoding, whose API differs across versions).
// Regenerate with: node -e '…qrcode.create(url,{errorCorrectionLevel:"M"})…'.
export const QR_MATRIX = [
  '11111110100000111000001111111', '10000010010000000001101000001',
  '10111010011110101110001011101', '10111010101111110011001011101',
  '10111010100000111010001011101', '10000010100111001111101000001',
  '11111110101010101010101111111', '00000000100000010100100000000',
  '10001011101110010111011111001', '00111001010100110110001111111',
  '11000111010010111010110100001', '01100000100000001100001111011',
  '11011010001110101100110100010', '01111101100110111110001111111',
  '10011111010011110100101111101', '11000100111010110111111010011',
  '10100111011011100101110000010', '10101100101000111110001111011',
  '00010110100011111010000000101', '00111101100011010111100110011',
  '11111010111001001110111111001', '00000000111001111111100010001',
  '11111110111100010011101011101', '10000010001100101110100010011',
  '10111010110001101101111111001', '10111010010000011110110000001',
  '10111010010000010111000001111', '10000010000010010111111111011',
  '11111110101101001100101001010',
];

// Typst content for the QR alone: a white box (quiet zone) with dark modules at
// `sideMm` across. Call where content is expected.
export function qrCode(sideMm) {
  const rows = '(' + QR_MATRIX.map((r) => '"' + r + '"').join(', ') + ')';
  return `box(fill: white, inset: ${(sideMm * 0.12).toFixed(2)}mm)[#{
    let rows = ${rows}
    let n = rows.len()
    let m = ${sideMm}mm / n
    let cells = ()
    for row in rows { for ch in row.clusters() { cells.push(box(width: m, height: m, fill: if ch == "1" { black } else { white })) } }
    grid(columns: (m,) * n, rows: (m,) * n, ..cells)
  }]`;
}

// A compact "build your own" promo: the QR next to a short caption, in a bordered
// white card so it reads on any background. Returns Typst content.
export function qrPromo(sideMm = 16, caption = 'Build your own') {
  return `box(fill: white, radius: 1.5pt, inset: 3pt, stroke: 0.5pt + luma(205))[
    #grid(columns: (auto, auto), column-gutter: 5pt, align: horizon,
      ${qrCode(sideMm)},
      text(size: 6.5pt, fill: luma(55))[#text(weight: "bold")[${caption}]#linebreak()#text(size: 5.6pt, fill: luma(110))[jinxidoru.github.io/muster-roll]])
  ]`;
}

// Normalize an option that may arrive as a real boolean (checkbox) or a
// "true"/"false" string (persisted/query/CLI) to a boolean with a default.
export function bool(v, def) {
  if (v === undefined || v === null || v === '') return def;
  return v === true || v === 'true';
}
