#!/usr/bin/env node
// Download a game's Wahapedia-format CSVs into data/<devDir>/ (gitignored — see
// .gitignore) for local development, so we can iterate on the cross-reference /
// catalog against local files without hammering (or depending on) wahapedia.ru.
// In production the browser pulls the same files through the pass-through worker
// instead (CORS blocks a direct fetch). This script re-hosts nothing: it only
// pulls the files onto YOUR machine.
//
//   node scripts/fetch-wahapedia.js            # all games
//   node scripts/fetch-wahapedia.js w40k       # just 40k
//   node scripts/fetch-wahapedia.js spearhead  # just AoS Spearhead
//
// Requires Node 18+ (global fetch).

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAMES, gameById } from '../src/games.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://wahapedia.ru';

async function fetchGame(game) {
  const out = join(ROOT, 'data', game.devDir);
  const names = [...game.files, 'Last_update'];
  await mkdir(out, { recursive: true });
  console.log(`\n${game.id}: ${names.length} CSVs from ${BASE}/${game.editionPath}`);
  console.log(`  -> ${out}`);
  let ok = 0;
  let bytes = 0;
  for (const name of names) {
    process.stdout.write(`  ${name}.csv … `);
    try {
      const res = await fetch(`${BASE}/${game.editionPath}/${name}.csv`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(join(out, `${name}.csv`), buf);
      bytes += buf.length;
      ok += 1;
      console.log(`${(buf.length / 1024).toFixed(0)} KB`);
    } catch (err) {
      console.log(`FAILED (${err.message})`);
    }
  }
  console.log(`  ${ok}/${names.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`);
  return ok === names.length;
}

async function main() {
  const arg = process.argv[2];
  const games = arg ? [gameById(arg)] : Object.values(GAMES);
  if (arg && !games[0]) {
    console.error(`Unknown game "${arg}". Known: ${Object.keys(GAMES).join(', ')}`);
    process.exit(2);
  }
  let allOk = true;
  for (const g of games) allOk = (await fetchGame(g)) && allOk;
  if (!allOk) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
