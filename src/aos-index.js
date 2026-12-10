// Age of Sigmar "Spearhead" catalog builder: turn the Wahapedia AoS 4e CSV
// export into a STATIC list of Spearhead boxes, each a renderer-ready "army"
// (the same unit/army shape src/parse.js and src/wahapedia-index.js produce, so
// the renderers can consume it). Unlike 40k, there is no import / cross-
// reference / roster reconciliation — a Spearhead is a fixed set of warscrolls.
//
// Where the data lives (all in the aos4 export):
//   • a box = the set of Warscrolls whose `notes` = "Spearhead: <box name>"
//     (these are `virtual` Spearhead-specific unit profiles),
//   • a unit's stats/weapons/abilities/keywords = the Warscrolls* tables keyed
//     by warscroll id,
//   • a box's rules (Battle Traits / Enhancements / Regiment Abilities / lores)
//     = Faction_abilities rows whose `type_name` is the box name, grouped by
//     `subtype_name`.
//
// IP note: operates on Games Workshop IP mirrored by Wahapedia, on the user's
// device; never re-hosted. See src/wahapedia-csv.js.

import { parseCsv, groupBy, htmlToText } from './wahapedia-csv.js';

// The CSV subset this builder parses (the store fetches these + Last_update).
export const USED_FILES = [
  'Factions', 'Warscrolls', 'Warscrolls_weapons',
  'Warscrolls_abilities', 'Warscrolls_keywords', 'Faction_abilities',
];

// Normalise a box name so a Warscrolls `notes` tag joins to a Faction_abilities
// `type_name`: lowercased, trailing "<br>…" note text dropped, en/em dashes and
// curly apostrophes folded, whitespace collapsed.
function boxKey(s) {
  return String(s ?? '')
    .replace(/<br\s*\/?>[\s\S]*$/i, '')
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function slug(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const num = (v) => { const n = Number(String(v ?? '').trim()); return Number.isFinite(n) && v !== '' ? n : null; };
const push = (map, key, val) => { const l = map.get(key); if (l) l.push(val); else map.set(key, [val]); };

export function buildSpearheadDB(files) {
  const rows = (n) => parseCsv(files[n] || '');
  const factions = rows('Factions');
  const warscrolls = rows('Warscrolls');
  const weaponsByWs = groupBy(rows('Warscrolls_weapons'), 'warscroll_id');
  const abilitiesByWs = groupBy(rows('Warscrolls_abilities'), 'warscroll_id');
  const keywordsByWs = groupBy(rows('Warscrolls_keywords'), 'warscroll_id');

  const factionName = new Map(factions.map((f) => [f.id, f.name]));

  // Box rules: Faction_abilities grouped by normalised type_name (box name).
  const rulesByBox = new Map();
  for (const r of rows('Faction_abilities')) {
    const k = boxKey(r.type_name);
    if (k) push(rulesByBox, k, r);
  }

  // One warscroll row -> a renderer-ready unit (army-model shape, AoS stats).
  function unitFromWarscroll(w) {
    const ranged = [];
    const melee = [];
    for (const g of weaponsByWs.get(w.id) || []) {
      const entry = {
        name: g.name,
        chars: {
          Range: g.Rng || '', A: g.Atk, Hit: g.Hit, Wound: g.Wnd, Rend: g.Rnd, Damage: g.Dmg,
          // The abilities column is HTML (e.g. Anti-<span class="kwb">WIZARD</span>);
          // strip tags so the keyword cell shows plain "Anti-WIZARD (+1 Rend)".
          Keywords: htmlToText(g.abilities || ''),
        },
      };
      if (/ranged/i.test(g.type)) ranged.push(entry); else melee.push(entry);
    }
    const abilities = (abilitiesByWs.get(w.id) || []).map((a) => ({
      name: a.name,
      text: htmlToText(a.description),
      phase: a.ability_phase || '',
      kind: a.ability_type || '',
      condition: a.condition || '',
      cost: a.points || '',
      costType: a.points_type || '',
    }));
    const kwRows = keywordsByWs.get(w.id) || [];
    return {
      name: w.name,
      entryType: 'unit',
      stats: [{
        name: w.name,
        type: 'Unit',
        chars: { Move: w.Move, Save: w.Save, Control: w.Control, Health: w.Health, Ward: w.Ward },
      }],
      ranged,
      melee,
      abilities,
      core: [],
      faction: [],
      rules: [],
      keywords: kwRows.map((k) => k.keyword),
      factions: kwRows.filter((k) => k.is_faction_keyword === 'true').map((k) => k.keyword),
      points: num(w.Cost),
      models: num(w.UnitSize) || 1,
      role: w.role || '',
      attach: [],
      note: '',
      count: 1,
      description: htmlToText(w.description || ''),
    };
  }

  // Group a box's Faction_abilities rows by subtype (Battle Traits, Enhancements,
  // Regiment Abilities, Spell/Prayer/Manifestation Lore, …).
  function rulesFor(key) {
    const bySub = new Map();
    for (const r of rulesByBox.get(key) || []) {
      push(bySub, r.subtype_name || 'Rules', {
        name: r.name,
        text: htmlToText(r.description),
        phase: r.ability_phase || '',
        condition: r.condition || '',
        points: r.points || '',
        pointsType: r.points_type || '',
      });
    }
    return Object.fromEntries(bySub);
  }

  // Group spearhead warscrolls into boxes.
  const boxes = new Map();
  for (const w of warscrolls) {
    const m = /^Spearhead:\s*(.+)$/i.exec((w.notes || '').trim());
    if (!m) continue;
    const boxName = m[1].replace(/<br\s*\/?>[\s\S]*$/i, '').trim();
    const key = boxKey(boxName);
    let b = boxes.get(key);
    if (!b) {
      b = { key, box: boxName, factionId: w.faction_id, faction: factionName.get(w.faction_id) || w.faction_id, units: [] };
      boxes.set(key, b);
    }
    b.units.push(unitFromWarscroll(w));
  }

  const spearheads = [...boxes.values()]
    .map((b) => ({
      id: slug(`${b.faction}-${b.box}`),
      faction: b.faction,
      factionId: b.factionId,
      box: b.box,
      units: b.units,
      rules: rulesFor(b.key),
    }))
    .sort((a, b) => a.faction.localeCompare(b.faction) || a.box.localeCompare(b.box));

  return {
    spearheads: () => spearheads,
    spearheadById: (id) => spearheads.find((s) => s.id === id) || null,
    factionNameById: factionName,
    counts: { spearheads: spearheads.length, warscrolls: warscrolls.length },
  };
}

// Adapt one spearhead (from spearheads()) into the renderer-ready army model the
// renderers consume. meta.game='spearhead' selects the AoS render profile; the
// box rules ride on `boxRules` (read by the profile's extraSections). The 40k
// section fields are left empty so the 40k renderer's own section code is inert.
export function spearheadToArmy(sh) {
  return {
    meta: {
      name: sh.box,
      faction: sh.faction,
      detachment: '',
      battleSize: 'Spearhead',
      points: null,
      game: 'spearhead',
    },
    units: sh.units,
    boxRules: sh.rules,
    enhancements: [],
    enhancementPool: [],
    stratagems: [],
    coreStratagems: [],
    glossary: {},
    coreGlossary: {},
    warnings: [],
  };
}
