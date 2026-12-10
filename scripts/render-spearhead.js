#!/usr/bin/env node
// Dev-only: render one AoS Spearhead box to a PDF via a renderer, to validate
// the AoS render profile. Builds the catalog from the local data/aos/ CSVs.
//   node scripts/render-spearhead.js "<box substring>" [--renderer id] [--typ-only]
//   node scripts/render-spearhead.js --list            # list boxes
// Not shipped.

import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildSpearheadDB, spearheadToArmy, USED_FILES } from '../src/aos-index.js';
import { byId, defaultRenderer, renderers } from '../src/render.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FONT_DIR = join(ROOT, 'assets', 'fonts');
const DIR = join(ROOT, 'data', 'aos');

const args = process.argv.slice(2);
const typOnly = args.includes('--typ-only');
const list = args.includes('--list');
let rendererId = defaultRenderer.id;
for (let i = 0; i < args.length; i++) if (args[i] === '--renderer') rendererId = args[++i];
const want = args.find((a) => !a.startsWith('--') && a !== rendererId);

const files = {};
for (const name of USED_FILES) files[name] = await readFile(join(DIR, `${name}.csv`), 'utf8').catch(() => '');
const db = buildSpearheadDB(files);
const all = db.spearheads();

if (list || !want) {
  console.log(`${all.length} spearheads:`);
  for (const s of all) console.log(`  [${s.faction}] ${s.box}`);
  if (!want) { console.log('\nPass a box-name substring to render one.'); process.exit(0); }
}

const sh = all.find((s) => s.box.toLowerCase().includes(want.toLowerCase())
  || `${s.faction} ${s.box}`.toLowerCase().includes(want.toLowerCase()));
if (!sh) { console.error(`No box matching "${want}".`); process.exit(1); }

const renderer = byId[rendererId] || defaultRenderer;
const army = spearheadToArmy(sh);

const outDir = join(ROOT, 'build');
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
const stem = `spearhead-${sh.id}-${renderer.id}`;
const typPath = join(outDir, `${stem}.typ`);
const pdfPath = join(outDir, `${stem}.pdf`);

writeFileSync(typPath, renderer.render(army, {}), 'utf8');
console.log(`\n${sh.faction} — ${sh.box}  (${army.units.length} units, renderer: ${renderer.id})`);
console.log(`Wrote ${typPath}`);
if (typOnly) process.exit(0);

const res = spawnSync('typst',
  ['compile', '--font-path', FONT_DIR, '--ignore-system-fonts', typPath, pdfPath],
  { stdio: 'inherit' });
if (res.error) { console.error(`\nCould not run "typst": ${res.error.code}`); process.exit(1); }
if (res.status !== 0) process.exit(res.status);
console.log(`Wrote ${pdfPath}`);
