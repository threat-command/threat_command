#!/usr/bin/env node
// Mutation proof for the supply visuals (docs/components/supply-visuals.md): each mutation breaks one mechanism in the source, runs the test file that guards it, and requires a NAMED
// test to fail; the source is put back after every run. Usage: node scripts/supply-mutations.mjs [--only M3,M7]
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SIM = 'packages/sim/src';
const CL = 'apps/game/src';

/** [id, what it breaks, file, from, to, test file] */
const MUTATIONS = [
  ['M1', 'a truck that gains a box no longer sets CARRYING', `${SIM}/supply/truck.ts`, '    this.numberBoxes++;\n    this.showCarrying();', '    this.numberBoxes++;', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M2', 'an aircraft is never lowered to the dock', `${SIM}/ai/dock/index.ts`, "if (l === undefined || this.cruise !== null || l.preferredHeight <= 0) return;", 'return;', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M3', 'the dock timers start before the aircraft has settled', `${SIM}/ai/dock/index.ts`, '    if (this.settled(env)) return this.afterDockReached(dock);', '    if (true) return this.afterDockReached(dock);', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M4', 'the aircraft never climbs back to its cruising height', `${SIM}/ai/dock/index.ts`, '    if (l !== undefined) l.preferredHeight = this.cruise;', '    void l;', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M5', 'the roof clearance is ignored (hovers inside a tall dock)', `${SIM}/ai/dock/index.ts`, 'const top = (this.world.get(this.targetId)?.geometry.height ?? 0) + DOCK_ROOF_CLEARANCE;', 'const top = 0;', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M6', 'a center delivery records no gather cycle', `${SIM}/ai/dock/index.ts`, "else if (dock.kind === 'supplyCenter' && truck.boxes() > 0) mode = 'deliver';", '', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M7', 'the gather byte carries the wrong mode code', `${SIM}/supply/gather.ts`, 'const MODE_CODE: Record<GatherMode, number> = { gather: 1, deliver: 2 };', 'const MODE_CODE: Record<GatherMode, number> = { gather: 2, deliver: 1 };', 'packages/sim/tests/supply/gatherVisuals.test.ts'],
  ['M8', 'the snapshot does not write the supply count', `${SIM}/snapshot/encode.ts`, 'v.setUint16(off.supply + 2 * i, Math.min(65535, supplyCount(o)), true);', '', 'packages/sim/tests/snapshot/snapshotV6.test.ts'],
  ['M9', 'the snapshot does not write the gather byte', `${SIM}/snapshot/encode.ts`, 'v.setUint8(off.gather + i, gatherByte(o, world.tick));', '', 'packages/sim/tests/snapshot/snapshotV6.test.ts'],
  ['M10', 'the claw line never goes down in a gather interval', 'packages/client/src/render/gatherMath.ts', 'out.clawLine = i.reach * ease(p / down);', 'out.clawLine = 0;', 'packages/client/tests/render/gatherMath.test.ts'],
  ['M11', 'the bundle is not lowered at a center', 'packages/client/src/render/gatherMath.ts', 'out.slingExtra = i.reach * ease(p / lower);', 'out.slingExtra = 0;', 'packages/client/tests/render/gatherMath.test.ts'],
  ['M12', 'EA box-count rule: floor instead of ceil', 'packages/client/src/render/gatherMath.ts', 'Math.ceil((total * Math.max(0, current)) / max)', 'Math.floor((total * Math.max(0, current)) / max)', 'packages/client/tests/render/gatherMath.test.ts'],
  ['M13', 'the released bundle is left at world coordinates when it hangs again', `${CL}/render/gatherRig.ts`, '      this.bundle.position.set(0, 0, 0);\n', '', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M14', 'a unit with its own CARRYING/DOCKING art still gets the generic rig', `${CL}/render/units.ts`, "const native = tmpl !== undefined && (tmpl.handlesCondition('carrying') || tmpl.handlesCondition('docking'));", 'const native = false;', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M15', 'a flier lowers its line to the ground inside a supply building, not to its top', `${CL}/render/units.ts`, 'if (g !== undefined && Math.hypot(p.x - s.x, p.y - s.y) <= Math.max(g.majorRadius, g.minorRadius)) top = Math.max(top, s.z + g.height);', '', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M16', 'a bed shows more crates than the carrier holds', `${CL}/render/gatherRig.ts`, 'const count = Math.min(Math.max(0, Math.trunc(level)), this.capacity);', 'const count = Math.max(0, Math.trunc(level));', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M17', 'the numbered boxes of a pile never hide', `${CL}/render/skin.ts`, 'const want = boxesToShow(p.supply.bones.length, pose.supply, max);', 'const want = p.supply.bones.length;', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M18', 'the stand-in dock never shows its stock', `${CL}/render/standIns.ts`, 'meta.crates.forEach((c, i) => c.setEnabled(i < n));', '', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M19', 'the progress is eased across the start of the next interval', `${CL}/sim/snapshotStore.ts`, 'cur.gatherMode !== null && cur.gatherMode === prev.gatherMode && cur.gatherProgress >= prev.gatherProgress ? lerp', 'cur.gatherMode !== null ? lerp', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M20', 'the pose ignores the supply count of the snapshot', `${CL}/sim/snapshotStore.ts`, 'supply: s.supply?.[i] ?? 0,', 'supply: 0,', 'apps/game/tests/supplyVisuals.test.ts'],
  ['M21', 'art with painted-on crates gets no stock pile', `${CL}/render/units.ts`, 'if (t !== undefined && !t.hasProcedural(\'supply\')) {', 'if (false) {', 'apps/game/tests/supplyVisuals.test.ts'],
];

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const report = [];
for (const [id, what, file, from, to, test] of MUTATIONS) {
  if (only !== null && !only.includes(id)) continue;
  const path = join(ROOT, file);
  const original = readFileSync(path, 'utf8');
  if (!original.includes(from)) { report.push(`${id}  NOT APPLIED (source text not found)  ${what}`); continue; }
  writeFileSync(path, original.replace(from, to));
  const outFile = join(ROOT, '.vitest', 'supply-mutation.json');
  rmSync(outFile, { force: true });
  try {
    execFileSync('npx', ['vitest', 'run', test, '--reporter=json', `--outputFile=${outFile}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: 'ignore' });
  } catch { /* a failing run exits non-zero: that is the point */ } finally {
    writeFileSync(path, original);
  }
  let failed = [];
  let total = 0;
  if (existsSync(outFile)) {
    const j = JSON.parse(readFileSync(outFile, 'utf8'));
    for (const f of j.testResults) for (const t of f.assertionResults) { total++; if (t.status === 'failed') failed.push(t.fullName); }
  }
  // a runner that ran nothing proves nothing: count the tests, not just the verdict
  const verdict = total === 0 ? 'RUNNER BROKEN' : failed.length > 0 ? 'KILLED' : 'SURVIVED';
  report.push(`${id}  ${verdict}  (${total} tests)  ${what}\n      ${failed.slice(0, 3).join('\n      ') || '-'}`);
  console.log(report[report.length - 1]);
}
console.log('\n' + report.join('\n'));
