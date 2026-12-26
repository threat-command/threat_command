#!/usr/bin/env node
// Writes the real-data twins of WP-C's mechanism scenarios (packages/sim/scenarios/zh/gla-c-*.json), on a gen.rules/5 pack, WITHOUT recorded hashes (`--record` adds them). The numbers are the stock
// INI's, read from the pack by `gla.real.test.ts`'s oracle: Bomb Truck DisguiseTransitionTime 2,000 ms = 60 ticks (model at 30), RevealTransition 1,000 ms = 30, RevealDistanceFromTarget 100;
// SabotagePowerPlant 30,000 ms = 900 ticks; SabotageSupplyCenter 1,000 cash; SabotageMilitaryFactory 30,000 ms. Each description states its arithmetic.
import { writeFileSync } from 'node:fs';

const players = [
  { id: 'gla', faction: 'zh.FactionGLA', money: 10000, enemies: ['usa'] },
  { id: 'usa', faction: 'zh.FactionAmerica', money: 10000, enemies: ['gla'] },
];
const base = (id, description, over) => ({
  schema: 'gen.scenario/5', id: `zh.${id}`, description, ruleset: { pack: 'zh-rules', schema: '^5' }, seed: 7,
  map: { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } }, players, objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const o = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });
const enter = (tick, who, target, kind) => ({ tick, player: 'gla', type: 'enterAndCollide', objects: [who], target, kind });

out('gla-c-disguise', base('gla-c-disguise',
  'The Bomb Truck copies a Crusader (EA StealthUpdate.cpp:939-1121). BASIS: the disguise ability (Command_DisguiseAsVehicle) at tick 3; DisguiseTransitionTime 2,000 ms = 60 ticks, the model changes at its halfway '
  + 'point, so USA perceives the truck as zh.AmericaTankCrusader (player usa) from about tick 34 and not at tick 20; the owner always sees the truck. A USA Crusader beside it takes it for a friend and fires no shot.',
  {
    objects: [o('truck', 'zh.GLAVehicleBombTruck', 'gla', 600, 600), o('far', 'zh.AmericaTankCrusader', 'usa', 1400, 1400), o('guard', 'zh.AmericaTankCrusader', 'usa', 690, 600)],
    commands: [{ tick: 3, player: 'gla', type: 'specialPower', objects: ['truck'], power: 'zh.SpecialAbilityDisguiseAsVehicle', target: 'far' }],
    run: { maxTicks: 200 },
    expect: [
      { check: 'disguise', viewer: 'usa', ref: 'truck', as: null, atTick: 20 },
      { check: 'disguise', viewer: 'usa', ref: 'truck', as: 'zh.AmericaTankCrusader', atTick: 60 },
      { check: 'disguise', viewer: 'gla', ref: 'truck', as: null, atTick: 60 },
      { check: 'event', type: 'weaponFired', where: { source: 'guard' }, max: 0 },
    ],
  }));
out('gla-c-hijack', base('gla-c-hijack',
  'A Hijacker takes an enemy Dozer (ConvertToHijackedVehicleCrateCollide; an unarmed target, a Humvee would shoot him dead on the way). BASIS: the walk is 120 units; on contact the Dozer is gla\'s (one hijacked event); a Dozer has no EjectPilotDie module, so the Hijacker is used up (HijackerUpdate has no vehicle to give him back).',
  {
    objects: [o('hij', 'zh.GLAInfantryHijacker', 'gla', 600, 600), o('dozer', 'zh.AmericaVehicleDozer', 'usa', 720, 600)],
    commands: [enter(3, 'hij', 'dozer', 'hijack')],
    run: { maxTicks: 400 },
    expect: [{ check: 'owner', ref: 'dozer', is: 'gla' }, { check: 'event', type: 'hijacked', count: 1 }, { check: 'alive', ref: 'hij', is: false }],
  }));
out('gla-c-sabotage-power', base('gla-c-sabotage-power',
  'A Saboteur shuts the enemy power plant (SabotagePowerPlantCrateCollide). BASIS: SabotagePowerDuration 30,000 ms = 900 ticks from the contact T (within 300 ticks of the order): USA is out of power at tick 500 and back by 1,300.',
  {
    objects: [o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600), o('plant', 'zh.AmericaPowerPlant', 'usa', 720, 600)],
    commands: [enter(3, 'sab', 'plant', 'sabotage')],
    run: { maxTicks: 1400 },
    expect: [
      { check: 'player', player: 'usa', field: 'brownOut', is: true, atTick: 500 },
      { check: 'player', player: 'usa', field: 'brownOut', is: false, atTick: 1300 },
      { check: 'event', type: 'sabotaged', where: { building: 'powerPlant' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-supply', base('gla-c-sabotage-supply',
  'A Saboteur robs the enemy supply centre (StealCashAmount 1,000). BASIS: gla and usa both start with 10,000; after the contact gla has 11,000 and usa 9,000 (no other income in 600 ticks).',
  {
    objects: [o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600), o('centre', 'zh.AmericaSupplyCenter', 'usa', 720, 600)],
    commands: [enter(3, 'sab', 'centre', 'sabotage')],
    run: { maxTicks: 600 },
    expect: [{ check: 'money', player: 'gla', is: 11000, atTick: 580 }, { check: 'money', player: 'usa', is: 9000, atTick: 580 }, { check: 'event', type: 'sabotaged', where: { building: 'supplyCenter' }, count: 1 }],
  }));
out('gla-c-sabotage-factory', base('gla-c-sabotage-factory',
  'A Saboteur stops an enemy war factory (SabotageDuration 30,000 ms = 900 ticks). BASIS: the factory is disabled at tick 500 and free again by tick 1,500 (contact T <= 300, T + 900 <= 1,200).',
  {
    objects: [o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600), o('factory', 'zh.AmericaWarFactory', 'usa', 720, 600)],
    commands: [enter(3, 'sab', 'factory', 'sabotage')],
    run: { maxTicks: 1600 },
    expect: [{ check: 'object', ref: 'factory', field: 'disabled', is: true, atTick: 500 }, { check: 'object', ref: 'factory', field: 'disabled', is: false, atTick: 1500 }, { check: 'event', type: 'sabotaged', where: { building: 'militaryFactory' }, count: 1 }],
  }));
// ── the twins that waited for the integration (car bomb, booby trap, the other four sabotages) ─────────────────────────────────────────────────────────
const sab = (tick, who, target) => ({ tick, player: 'gla', type: 'enterAndCollide', objects: [who], target, kind: 'sabotage' });
const civ = { id: 'civ', faction: 'zh.FactionCivilian', money: 0 };
const china = { id: 'china', faction: 'zh.FactionChina', money: 10000, enemies: ['gla'] };

out('gla-c-car-bomb', base('gla-c-car-bomb',
  'A Terrorist turns a civilian car into a car bomb (ConvertToCarBombCrateCollide, requiredKindOf vehicle; the Taxi has the weapon set "carBomb" with SuicideCarBomb). BASIS: the Terrorist (gla) walks 100 to the '
  + 'neutral CarTaxiCab01 and on contact (within 250 ticks) the car is gla\'s with the weapon-set flag carBomb on and the Terrorist is gone (one carBombMade event). The second Taxi belongs to USA, an enemy: the '
  + 'button takes neutral and allied targets only, so a second Terrorist ordered at it is refused (one commandRejected) and the car stays USA\'s.',
  {
    players: [...players, civ],
    objects: [o('t', 'zh.GLAInfantryTerrorist', 'gla', 600, 600), o('car', 'zh.CarTaxiCab01', 'civ', 700, 600), o('t2', 'zh.GLAInfantryTerrorist', 'gla', 600, 1000), o('enemycar', 'zh.CarTaxiCab01', 'usa', 700, 1000)],
    commands: [enter(3, 't', 'car', 'carBomb'), enter(3, 't2', 'enemycar', 'carBomb')],
    run: { maxTicks: 300 },
    expect: [
      { check: 'owner', ref: 'car', is: 'gla', atTick: 250 },
      { check: 'setFlag', ref: 'car', set: 'weapon', flag: 'carBomb', is: true },
      { check: 'event', type: 'carBombMade', count: 1 },
      { check: 'alive', ref: 't', is: false },
      { check: 'owner', ref: 'enemycar', is: 'usa' },
      { check: 'alive', ref: 't2', is: true },
      { check: 'event', type: 'commandRejected', count: 1 },
    ],
  }));
out('gla-c-booby-trap', base('gla-c-booby-trap',
  'A Rebel traps a civilian building and an enemy Ranger entering it sets the trap off (Object::checkAndDetonateBoobyTrap, OpenContain::addToContain). BASIS: the button needs the player upgrade '
  + 'Upgrade_GLAInfantryRebelBoobyTrapAttack (given at tick 2) and its power unpauses with a reload of ReloadTime 7,500 ms = 225 ticks (specialPowerReady at tick 227); the order at tick 260 plants BoobyTrap '
  + '(a sticky bomb, status boobyTrapped on the neutral CivilianBunker01) after a walk. The Ranger (usa, 180 health) is ordered in at tick 450. The trap is a geometry blast (BoobyTrapDetonationWeapon: 200 within '
  + 'the bunker\'s bounding radius + 5, 50 within radius + 15; the box 20 x 16 has radius 25.6, so 200 inside 30.6 of its centre and 50 inside 40.6, explosion against the Ranger\'s HumanArmor 100 %). The bunker '
  + 'takes the 200 (it stands on the bomb) and the Ranger the 50 (it enters from beyond 30.6): one boobyTrapDetonated, target the bunker, victim the Ranger, and 130 of its 180 health are left at that moment. '
  + 'The Rebel that planted it stands in the outer ring too and takes 50 (the weapon hurts allies).',
  {
    players: [...players, civ],
    objects: [o('hut', 'zh.CivilianBunker01', 'civ', 800, 800), o('rebel', 'zh.GLAInfantryRebel', 'gla', 700, 800), o('ranger', 'zh.AmericaInfantryRanger', 'usa', 760, 900)],
    commands: [
      { tick: 2, player: 'gla', type: 'debug.setUpgrade', objects: ['rebel'], upgrade: 'zh.Upgrade_GLAInfantryRebelBoobyTrapAttack', on: true },
      { tick: 260, player: 'gla', type: 'specialPower', objects: ['rebel'], power: 'zh.SpecialAbilityBoobyTrap', target: 'hut' },
      { tick: 450, player: 'usa', type: 'enter', objects: ['ranger'], target: 'hut' },
    ],
    run: { maxTicks: 700 },
    expect: [
      { check: 'event', type: 'specialPowerReady', where: { power: 'zh.SpecialAbilityBoobyTrap' }, min: 1 },
      { check: 'event', type: 'boobyTrapDetonated', where: { target: 'hut', victim: 'ranger' }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'hut', damageType: 'explosion', amount: 200 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'ranger', damageType: 'explosion', amount: 50 }, count: 1 },
      { check: 'event', type: 'damaged', where: { victim: 'rebel', damageType: 'explosion', amount: 50 }, count: 1 },
    ],
  }));
out('gla-c-sabotage-internet', base('gla-c-sabotage-internet',
  'A Saboteur shuts China\'s Internet Center (SabotageInternetCenterCrateCollide; the Saboteur\'s sabotageDurationMs 15,000 = 450 ticks). BASIS: the contact T is within 300 ticks of the order at tick 3, so the centre '
  + 'is disabled at tick 400 and enabled again by tick 900 (T + 450 <= 750).',
  {
    players: [...players, china],
    objects: [o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600), o('net', 'zh.ChinaInternetCenter', 'china', 720, 600)],
    commands: [sab(3, 'sab', 'net')],
    run: { maxTicks: 950 },
    expect: [
      { check: 'object', ref: 'net', field: 'disabled', is: false, atTick: 2 },
      { check: 'object', ref: 'net', field: 'disabled', is: true, atTick: 400 },
      { check: 'object', ref: 'net', field: 'disabled', is: false, atTick: 900 },
      { check: 'event', type: 'sabotaged', where: { building: 'internetCenter' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-command-center', base('gla-c-sabotage-command-center',
  'A Saboteur resets a command centre\'s powers (SabotageCommandCenterCrateCollide: every special power module startPowerRecharge). BASIS: the USA Command Center owns SpecialPowerSpySatellite (ReloadTime 60,000 ms = '
  + '1,800 ticks, no science); a shared power with no science is ready from the start (no ready event). The Saboteur arrives at T <= 300; the reload starts again from T and the power is ready at T + 1,800 (the one specialPowerReady, 1,800 ticks +-5 after the sabotaged event).',
  {
    objects: [o('hq', 'zh.AmericaCommandCenter', 'usa', 720, 600), o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600)],
    commands: [sab(3, 'sab', 'hq')],
    run: { maxTicks: 2300 },
    expect: [
      { check: 'event', type: 'specialPowerReady', where: { power: 'zh.SpecialPowerSpySatellite' }, count: 1 },
      { check: 'interval', from: { event: 'sabotaged', where: { building: 'commandCenter' } }, to: { event: 'specialPowerReady', where: { power: 'zh.SpecialPowerSpySatellite' } }, min: 1795, max: 1805 },
      { check: 'event', type: 'sabotaged', where: { building: 'commandCenter' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-superweapon', base('gla-c-sabotage-superweapon',
  'A Saboteur resets a superweapon (SabotageSuperweaponCrateCollide). BASIS: the USA Particle Cannon Uplink (SuperweaponParticleUplinkCannon, ReloadTime 240,000 ms = 7,200 ticks, no science, not shared) is built at tick 0 '
  + 'and would be ready at 7,200; the Saboteur arrives at T <= 300, before that, and the reload starts again: the one specialPowerReady is at T + 7,200 (+-5 after the sabotaged event) and not at 7,200, before the run ends at 7,800.',
  {
    objects: [o('cannon', 'zh.AmericaParticleCannonUplink', 'usa', 720, 600), o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600)],
    commands: [sab(3, 'sab', 'cannon')],
    run: { maxTicks: 7800 },
    expect: [
      { check: 'event', type: 'specialPowerReady', where: { power: 'zh.SuperweaponParticleUplinkCannon' }, count: 1 },
      { check: 'interval', from: { event: 'sabotaged', where: { building: 'superweapon' } }, to: { event: 'specialPowerReady', where: { power: 'zh.SuperweaponParticleUplinkCannon' } }, min: 7195, max: 7205 },
      { check: 'event', type: 'sabotaged', where: { building: 'superweapon' }, count: 1 },
    ],
  }));
out('gla-c-sabotage-fake', base('gla-c-sabotage-fake',
  'A Saboteur blows up an enemy GLA fake building (SabotageFakeBuildingCrateCollide: its full health in unresistable damage, death type detonated). BASIS: the rival GLA player\'s FakeGLABarracks is the Saboteur\'s '
  + 'enemy; the contact is within 300 ticks; the fake is dead by tick 400 and the Saboteur is used up.',
  {
    players: [...players, { id: 'rival', faction: 'zh.FactionGLA', money: 10000, enemies: ['gla'] }],
    objects: [o('sab', 'zh.GLAInfantrySaboteur', 'gla', 600, 600), o('fake', 'zh.FakeGLABarracks', 'rival', 720, 600)],
    commands: [sab(3, 'sab', 'fake')],
    run: { maxTicks: 450 },
    expect: [
      { check: 'alive', ref: 'fake', is: false },
      { check: 'alive', ref: 'sab', is: false },
      { check: 'event', type: 'sabotaged', where: { building: 'fakeBuilding' }, count: 1 },
    ],
  }));
console.log('zh gla-c scenarios written');
