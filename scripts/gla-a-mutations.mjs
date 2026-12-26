#!/usr/bin/env node
// Mutation evidence for GLA WP-A (docs/plans/milestone-gla.md section 10, mutations 5-10, and one per other mechanism): each mutation breaks ONE mechanism in the source, runs the named test
// files, expects a named test to FAIL, and puts the file back. A mutation that no test notices is reported and the script exits 1.
//   node scripts/gla-a-mutations.mjs [--only <substring of the mutation name>]
// (Mutation 8, "the worker takes the AI's dozer job while ferrying", belongs to WP-C's AI branch; WP-A's half is the query the AI reads: the worker's ferrying flag. A-8 mutates that.)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const S = 'packages/sim/src/';
const T = 'packages/sim/tests/';
const SCEN = `${T}scenario/glaAScenarios.test.ts`;

/** [name, file, from, to, test files, a substring one failing test must contain] */
const MUTATIONS = [
  ['A-5 the hole spawns its worker at once (no WorkerRespawnDelay)', `${S}rebuild/index.ts`, 'this.waitTicks = this.cfg.workerRespawnDelayTicks;', 'this.waitTicks = 1;', [`${T}rebuild/hole.test.ts`, SCEN], 'the worker appears 600 ticks'],
  ['A-6a the hole is not masked while it rebuilds (the status is never set)', `${S}rebuild/index.ts`, "setStatus(obj.status, 'masked'); // nor select", 'void 0; // nor select', [`${T}rebuild/hole.test.ts`], 'the hole is masked while the site stands'],
  ['A-6b auto-acquire ignores the masked status', `${S}combat/targeting.ts`, "if (hasStatus(candidate.status, 'masked')) return false;", '', [`${T}rebuild/hole.test.ts`], 'the hole is masked while the site stands'],
  ['A-7 salvage gives money / a level before the weapon upgrade', `${S}crates/salvage.ts`, 'if (eligibleForWeapon(other) && chancePasses(ctx, cfg.weaponChanceFraction)) {', 'if (false as boolean && eligibleForWeapon(other) && chancePasses(ctx, cfg.weaponChanceFraction)) {',
    [`${T}crates/salvage.test.ts`, SCEN], '3rd and 4th pickups'],
  ['A-8 the worker never reports it is ferrying supplies (what the AI reads before it takes a worker as a dozer)', `${S}supply/truck.ts`, 'return this.state === WANTING || this.state === DOCKING;', 'return false;', [`${T}worker/worker.test.ts`], 'ferrying'],
  ['A-9 the Scud Storm fires one shot (numberOfShots ignored)', `${S}ocl/runtime.ts`, 'ai.attackPosition({ x: at.x, y: at.y }, step.numberOfShots);', 'ai.attackPosition({ x: at.x, y: at.y }, 1);', [`${T}power/scudStorm.test.ts`, SCEN], 'exactly nine shots'],
  ['A-10 Cash Bounty pays every level at once', `${S}power/modules/cashBounty.ts`, 'if (share > best && holdsScience(world, player, cfg.specialPower)) best = share;', 'if (holdsScience(world, player, cfg.specialPower)) best += share;', [`${T}power/cashBounty.test.ts`, SCEN], 'only the HIGHEST'],
  ['A-11 Cash Bounty multiplies in double precision (30.000000000000004 rounds up to 31)', `${S}power/modules/cashBounty.ts`, 'Math.ceil(Math.fround(cost * percent))', 'Math.ceil(cost * percent)', [`${T}power/cashBounty.test.ts`], 'float32'],
  ['A-12 the Demo Trap scans in manual mode', `${S}demoTrap/index.ts`, 'if (slot === cfg.manualModeWeaponSlot) return 1; // "Don\'t scan!"', '', [`${T}demoTrap/trap.test.ts`, SCEN], 'in manual mode an enemy'],
  ['A-13 the Demo Trap ignores IgnoreTargetTypes', `${S}demoTrap/index.ts`, 'if (cfg.ignoreTargetTypes.some((k) => other.template.kinds.includes(k))) continue;', '', [`${T}demoTrap/trap.test.ts`], 'IgnoreTargetTypes'],
  ['A-14 the GPS radius grows per second instead of per update', `${S}stealth/grant.ts`, 'this.scanRadius += cfg.radiusGrowRate;', 'this.scanRadius += cfg.radiusGrowRate / 30;', [`${T}stealth/grant.test.ts`, SCEN], 'starts at StartRadius 20'],
  ['A-15 spawn-point soldiers are not held', `${S}production/spawnPointExit.ts`, "this.world.setDisabled(unit, 'held', true); // \"You are stuck here, little man.\"", '', [`${T}production/spawnPoint.test.ts`], 'HELD'],
  ['A-16 the fake is not removed when it becomes real', `${S}upgrades/replaceObject.ts`, '    world.destroy(obj.id);\n', '', [`${T}production/fakeBuildings.test.ts`], 'upgrade replaces it'],
  ['A-17 the hole does not take the building\'s name', `${S}rebuild/index.ts`, 'world.transferName(self, hole);', '', [`${T}rebuild/hole.test.ts`], 'script name'],
  ['A-18 the hole does not heal', `${S}rebuild/index.ts`, 'body.heal(Math.fround(Math.fround(Math.fround(cfg.holeHealthRegenPercentPerSecond / 100) / 30) * body.maxHealth), obj.id);', 'void 0;', [`${T}rebuild/hole.test.ts`], 'heals 0.5 %'],
  ['A-19 a build order leaves the worker in the supply loop', `${S}ai/worker/index.ts`, 'if (r.ok) worker.leaveTruckMode();', 'if (r.ok) void 0;', [`${T}worker/worker.test.ts`], 'takes the worker out of the supply loop'],
  ['A-20 a reconstruction is charged', `${S}construction/construct.ts`, 'if (!reconstruct) world.services.economy.withdraw(', 'world.services.economy.withdraw(', [`${T}rebuild/hole.test.ts`], 'makes the site for free'],
  ['A-21 a lost site is not told to its hole', `${S}rebuild/index.ts`, 'const hole = holeOfSite(world, self);', 'const hole = undefined as SimObject | undefined;', [`${T}rebuild/hole.test.ts`], 'if the site is destroyed'],
  ['A-22 a structure under construction leaves a hole', `${S}rebuild/index.ts`, " || hasStatus(self.status, 'underConstruction')) return;", ') return;', [`${T}rebuild/hole.test.ts`], 'no hole for a structure under construction'],
  ['A-23 the shot limit never ends the attack', `${S}ai/states/attack.ts`, '(weaponsOf(env.obj)?.shotsFired ?? 0) - this.startShots >= this.maxShots', 'false', [`${T}power/scudStorm.test.ts`], 'stops after that many shots'],
  ['A-24 a stash worker is never forced into wanting (it would not gather by itself)', `${S}supply/truck.ts`, '    return this.forceWanting;\n  }\n  /** EA `isSupplyTruckBrainActiveAndBusy`', '    return false;\n  }\n  /** EA `isSupplyTruckBrainActiveAndBusy`', [`${T}worker/stash.test.ts`], 'forced into wanting'],
];

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
let missed = 0;
let ran = 0;
for (const [name, file, from, to, tests, expectFail] of MUTATIONS) {
  if (only !== null && !name.includes(only)) continue;
  ran++;
  const path = join(root, file);
  const original = readFileSync(path, 'utf8');
  if (!original.includes(from)) {
    console.log(`SKIP  ${name}: the text to mutate is not in ${file}`);
    missed++;
    continue;
  }
  const out = join(mkdtempSync(join(tmpdir(), 'gla-a-mut-')), 'r.json');
  writeFileSync(path, original.replace(from, to));
  const failing = [];
  try {
    try {
      execFileSync('npx', ['vitest', 'run', ...tests, '--reporter=json', `--outputFile=${out}`], { cwd: root, env: process.env, stdio: 'ignore' });
    } catch { /* a failing run exits non-zero: that is the point */ }
    const report = JSON.parse(readFileSync(out, 'utf8'));
    for (const f of report.testResults) for (const a of f.assertionResults) if (a.status === 'failed') failing.push(`${a.ancestorTitles.join(' > ')} > ${a.title}`);
  } finally {
    writeFileSync(path, original);
  }
  const hit = failing.some((t) => t.includes(expectFail));
  if (failing.length === 0 || !hit) missed++;
  console.log(`${failing.length === 0 ? 'MISS  ' : hit ? 'CAUGHT' : 'OTHER '} ${name}\n        ${failing.length} failing, e.g. ${failing.slice(0, 2).join(' | ').slice(0, 220)}`);
}
console.log(`${ran - missed} of ${ran} mutations caught by the named test`);
process.exit(missed === 0 ? 0 : 1);
