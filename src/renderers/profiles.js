// Per-game render profiles. The renderers (standard.js, cards.js) are written
// against this profile so one codebase draws both 40k datasheets and AoS
// warscrolls: the profile supplies the divergent bits — the unit statline
// columns, the weapon-stat columns, faction accent colors, which keywords to
// surface, and (for games with no detachment/stratagem model) the list of
// rules sections to append. Everything else — layout, abilities, QR, tables —
// is game-agnostic and lives in the renderer.
//
// profileFor(army) picks by army.meta.game; absent/unknown -> 40k, so existing
// 40k army models (which set no `game`) render exactly as before.

import { accentFor as w40kAccentFor, paletteColorFor as w40kPaletteColorFor, FACTION_PALETTE as W40K_PALETTE } from './shared.js';

// --- 40k --------------------------------------------------------------------
export const W40K_PROFILE = {
  id: 'w40k',
  // Unit statline: { key = chars key, header = column label }, in table order.
  statCols: [
    { key: 'M', header: 'M' }, { key: 'T', header: 'T' }, { key: 'Sv', header: 'Sv' },
    { key: 'InSv', header: 'Inv' }, { key: 'W', header: 'W' }, { key: 'LD', header: 'Ld' },
    { key: 'OC', header: 'OC' },
  ],
  statlineKeys: ['M', 'T', 'Sv', 'InSv', 'W', 'LD', 'OC'],
  // Weapon table (after the name column): six stat columns + headers. `skill` is
  // 40k's single BS/WS column.
  weaponHeaders: ['Rng', 'A', 'BS/WS', 'S', 'AP', 'D'],
  weaponCells: (c) => {
    const range = c.Range && c.Range !== 'Melee' ? c.Range : '—';
    return [range, c.A || '—', c.BS || c.WS || '—', c.S || '—', c.AP || '—', c.D || '—'];
  },
  accentFor: w40kAccentFor,
  paletteColorFor: w40kPaletteColorFor,
  palette: W40K_PALETTE,
  subsetKeywordList: ['infantry', 'swarm', 'beast', 'monster', 'vehicle', 'psyker', 'character', 'fly', 'titanic', 'mounted'],
  // 40k keeps its own rules/enhancements/stratagems/glossary section code.
  extraSections: null,
};

// --- Age of Sigmar (Spearhead) ----------------------------------------------
// Dark, white-readable accents per AoS faction (substring match, longest first).
const AOS_COLORS = [
  { name: 'Stormcast Eternals', color: '#b8912b' },
  { name: 'Cities of Sigmar', color: '#2f5f8f' },
  { name: 'Lumineth Realm-lords', color: '#b08a2a' },
  { name: 'Daughters of Khaine', color: '#7a1830' },
  { name: 'Idoneth Deepkin', color: '#1f6b73' },
  { name: 'Fyreslayers', color: '#b5531f' },
  { name: 'Kharadron Overlords', color: '#2a6a7a' },
  { name: 'Sylvaneth', color: '#2f6b3a' },
  { name: 'Seraphon', color: '#1f6a84' },
  { name: 'Ossiarch Bonereapers', color: '#2f6b5a' },
  { name: 'Khazalite Holds', color: '#8a5a1f' }, // duardin / Cities sub
  { name: 'Blades of Khorne', color: '#8a1515' },
  { name: 'Disciples of Tzeentch', color: '#2f5aa0' },
  { name: 'Maggotkin of Nurgle', color: '#5a6a2a' },
  { name: 'Hedonites of Slaanesh', color: '#7a2b6b' },
  { name: 'Slaves to Darkness', color: '#4a2f5a' },
  { name: 'Beasts of Chaos', color: '#5a4a2a' },
  { name: 'Helsmiths of Hashut', color: '#7a3a1a' },
  { name: 'Skaven', color: '#5a6b2a' },
  { name: 'Flesh-eater Courts', color: '#6b2a2a' },
  { name: 'Nighthaunt', color: '#2f7a8a' },
  { name: 'Soulblight Gravelords', color: '#6b1f3a' },
  { name: 'Ogor Mawtribes', color: '#7a5a2a' },
  { name: 'Gloomspite Gitz', color: '#3a6b4a' },
  { name: 'Ironjawz', color: '#2f7a5a' },
  { name: 'Kruleboyz', color: '#3a6b2f' },
  { name: 'Orruk Warclans', color: '#2f7a5a' },
  { name: 'Bonesplitterz', color: '#4a7a3a' },
  { name: 'Sons of Behemat', color: '#6b5320' },
];
const AOS_DEFAULT = '#2b3a6b';
function aosAccentFor(faction) {
  const f = (faction || '').toLowerCase();
  const hit = AOS_COLORS.find((e) => f.includes(e.name.toLowerCase()));
  return hit ? hit.color : AOS_DEFAULT;
}
const AOS_PALETTE = AOS_COLORS.map(({ name, color }) => ({ name, color }));
function aosPaletteColorFor(faction) {
  const f = (faction || '').toLowerCase();
  const hit = AOS_PALETTE.find((e) => f.includes(e.name.toLowerCase()));
  return hit ? hit.color : null;
}

// Tidy a Faction_abilities subtype used as a section title: drop the " – <box>"
// suffix some boxes carry (e.g. "Enhancements – Epicurean Revellers").
function sectionTitle(sub) {
  return String(sub || 'Rules').replace(/\s*[–-]\s*[^–-]+$/, '').trim() || String(sub);
}

// AoS ability phases → a short tag label + a distinct (dark, white-readable)
// color, shown as a pill before the ability name. The `ability_phase` column
// carries these values.
const AOS_PHASE_TAGS = {
  'Start of Turn': { label: 'Start of Turn', color: '#4a5560' },
  'Hero Phase': { label: 'Hero', color: '#6b2b8f' },
  'Movement Phase': { label: 'Movement', color: '#2f7a3a' },
  'Shooting Phase': { label: 'Shooting', color: '#2f5aa0' },
  'Charge Phase': { label: 'Charge', color: '#c2611f' },
  'Combat Phase': { label: 'Combat', color: '#a51f2b' },
  'End of Turn': { label: 'End of Turn', color: '#4a5560' },
  'Defensive reaction': { label: 'Reaction', color: '#1f6b73' },
};
function aosAbilityTag(a) {
  const phase = ((a && a.phase) || '').trim();
  if (!phase) return null;
  return AOS_PHASE_TAGS[phase] || { label: phase.replace(/\s*Phase$/i, ''), color: '#555555' };
}

export const SPEARHEAD_PROFILE = {
  id: 'spearhead',
  statCols: [
    { key: 'Move', header: 'Move' }, { key: 'Health', header: 'Health' }, { key: 'Save', header: 'Save' },
    { key: 'Control', header: 'Control' }, { key: 'Ward', header: 'Ward' },
  ],
  statlineKeys: ['Move', 'Save', 'Control', 'Health', 'Ward'],
  weaponHeaders: ['Rng', 'A', 'Hit', 'Wnd', 'Rnd', 'Dmg'],
  weaponCells: (c) => {
    const range = c.Range && c.Range !== 'Melee' ? c.Range : '—';
    return [range, c.A || '—', c.Hit || '—', c.Wound || '—', c.Rend || '—', c.Damage || '—'];
  },
  accentFor: aosAccentFor,
  paletteColorFor: aosPaletteColorFor,
  palette: AOS_PALETTE,
  subsetKeywordList: ['hero', 'monster', 'infantry', 'cavalry', 'beast', 'war machine', 'wizard', 'priest', 'fly', 'ward'],
  // A colored phase pill shown before an ability name (null when no phase).
  abilityTag: aosAbilityTag,
  // AoS has no detachments/stratagems/glossary; its box rules (Battle Traits,
  // Regiment Abilities, Enhancements, lores) come from Faction_abilities and are
  // appended as plain rule sections. Returns [{ title, items:[{name,text}] }].
  extraSections(army) {
    const rules = army.boxRules || {};
    const order = ['Battle Traits', 'Regiment Abilities', 'Enhancements'];
    const keys = [
      ...order.filter((k) => rules[k]),
      ...Object.keys(rules).filter((k) => !order.includes(k)),
    ];
    return keys.map((k) => ({
      title: sectionTitle(k),
      items: (rules[k] || []).map((r) => ({ name: r.name, text: r.text })),
    }));
  },
};

const PROFILES = { w40k: W40K_PROFILE, spearhead: SPEARHEAD_PROFILE };

export function profileFor(army) {
  const g = army && army.meta && army.meta.game;
  return PROFILES[g] || W40K_PROFILE;
}
