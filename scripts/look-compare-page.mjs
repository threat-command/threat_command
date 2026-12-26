#!/usr/bin/env node
// Builds the static compare page of the 16 reference frames (docs/plans/milestone-look.md 8.1): one section per frame with the capture, the reference or approved baseline beside it when
// one exists (and a flicker toggle), the manifest's "look at" line and the integration notes. It reads docs/look/frames.json and a notes file, and writes index.html next to the
// images. The images are EA-derived (decision L-D10): they stay in a gitignored folder, never in the repo; this script only writes the page that points at them.
//
//   node scripts/look-compare-page.mjs <frames dir> [--notes <notes.json>] [--reference <dir>]
//
// The notes file is `{ "<frame id or id-variant>": "one line on what it shows and what still differs from Zero Hour" }`. A missing capture is listed as missing, not hidden.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, '../docs/look/frames.json'), 'utf8'));
const args = process.argv.slice(2);
const dir = resolve(args[0] ?? '');
if (args[0] === undefined) { console.error('usage: look-compare-page.mjs <frames dir> [--notes <notes.json>] [--reference <dir>]'); process.exit(2); }
const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const notes = flag('--notes') !== null ? JSON.parse(readFileSync(flag('--notes'), 'utf8')) : {};
const refDir = flag('--reference') !== null ? resolve(flag('--reference')) : null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const entries = [];
for (const f of manifest.frames) {
  for (const v of f.variants ?? [null]) entries.push({ frame: f, id: v === null ? f.id : `${f.id}-${v}`, variant: v });
}
const sections = entries.map(({ frame, id, variant }) => {
  const have = existsSync(join(dir, `${id}.png`));
  const ref = refDir !== null && existsSync(join(refDir, `${id}.png`)) ? join(refDir, `${id}.png`) : null;
  const note = notes[id] ?? notes[frame.id] ?? '';
  const img = have ? `<img src="${esc(id)}.png" alt="${esc(id)}" loading="lazy">` : '<div class="missing">no capture</div>';
  const right = ref !== null ? `<img src="file://${esc(ref)}" alt="reference" loading="lazy">` : '<div class="missing">no reference yet (solar.io supplies or approves it)</div>';
  return `<section id="${esc(id)}"><h2>${esc(id)}${variant === null ? '' : ` <small>(${esc(variant)})</small>`} <small>${esc(frame.title)}</small></h2>
<p class="look">Look at: ${esc(frame.lookAt)}. Probes: ${esc(frame.probes.join(' ') || 'none')}.</p>
<div class="pair"><figure>${img}<figcaption>capture</figcaption></figure><figure class="ref">${right}<figcaption>reference</figcaption></figure></div>
<p class="note">${esc(note)}</p></section>`;
}).join('\n');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Look frames</title>
<style>
:root { --bg: #11151c; --fg: #e8edf4; --mut: #93a0b4; --line: #2a3342; --card: #181e28; }
@media (prefers-color-scheme: light) { :root { --bg: #f4f6fa; --fg: #151a22; --mut: #5a6577; --line: #d4dae4; --card: #fff; } }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.45 system-ui, sans-serif; }
main { max-width: 1500px; margin: 0 auto; padding: 16px; }
h1 { font-size: 22px; } h2 { font-size: 17px; margin: 0 0 4px; } small { color: var(--mut); font-weight: 400; }
section { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; margin: 14px 0; }
.look, .note { margin: 4px 0; } .look { color: var(--mut); }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 10px; margin: 8px 0; }
figure { margin: 0; } img { width: 100%; height: auto; display: block; border-radius: 4px; border: 1px solid var(--line); }
figcaption { color: var(--mut); font-size: 12px; margin-top: 2px; }
.missing { border: 1px dashed var(--line); border-radius: 4px; padding: 40px 10px; text-align: center; color: var(--mut); }
nav a { margin-right: 10px; color: var(--mut); }
</style></head><body><main>
<h1>Look frames: ${entries.length} captures for approval</h1>
<p>Each capture is the canvas at 1920x1080 from <code>__game.capture()</code> (control bar and shell frames are browser screenshots). References and baselines are EA-derived and stay outside the repository; baselines are written only after approval.</p>
<nav>${entries.map((e) => `<a href="#${esc(e.id)}">${esc(e.id.split('-')[0])}${e.variant ? '-' + esc(e.variant) : ''}</a>`).join('')}</nav>
${sections}
</main></body></html>`;
writeFileSync(join(dir, 'index.html'), html);
console.log(`look-compare-page: ${entries.length} sections, ${entries.filter((e) => existsSync(join(dir, `${e.id}.png`))).length} captures present -> ${join(dir, 'index.html')}`);
