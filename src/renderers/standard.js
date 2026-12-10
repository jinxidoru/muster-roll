// "Standard" renderer — a dense whole-army quick-reference on US Letter.
// render(army, options) -> Typst source string. Pure/browser-safe.

import {
  clean, cleanMultiline, formatKeywords, ts, mk, statVal, bool, armyRules,
  splitProfiles, rosterGroups, subsetKeywords, datasheetGroups, resolveAccent,
  stratagemSteps, stratagemTitle, qrCode,
} from './shared.js';
import { profileFor } from './profiles.js';
// The optional "summary cards" final page reuses the Cards renderer's army-
// summary card, laid out in a self-contained scope (see summaryCardsBlock).
import { summaryCardsBlock } from './cards-lib.js';

// Typst preamble (page/style + helper functions). `accent` is the faction color,
// `paper` a Typst paper name (e.g. "us-letter", "a4").
function preamble(accent, paper) {
  return `#let accent = rgb("${accent}")
#set page(paper: "${paper}", margin: (x: 9mm, y: 8mm))
#set text(font: ("Arimo", "Helvetica Neue", "Arial"), size: 7.6pt)
#set par(leading: 0.42em)
#let ink = rgb("#1a1a1a")
#let faint = luma(150)
#let band = luma(238)
// Readable text color on the accent: dark on light accents (e.g. yellow), else white.
#let onaccent = {
  let c = accent.components()
  let lum = 0.299 * (c.at(0) / 100%) + 0.587 * (c.at(1) / 100%) + 0.114 * (c.at(2) / 100%)
  if lum > 0.62 { rgb("#1a1a1a") } else { white }
}
#set table(inset: (x: 4pt, y: 2.2pt), stroke: 0.3pt + luma(200))
#let hc(body) = table.cell(fill: accent, text(fill: onaccent, weight: "bold", size: 7pt, body))
// Weapon-kind marker locked into a fixed box so the glyph never changes row
// height; dy nudges the glyph vertically (crosshair sits a touch high).
#let ico(g, dy: 0pt) = box(width: 9pt, height: 0.85em, align(center + horizon, move(dy: dy, text(size: 8pt, g))))
#let sheettitle(name, sub) = {
  block(width: 100%, fill: accent, inset: (x: 6pt, y: 5pt), radius: 2pt)[
    #text(fill: onaccent, weight: "bold", size: 13pt, name)
    #h(1fr)
    #text(fill: onaccent, size: 8pt, sub)
  ]
  v(2pt)
}
// sticky: a section header is never left as the last thing on a page — it moves
// to the next page to stay with the first of its content.
#let section(title) = {
  v(4pt)
  block(width: 100%, sticky: true, fill: band, inset: (x: 5pt, y: 3pt), radius: 1.5pt)[
    #text(weight: "bold", size: 9pt, fill: ink, upper(title))
  ]
  v(2pt)
}
#let unitband(name, meta) = {
  block(width: 100%, below: 3pt, inset: (x: 4pt, y: 2.5pt), fill: luma(248), stroke: (bottom: 0.6pt + accent))[
    #grid(
      columns: (auto, 1fr), column-gutter: 16pt, align: top,
      text(weight: "bold", size: 8.5pt, name),
      align(right, text(size: 7pt, fill: faint, meta)),
    )
  ]
}
`;
}

function statCells(chars, profile) {
  return profile.statCols.map(({ key }) => ts(statVal(chars, key) || '—'));
}

// Unit name cell: bold name (+ model count in parens), then any surfaced subset
// keywords after an em-dash in a lighter color.
function unitNameCell(u, profile) {
  const models = u.models > 1 ? ` (${u.models})` : '';
  const kw = subsetKeywords(u.keywords || [], profile.subsetKeywordList);
  const tail = kw.length ? ` #text(fill: luma(130))[— ${mk(kw.join(', ').toUpperCase())}]` : '';
  return `[#text(weight: "bold")[${mk(u.name + models)}]${tail}]`;
}

// `opts`: { showPoints, showCount }. showCount adds a leading quantity column
// (only when some unit is present in multiples). The stat columns come from the
// game profile (40k M/T/Sv/Inv/W/Ld/OC vs AoS Move/Health/Save/Control/Ward).
function rosterTable(units, opts = {}, profile) {
  const statKeys = profile.statCols.map((s) => s.key);
  const groups = rosterGroups(units);
  const showCount = groups.some((g) => g.count > 1);
  const showPoints = opts.showPoints !== false;
  const rows = [];
  for (const g of groups) {
    const u = g.unit;
    const { main, secondary } = splitProfiles(u, profile.statlineKeys);
    const chars = main ? main.chars : {};
    rows.push([
      ...(showCount ? [ts(String(g.count))] : []),
      unitNameCell(u, profile),
      ...statCells(chars, profile),
      ...(showPoints ? [u.points == null ? ts('—') : ts(String(u.points))] : []),
    ].join(', '));

    // Secondary profiles: indented, italic/faint, no count/points. A stat that
    // DIFFERS from the main profile is printed in the main (black) color so the
    // difference stands out against its faint, matching siblings.
    for (const s of secondary) {
      rows.push([
        ...(showCount ? [ts('')] : []),
        `[#h(1em)#text(fill: luma(110), style: "italic")[${mk(s.name)}]]`,
        ...statKeys.map((k) => {
          const v = statVal(s.chars, k) || '—';
          const same = v === (statVal(chars, k) || '—');
          return same ? `[#text(fill: luma(110))[${mk(v)}]]` : `[${mk(v)}]`;
        }),
        ...(showPoints ? [ts('')] : []),
      ].join(', '));
    }
  }

  const statHeaders = profile.statCols.map((s) => s.header);
  const cols = [
    ...(showCount ? ['#'] : []), 'Unit', ...statHeaders,
    ...(showPoints ? ['Pts'] : []),
  ];
  const colSpec = [
    ...(showCount ? ['auto'] : []), '1fr', ...statHeaders.map(() => 'auto'),
    ...(showPoints ? ['auto'] : []),
  ];
  const align = [
    ...(showCount ? ['center'] : []), 'left', ...statHeaders.map(() => 'center'),
    ...(showPoints ? ['center'] : []),
  ];
  // '#' is special in Typst markup — escape it in the count-column header.
  const header = cols.map((c) => `hc[${c === '#' ? '\\#' : c}]`).join(', ');
  return (
    `#table(\n` +
    `  columns: (${colSpec.join(', ')}),\n` +
    `  align: (${align.join(', ')}),\n` +
    `  fill: (_, r) => if r != 0 and calc.odd(r) { rgb("#f2f2f2") },\n` +
    `  ${header},\n` +
    rows.map((r) => `  ${r},`).join('\n') +
    `\n)\n`
  );
}

// A weapon name ending in one or more "(…)" groups — e.g. an Ork weapon-mode
// qualifier like "Shokk Attack Gun (More Dakka)", or the doubled "Busta Rokkit
// Launcha - Hunter (Hunter: MONSTER/VEHICLE) (More Dakka)" — drops those trailing
// groups onto their own line under the name as grey subtitle text (same size as
// the name, parentheses kept). All trailing groups move; parens mid-name stay.
function weaponNameCell(name) {
  const m = /^(.+?)\s*((?:\([^()]+\)\s*)+)$/.exec(String(name));
  if (!m) return ts(name);
  return `[${mk(m[1])}#linebreak()#text(fill: luma(130))[${mk(m[2].trim())}]]`;
}

function weaponTable(u, opts = {}, profile) {
  const all = [
    ...u.ranged.map((w) => ({ ...w, kind: 'R' })),
    ...u.melee.map((w) => ({ ...w, kind: 'M' })),
  ];
  if (!all.length) return '';
  const rows = all.map((w) => {
    const c = w.chars;
    let kw = formatKeywords(c.Keywords || '');
    if (opts.weaponKeywordsCaps && kw) kw = kw.toUpperCase();
    const marker = w.kind === 'R' ? 'ico("⌖", dy: -0.5pt)' : 'ico("⚔")';
    return [
      marker,
      weaponNameCell(w.name),
      // Six game-specific stat cells (40k Rng/A/BS-WS/S/AP/D vs AoS Rng/A/Hit/Wnd/Rnd/Dmg).
      ...profile.weaponCells(c).map((v) => ts(v || '—')),
      // Keywords at 7pt — matching the unit keyword line's size, which is a touch
      // smaller than the 7.6pt weapon-stat cells.
      `[#text(size: 7pt)[${mk(kw || '—')}]]`,
    ].join(', ');
  });
  const header = ['', 'Weapon', ...profile.weaponHeaders, 'Keywords']
    .map((h) => `hc[${h}]`)
    .join(', ');
  // With headers off, there's no header row: shade even rows so the first data
  // row stays clear, and pull the table up tight against the unit-name band.
  const headerless = opts.weaponHeaders === false;
  const fill = headerless
    ? `  fill: (_, r) => if calc.even(r) and r != 0 { rgb("#f2f2f2") },\n`
    : `  fill: (_, r) => if r != 0 and calc.odd(r) { rgb("#f2f2f2") },\n`;
  const table =
    `#table(\n` +
    `  columns: (auto, 1fr, auto, auto, auto, auto, auto, auto, 1.3fr),\n` +
    `  align: (center, left, center, center, center, center, center, center, left),\n` +
    fill +
    (headerless ? '' : `  ${header},\n`) +
    rows.map((r) => `  ${r},`).join('\n') +
    `\n)\n`;
  // Tuck the table up close under the unit-name band (headerless already sat
  // tight at 2pt; the header case used the default block gap, which was large).
  return `#block(above: ${headerless ? 2 : 3}pt, breakable: false)[\n${table}]\n`;
}

// Abilities inline: bold Name — text, no surrounding quotes, faint pipe between.
const ABIL_SEP = '  #text(fill: luma(180))[|]  ';

// Split rendered detail snippets into two roughly equal-height columns. Typst's
// #columns() doesn't balance inside a non-breakable block (it fills column one
// down the whole page), so we split by hand. This is a PREFIX split — left gets
// items[0..k], right gets the rest — so each column keeps the original order
// (which matters for the alphabetical glossary); k is chosen so the left column
// holds about half the total text (approximated by rendered snippet length).
function splitBalanced(items) {
  const weights = items.map((s) => s.length);
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  let k = items.length;
  for (let i = 0; i < items.length; i++) {
    if (acc + weights[i] >= total / 2) {
      // The midpoint falls inside item i: keep it on the left if that lands
      // closer to half than stopping before it would, else start the right here.
      const over = acc + weights[i] - total / 2;
      const under = total / 2 - acc;
      k = over < under ? i + 1 : i;
      break;
    }
    acc += weights[i];
  }
  k = Math.min(Math.max(k, 1), items.length); // always leave at least one on the left
  return [items.slice(0, k), items.slice(k)];
}
// A small colored phase pill shown before an ability name (AoS; the profile
// returns null when the ability has no phase, so 40k is unaffected).
function phasePill(a, profile) {
  const tag = profile && profile.abilityTag ? profile.abilityTag(a) : null;
  if (!tag) return '';
  return `#box(fill: rgb("${tag.color}"), inset: (x: 4pt, y: 1.6pt), radius: 2pt, baseline: 0.9pt, text(fill: white, size: 6pt, weight: "bold")[${mk(tag.label.toUpperCase())}])#h(3pt)`;
}
function abilityItem(a, profile) {
  const t = clean(a.text);
  const name = `${phasePill(a, profile)}#text(weight: "bold")[${mk(a.name)}]`;
  return t ? `${name} — ${mk(t)}` : name;
}

// Expanded body text (the "Expanded ability layout" option): structure the rule
// text instead of flattening it — runs of "• " lines become a tight bulleted
// list; blank lines become paragraph breaks; other line breaks are kept. Returns
// Typst markup content for use inside a `[ … ]` block (uses the preamble's
// `accent` for the bullet glyph). Empty string when there's no text.
function richText(raw) {
  const text = cleanMultiline(raw);
  if (!text) return '';
  const blocks = [];
  let para = [];
  let bullets = [];
  const flushPara = () => {
    if (para.length) { blocks.push(para.map((l) => mk(l)).join('#linebreak()')); para = []; }
  };
  const flushBullets = () => {
    if (!bullets.length) return;
    const lis = bullets.map((b) => `[${mk(b)}]`).join(',\n  ');
    blocks.push(`#list(marker: text(fill: accent)[•], indent: 1pt, body-indent: 4pt, spacing: 3pt,\n  ${lis})`);
    bullets = [];
  };
  for (const ln of text.split('\n')) {
    const t = ln.trim();
    if (!t) { flushPara(); flushBullets(); continue; }
    const m = /^•\s*(.*)$/.exec(t);
    if (m) { flushPara(); bullets.push(m[1]); }
    else { flushBullets(); para.push(t); }
  }
  flushPara();
  flushBullets();
  // Blank line between blocks → a Typst paragraph break (the extra breathing room).
  return blocks.join('\n\n');
}

// An ability as an expanded block: optional phase pill, bold name, then body.
function abilityItemExpanded(a, profile) {
  const body = richText(a.text);
  const name = `${phasePill(a, profile)}#text(weight: "bold")[${mk(a.name)}]`;
  return body ? `${name} — ${body}` : name;
}

// A compact statline table for one unit, shown on its own datasheet when the
// "stats on warscroll" option is on. Uses the game profile's stat columns and
// the main profile (alternate profiles stay in the top summary table).
function statStrip(u, profile) {
  const { main } = splitProfiles(u, profile.statlineKeys);
  if (!main) return '';
  const headers = profile.statCols.map((s) => `hc[${s.header}]`).join(', ');
  const cells = profile.statCols.map((s) => ts(statVal(main.chars, s.key) || '—')).join(', ');
  const cols = profile.statCols.map(() => 'auto').join(', ');
  return `#block(above: 2pt, below: 3pt, breakable: false)[#table(\n` +
    `  columns: (${cols}), align: center,\n  ${headers},\n  ${cells},\n)]`;
}

function unitDetail(u, opts = {}, profile) {
  const parts = [];
  const twoCol = opts.detailsTwoColumn === true;
  const expanded = opts.expandedRules === true;

  // Title meta: model count and keywords (UPPERCASE); points/unit-count omitted.
  const meta = [];
  if (u.models > 1) meta.push(`${u.models} models`);
  if (u.keywords.length) meta.push(u.keywords.join(', ').toUpperCase());
  parts.push(`#unitband(${ts(u.name)}, ${ts(meta.join('  ·  '))})`);

  // Optional per-unit statline (AoS "stats on warscroll"); otherwise the
  // statlines live only in the top summary table.
  if (opts.statsOnWarscroll) {
    const strip = statStrip(u, profile);
    if (strip) parts.push(strip);
  }

  const wt = weaponTable(u, opts, profile);
  if (wt) parts.push(wt.trimEnd());

  // Everything below the weapon list (core/faction, abilities, enhancements) is
  // collected here so the two-column option can wrap it as one balanced block.
  const below = [];

  // Core / Faction ability keywords. Either on their own compact line (default)
  // or folded into the front of the abilities line as "*Core* — …".
  const cf = [];
  if (u.core && u.core.length) cf.push({ label: 'Core', vals: u.core });
  if (u.faction && u.faction.length) cf.push({ label: 'Faction', vals: u.faction });
  const inAbilities = opts.coreFactionInAbilities === true;

  if (!inAbilities && cf.length) {
    const line = cf
      .map(({ label, vals }) => `#text(weight: "bold")[${label}: ] ${mk(vals.join(', '))}`)
      .join('    #text(fill: luma(180))[·]    ');
    below.push(`#text(size: 6.6pt, fill: luma(70))[${line}]`);
  }

  const cfItems = inAbilities
    ? cf.map(({ label, vals }) => `#text(weight: "bold")[${label}] — ${mk(vals.join(', '))}`)
    : [];
  const mkAbility = expanded ? abilityItemExpanded : abilityItem;
  const abilItems = u.abilities.map((a) => mkAbility(a, profile));
  // Transport capacity is a non-statline profile (dropped from the stat table by
  // splitProfiles); surface it here as a "Transport" ability instead.
  const cap = (u.stats || []).find((s) => s.chars && s.chars.Capacity);
  if (cap) abilItems.push(mkAbility({ name: 'Transport', text: cap.chars.Capacity }, profile));
  if (twoCol || expanded) {
    // Two-column (or expanded): Core + Faction share one line; each ability then
    // gets its own paragraph — so the columns break cleanly between items, and
    // so an expanded ability's bullets/paragraphs aren't run together by the
    // pipe separators the single-column layout uses.
    if (cfItems.length) below.push(`#text(size: 6.9pt)[${cfItems.join(ABIL_SEP)}]`);
    for (const it of abilItems) below.push(`#text(size: 6.9pt)[${it}]`);
  } else {
    // Single-column: the compact pipe-separated line as before.
    const items = [...cfItems, ...abilItems];
    if (items.length) below.push(`#text(size: 6.9pt)[${items.join(ABIL_SEP)}]`);
  }
  // Enhancements: the coalesced list (units differing only by enhancement share
  // one datasheet), else this unit's single enhancement.
  const enhancements = opts.enhancements || (u.enhancement ? [u.enhancement] : []);
  for (const e of enhancements) {
    below.push(`#text(size: 6.9pt)[#text(weight: "bold")[Enhancement — ${mk(e.name)} (${e.points} pts) — ] ${mk(clean(e.text || ''))}]`);
  }
  if (u.enhancementMissing) {
    below.push(`#text(size: 6.9pt, fill: red)[Enhancement not found: ${mk(u.enhancementMissing)}]`);
  }

  if (below.length) {
    if (twoCol) {
      const [left, right] = splitBalanced(below);
      parts.push(
        `#grid(columns: (1fr, 1fr), column-gutter: 14pt, align: top,\n` +
        `  [\n${left.join('\n\n')}\n],\n` +
        `  [\n${right.join('\n\n')}\n],\n)`,
      );
    } else {
      parts.push(...below);
    }
  }

  // Keep each datasheet whole: never split a unit across a page boundary.
  return `#block(breakable: false, width: 100%)[\n${parts.join('\n\n')}\n]\n#v(3pt)\n\n`;
}

// Typst paper names. "us-statement" is 5.5×8.5in = Half Letter (half of US
// Letter), the US analogue of A5.
const PAPERS = { 'us-letter': 'us-letter', 'half-letter': 'us-statement', a4: 'a4', a5: 'a5' };

// Reduce a keyword token to a base name for matching against glossary keys:
// drop conditional (":…"), a trailing value ("1", "4+", "D3"), and any subtype
// after a hyphen ("Anti-infantry" -> "anti", "Close-quarters" -> "close").
function kwBase(s) {
  return String(s || '')
    .replace(/ /g, ' ')
    .toLowerCase()
    .split(':')[0]
    .replace(/\s+(d?\d+\+?|\d\+)$/, '')
    .split('-')[0]
    .trim();
}

// Emit a list of pre-rendered item snippets as a section body. Two-column uses a
// hand-balanced grid rather than Typst's #columns (which fills the first column
// top-to-bottom instead of balancing, leaving short sections lopsided). A grid
// row still breaks across pages, so a long section (e.g. the glossary) paginates.
// Each item is wrapped in a non-breakable block so a page break between columns
// never splits an item mid-rule — an item that won't fit moves whole to the next
// page instead. (spacing:0.6em keeps the inter-item gap close to paragraph flow.)
function sectionList(items, twoCol) {
  if (!twoCol) return items.map((it) => `${it}\n\n`).join('');
  const cell = (arr) => arr.map((it) => `#block(breakable: false, spacing: 0.6em)[${it}]`).join('\n');
  const [left, right] = splitBalanced(items);
  return (
    `#grid(columns: (1fr, 1fr), column-gutter: 14pt, align: top,\n` +
    `  [\n${cell(left)}\n],\n` +
    `  [\n${cell(right)}\n],\n)\n\n`
  );
}

// Stratagem as a titled block: "Name (Phase)" with the CP cost right-justified,
// then each WHEN/TARGET/EFFECT step as a hanging-indent bullet. The title sits
// a small gap above the first bullet; trailing space separates one stratagem
// from the next.
function stratagemStepItem(s) {
  const title = stratagemTitle(s);
  const header =
    `#block(below: 3pt)[#grid(columns: (1fr, auto), column-gutter: 6pt, align: (left + bottom, right + bottom),\n` +
    `  text(weight: "bold", ${ts(title)}),\n` +
    `  text(weight: "bold", fill: accent, ${ts(`${s.cp}CP`)}))]`;
  const lis = stratagemSteps(s.text).map((st) => {
    const body = mk(clean(st.body));
    return st.label ? `[#text(weight: "bold")[${mk(st.label)}:] ${body}]` : `[${body}]`;
  });
  const list = lis.length
    ? `#block(above: 3pt)[#list(marker: text(fill: accent)[•], indent: 1pt, body-indent: 4pt, spacing: 2.6pt,\n  ${lis.join(',\n  ')})]`
    : '';
  return `#text(size: 7pt)[${header}\n${list}]\n#v(6pt)`;
}

function render(army, options = {}) {
  const profile = profileFor(army);
  const accent = resolveAccent(options, army, profile);
  const paper = PAPERS[options.paper] || 'us-letter';
  const opts = {
    weaponHeaders: bool(options.weaponHeaders, true),
    weaponKeywordsCaps: true, // weapon keywords are always ALL CAPS now (no longer an option)
    coreFactionInAbilities: bool(options.coreFactionInAbilities, true),
    detailsTwoColumn: true, // running text is always two-column now (no longer an option)
    expandedRules: bool(options.expandedRules, true),
    pageNumbers: bool(options.pageNumbers, true),
    showStratagems: bool(options.showStratagems, true),
    showCoreStratagems: bool(options.showCoreStratagems, true),
    showGlossary: bool(options.showGlossary, true),
    pageBreaks: bool(options.pageBreaks, true),
    promoQr: bool(options.promoQr, true),
    // AoS-only option; default on for Spearhead, never applied to 40k (whose
    // statlines stay in the top summary table).
    statsOnWarscroll: bool(options.statsOnWarscroll, profile.id === 'spearhead'),
  };
  // Unit summary placement: the stat overview as the table at the top of the
  // sheet ('top', default), as two tarot-size cards on a final page ('cards'),
  // 'both', or 'none'. (The per-unit datasheets below carry weapons/abilities;
  // the statlines live in this summary.)
  const unitSummary = ['top', 'one-card', 'two-cards', 'both', 'none'].includes(options.unitSummary)
    ? options.unitSummary : 'top';
  const showTopSummary = unitSummary === 'top' || unitSummary === 'both';
  const summaryCardCopies = unitSummary === 'one-card' ? 1
    : (unitSummary === 'two-cards' || unitSummary === 'both') ? 2 : 0;
  // Where enhancements live: with each unit (inline on its datasheet) when on,
  // else in a separate section grouped with the army & detachment rules (default).
  const enhWithUnit = bool(options.enhancementsWithUnit, true);
  let doc = preamble(accent, paper) + '\n\n';

  // Optional centered "current/total" page number in the bottom margin.
  if (opts.pageNumbers) {
    doc += `#set page(footer: context align(center, text(size: 7pt, fill: luma(150))[#numbering("1/1", counter(page).get().first(), counter(page).final().first())]))\n\n`;
  }

  const sub = [
    army.meta.faction,
    army.meta.detachment,
    army.meta.battleSize,
    army.meta.points ? `${army.meta.points} pts` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc += `#sheettitle(${ts(army.meta.name)}, ${ts(sub)})\n\n`;

  // Alphabetize units for both the roster table and the datasheet section.
  const units = [...army.units].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );

  // Points column: respect the option, but auto-hide it when nothing is costed
  // (e.g. a Spearhead box, whose units have no individual points).
  const anyPoints = units.some((u) => u.points != null);
  if (showTopSummary) {
    doc += rosterTable(units, { showPoints: bool(options.showPoints, true) && anyPoints }, profile) + '\n';
  }
  // Datasheets: units differing only by enhancement share one datasheet. Their
  // enhancements are listed inline here only when "with unit" is on; otherwise
  // they're grouped into the rules section below.
  for (const g of datasheetGroups(units)) {
    doc += unitDetail(g.unit, { ...opts, enhancements: enhWithUnit ? g.enhancements : [] }, profile);
  }

  // Profile-supplied rules sections (AoS: Battle Traits / Regiment Abilities /
  // Enhancements / lores, from the box's Faction_abilities). For 40k this is
  // empty — its rules/enhancements/stratagems/glossary code below handles it.
  const extra = profile.extraSections ? profile.extraSections(army, opts) : [];
  if (extra.length) {
    if (opts.pageBreaks) doc += `#pagebreak()\n`;
    for (const sec of extra) {
      if (!sec.items.length) continue;
      doc += `#section(${ts(sec.title)})\n`;
      const items = sec.items.map((it) => {
        const body = opts.expandedRules ? richText(it.text) : mk(clean(it.text));
        return body
          ? `#text(size: 7pt)[#text(weight: "bold")[${mk(it.name)} — ] ${body}]`
          : `#text(size: 7pt)[#text(weight: "bold")[${mk(it.name)}]]`;
      });
      doc += sectionList(items, opts.detailsTwoColumn);
    }
  }

  // --- rules group (army & detachment rules, enhancements, stratagems) ------
  // These three are one print group; stratagems sit below the rules. When the
  // page-breaks option is on, this whole group starts on a fresh page.
  const rules = armyRules(army);
  const enhancements = enhWithUnit ? [] : army.enhancements;
  const stratagems = opts.showStratagems ? (army.stratagems || []) : [];
  const coreStrats = opts.showCoreStratagems ? (army.coreStratagems || []) : [];
  const hasRulesGroup = rules.length || enhancements.length || stratagems.length || coreStrats.length;

  if (hasRulesGroup && opts.pageBreaks) doc += `#pagebreak()\n`;

  // Shared army/detachment rules (names + any text), de-duplicated.
  if (rules.length) {
    doc += `#section("Army & Detachment Rules")\n`;
    const noText = (r) =>
      `#text(size: 7pt)[#text(weight: "bold")[${mk(r.name)}] #text(fill: luma(150))[(see rulebook)]]`;
    const items = rules.map((r) => {
      if (opts.expandedRules) {
        const body = richText(r.text);
        return body
          ? `#text(size: 7pt)[#text(weight: "bold")[${mk(r.name)} — ] ${body}]`
          : noText(r);
      }
      const t = clean(r.text);
      return t
        ? `#text(size: 7pt)[#text(weight: "bold")[${mk(r.name)} — ] ${mk(t)}]`
        : noText(r);
    });
    doc += sectionList(items, opts.detailsTwoColumn);
  }

  // Enhancements: shown inline with their units when enhWithUnit; otherwise in
  // their own section below the army rules (same band styling as the rules).
  if (enhancements.length) {
    doc += `#section("Enhancements")\n`;
    const items = enhancements.map((e) =>
      `#text(size: 7pt)[#text(weight: "bold")[${mk(e.name)} (${e.points} pts) — ] ${mk(clean(e.text))}]`);
    doc += sectionList(items, opts.detailsTwoColumn);
  }

  // Detachment stratagems, below the rules, in the same two-column layout.
  // Either as titled blocks with bulleted WHEN/TARGET/EFFECT steps (default) or
  // as a single compact paragraph each.
  if (stratagems.length) {
    doc += `#section("Stratagems")\n`;
    doc += sectionList(stratagems.map(stratagemStepItem), opts.detailsTwoColumn);
  }

  // Core stratagems: the universal ones, their own section just below the
  // detachment stratagems (opt-in, off by default).
  if (coreStrats.length) {
    doc += `#section("Core Stratagems")\n`;
    doc += sectionList(coreStrats.map(stratagemStepItem), opts.detailsTwoColumn);
  }

  // Keyword glossary: define every weapon/core keyword the army references AND
  // the export actually carries text for. Referenced-but-undefined keywords
  // (e.g. Lethal Hits — never defined in the export) are counted, not invented.
  if (opts.showGlossary) {
    const refBases = new Set();
    for (const u of army.units) {
      for (const w of [...u.ranged, ...u.melee]) {
        for (const part of String(w.chars.Keywords || '').split(',')) {
          const b = kwBase(part);
          if (b) refBases.add(b);
        }
      }
      for (const c of u.core || []) { const b = kwBase(c); if (b) refBases.add(b); }
    }
    // Combine roster-embedded definitions (authoritative for this list) with the
    // bundled core-keyword fallback (army.coreGlossary), keyed by base name so
    // value-variants and cross-source duplicates collapse. Roster wins; core
    // fills gaps. coreGlossary is absent if src/keywords.json was removed.
    const byBase = new Map();
    const add = (name, text) => {
      const b = kwBase(name);
      if (!b || !refBases.has(b) || byBase.has(b)) return;
      byBase.set(b, { name, text });
    };
    for (const [name, text] of Object.entries(army.glossary || {})) add(name, text);
    for (const [name, text] of Object.entries(army.coreGlossary || {})) add(name, text);

    const entries = [...byBase.values()].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    const undefinedCount = [...refBases].filter((b) => b && !byBase.has(b)).length;

    if (entries.length) {
      if (opts.pageBreaks) doc += `#pagebreak()\n`;
      doc += `#section("Keyword Glossary")\n`;
      const items = entries.map(({ name, text }) =>
        `#text(size: 7pt)[#text(weight: "bold")[${mk(name)} — ] ${mk(clean(text))}]`);
      doc += sectionList(items, opts.detailsTwoColumn);
      if (undefinedCount) {
        doc += `#text(size: 6.4pt, fill: luma(150), style: "italic")[${undefinedCount} other referenced keyword${undefinedCount === 1 ? '' : 's'} ${undefinedCount === 1 ? 'has' : 'have'} no definition available.]\n\n`;
      }
    }
  }

  // "Build your own" QR pinned to the bottom-right of the last content page.
  // place() floats it in the corner, so it fits in the margin space when there's
  // room rather than forcing a page of its own.
  if (opts.promoQr) {
    doc += `#place(bottom + right, ${qrCode(16)})\n`;
  }

  // Optional final page: one or two tarot-size army-summary cards (two gives one
  // to keep and one for an opponent), reusing the Cards renderer's summary card.
  if (summaryCardCopies > 0) {
    doc += `#pagebreak()\n`;
    doc += summaryCardsBlock(army, 'tarot', accent, {
      copies: summaryCardCopies, showPoints: bool(options.showPoints, true), profile,
    }) + '\n';
  }

  return doc;
}

export default {
  id: 'standard',
  name: 'Sheets',
  description: 'Dense whole-army quick-reference on one or two pages.',
  games: ['w40k', 'spearhead'],
  options: [
    {
      key: 'paper',
      label: 'Page size',
      type: 'select',
      default: 'us-letter',
      help: 'Physical page size for the sheet. US Letter and A4 are full-size; A5 is a compact half-of-A4 format (fits more pages, smaller print).',
      choices: [
        { value: 'us-letter', label: 'US Letter' },
        { value: 'half-letter', label: 'Half Letter' },
        { value: 'a4', label: 'A4' },
        { value: 'a5', label: 'A5' },
      ],
    },
    {
      key: 'accent',
      label: 'Color',
      type: 'color',
      default: 'faction',
      help: 'Color for the title bar and table headers. Default uses the army’s faction/sub-faction color; header text switches to dark automatically on light colors.',
    },
    {
      key: 'unitSummary',
      label: 'Unit summary',
      type: 'select',
      default: 'top',
      help: 'Where the army’s stat overview goes. Top: a table at the top of the sheet (default). One Card / Two Cards: that many tarot-size summary cards on a final page (two gives you one to keep and one for your opponent). Both: the top table plus two cards. None: no summary. (The per-unit datasheets always carry weapons and abilities; the statlines live in this summary.)',
      choices: [
        { value: 'top', label: 'Top' },
        { value: 'one-card', label: 'One Card' },
        { value: 'two-cards', label: 'Two Cards' },
        { value: 'both', label: 'Both' },
        { value: 'none', label: 'None' },
      ],
    },
    {
      key: 'statsOnWarscroll',
      label: 'Stats on each warscroll',
      type: 'bool',
      default: true,
      games: ['spearhead'],
      help: 'Print the unit’s statline (Move / Health / Save / Control / Ward) on its own warscroll, as on an AoS warscroll card — in addition to the summary at the top of the sheet.',
    },
    {
      key: 'pageNumbers',
      label: 'Page numbers',
      type: 'bool',
      default: true,
      help: 'Show a page number (e.g. “1/3”) centered at the bottom of every page.',
    },
    {
      key: 'showPoints',
      label: 'Points column',
      type: 'bool',
      default: true,
      help: 'Show a Pts column in the roster summary table with each unit’s points cost. On by default; turn off for a cleaner table.',
    },
    {
      key: 'weaponHeaders',
      label: 'Weapon table headers',
      type: 'bool',
      default: true,
      help: 'Show the column-header row (Weapon / Rng / A / BS-WS / S / AP / D / Keywords) above each unit’s weapons. Turn off to drop the repeated headers and tuck the weapon table tight under the unit’s name band — denser, but you lose the column labels.',
    },
    {
      key: 'coreFactionInAbilities',
      label: 'Core/Faction in ability list',
      type: 'bool',
      default: true,
      help: 'Fold each unit’s Core and Faction ability keywords into the front of its abilities line (e.g. “Core — Deep Strike, Infiltrators | Faction — Oath of Moment”) instead of showing them on their own separate line above the abilities.',
    },
    {
      key: 'expandedRules',
      label: 'Expanded ability layout',
      type: 'bool',
      default: true,
      help: 'Give unit abilities and the Army & Detachment Rules room to breathe: bullet points break onto their own lines and blank lines become paragraph breaks. Turn off for the dense single-paragraph run.',
    },
    {
      key: 'enhancementsWithUnit',
      label: 'Enhancements with unit',
      type: 'bool',
      default: true,
      games: ['w40k'],
      help: 'On (default): show each enhancement inline on its unit’s datasheet. Off: list them in a separate section grouped with the army & detachment rules, each clearly marked “Enhancement — …”.',
    },
    {
      key: 'showStratagems',
      label: 'Include stratagems',
      type: 'bool',
      default: true,
      games: ['w40k'],
      help: 'Show the detachment’s stratagems in a section below the army & detachment rules (same two-column layout). Inferred from the army’s detachment; only available when datasheet data is loaded.',
    },
    {
      key: 'showCoreStratagems',
      label: 'Include core stratagems',
      type: 'bool',
      default: true,
      games: ['w40k'],
      help: 'Add the universal Core stratagems (Command Re-roll, Counter-offensive, Epic Challenge, Fire Overwatch, …) as their own section at the end of the sheet.',
    },
    {
      key: 'showGlossary',
      label: 'Include keyword glossary',
      type: 'bool',
      default: true,
      help: 'Append a section defining every referenced weapon/core keyword the data includes rules text for (keywords it doesn’t define, e.g. Lethal Hits, are only counted in a footnote).',
    },
    {
      key: 'pageBreaks',
      label: 'Page breaks between sections',
      type: 'bool',
      default: true,
      help: 'Start a new page at each major boundary: units, then the rules / enhancements / stratagems group, then the keyword glossary. Turn off to let everything flow together and save pages.',
    },
    {
      key: 'promoQr',
      label: 'Include QR code',
      type: 'bool',
      default: true,
      help: 'Print a small QR code in the bottom-right corner of the last page, linking to this app. On by default.',
    },
  ],
  render,
};
