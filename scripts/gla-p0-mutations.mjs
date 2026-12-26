#!/usr/bin/env node
// Mutation evidence for the GLA milestone phase 0 kernel (docs/plans/milestone-gla.md section 10, mutations 1-4, and the other real pieces): each mutation breaks ONE mechanism in the
// source, runs the named test files, expects a named test to FAIL, and puts the file back. A mutation that no test notices is reported and the script exits 1.
//   node scripts/gla-p0-mutations.mjs [--only <substring of the mutation name>]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const S = 'packages/sim/src/';
const T = 'packages/sim/tests/';

/** [name, file, from, to, test files, a substring one failing test must contain] */
const MUTATIONS = [
  ['P0-1 build variations not drawn (always the parent)', `${S}core/world.ts`, 'if (variations !== undefined && variations.length > 0) {', 'if (false as boolean && variations !== undefined && variations.length > 0) {',
    [`${T}content/buildVariations.test.ts`, `${T}scenario/glaScenarios.test.ts`], 'never makes the parent'],
  ['P0-2 tunnel capacity per tunnel instead of shared', `${S}player/tunnels.ts`, 'return contained.length < (w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY);',
    'return contained.length < (w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY) * Math.max(1, tunnels.length);', [`${T}player/tunnels.test.ts`, `${T}scenario/glaScenarios.test.ts`], 'the 11th is refused'],
  ['P0-3 cave-in on the first tunnel destroyed', `${S}player/tunnels.ts`, 'if (tunnels.length === 0) {', 'if (tunnels.length <= 1) {', [`${T}player/tunnels.test.ts`, `${T}scenario/glaScenarios.test.ts`], 'while another stands'],
  ['P0-4 power sabotage ignored by supplyRatio', `${S}player/economy.ts`, 'if (sabotaged(s)) return 0;', 'if (false as boolean && sabotaged(s)) return 0;', [`${T}player/powerSabotage.test.ts`], 'ratio 0 and a brown-out'],
  ['P0-5 sabotage never ends (the step does not clear it)', `${S}player/economy.ts`, 'if (s.powerSabotagedUntil !== 0 && world.tick > s.powerSabotagedUntil) {', 'if (false as boolean) {', [`${T}player/powerSabotage.test.ts`, `${T}scenario/glaScenarios.test.ts`], 'lasts through tick 899'],
  ['P0-6 transferAttackers re-aims nobody', `${S}combat/runtime.ts`, 'ai.transferAttack(from, to);', '/* mutated */', [`${T}combat/transferAttackers.test.ts`], 'every unit that attacks'],
  ['P0-7 the machine forgets the goal object on a transfer', `${S}ai/machine.ts`, 'this.goalValue = { ...g, target: to };', '/* mutated */', [`${T}combat/transferAttackers.test.ts`], 'goal'],
  ['P0-8 enterAndCollide ignores the relation (hijack of a friendly vehicle)', `${S}contain/enterCollide.ts`, 'if (powerTargetVerdict(world, player, button ?? enterCollideButton(world, actor, kind) ?? bareButton(kind), { obj: target.id }) !== null) return \'invalidTarget\';', '',
    [`${T}commands/enterCollide.test.ts`], 'refuses a friendly vehicle'],
  ['P0-9 enterAndCollide never calls the module on contact', `${S}contain/enterCollide.ts`, 'const done = (obj.slots.infiltrate as NonNullable<SimObject[\'slots\'][\'infiltrate\']>).execute(arg.kind, target);', 'const done = true;',
    [`${T}commands/enterCollide.test.ts`, `${T}scenario/glaScenarios.test.ts`], 'hijacked'],
  ['P0-10 specialPowerConstruct skips the site check', `${S}power/construct.ts`, "if (!constructSiteLegal(world, source, button.object, command.pos, command.yaw)) return 'illegalLocation';", '',
    [`${T}power/construct.test.ts`], 'refuses a site on the command centre'],
  ['P0-11 snapshot v5 sends the enemy the true template of a disguised object', `${S}snapshot/encode.ts`, ': { ...row, template: d.template, owner: d.player, disguise: { template: d.template, player: d.player } };',
    ': { ...row, disguise: { template: d.template, player: d.player } };', [`${T}snapshot/snapshotV5.test.ts`], 'an enemy viewer is told the disguise'],
  ['P0-12 snapshot v5 sends a masked hole to everyone', `${S}snapshot/encode.ts`, "if (hasStatus(o.status, 'masked') && o.owner !== viewer) continue;", '', [`${T}snapshot/snapshotV5.test.ts`], 'a masked hole is sent'],
  ['P0-13 the perception function fools the owner\'s allies too', `${S}vision/disguise.ts`, "if (viewer === obj.owner || world.relationship(viewer, obj.owner) === 'allies') return null;", '',
    [`${T}vision/disguise.test.ts`, `${T}scenario/glaScenarios.test.ts`], 'perceivedAs'],
  ['P0-14 a parent and its chassis are not equivalent', `${S}content/equivalent.ts`, 'if (a.buildVariations?.includes(b.id) === true) return true;', '', [`${T}content/buildVariations.test.ts`], 'isEquivalentTemplate'],
  ['P0-15 tunnel heal ignores the full-heal time', `${S}player/tunnels.ts`, 'if (now - entered >= framesForFullHeal) body.heal(body.maxHealth, undefined);', 'if (false as boolean) body.heal(body.maxHealth, undefined);', [`${T}player/tunnels.test.ts`], 'healing'],
  ['P0-16 the live tunnel capacity is not read at the next enter', `${S}player/tunnels.ts`, 'capacity: () => w().gameData.maxTunnelCapacity ?? DEFAULT_MAX_TUNNEL_CAPACITY,', 'capacity: () => DEFAULT_MAX_TUNNEL_CAPACITY,',
    [`${T}player/tunnels.test.ts`, `${T}content/live.test.ts`], 'a lowered capacity'],
  ['P0-17 attachInfiltrate returns the last refusal and runs the first module whether or not it accepts', `${S}infiltrate/slot.ts`, 'if (m.kind === kind && m.validate(target) === null) return m.execute(target);', 'if (m.kind === kind) return m.execute(target);',
    [`${T}commands/enterCollide.test.ts`], 'attachInfiltrate'],
  ['P0-18 overlays do not read forward 4 to 5', 'packages/packs/src/migrateOverlay.ts', '{ from: 3, to: 4 }, { from: 4, to: 5 }', '{ from: 3, to: 4 }', ['packages/packs/tests/overlayReadForward.test.ts'], 'overlays across the 4 to 5 step'],
  ['P0-19 the converter forgets the tunnel capacity', 'packages/packs/src/validateRules.ts', 'file.entries.map((e) => ({ ...e, maxTunnelCapacity: DEFAULT_MAX_TUNNEL_CAPACITY_V5 }))', 'file.entries',
    ['packages/packs/tests/rulesValidateV5.test.ts'], 'maxTunnelCapacity 10'],
  ['P0-20 the make-roster script misses the Sneak Attack button', 'scripts/make-roster.mjs', "      case 'specialPowerConstruct':\n      case 'specialPowerConstructFromShortcut':\n", "      case 'noSuchAction':\n",
    [`${T}commands/rosterAllSides.test.ts`], 'make-roster'],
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
  const out = join(mkdtempSync(join(tmpdir(), 'gla-mut-')), 'r.json');
  writeFileSync(path, original.replace(from, to));
  let failing = [];
  try {
    const env = { ...process.env, GEN_PACKS: process.env.GEN_PACKS ?? '/private/tmp/gen-packs-gla-v4', GEN_MAPS_PACKS: process.env.GEN_MAPS_PACKS ?? '/private/tmp/gen-packs-gla-v4' };
    try {
      execFileSync('npx', ['vitest', 'run', ...tests, '--reporter=json', `--outputFile=${out}`], { cwd: root, env, stdio: 'ignore' });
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
