#!/usr/bin/env node
// Mutation proof for the death, wreck, construction-site and damage looks (docs/qa/2050-audit-2026-10-22.md, root causes 3, 5, 6, 20, 23): each mutation breaks one mechanism in the source,
// runs apps/game/tests/deathLook.test.ts, and expects a NAMED test to fail; the file is restored afterwards (from its own saved text, not from git, so uncommitted work is safe).
//   node scripts/deathfix-mutations.mjs
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const R = 'apps/game/src/render/';
const TEST = 'apps/game/tests/deathLook.test.ts';

const MUTATIONS = [
  { id: 'M1 body: the unit layer never starts a body for infantry', file: R + 'units.ts', from: "const own = this.procedural && (kinds.includes('infantry') || kinds.includes('aircraft'));", to: "const own = this.procedural && (kinds.includes('aircraft'));", expect: 'a killed soldier leaves its body in the dying picture' },
  { id: 'M2 body: the body keeps firing and moving instead of dying', file: R + 'deathRules.ts', from: '  set(bits.dying, true);', to: '  set(bits.dying, false);', expect: 'a body keeps its last conditions' },
  { id: 'M3 body: it never sinks', file: R + 'deathRules.ts', from: 'const sink = clamp01((ageMs - BODY_SINK_DELAY_MS) / (BODY_LIFE_MS - BODY_SINK_DELAY_MS)) * BODY_SINK_HEIGHTS;', to: 'const sink = 0;', expect: 'a body lies for the sink delay' },
  { id: 'M4 rubble: the wreck keeps its full height', file: R + 'deathRules.ts', from: 'export const RUBBLE_HEIGHT = 0.24;', to: 'export const RUBBLE_HEIGHT = 1;', expect: 'a collapsing structure stands for the wait' },
  { id: 'M5 rubble: it never clears', file: R + 'deathRules.ts', from: 'export const RUBBLE_LIFE_MS = 75_000;', to: 'export const RUBBLE_LIFE_MS = 1e12;', expect: 'the wreck collapses to low rubble' },
  { id: 'M6 placement: a structure placed over rubble leaves it', file: R + 'units.ts', from: '    this.deaths.clearUnder({ x: pose.x, y: pose.y }', to: '    if (pose.x > -1) return;\n    this.deaths.clearUnder({ x: pose.x, y: pose.y }', expect: 'a structure placed over rubble clears it' },
  { id: 'M7 placement: the footprint test never overlaps', file: R + 'deathRules.ts', from: '  return Math.hypot(ox, oy) < radius * 0.6;', to: '  return false;', expect: 'a wreck is under a footprint' },
  { id: 'M8 aircraft: it does not fall, it just lies where it was shot', file: R + 'deaths.ts', from: 'if (h0 > 8 && art !== undefined) {', to: 'if (h0 > 8e9 && art !== undefined) {', expect: 'an aircraft killed in the air falls' },
  { id: 'M9 aircraft: no fire or smoke on the way down', file: R + 'deaths.ts', from: 'c.acc.smoke += dt * 16;', to: 'c.acc.smoke += dt * 0;', expect: 'an aircraft killed in the air falls' },
  { id: 'M10 site: no site is ever built', file: R + 'units.ts', from: 'const wants = this.procedural && building', to: 'const wants = false && building', expect: 'a structure going up gets a foundation and a scaffold' },
  { id: 'M11 site: the model is never clipped', file: R + 'siteLook.ts', from: 'if (!site.clipped.has(mat)) { mat.clipPlane = site.modelPlane; site.clipped.add(mat); }', to: 'if (!site.clipped.has(mat)) { site.clipped.add(mat); }', expect: 'the model is clipped at the reveal line' },
  { id: 'M12 site: the reveal jumps to the top at once', file: R + 'siteRules.ts', from: '  return (i + e) / SITE_STAGES;', to: '  return p > 0 ? 1 : 0;', expect: 'reveals nothing at 0' },
  { id: 'M13 site: no finish flash', file: R + 'siteLook.ts', from: "this.puffs.emit('flash', c.x, groundY + site.scaffoldHeight * 0.45", to: "if (c.x > -1e9) return; this.puffs.emit('flash', c.x, groundY + site.scaffoldHeight * 0.45", expect: 'when it finishes the clip is lifted at once' },
  { id: 'M14 site: the scaffold never comes down', file: R + 'siteLook.ts', from: '    if (t >= 1) { this.dispose(site); return true; }', to: '    if (t >= 1) { return false; }', expect: 'when it finishes the clip is lifted at once' },
  { id: 'M15 site: dust is never raised', file: R + 'siteLook.ts', from: 'site.dust += dt * siteDustRate(site.fp);', to: 'site.dust += 0;', expect: 'dust and sparks come off the working site' },
  { id: 'M16 site: Zero Hour art with its own construction pictures also gets a site', file: R + 'units.ts', from: '!(tmpl !== undefined && this.hasConstructionPictures(tmpl, look))', to: 'true', expect: 'art with its own construction pictures is left as the original draws it' },
  { id: 'M17 site: the engine looks are not gated (Zero Hour gets a site)', file: R + 'units.ts', from: 'const wants = this.procedural && building', to: 'const wants = building', expect: 'with the engine looks off (Zero Hour) a structure keeps the rise' },
  { id: 'M18 damage: nothing at the first threshold', file: R + 'damageRules.ts', from: "if (tier === 'damaged') return { smoke: structure ? 2.2 : 1.6", to: "if (tier === 'damaged') return { smoke: 0 * (structure ? 2.2 : 1.6)", expect: 'a vehicle at the first threshold smokes' },
  { id: 'M19 damage: no flame at the second threshold', file: R + 'damageRules.ts', from: 'return { smoke: structure ? 4.5 : 4, fire: structure ? 5 : 6,', to: 'return { smoke: structure ? 4.5 : 4, fire: 0 * (structure ? 5 : 6),', expect: 'at the second threshold it smokes more, burns and throws sparks' },
  { id: 'M20 damage: infantry smoke', file: R + 'damageRules.ts', from: "if (kinds.includes('infantry')) return none;", to: '', expect: 'a healthy vehicle, an infantryman' },
];

const OUT = join(mkdtempSync(join(tmpdir(), 'deathfix-')), 'r.json');
const run = () => { spawnSync('npx', ['vitest', 'run', TEST, '--reporter=json', `--outputFile=${OUT}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); return { stdout: readFileSync(OUT, 'utf8') }; };

function summarize(out) {
  const i = out.indexOf('{');
  const j = JSON.parse(out.slice(i));
  const failed = [];
  let total = 0;
  for (const f of j.testResults) for (const t of f.assertionResults) { total++; if (t.status === 'failed') failed.push(t.fullName); }
  return { total, failed };
}

const base = summarize(run().stdout);
console.log(`baseline: ${base.total} tests, ${base.failed.length} failing`);
if (base.total < 30 || base.failed.length) { console.error('the baseline must be green and ran every test'); process.exit(2); }
let bad = 0;
for (const m of MUTATIONS) {
  const path = join(ROOT, m.file);
  const text = readFileSync(path, 'utf8');
  if (!text.includes(m.from)) { console.log(`SKIP  ${m.id}: the text to mutate is not in ${m.file}`); bad++; continue; }
  writeFileSync(path, text.replace(m.from, m.to));
  let r;
  try { r = summarize(run().stdout); } finally { writeFileSync(path, text); }
  const named = r.failed.find((n) => n.includes(m.expect));
  console.log(`${named ? 'KILLED' : r.failed.length ? 'OTHER ' : 'SURVIVED'}  ${m.id}${named ? `\n        failed: ${named}` : r.failed.length ? `\n        failed (not the named one): ${r.failed[0]}` : ''}`);
  if (!named) bad++;
}
const after = summarize(run().stdout);
console.log(`restored: ${after.total} tests, ${after.failed.length} failing`);
if (bad || after.failed.length) { console.error(`${bad} mutation(s) not killed by the named test`); process.exit(1); }
console.log(`all ${MUTATIONS.length} mutations killed by their named test`);
