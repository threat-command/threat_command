// `npm run maps:build [-- --out packs/u2050-maps] [--record]` (docs/plans/maps-2050.md 6.2): compiles every committed core map (content/maps/core/<slug>/) into one runtime maps pack
// (`maps.json`, `maps/<slug>/*`, `roads.json`). The pack is gitignored like every pack. Exit 1 when a map has analyser errors. Each map is analysed with its own palette's host (the 2050
// ruleset for a `u2050` map, so the AI build-list check runs). `--record` rewrites the hashes in content/maps/core/index.json (the goldens of the core-map gate test) and keeps the rest of each row:
// a compiler or source change that moves a hash is recorded deliberately, never by the test.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { MapIndexV1 } from '@threat-command/packs';
import { slugOf } from '../src';
import { CORE_INDEX, checkCoreMap, coreSlugs, readCoreIndex, writeCoreIndex } from './coreMaps';
import type { CoreIndex } from './coreMaps';

const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const outAt = args.indexOf('--out');
  const out = resolve(outAt >= 0 && args[outAt + 1] ? args[outAt + 1] : 'packs/u2050-maps');
  const record = args.includes('--record');
  const index: MapIndexV1['maps'] = [];
  const old: CoreIndex = existsSync(CORE_INDEX) ? readCoreIndex() : { schema: 'gen.core-index/0', maps: {} };
  const goldens: CoreIndex = record ? { schema: 'gen.core-index/0', maps: {} } : old;
  let bad = 0;
  for (const slug of coreSlugs()) {
    const { compiled: c, report: r } = await checkCoreMap(slug, old.maps[slug]);
    console.log(`${c.id}  ${c.logicHash}  ${r.errors.length} errors, ${r.warnings.length} warnings`);
    if (r.errors.length > 0) { bad++; for (const e of r.errors) console.log(`  ERROR ${e.code}: ${e.message}`); }
    if (record) goldens.maps[slug] = { ...(old.maps[slug] ?? {}), logicHash: c.logicHash, sourceHash: c.sourceHash, warnings: r.warnings.map((w) => w.code).sort() };
    for (const [rel, bytes] of Object.entries({ ...c.packFiles({ deflate }) })) {
      mkdirSync(join(out, rel, '..'), { recursive: true });
      writeFileSync(join(out, rel), bytes);
    }
    index.push({ id: c.id, label: c.map.label, path: `maps/${slugOf(c.id)}/map.json`, official: false, skirmish: true, players: c.map.startPositions.length, size: [(c.map.boundaries[0] as [number, number])[0] * 10, (c.map.boundaries[0] as [number, number])[1] * 10], preview: `maps/${slugOf(c.id)}/preview.png`, logicHash: c.logicHash, author: c.map.meta.author, sizeClass: c.map.meta.sizeClass, biome: c.map.meta.biome });
  }
  if (record) { writeCoreIndex(goldens); console.log(`recorded ${Object.keys(goldens.maps).length} maps in content/maps/core/index.json`); }
  index.sort((a, b) => (a.id < b.id ? -1 : 1));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'maps.json'), `${JSON.stringify({ schema: 'gen.maps/1', maps: index }, null, 2)}\n`);
  console.log(`wrote ${index.length} maps to ${out}`);
  process.exit(bad > 0 ? 1 : 0);
}

void main();
