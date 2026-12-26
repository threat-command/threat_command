#!/usr/bin/env node
// Writes the real-data scenarios of the three GLA generals (packages/sim/scenarios/zh/gla-d-*.json) WITHOUT recorded hashes (`--record` adds them):
//   node scripts/make-gla-d-zh-scenarios.mjs
//   npm run scenario -- packages/sim/scenarios/zh/gla-d-*.json --packs <pack dir> --record
// Every expected number is worked out by hand from the stock INI (values the pack carries, read with the oracle of gla.real.test.ts), and the arithmetic is in each
// description. Nothing here is read back from a sim run. Mutation evidence (change the data or the mechanism, watch the named check fail) is in docs/decisions.md.
//
// The suicide scenarios need two sim fixes made with them (combat/weaponSet.ts: DamageDealtAtSelfPosition; combat/radiusDamage.ts: a radius-0 SUICIDE weapon kills its firer), see docs/decisions.md.
import { writeFileSync } from 'node:fs';

const o = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const base = (id, description, players, over) => ({
  schema: 'gen.scenario/5', id: `zh.${id}`, description, ruleset: { pack: 'zh-rules', schema: '^5' }, seed: 7,
  map: { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } }, players, objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const DEMO = 'zh.FactionGLADemolitionGeneral';
const STEALTH = 'zh.FactionGLAStealthGeneral';
const TOXIN = 'zh.FactionGLAToxinGeneral';
const usa = (money = 10000) => ({ id: 'usa', faction: 'zh.FactionAmerica', money, enemies: ['gla'] });

// ── Demo General: Colonel Kell's charges (the Demo twin of Colonel Burton's) ─────────────────────────────────────────────
// Demo_SpecialAbilityDemoKellTimedCharges / Demo_SpecialAbilityKellRemoteCharges are Burton's two powers with the same numbers: the specialAbility block of the Kell and of Burton
// differ only in the power id (checked field by field on the pack). So the Burton arithmetic (m6b-c-tnt-timed-charge, -remote-charges) carries over, with one difference that
// matters: the Kell's rifle is a SNIPER weapon and StructureArmor lists SNIPER 0 percent, so the Barracks takes nothing before the charge (Burton's smallArms shots took 2 x 20).
const kellPlayers = [{ id: 'gla', faction: DEMO, money: 10000, enemies: ['china'] }, { id: 'china', faction: 'zh.FactionChina', money: 10000, enemies: ['gla'] }];
out('gla-d-demo-kell-timed', base('gla-d-demo-kell-timed',
  'The Demolition General\'s Colonel Kell plants a timed charge (Demo_SpecialAbilityDemoKellTimedCharges: StartAbilityRange 0 = touch, UnpackTime 5,500 ms = 165 ticks, SpecialObject TimedC4Charge, MaxSpecialObjects 10, FleeRangeAfterCompletion 100) on a China Barracks he touches, ordered at tick 10. '
  + 'The TimedC4Charge has Lifetime 20,000 ms = 600 ticks and its slowDeath fires the charge weapon (2,000 primary within 25, 150 within 75, explosion) in the final phase (DestructionDelay 1 ms). INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1325, StickyBombUpdate.cpp 97-216, SlowDeathBehavior.cpp 347-378; '
  + 'the Kell and Burton specialAbility blocks are equal but for the power id, and the Kell stands as close as Burton does: 68.5 from a 36-wide box): the charge is made in the update that ends the unpack, 10 + 1 + 1 + 165 = 177 (power fired once); it rides the Barracks; '
  + 'the lifetime ends it at 177 + 600 = 777 and its death weapon hits the Barracks in the next tick: destroyed at 778. The Barracks keeps its full 1,000 health to tick 776: the Kell\'s rifle is damage type SNIPER and StructureArmor says SNIPER 0 percent '
  + '(Burton\'s rifle is small arms at 50 percent and took 2 x 20 in the Burton twin). The Kell flees 100 and lives (200 health, outside the 75 secondary blast). MUTATION: the plain GLA Kell has no such ability, so the order is refused and no charge is made.',
  kellPlayers, {
    objects: [o('kell', 'zh.Demo_GLAInfantryJarmenKell', 'gla', 400, 400), o('bld', 'zh.ChinaBarracks', 'china', 468.5, 400)],
    commands: [{ tick: 10, player: 'gla', type: 'specialPower', objects: ['kell'], power: 'zh.Demo_SpecialAbilityDemoKellTimedCharges', target: 'bld' }],
    run: { maxTicks: 800 },
    expect: [
      { check: 'event', type: 'specialPowerFired', where: { tick: 177 }, count: 1 },
      { check: 'templateCount', owner: 'gla', template: 'zh.TimedC4Charge', min: 0, max: 0, atTick: 176 },
      { check: 'templateCount', owner: 'gla', template: 'zh.TimedC4Charge', min: 1, max: 1, atTick: 177 },
      { check: 'templateCount', owner: 'gla', template: 'zh.TimedC4Charge', min: 1, max: 1, atTick: 776 },
      { check: 'templateCount', owner: 'gla', template: 'zh.TimedC4Charge', min: 0, max: 0, atTick: 778 },
      { check: 'object', ref: 'bld', field: 'health', is: 1000, atTick: 776 },
      { check: 'event', type: 'damaged', where: { victim: 'bld', damageType: 'explosion', tick: 778 }, count: 1 },
      { check: 'event', type: 'objectDied', where: { victim: 'bld', tick: 778 }, count: 1 },
      { check: 'alive', ref: 'bld', is: false },
      { check: 'alive', ref: 'kell' },
    ],
  }));
out('gla-d-demo-kell-remote', base('gla-d-demo-kell-remote',
  'The Demolition General\'s Colonel Kell plants a remote charge (Demo_SpecialAbilityKellRemoteCharges: UnpackTime 5,500 ms = 165 ticks, SkipPackingWithNoTarget, MaxSpecialObjects 8, UniqueSpecialObjectTargets, AlwaysValidateSpecialObjects; RemoteC4Charge has no lifetime) on a China Barracks at tick 10 '
  + 'and detonates it with the no-target use of the same power at tick 400. INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1530-1594, StickyBombUpdate::detonate 231-286; the block equals Burton\'s but for the power id, so his timing carries): the charge appears at tick 176 (the always-validating remote module also updates in the step that takes the order, '
  + 'one tick ahead of the timed one) and waits: it is there at tick 399 and the Barracks stands at its full 1,000 (the Kell\'s rifle is SNIPER and StructureArmor says SNIPER 0 percent); the no-target order at 400 detonates it (skipped packing): the charge is gone by 410 and the Barracks, which takes the weapon\'s 2,000, is destroyed. '
  + 'The no-target order goes through the Detonate button (Demo_Command_KellDetonateCharges), not the plant button that needs a target; a second one at 420, with no charge left, is accepted and does nothing (no refusal).',
  kellPlayers, {
    objects: [o('kell', 'zh.Demo_GLAInfantryJarmenKell', 'gla', 400, 400), o('bld', 'zh.ChinaBarracks', 'china', 468.5, 400)],
    commands: [
      { tick: 10, player: 'gla', type: 'specialPower', objects: ['kell'], power: 'zh.Demo_SpecialAbilityKellRemoteCharges', target: 'bld' },
      { tick: 400, player: 'gla', type: 'specialPower', objects: ['kell'], power: 'zh.Demo_SpecialAbilityKellRemoteCharges' },
      { tick: 420, player: 'gla', type: 'specialPower', objects: ['kell'], power: 'zh.Demo_SpecialAbilityKellRemoteCharges' },
    ],
    run: { maxTicks: 500 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'zh.RemoteC4Charge', min: 0, max: 0, atTick: 175 },
      { check: 'templateCount', owner: 'gla', template: 'zh.RemoteC4Charge', min: 1, max: 1, atTick: 176 },
      { check: 'templateCount', owner: 'gla', template: 'zh.RemoteC4Charge', min: 1, max: 1, atTick: 399 },
      { check: 'templateCount', owner: 'gla', template: 'zh.RemoteC4Charge', min: 0, max: 0, atTick: 410 },
      { check: 'object', ref: 'bld', field: 'health', is: 1000, atTick: 399 },
      { check: 'alive', ref: 'bld', is: false },
      { check: 'event', type: 'commandRejected', count: 0 },
    ],
  }));

// ── Demo General: the Demolitions upgrade turns every death into a blast ─────────────────────────────────────────────────
// Demo_Upgrade_SuicideBomb ("Demolitions", a player upgrade) activates two death.fireWeapon modules on the Demo Rebel and Kell: one for the death type SUICIDED (Demo_SuicideDynamitePackPlusFire, not built: see the header)
// and one for every other death type, which fires Demo_DestroyedWeapon: 50 within 60, 10 within 70, EXPLOSION, affecting self, enemies, neutrals and suicide, not allies.
const demoDeath = (id, upgrades) => base(id,
  'The Demolitions upgrade (Demo_Upgrade_SuicideBomb) makes a Demo Kell explode (the Rebel carries the same two modules; the Kell is used because his rifle is SNIPER and StructureArmor says SNIPER 0 percent, so he scratches nothing before he dies) when he dies of anything but a suicide (ModuleTag999 death.fireWeapon, triggeredBy the upgrade, every death type but SUICIDED, deathWeapon Demo_DestroyedWeapon: PrimaryDamage 50 within 60, SecondaryDamage 10 within 70, EXPLOSION, '
  + 'RadiusDamageAffects SELF ENEMIES NEUTRALS SUICIDE NOT_SIMILAR, so allies are spared). BASIS: the Kell stands at (672, 600), 28 from the centre of a USA Power Plant (800 health, StructureArmor EXPLOSION 100 percent, a 22 x 30 box) and so inside its bounding sphere: the primary 50 applies; '
  + 'a GLA Worker (100 health, unarmed) 40 away from the blast is an ally of the dying Kell and takes nothing. The Kell is killed at tick 5 (debug.kill, death type NORMAL), the weapon fires on that death: '
  + (upgrades ? 'the Power Plant is left with 800 - 50 = 750 health, the Worker with its 100. This scenario owns the upgrade.' : 'WITHOUT the upgrade (the control twin of the scenario with it) the module stays off: the Power Plant keeps its 800 and nothing is damaged.'),
  [{ id: 'gla', faction: DEMO, money: 10000, enemies: ['usa'], ...(upgrades ? { upgrades: ['zh.Demo_Upgrade_SuicideBomb'] } : {}) }, usa()], {
    objects: [o('reb', 'zh.Demo_GLAInfantryJarmenKell', 'gla', 672, 600), o('plant', 'zh.AmericaPowerPlant', 'usa', 700, 600), o('ally', 'zh.GLAInfantryWorker', 'gla', 660, 640)],
    commands: [{ tick: 5, player: 'gla', type: 'debug.kill', objects: ['reb'] }],
    run: { maxTicks: 60 },
    expect: [
      { check: 'alive', ref: 'reb', is: false },
      { check: 'object', ref: 'plant', field: 'health', is: upgrades ? 750 : 800 },
      { check: 'object', ref: 'ally', field: 'health', is: 100 },
      { check: 'event', type: 'damaged', where: { victim: 'plant', damageType: 'explosion' }, count: upgrades ? 1 : 0 },
    ],
  });
out('gla-d-demo-destroyed', demoDeath('gla-d-demo-destroyed', true));
out('gla-d-demo-destroyed-off', demoDeath('gla-d-demo-destroyed-off', false));

// ── Demo General: the Terrorist's suicide bomb and the Demolitions upgrade's suicide button ─────────────────────────────────
// TerroristSuicideWeapon: AttackRange 1, DamageDealtAtSelfPosition Yes, RadiusDamageAffects SELF SUICIDE, so a Terrorist ordered at a target walks up and the shot kills only him, with death type SUICIDED (Weapon.cpp:1032, 1059).
// His death.fireWeapon for SUICIDED then fires the dynamite at his own position: Demo_SuicideDynamitePack is PrimaryDamage 700 within 18, SecondaryDamage 300 within 50, EXPLOSION, RadiusDamageAffects SELF ENEMIES NEUTRALS SUICIDE NOT_SIMILAR
// (the stock SuicideDynamitePack is 500 / 300 and also lists ALLIES), and the Demo Terrorist fires it for no other death type.
out('gla-d-demo-terrorist', base('gla-d-demo-terrorist',
  'The Demolition General\'s Terrorist blows himself up harder than the stock one, and spares his friends. BASIS: Demo_GLAInfantryTerrorist is ordered at a USA Power Plant (800 health, StructureArmor EXPLOSION 100 percent, a 22 x 30 box) 100 away at tick 3. TerroristSuicideWeapon (AttackRange 1, DamageDealtAtSelfPosition) kills only the Terrorist, '
  + 'death type SUICIDED, and his death.fireWeapon for SUICIDED fires Demo_SuicideDynamitePack at the spot where he stands, at the plant\'s wall: PrimaryDamage 700 within 18 (the plant is inside, he is against its bounding sphere), so the plant is left with 800 - 700 = 100, read at tick 120: he is there by tick 97 at the latest (at most 78 to walk, from 600 to the plant\'s wall at 678, at the FastHumanLocomotor\'s 25 units a second = 94 ticks, plus the order at tick 3) and the plant\'s BaseRegenerateUpdate waits 150 ticks after a hit before it mends anything, so nothing has healed yet. '
  + 'RadiusDamageAffects has no ALLIES (the stock dynamite does): a GLA Worker (100 health, unarmed) beside the blast, about 40 away and so inside the 300 secondary radius of 50, takes nothing and keeps its 100. '
  + 'MUTATION: the stock GLA Terrorist leaves the plant at 800 - 500 = 300 and kills the Worker (300 on 100 health).',
  [{ id: 'gla', faction: DEMO, money: 10000, enemies: ['usa'] }, usa()], {
    objects: [o('t', 'zh.Demo_GLAInfantryTerrorist', 'gla', 600, 600), o('plant', 'zh.AmericaPowerPlant', 'usa', 700, 600), o('ally', 'zh.GLAInfantryWorker', 'gla', 660, 640)],
    commands: [{ tick: 3, player: 'gla', type: 'attackObject', objects: ['t'], target: 'plant' }],
    run: { maxTicks: 200 },
    expect: [
      { check: 'alive', ref: 't', is: false },
      { check: 'object', ref: 'plant', field: 'health', is: 100, atTick: 120 },
      { check: 'alive', ref: 'ally' },
      { check: 'object', ref: 'ally', field: 'health', is: 100 },
      { check: 'event', type: 'objectDied', where: { victim: 't', deathType: 'suicided' }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'plant', damageType: 'explosion', amount: 700 }, count: 1 },
    ],
  }));
// Demo_Command_TertiarySuicide (needs Demo_Upgrade_SuicideBomb) fires the tertiary weapon TerroristSuicideNotARealWeapon: AttackRange 0, no radius, RadiusDamageAffects SUICIDE, DamageDealtAtSelfPosition: a radius-0 SUICIDE weapon kills its firer and
// does nothing else (Weapon.cpp:1285-1303). With the upgrade the Rebel's SUICIDED death module is on and fires Demo_SuicideDynamitePackPlusFire: 500 within 18, 300 within 50, enemies and neutrals only.
const demoSuicide = (id, upgrades) => base(id,
  'The Demolitions upgrade (Demo_Upgrade_SuicideBomb) gives the Demo Rebel and the Demo Kell a suicide button (Demo_Command_TertiarySuicide: FIRE_WEAPON, tertiary slot, needs the upgrade). BASIS: the tertiary weapon TerroristSuicideNotARealWeapon has no range, no radius and RadiusDamageAffects SUICIDE, so firing it kills only the unit that fires it (the Kell here: his rifle is SNIPER and StructureArmor says SNIPER 0 percent, so he scratches nothing before; the Rebel has the same weapon in the same slot and shoots the plant on his own) '
  + '(Weapon.cpp:1285-1303), death type SUICIDED. '
  + (upgrades
    ? 'With the upgrade (this scenario owns it) ModuleTag998 death.fireWeapon is on for SUICIDED and fires Demo_SuicideDynamitePackPlusFire at his own spot, 28 from the centre of a USA Power Plant (800 health, EXPLOSION 100 percent) and inside its bounding sphere: PrimaryDamage 500, so the plant is left with 800 - 500 = 300. A GLA Worker about 41 away is an ally and keeps its 100 (no ALLIES in RadiusDamageAffects). The Kell is dead. '
    : 'WITHOUT the upgrade (the control twin) the button is unavailable (Demo_Command_TertiarySuicide has the option NEED_UPGRADE) and the order is refused (one commandRejected): the Kell lives, the plant keeps its 800 and the Worker its 100. ')
  + 'The order is the tertiary-slot fireWeapon command at tick 5, at the Kell\'s own position.',
  [{ id: 'gla', faction: DEMO, money: 10000, enemies: ['usa'], ...(upgrades ? { upgrades: ['zh.Demo_Upgrade_SuicideBomb'] } : {}) }, usa()], {
    objects: [o('reb', 'zh.Demo_GLAInfantryJarmenKell', 'gla', 672, 600), o('plant', 'zh.AmericaPowerPlant', 'usa', 700, 600), o('ally', 'zh.GLAInfantryWorker', 'gla', 660, 640)],
    commands: [{ tick: 5, player: 'gla', type: 'fireWeapon', objects: ['reb'], slot: 'tertiary', pos: [672, 600] }],
    run: { maxTicks: 60 },
    expect: [
      { check: 'alive', ref: 'reb', is: !upgrades },
      { check: 'object', ref: 'plant', field: 'health', is: upgrades ? 300 : 800 },
      { check: 'object', ref: 'ally', field: 'health', is: 100 },
      { check: 'event', type: 'objectDied', where: { victim: 'reb', deathType: 'suicided' }, count: upgrades ? 1 : 0 },
      { check: 'event', type: 'commandRejected', count: upgrades ? 0 : 1 },
    ],
  });
out('gla-d-demo-suicide-bomb', demoSuicide('gla-d-demo-suicide-bomb', true));
out('gla-d-demo-suicide-bomb-off', demoSuicide('gla-d-demo-suicide-bomb-off', false));

// ── Stealth General: the Rebel ──────────────────────────────────────────────────────────────────────────────────────────
// Slth_GLAInfantryRebel: StealthUpdate StealthDelay 2,500 ms = 75 ticks, InnateStealth Yes, forbidden conditions ATTACKING USING_ABILITY TAKING_DAMAGE, MoveThresholdSpeed 3
// (MOVING is not forbidden), plus OnCreate GrantUpgrade Upgrade_GLACamouflage. That upgrade is a PLAYER upgrade, and GrantUpgradeCreate.cpp:132 gives a player upgrade to the whole player: so the first Slth
// Rebel the Stealth General owns camouflages every stock Rebel he owns too (the stock Rebel's StealthUpdate has InnateStealth No and is switched on by that upgrade). The stock Rebel of a plain GLA player never stealths.
const stealthPlayers = [{ id: 'gla', faction: STEALTH, money: 10000, enemies: ['usa'] }, { id: 'glav', faction: 'zh.FactionGLA', money: 10000, enemies: ['usa'] }, { id: 'usa', faction: 'zh.FactionAmerica', money: 10000, enemies: ['gla', 'glav'] }];
out('gla-d-stealth-rebel', base('gla-d-stealth-rebel',
  'The Stealth General\'s Rebel is stealthy from the start. BASIS: Slth_GLAInfantryRebel has StealthUpdate StealthDelay 2,500 ms = 75 ticks and InnateStealth Yes (StealthUpdate.cpp:131-940: an innate module may stealth with no research, after the delay with nothing forbidden), so USA perceives it as visible at tick 60 '
  + '(before the 75) and stealthed at tick 100 and 300; its owner sees it. Its OnCreate GrantUpgrade of Upgrade_GLACamouflage (a player upgrade, given to the whole player: GrantUpgradeCreate.cpp:132) switches on the stealth of the stock Rebel the same General owns, with the same 75-tick delay: visible at 60, stealthed at 100. '
  + 'The stock Rebel of a plain GLA player next to them (no Slth object, no research) is visible at tick 300. (No USA unit can see any of them: the only USA object is a Crusader 1,000 away.) '
  + 'It keeps its stealth walking: ordered to walk 400 at tick 120, the second Slth Rebel is still stealthed at tick 200, because MOVING is not among its forbidden conditions (only ATTACKING, USING_ABILITY, TAKING_DAMAGE are).',
  stealthPlayers, {
    objects: [o('slth', 'zh.Slth_GLAInfantryRebel', 'gla', 300, 300), o('slth2', 'zh.Slth_GLAInfantryRebel', 'gla', 300, 500), o('stock', 'zh.GLAInfantryRebel', 'gla', 300, 700), o('plain', 'zh.GLAInfantryRebel', 'glav', 300, 900), o('far', 'zh.AmericaTankCrusader', 'usa', 1400, 1400)],
    commands: [{ tick: 120, player: 'gla', type: 'move', objects: ['slth2'], to: [700, 500] }],
    run: { maxTicks: 320 },
    expect: [
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'visible', atTick: 60 },
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'stealthed', atTick: 100 },
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'stealthed', atTick: 300 },
      { check: 'stealth', viewer: 'gla', ref: 'slth', is: 'visible', atTick: 300 },
      { check: 'stealth', viewer: 'usa', ref: 'stock', is: 'visible', atTick: 60 },
      { check: 'stealth', viewer: 'usa', ref: 'stock', is: 'stealthed', atTick: 100 },
      { check: 'stealth', viewer: 'usa', ref: 'plain', is: 'visible', atTick: 300 },
      { check: 'stealth', viewer: 'usa', ref: 'slth2', is: 'stealthed', atTick: 200 },
    ],
  }));
out('gla-d-stealth-rebel-attack', base('gla-d-stealth-rebel-attack',
  'The Stealth Rebel gives itself away by firing and hides again after the delay. BASIS: StealthUpdate forbids ATTACKING (the sim reads a shot in the last tick, or an attack state while standing). The Rebel stands 60 from a USA Power Plant (800 health, no weapon) and fires at it on its own from the start '
  + '(an idle Rebel shoots an enemy building in sight: rifle 5 x StructureArmor SMALL_ARMS 50 percent = 2.5 a shot, so it cannot bring the plant down: the plant is destroyed at tick 200 by debug.kill). USA perceives the Rebel as visible at tick 95 and 130 (it is shooting: stealth is forbidden, and the delay runs afresh from '
  + 'every forbidden tick) and at tick 210 and 255 (the last forbidden tick is no earlier than a few ticks before 200, and the delay is 75 ticks, so stealth cannot start before about 269), and stealthed again at tick 330 (> 200 + 75 = 275).',
  stealthPlayers, {
    objects: [o('slth', 'zh.Slth_GLAInfantryRebel', 'gla', 640, 600), o('plant', 'zh.AmericaPowerPlant', 'usa', 700, 600)],
    commands: [{ tick: 200, player: 'usa', type: 'debug.kill', objects: ['plant'] }],
    run: { maxTicks: 340 },
    expect: [
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'visible', atTick: 95 },
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'visible', atTick: 130 },
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'visible', atTick: 210 },
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'visible', atTick: 255 },
      { check: 'stealth', viewer: 'usa', ref: 'slth', is: 'stealthed', atTick: 330 },
      { check: 'alive', ref: 'plant', is: false },
    ],
  }));

// ── Toxin General: the Gamma weapons ────────────────────────────────────────────────────────────────────────────────────
// PoisonedBehavior (PoisonedBehavior.cpp 91-195), as in m6b-c-poison: a poison hit of A starts the poison, which takes A as unresistable damage with the poisoner's death type every
// PoisonDamageInterval 100 ms = 3 ticks until PoisonDuration 3,000 ms = 90 ticks after the hit (30 doses at most). A Ranger has 180 health and HumanArmor lists no POISON line.
// The shooter is killed at tick 2, after its one shot at tick 1 (the 40 ms = 2-tick refire never comes), so exactly one bolt flies, as in m6b-c-poison.
const toxinPlayers = [{ id: 'gla', faction: TOXIN, money: 10000, enemies: ['usa'], upgrades: ['zh.Chem_Upgrade_GLAAnthraxGamma'] }, { id: 'gla2', faction: TOXIN, money: 10000, enemies: ['usa'] }, usa()];
const oneBolt = (shooter, owner, target) => [{ tick: 1, player: owner, type: 'attackObject', objects: [shooter], target }, { tick: 2, player: owner, type: 'debug.kill', objects: [shooter] }];
const byTick = (...cmds) => cmds.flat().sort((a, b) => a.tick - b.tick);
out('gla-d-toxin-gamma-rebel', base('gla-d-toxin-gamma-rebel',
  'The Toxin General\'s Rebel shoots toxin, and Gamma makes it stronger. BASIS: Chem_GLAInfantryRebel has weapon set {GC_Chem_GLARebelGunBeta} and, with the player upgrade, {GC_Chem_GLARebelGunGamma} (UpgradeWeaponSet triggered by Chem_Upgrade_GLAAnthraxGamma). '
  + 'Beta: PrimaryDamage 8, POISON, death type POISONED_BETA; Gamma: 10, POISONED_GAMMA; both AttackRange 100, a toxin bolt per 40 ms. One bolt each at a Ranger 50 away (see above for the poison rule; the Ranger\'s HumanArmor POISON is 100 percent). '
  + 'GAMMA (player gla owns Chem_Upgrade_GLAAnthraxGamma): hit 10, then doses of 10 every 3 ticks: 10 + 17 x 10 = 180, so the 17th dose kills, 51 ticks after the hit, death type poisonedGamma, 18 damage events (1 poison of 10, 17 unresistable of 10). '
  + 'BETA (player gla2, no upgrade): hit 8, then doses of 8: 8 + 22 x 8 = 184 >= 180 and 8 + 21 x 8 = 176 < 180, so the 22nd dose kills, 22 x 3 = 66 ticks after the hit, death type poisonedBeta, 23 damage events. The killing dose is clipped to the 4 health left (180 - 176; the damage event reports the health actually removed, EA m_actualDamageClipped): 1 poison of 8, 21 unresistable of 8, 1 unresistable of 4.',
  toxinPlayers, {
    objects: [o('rg', 'zh.Chem_GLAInfantryRebel', 'gla', 400, 300), o('rangerG', 'zh.AmericaInfantryRanger', 'usa', 450, 300), o('rb', 'zh.Chem_GLAInfantryRebel', 'gla2', 400, 900), o('rangerB', 'zh.AmericaInfantryRanger', 'usa', 450, 900)],
    commands: byTick(oneBolt('rg', 'gla', 'rangerG'), oneBolt('rb', 'gla2', 'rangerB')),
    run: { maxTicks: 200 },
    expect: [
      { check: 'event', type: 'weaponFired', where: { source: 'rg', weapon: 'zh.GC_Chem_GLARebelGunGamma' }, count: 1 },
      { check: 'event', type: 'weaponFired', where: { source: 'rb', weapon: 'zh.GC_Chem_GLARebelGunBeta' }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG', damageType: 'poison', amount: 10 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG', damageType: 'unresistable', amount: 10 }, count: 17 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG' }, count: 18 },
      { check: 'interval', from: { event: 'damaged', where: { victim: 'rangerG', damageType: 'poison' } }, to: { event: 'objectDied', where: { victim: 'rangerG' } }, min: 51, max: 51 },
      { check: 'event', type: 'objectDied', where: { victim: 'rangerG', deathType: 'poisonedGamma' }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB', damageType: 'poison', amount: 8 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB', damageType: 'unresistable', amount: 8 }, count: 21 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB', damageType: 'unresistable', amount: 4 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB' }, count: 23 },
      { check: 'interval', from: { event: 'damaged', where: { victim: 'rangerB', damageType: 'poison' } }, to: { event: 'objectDied', where: { victim: 'rangerB' } }, min: 66, max: 66 },
      { check: 'event', type: 'objectDied', where: { victim: 'rangerB', deathType: 'poisonedBeta' }, count: 1 },
    ],
  }));
out('gla-d-toxin-gamma-tractor', base('gla-d-toxin-gamma-tractor',
  'The Toxin General\'s Toxin Tractor with Gamma. BASIS: Chem_GLAVehicleToxinTruck has weapon set {ToxinTruckGunUpgraded, ToxinTruckSprayerUpgraded} (the General starts at Beta strength) and, with the player upgrade, {Chem_ToxinTruckGunGamma, Chem_ToxinTruckSprayerGamma}. '
  + 'Beta gun: PrimaryDamage 12.5 POISON, POISONED_BETA; Gamma gun: 20.5, POISONED_GAMMA; AttackRange 100, a bolt per 40 ms; the sprayers reach 15 and do not fire at a Ranger 50 away. One bolt each (the tractor is killed at tick 2, see above) at a Ranger (180 health, no POISON armour line). '
  + 'GAMMA (player gla): hit 20.5, then doses of 20.5: 9 x 20.5 = 184.5 >= 180 and 8 x 20.5 = 164 < 180, so the 8th dose kills, 8 x 3 = 24 ticks after the hit, 9 damage events: 1 poison of 20.5, 7 unresistable of 20.5 and the killing one clipped to the 16 health left (180 - 164). '
  + 'BETA (player gla2): hit 12.5, doses of 12.5: 15 x 12.5 = 187.5 >= 180 and 14 x 12.5 = 175 < 180, so the 14th dose kills, 14 x 3 = 42 ticks after the hit, 15 damage events: 1 poison of 12.5, 13 unresistable of 12.5 and the killing one clipped to the 5 health left (180 - 175).',
  toxinPlayers, {
    objects: [o('tg', 'zh.Chem_GLAVehicleToxinTruck', 'gla', 400, 300), o('rangerG', 'zh.AmericaInfantryRanger', 'usa', 450, 300), o('tb', 'zh.Chem_GLAVehicleToxinTruck', 'gla2', 400, 900), o('rangerB', 'zh.AmericaInfantryRanger', 'usa', 450, 900)],
    commands: byTick(oneBolt('tg', 'gla', 'rangerG'), oneBolt('tb', 'gla2', 'rangerB')),
    run: { maxTicks: 200 },
    expect: [
      { check: 'event', type: 'weaponFired', where: { source: 'tg', weapon: 'zh.Chem_ToxinTruckGunGamma' }, count: 1 },
      { check: 'event', type: 'weaponFired', where: { source: 'tb', weapon: 'zh.ToxinTruckGunUpgraded' }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG', damageType: 'poison', amount: 20.5 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG', damageType: 'unresistable', amount: 20.5 }, count: 7 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG', damageType: 'unresistable', amount: 16 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerG' }, count: 9 },
      { check: 'interval', from: { event: 'damaged', where: { victim: 'rangerG', damageType: 'poison' } }, to: { event: 'objectDied', where: { victim: 'rangerG' } }, min: 24, max: 24 },
      { check: 'event', type: 'objectDied', where: { victim: 'rangerG', deathType: 'poisonedGamma' }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB', damageType: 'poison', amount: 12.5 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB', damageType: 'unresistable', amount: 12.5 }, count: 13 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB', damageType: 'unresistable', amount: 5 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rangerB' }, count: 15 },
      { check: 'interval', from: { event: 'damaged', where: { victim: 'rangerB', damageType: 'poison' } }, to: { event: 'objectDied', where: { victim: 'rangerB' } }, min: 42, max: 42 },
      { check: 'event', type: 'objectDied', where: { victim: 'rangerB', deathType: 'poisonedBeta' }, count: 1 },
    ],
  }));
console.log('zh gla-d scenarios written');
