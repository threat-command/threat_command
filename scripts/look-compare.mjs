#!/usr/bin/env node
// Regression comparison of two look captures (docs/plans/milestone-look.md 8.3): SSIM at half resolution (pass >= 0.97) and the mean CIE76 colour difference (pass <= 2.0).
// A failure writes a diff image beside the capture. Our own approved captures only: EA-derived images are never committed (decision L-D10); baselines live in
// ~/Library/Application Support/generals-engine/look/baseline/<id>.png (see scripts/look-capture.mjs).
//
//   node scripts/look-compare.mjs <baseline.png> <capture.png> [--diff <out.png>]
//   node scripts/look-compare.mjs --frame <id> [--dir <look dir>]     compares baseline/<id>.png with capture/<id>.png in the look dir
//
// Exit 0 pass, 1 fail, 2 usage or unreadable input. No dependency beyond the repo: the maths is packages/client/src/look/compare.ts, PNG decode and encode are @threat-command/formats.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'tsx/esm/api';

register();
const here = dirname(fileURLToPath(import.meta.url));
const { decodePng, encodePng } = await import(pathToFileURL(join(here, '../packages/formats/src/index.ts')).href);
const { compareCaptures, diffImage } = await import(pathToFileURL(join(here, '../packages/client/src/look/compare.ts')).href);

/** A decoded PNG as an RGBA image (8-bit grey, grey+alpha, RGB and RGBA). */
async function load(path) {
  const raw = await decodePng(new Uint8Array(readFileSync(path)));
  const n = raw.width * raw.height;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const c = raw.channels;
    const g = c === 1 || c === 2;
    data[i * 4] = raw.data[i * c];
    data[i * 4 + 1] = g ? raw.data[i * c] : raw.data[i * c + 1];
    data[i * 4 + 2] = g ? raw.data[i * c] : raw.data[i * c + 2];
    data[i * 4 + 3] = c === 4 ? raw.data[i * 4 + 3] : c === 2 ? raw.data[i * 2 + 1] : 255;
  }
  return { width: raw.width, height: raw.height, data };
}

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const lookDir = flag('--dir') ?? join(homedir(), 'Library/Application Support/generals-engine/look');
let baselinePath;
let capturePath;
const frame = flag('--frame');
if (frame !== null) {
  baselinePath = join(lookDir, 'baseline', `${frame}.png`);
  capturePath = join(lookDir, 'capture', `${frame}.png`);
} else {
  const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
  [baselinePath, capturePath] = positional;
}
if (!baselinePath || !capturePath) {
  console.error('usage: look-compare.mjs <baseline.png> <capture.png> [--diff out.png]   |   look-compare.mjs --frame <id> [--dir <look dir>]');
  process.exit(2);
}
for (const p of [baselinePath, capturePath]) {
  if (!existsSync(p)) { console.error(`look-compare: no such file ${p}`); process.exit(2); }
}
const a = await load(baselinePath);
const b = await load(capturePath);
if (a.width !== b.width || a.height !== b.height) {
  console.error(`look-compare: sizes differ (${a.width}x${a.height} baseline, ${b.width}x${b.height} capture)`);
  process.exit(1);
}
const r = compareCaptures(a, b);
console.log(`${r.pass ? 'PASS' : 'FAIL'} ssim=${r.ssim.toFixed(4)} (>= 0.97) meanDeltaE=${r.meanDeltaE.toFixed(3)} (<= 2.0) ${basename(capturePath)} against ${basename(baselinePath)}`);
if (!r.pass) {
  const out = flag('--diff') ?? capturePath.replace(/\.png$/, '.diff.png');
  writeFileSync(out, encodePng({ width: a.width, height: a.height, data: diffImage(a, b).data }));
  console.log(`diff image: ${out}`);
}
process.exit(r.pass ? 0 : 1);
