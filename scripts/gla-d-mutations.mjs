#!/usr/bin/env node
// Mutation evidence for the GLA generals scenarios (zh/gla-d-*): each mutation breaks ONE thing (a line of sim source, or the scenario's own data), runs the scenario on the real pack,
// expects a named expectation line to FAIL, and puts everything back. A mutation nobody notices is reported and the script exits 1. Needs the real-data pack:
//   node scripts/gla-d-mutations.mjs [--packs /private/tmp/gen-packs-look] [--only <substring of the mutation name>]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const packs = flag('--packs', '/private/tmp/gen-packs-look');
const only = flag('--only', null);
const S = 'packages/sim/src/';
const SC = 'packages/sim/scenarios/zh/';

/** Source mutations: [name, source file, from, to, scenario, a substring the FAIL line must contain] */
const SOURCE = [
  ['kell: the unpack takes one tick longer', `${S}specialAbility/index.ts`, 'this.animTicks = this.cfg.unpackTimeTicks;', 'this.animTicks = this.cfg.unpackTimeTicks + 1;', 'gla-d-demo-kell-timed', 'TimedC4Charge at tick 177'],
  ['kell: the remote charge is not an always-validating module (one tick later)', `${S}specialAbility/index.ts`, 'this.animTicks = this.cfg.unpackTimeTicks;', 'this.animTicks = this.cfg.unpackTimeTicks + 1;', 'gla-d-demo-kell-remote', 'RemoteC4Charge at tick 176'],
  ['demolitions: the death weapon ignores its upgrade (always on)', `${S}fire/deathWeapon.ts`, 'let active = cfg.startsActive === true;', 'let active = true;', 'gla-d-demo-destroyed-off', 'plant health'],
  ['demolitions: the death weapon never fires', `${S}fire/deathWeapon.ts`, 'if (!active || !isDieApplicable(', 'if (true || !isDieApplicable(', 'gla-d-demo-destroyed', 'plant health'],
  ['suicide: the blast is centred on the target, who is the primary victim (DamageDealtAtSelfPosition unread)', `${S}combat/weaponSet.ts`, "const atSelf = def.native['damageDealtAtSelfPosition'] === true;", 'const atSelf = false as boolean;', 'gla-d-demo-terrorist', 'plant health'],
  ['suicide: a radius-0 SUICIDE weapon does not kill its firer', `${S}combat/radiusDamage.ts`, 'if (radius === 0 && killsSelf) {', 'if (false as boolean && radius === 0 && killsSelf) {', 'gla-d-demo-suicide-bomb', 'reb alive'],
  ['stealth: an innate module cannot stealth by itself', `${S}vision/stealth.ts`, "if (cfg.innateStealth === true) setStatus(obj.status, 'canStealth');", '', 'gla-d-stealth-rebel', 'slth as visible at tick 100'],
  ['stealth: attacking does not forbid stealth', `${S}vision/stealth.ts`, "if (flags.has('attacking') && (firing ||", "if (false as boolean && (firing ||", 'gla-d-stealth-rebel-attack', 'slth as stealthed at tick 95'],
  ['poison: a dose every 4 ticks instead of 3', `${S}hazard/index.ts`, 'this.damageTick = now + this.cfg.poisonDamageIntervalTicks;', 'this.damageTick = now + this.cfg.poisonDamageIntervalTicks + 1;', 'gla-d-toxin-gamma-rebel', 'interval'],
  ['poison: a dose every 4 ticks instead of 3 (tractor)', `${S}hazard/index.ts`, 'this.damageTick = now + this.cfg.poisonDamageIntervalTicks;', 'this.damageTick = now + this.cfg.poisonDamageIntervalTicks + 1;', 'gla-d-toxin-gamma-tractor', 'interval'],
];

/** Data mutations: [name, scenario, a function editing the parsed scenario, a substring the FAIL line must contain] */
const DATA = [
  ['demo terrorist: a stock Terrorist (500 / 300, allies too)', 'gla-d-demo-terrorist', (sc) => { sc.objects[0].template = 'zh.GLAInfantryTerrorist'; }, 'plant health'],
  ['kell timed: a plain GLA Kell has no charges', 'gla-d-demo-kell-timed', (sc) => { sc.objects[0].template = 'zh.GLAInfantryJarmenKell'; }, 'TimedC4Charge at tick 177'],
  ['kell remote: a plain GLA Kell has no charges', 'gla-d-demo-kell-remote', (sc) => { sc.objects[0].template = 'zh.GLAInfantryJarmenKell'; }, 'RemoteC4Charge at tick 176'],
  ['demolitions: the player never researched the upgrade', 'gla-d-demo-destroyed', (sc) => { delete sc.players[0].upgrades; }, 'plant health'],
  ['stealth: the Stealth General\'s Rebel is a stock Rebel', 'gla-d-stealth-rebel', (sc) => { sc.objects[0].template = 'zh.GLAInfantryRebel'; sc.objects[1].template = 'zh.GLAInfantryRebel'; sc.objects[2].owner = 'glav'; }, 'slth as visible at tick 100'],
  ['stealth attack: nothing stops the shooting (the plant lives)', 'gla-d-stealth-rebel-attack', (sc) => { sc.commands = []; }, 'slth as visible at tick'],
  ['toxin rebel: the player never researched Gamma', 'gla-d-toxin-gamma-rebel', (sc) => { delete sc.players[0].upgrades; }, 'GC_Chem_GLARebelGunGamma'],
  ['toxin tractor: the player never researched Gamma', 'gla-d-toxin-gamma-tractor', (sc) => { delete sc.players[0].upgrades; }, 'Chem_ToxinTruckGunGamma'],
  ['toxin rebel: the stock Rebel has the Gamma gun', 'gla-d-toxin-gamma-rebel', (sc) => { sc.objects[0].template = 'zh.GLAInfantryRebel'; }, 'GC_Chem_GLARebelGunGamma'],
];

function run(file) {
  const out = join(mkdtempSync(join(tmpdir(), 'gla-d-mut-')), 'r.txt');
  let text = '';
  try {
    text = execFileSync('npx', ['tsx', 'packages/sim/cli/scenario.ts', file, '--packs', packs], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000 });
  } catch (e) {
    text = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  }
  writeFileSync(out, text);
  return text;
}

let missed = 0;
let ran = 0;
const check = (name, text, expect) => {
  const fails = text.split('\n').filter((l) => l.includes('FAIL'));
  const hit = fails.find((l) => l.includes(expect));
  console.log(`${hit ? 'OK   ' : 'MISS '} ${name}\n        ${hit ? hit.trim() : fails.length ? `failed, but not on "${expect}": ${fails.map((l) => l.trim()).join(' | ')}` : 'NOTHING FAILED'}`);
  if (!hit) missed++;
};

for (const [name, file, from, to, scenario, expect] of SOURCE) {
  if (only !== null && !name.includes(only)) continue;
  ran++;
  const path = join(root, file);
  const original = readFileSync(path, 'utf8');
  if (!original.includes(from)) { console.log(`SKIP  ${name}: the text to mutate is not in ${file}`); missed++; continue; }
  writeFileSync(path, original.replace(from, to));
  try { check(name, run(`${SC}${scenario}.json`), expect); } finally { writeFileSync(path, original); }
}
for (const [name, scenario, edit, expect] of DATA) {
  if (only !== null && !name.includes(only)) continue;
  ran++;
  const path = join(root, `${SC}${scenario}.json`);
  const original = readFileSync(path, 'utf8');
  const sc = JSON.parse(original);
  edit(sc);
  writeFileSync(path, `${JSON.stringify(sc, null, 2)}\n`);
  try { check(name, run(`${SC}${scenario}.json`), expect); } finally { writeFileSync(path, original); }
}
console.log(`${ran} mutations, ${missed} not noticed`);
process.exit(missed === 0 ? 0 : 1);
