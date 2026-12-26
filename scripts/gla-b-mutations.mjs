#!/usr/bin/env node
// Mutation evidence for GLA WP-B (docs/plans/milestone-gla.md section 10, mutations 2, 3, 11-15, and the other pieces of the package): each mutation breaks ONE mechanism in the source, runs
// the named test files, expects a named test to FAIL, and puts the file back. A mutation that no test notices is reported and the script exits 1.
//   node scripts/gla-b-mutations.mjs [--only <substring of the mutation name>]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const S = 'packages/sim/src/';
const T = 'packages/sim/tests/';
const SC = `${T}scenario/glaBScenarios.test.ts`;

/** [name, file, from, to, test files, a substring one failing test must contain] */
const MUTATIONS = [
  ['#2 tunnel capacity per tunnel instead of shared', `${S}player/tunnels.ts`, 'return contained.length < (w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY);',
    'return contained.length < (w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY) * Math.max(1, tunnels.length);', [SC, `${T}contain/tunnel.test.ts`], 'gla-b-tunnel.json'],
  ['#3 cave-in on the first tunnel destroyed', `${S}player/tunnels.ts`, 'if (tunnels.length === 0) {', 'if (tunnels.length <= 1) {', [SC, `${T}contain/tunnel.test.ts`], 'gla-b-tunnel.json'],
  ['#11 tunnel heal per frame ignores the full-heal time', `${S}contain/tunnel.ts`, 'if (this.registered) tracker.heal(this.cfg.timeForFullHealTicks);', 'if (this.registered) tracker.heal(Number.MAX_SAFE_INTEGER);',
    [SC, `${T}contain/tunnel.test.ts`], 'gla-b-tunnel-heal.json'],
  ['#12 rider swap keeps the old weapon-set flag', `${S}contain/riderChange.ts`, '      me.slots.weapons?.setWeaponSetCondition(row.weaponSetFlag, false);\n', '', [SC, `${T}contain/riderChange.test.ts`], 'gla-b-combat-bike.json'],
  ['#13 undead body dies on the first lethal hit', `${S}combat/undeadBody.ts`, '      info.amount = Math.min(info.amount, this.health - 1);\n      start = true;\n', '', [SC, `${T}combat/battleBus.test.ts`], 'gla-b-battle-bus.json'],
  ['#14 re-crew keeps the vehicle neutral', `${S}pilot/killPilot.ts`, "  world.changeOwner(vehicle, owner, 'recrew');\n", '', [SC, `${T}pilot/killPilot.test.ts`], 'gla-b-kell-snipe.json'],
  ['#15 mob members ignore MustCatchUpRadius', `${S}mob/index.ts`, 'if (away > must * must) {', 'if (false as boolean && away > must * must) {', [SC, `${T}mob/mob.test.ts`], 'gla-b-mob.json'],
  // the rest of the package
  ['B-16 a sniped vehicle is not made unmanned', `${S}pilot/killPilot.ts`, "  world.setDisabled(victim, 'unmanned', true);\n", '', [SC, `${T}pilot/killPilot.test.ts`], 'gla-b-kell-snipe.json'],
  ['B-17 the container passes no weapon bonus', `${S}contain/open.ts`, 'if (this.cfg.weaponBonusPassedToPassengers !== true) return [];', 'return [];', [SC, `${T}contain/transportKeys.test.ts`], 'gla-b-transport-keys.json'],
  ['B-18 passengers are not turned at their victims', `${S}contain/open.ts`, "if (this.mode === 'transport' && this.list.length > 0 && pilotRulesOn(world)) this.faceRidersAtVictims();", '', [SC], 'gla-b-transport-keys.json'],
  ['B-19 an empty bike never scuttles', `${S}contain/riderChange.ts`, 'if (!this.replacing) {', 'if (false as boolean) {', [SC, `${T}contain/riderChange.test.ts`], 'gla-b-combat-bike.json'],
  ['B-20 a replaced rider scuttles the bike', `${S}contain/riderChange.ts`, '    this.replacing = true;\n', '', [`${T}contain/riderChange.test.ts`], 'kicks the old one out at once'],
  ['B-21 the puddle needs no minimum number of shots', `${S}fire/afterCooldown.ts`, 'if (cfg.minShotsToCreateOcl <= this.consecutiveShots) this.fireOcl();\n      }\n    } else if', 'this.fireOcl();\n      }\n    } else if',
    [`${T}fire/afterCooldown.test.ts`, SC], 'fewer than MinShotsToCreateOCL'],
  ['B-22 the puddle is not capped', `${S}fire/afterCooldown.ts`, ', cfg.oclLifetimeMaxCapTicks);', ', Number.MAX_SAFE_INTEGER);', [`${T}fire/afterCooldown.test.ts`], 'capped at OCLLifetimeMaxCap'],
  ['B-23 the bus takes no throw damage', `${S}combat/battleBusDeath.ts`, '?.processDamageToContained?.(this.cfg.percentDamageToPassengers / 100);', '?.processDamageToContained?.(0);', [SC, `${T}combat/battleBus.test.ts`], 'gla-b-battle-bus.json'],
  ['B-24 the empty hulk is never killed', `${S}combat/battleBusDeath.ts`, '} else if (ctx.tick > this.penaltyTick) {', '} else if (false as boolean) {', [`${T}combat/battleBus.test.ts`], 'an empty hulk is killed'],
  ['B-25 a full network is not rejected tunnelFull', `${S}commands/handlers.ts`, "return slot.used() >= slot.capacity() ? 'tunnelFull' : 'invalidTarget';", "return 'invalidTarget';", [SC, `${T}contain/tunnel.test.ts`], 'gla-b-tunnel.json'],
  ['B-26 a unit cannot leave by another tunnel than it entered', `${S}contain/exit.ts`, 'c.holds?.(obj) ?? obj.containedBy === targetId', 'obj.containedBy === targetId', [SC, `${T}contain/tunnel.test.ts`], 'gla-b-tunnel.json'],
  ['B-27 selling the last tunnel kills its passengers', `${S}contain/tunnel.ts`, 'if (this.tracker(this.network).tunnelIds().length === 1) this.evacuateInstantly();', '', [`${T}contain/tunnel.test.ts`], 'selling the LAST tunnel'],
  ['B-28 the mob member never bails out', `${S}mob/index.ts`, 'if (this.crisis > cfg.catchUpCrisisBailTimeTicks) {', 'if (false as boolean) {', [`${T}mob/mob.test.ts`], 'cannot catch up'],
  ['B-29 a manned vehicle may be re-crewed', `${S}pilot/killPilot.ts`, "  return isUnmanned(target) ? null : 'notUnmanned';", '  return null;', [`${T}pilot/killPilot.test.ts`], 'manned vehicle'],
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
  const out = join(mkdtempSync(join(tmpdir(), 'gla-b-mut-')), 'r.json');
  writeFileSync(path, original.replace(from, to));
  const failing = [];
  try {
    try {
      execFileSync('npx', ['vitest', 'run', ...tests, '--reporter=json', `--outputFile=${out}`], { cwd: root, stdio: 'ignore' });
    } catch { /* a failing run exits non-zero: that is the point */ }
    const report = JSON.parse(readFileSync(out, 'utf8'));
    for (const f of report.testResults) for (const a of f.assertionResults) if (a.status === 'failed') failing.push(`${a.ancestorTitles.join(' > ')} > ${a.title}`);
  } finally {
    writeFileSync(path, original);
  }
  const hit = failing.some((t) => t.includes(expectFail));
  if (failing.length === 0 || !hit) missed++;
  console.log(`${failing.length === 0 ? 'MISS ' : hit ? 'CAUGHT' : 'OTHER'} ${name}\n        ${failing.length} failing, e.g. ${failing.slice(0, 2).join(' | ').slice(0, 220)}`);
}
console.log(`${ran - missed} of ${ran} mutations caught by the named test`);
process.exit(missed === 0 ? 0 : 1);
