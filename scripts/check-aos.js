#!/usr/bin/env node
// Dev-only sanity check for the AoS Spearhead extraction: builds the catalog from
// the local data/aos/ CSVs and prints a summary + one full box. Not shipped.
//   node scripts/check-aos.js            # summary + a sample box
//   node scripts/check-aos.js "<box>"    # a specific box (substring match)

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSpearheadDB, USED_FILES } from '../src/aos-index.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'data', 'aos');

const files = {};
for (const name of USED_FILES) {
  files[name] = await readFile(join(DIR, `${name}.csv`), 'utf8').catch(() => '');
}

const db = buildSpearheadDB(files);
const list = db.spearheads();
console.log(`Spearheads: ${db.counts.spearheads}  (from ${db.counts.warscrolls} warscrolls)\n`);

// Coverage: which boxes matched box-level rules vs not.
const noRules = list.filter((s) => Object.keys(s.rules).length === 0);
console.log(`Boxes with box-rules: ${list.length - noRules.length}/${list.length}`);
if (noRules.length) console.log(`  no rules matched: ${noRules.map((s) => s.box).join(', ')}`);

console.log('\nAll boxes:');
for (const s of list) {
  const ruleCats = Object.entries(s.rules).map(([k, v]) => `${k}:${v.length}`).join(', ');
  console.log(`  [${s.faction}] ${s.box} — ${s.units.length} units${ruleCats ? ` | ${ruleCats}` : ''}`);
}

const want = process.argv[2];
const box = want ? list.find((s) => s.box.toLowerCase().includes(want.toLowerCase())) : list[0];
if (!box) { console.log(`\n(no box matching "${want}")`); process.exit(0); }

console.log(`\n================ ${box.faction} — ${box.box} ================`);
for (const u of box.units) {
  const st = u.stats[0].chars;
  console.log(`\n● ${u.name}  [${u.role}]  (unit of ${u.models})`);
  console.log(`   Move ${st.Move}  Save ${st.Save}  Control ${st.Control}  Health ${st.Health}  Ward ${st.Ward || '-'}`);
  for (const w of [...u.ranged, ...u.melee]) {
    const c = w.chars;
    console.log(`   ⚔ ${w.name}: Rng ${c.Range || '-'} A ${c.A} Hit ${c.Hit} Wnd ${c.Wound} Rnd ${c.Rend} Dmg ${c.Damage}${c.Keywords ? ` [${c.Keywords}]` : ''}`);
  }
  for (const a of u.abilities) console.log(`   ✦ ${a.name}${a.phase ? ` (${a.phase})` : ''}`);
  console.log(`   keywords: ${u.keywords.join(', ')}`);
}

console.log(`\n---------------- Box rules ----------------`);
for (const [sub, items] of Object.entries(box.rules)) {
  console.log(`\n# ${sub}`);
  for (const r of items) console.log(`  • ${r.name}${r.phase ? ` (${r.phase})` : ''}${r.points ? ` [${r.points} pts]` : ''}`);
}
