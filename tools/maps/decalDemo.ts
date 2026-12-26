// Writes a QA copy of the committed core map s1-first-light with one of every ground decal kind laid out near the first player's start, for looking at the decal layer in game
// (`?game=2050&mapcore=decal-demo`). Not a shipped map: the folder it writes is for a scratch checkout, never committed.
// Run: `npx tsx tools/maps/decalDemo.ts [outDir]` (default content/maps/core/decal-demo).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFolder, encodeFolder } from '../../packages/mapkit/src';
import type { MapSrcDecalV0 } from '@threat-command/packs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** One of every kind in a loose grid, then the story marks a bridgehead would have: a crater field, a rubble spill by a wreck, tracks to a ford with mud at the bank. */
export function demoDecals(): MapSrcDecalV0[] {
  const out: MapSrcDecalV0[] = [];
  const stamp = (kind: string, x: number, y: number, size: number, angle = 0, alpha = 1): void => { out.push({ uid: `d${out.length + 1}`, kind, pos: [x, y], angle, size: [size, size], alpha }); };
  const strip = (kind: string, width: number, points: [number, number][], alpha = 1): void => { out.push({ uid: `d${out.length + 1}`, kind, points, width, alpha }); };
  const x0 = 700; const y0 = 560;
  stamp('crater-s', x0, y0, 18, 0.3);
  stamp('crater-m', x0 + 50, y0, 32, 1.1);
  stamp('crater-l', x0 + 130, y0 + 10, 60, 2.2);
  stamp('scorch-ring', x0 + 220, y0, 36, 0.5);
  stamp('mud-apron', x0 + 290, y0, 40, 1.4);
  stamp('rubble-spill', x0, y0 + 70, 30, 0.8);
  stamp('oil-stain', x0 + 50, y0 + 70, 14, 0.2);
  stamp('worn-patch', x0 + 110, y0 + 75, 44, 0.1, 0.9);
  strip('tyre-track', 8, [[x0 - 20, y0 + 130], [x0 + 60, y0 + 140], [x0 + 140, y0 + 120], [x0 + 230, y0 + 150]]);
  strip('tread-rut', 10, [[x0 - 20, y0 + 170], [x0 + 80, y0 + 175], [x0 + 200, y0 + 160], [x0 + 300, y0 + 190]]);
  strip('ground-cable', 3, [[x0 - 20, y0 + 210], [x0 + 100, y0 + 205], [x0 + 220, y0 + 220], [x0 + 300, y0 + 215]]);
  // a crater field with a spill of rubble and soot, as at a bridgehead
  for (let i = 0; i < 9; i++) stamp(i % 3 === 0 ? 'crater-m' : 'crater-s', x0 + 360 + ((i * 37) % 90), y0 + 60 + ((i * 53) % 110), i % 3 === 0 ? 30 : 16, i * 0.9, 0.85);
  stamp('scorch-ring', x0 + 400, y0 + 110, 50, 2, 0.8);
  stamp('rubble-spill', x0 + 410, y0 + 120, 36, 0.4, 0.9);
  return out;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const src = join(ROOT, 'content/maps/core/s1-first-light');
  const files: Record<string, Uint8Array> = {};
  for (const n of readdirSync(src)) if (/\.(json|png)$/.test(n)) files[n] = new Uint8Array(readFileSync(join(src, n)));
  const f = await decodeFolder(files);
  f.doc.meta.id = 'u2050.decal-demo';
  f.doc.meta.title = 'Decal demo';
  f.doc.decals = demoDecals();
  const out = process.argv[2] ?? join(ROOT, 'content/maps/core/decal-demo');
  mkdirSync(out, { recursive: true });
  for (const [n, b] of Object.entries(encodeFolder(f))) writeFileSync(join(out, n), b);
  console.log(`wrote ${f.doc.decals.length} decals to ${out}`);
}
