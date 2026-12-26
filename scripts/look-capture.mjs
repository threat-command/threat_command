#!/usr/bin/env node
// The capture script for the 16 fixed reference frames (docs/look/frames.json, docs/plans/milestone-look.md 8.1). It does not drive a browser itself (the repo adds no browser
// dependency; Agent Brave is the one browser): it tells an agent exactly what to open and run for each frame, and files what comes back. Captures are EA-derived, so they are NEVER
// written inside the repo (decision L-D10): they go to ~/Library/Application Support/generals-engine/look/{capture,baseline,reference}/<id>.png.
//
//   node scripts/look-capture.mjs list [--dir <look dir>]                  the 16 frames and which of capture / baseline / reference exist
//   node scripts/look-capture.mjs plan <id|all> [--base <url>]              the URL to open and the snippet to run in Agent Brave
//   node scripts/look-capture.mjs save <id> <file> [--dir <look dir>]       file a capture: <file> is a PNG, or a text file holding the data URL `__game.capture()` returned
//   node scripts/look-capture.mjs approve <id> [--dir <look dir>]           copy capture/<id>.png to baseline/<id>.png (do this only after solar.io has approved the frame)
//
// A saved capture must be 1920x1080 (the manifest's captureSize) unless --size WxH says otherwise (a 4K capture is 3840x2160); anything else is refused.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, '../docs/look/frames.json'), 'utf8'));
const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const lookDir = flag('--dir') ?? join(homedir(), 'Library/Application Support/generals-engine/look');
const base = flag('--base') ?? 'http://127.0.0.1:7120';
const wanted = flag('--size');
const [w, h] = wanted === null ? manifest.captureSize : wanted.split('x').map(Number);

const frameById = (id) => {
  const f = manifest.frames.find((x) => x.id === id || x.id.startsWith(`${id}-`));
  if (!f) { console.error(`look-capture: no frame "${id}" in docs/look/frames.json`); process.exit(2); }
  return f;
};
const pathOf = (kind, id) => join(lookDir, kind, `${id}.png`);

/** Width and height of a PNG from its IHDR. */
function pngSize(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 24 || sig.some((b, i) => buf[i] !== b)) throw new Error('not a PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

if (cmd === 'list') {
  for (const f of manifest.frames) {
    const have = ['capture', 'baseline', 'reference'].filter((k) => existsSync(pathOf(k, f.id)));
    console.log(`${f.id.padEnd(26)} ${f.approvedBy === null ? 'not approved' : `approved by ${f.approvedBy}`}  have: ${have.join(', ') || 'nothing'}  probes: ${f.probes.join(' ') || '-'}`);
  }
} else if (cmd === 'plan') {
  const ids = args[1] === 'all' || args[1] === undefined ? manifest.frames.map((f) => f.id) : [frameById(args[1]).id];
  for (const id of ids) {
    const f = frameById(id);
    const freeze = f.freeze === null ? '' : `&freeze=${f.freeze}`;
    const variants = f.variants ?? [null];
    for (const v of variants) {
      const query = f.query.replace(/faction=\w+/, v === null ? '$&' : `faction=${v}`);
      const url = `${base}/?dev-data=1&${query}${freeze}&res=${w}x${h}`;
      const out = pathOf('capture', v === null ? f.id : `${f.id}-${v}`);
      console.log(`# ${f.id}${v === null ? '' : ` (${v})`}: ${f.title}\n#   look at: ${f.lookAt}\n#   1. browser_tabs new, then select, with this URL (viewport ${w}x${h}):\n${url}\n#   2. wait until the sim is paused at the freeze tick (window.__game.app.client.store.tick), then in browser_evaluate:\n#      () => window.__game.capture().dataUrl     (save the string to a text file)\n#   3. node scripts/look-capture.mjs save ${v === null ? f.id : `${f.id}-${v}`} <that file>   ->  ${out}\n`);
    }
  }
} else if (cmd === 'save') {
  const [id, file] = [args[1], args[2]];
  if (!id || !file) { console.error('usage: look-capture.mjs save <id> <file>'); process.exit(2); }
  const raw = readFileSync(file);
  const text = raw.subarray(0, 22).toString('latin1');
  const png = text.startsWith('data:image/png;base64,') ? Buffer.from(raw.toString('latin1').trim().split(',')[1], 'base64') : raw;
  let size;
  try { size = pngSize(png); } catch (e) { console.error(`look-capture: ${file}: ${e.message}`); process.exit(2); }
  if (size[0] !== w || size[1] !== h) { console.error(`look-capture: ${file} is ${size[0]}x${size[1]}, expected ${w}x${h}`); process.exit(1); }
  const out = pathOf('capture', id);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, png);
  console.log(`saved ${out} (${size[0]}x${size[1]}, ${png.length} bytes)`);
} else if (cmd === 'approve') {
  const f = frameById(args[1]);
  const from = pathOf('capture', f.id);
  if (!existsSync(from)) { console.error(`look-capture: no capture for ${f.id} (${from})`); process.exit(2); }
  mkdirSync(dirname(pathOf('baseline', f.id)), { recursive: true });
  copyFileSync(from, pathOf('baseline', f.id));
  console.log(`baseline ${pathOf('baseline', f.id)} (record the approval in docs/look/frames.json: approvedBy, approvedAt)`);
} else {
  console.error('usage: look-capture.mjs list | plan <id|all> [--base <url>] | save <id> <file> | approve <id>   (--dir <look dir>, --size WxH)');
  process.exit(2);
}
