#!/usr/bin/env node
// Writes the hand-authored Milestone 6b WP-C synthetic scenarios (packages/sim/scenarios/synthetic/m6b-c-*.json) on `fixture:m6bC` WITHOUT recorded hashes.
// Run `npm run scenario -- packages/sim/scenarios/synthetic/m6b-c-*.json --record` afterwards. Every expected number is derived by hand from the fixture values and
// EA's rules quoted in each description. NOTE the runner applies a command written `tick: N` in the step of tick N + 1, so every effective tick below is the written one plus 1 (the fixture takes the INI numbers where the stock objects have them: the Ranger's capture times, the Hacker's unpack and pack,
// the Battle Drone's ranges, the Avenger's scan), none is read back from a run. The real-data twins (zh/m6b-c-*) wait for the gen.rules/4 pack (WP-D).
import { writeFileSync } from 'node:fs';

const flat = { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } };
const players = (usaMoney = 5000, chinaMoney = 5000) => [
  { id: 'usa', faction: 'fx.FactionUsa', enemies: ['china'], money: usaMoney },
  { id: 'china', faction: 'fx.FactionChina', enemies: ['usa'], money: chinaMoney },
];
const base = (name, description, over) => ({
  schema: 'gen.scenario/4', id: `synthetic.m6b-c-${name}`, description, ruleset: { pack: 'fixture:m6bC', schema: '^4' }, seed: 7, map: flat, players: players(), objects: [], commands: [], ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/m6b-c-${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const obj = (ref, template, owner, x, y, extra = {}) => ({ ref, template, owner, pos: [x, y], ...extra });
const power = (tick, player, object, p, extra = {}) => ({ tick, player, type: 'specialPower', objects: [object], power: p, ...extra });
const health = (ref, is, atTick) => ({ check: 'object', ref, field: 'health', is, atTick });
const disabled = (ref, is, atTick) => ({ check: 'object', ref, field: 'disabled', is, atTick });
const count = (owner, template, min, max, atTick) => ({ check: 'templateCount', owner, template, min, max, ...(atTick === undefined ? {} : { atTick }) });

out('capture', base('capture',
  'A Ranger-like capturer (fxc.Capturer: StartAbilityRange 5, UnpackTime 3000 ms = 90 ticks, PreparationTime 20000 ms = 600 ticks, AwardXPForTriggering 15) stands touching a China building (the circles are 1.6 apart). '
  + 'BASIS (SpecialAbilityUpdate.cpp:192-476, triggerAbilityEffect:1426): the capture order written at tick 10 is taken in the step of tick 11, the module wakes on tick 12 and unpacks (90 ticks), the preparation starts in the update that ends the unpack and counts 600 down, '
  + 'and the update that reaches zero triggers: tick 11 + 1 + 90 + 600 = 702. The owner changes then and not before (an ownerChanged event, reason capture), the power is fired once (started at the preparation), and the 15 experience are 15 skill points.',
  {
    objects: [obj('cap', 'fxc.Capturer', 'usa', 400, 400), obj('bld', 'fxc.Building', 'china', 441, 400)],
    commands: [power(10, 'usa', 'cap', 'fxc.PowerCapture', { target: 'bld' })],
    run: { maxTicks: 760 },
    expect: [
      { check: 'owner', ref: 'bld', is: 'china', atTick: 701 },
      { check: 'owner', ref: 'bld', is: 'usa', atTick: 702 },
      { check: 'event', type: 'ownerChanged', where: { id: 'bld', reason: 'capture' }, count: 1 },
      { check: 'power', player: 'usa', power: 'fxc.PowerCapture', fired: 1 },
      { check: 'rank', player: 'usa', field: 'skillPoints', is: 15, atTick: 750 },
    ],
  }));

out('hacker-disable', base('hacker-disable',
  'A Hacker-like unit (fxc.Hacker: UnpackTime 7300 ms = 219 ticks, PreparationTime 3000 ms = 90, PersistentPrepTime 333 ms = 10, EffectDuration 2000 ms = 60) stands within its 150 start range of a USA building and is ordered at tick 10. '
  + 'BASIS (SpecialAbilityUpdate.cpp, a persistent ability): the order is taken in the step of tick 11; the unpack ends at tick 11 + 1 + 219 = 231, the preparation counts 90 more, the building is disabled (hacked) in the update of tick 321 and again every 10 ticks (the last before the death is 591), so it stays disabled while the hacker works. '
  + 'The hacker is killed in the step of tick 601: the renewal of tick 591 set the disable to run to tick 651, so the building is still disabled at tick 650 and free at tick 651.',
  {
    objects: [obj('hk', 'fxc.Hacker', 'china', 400, 400), obj('bld', 'fxc.Building', 'usa', 441, 400)],
    commands: [power(10, 'china', 'hk', 'fxc.PowerHackerDisable', { target: 'bld' }), { tick: 600, player: 'china', type: 'debug.kill', objects: ['hk'] }],
    run: { maxTicks: 700 },
    expect: [disabled('bld', 0, 320), disabled('bld', 1, 321), disabled('bld', 1, 500), disabled('bld', 1, 602), disabled('bld', 1, 650), disabled('bld', 0, 651)],
  }));

out('black-lotus-vehicle', base('black-lotus-vehicle',
  'A Black Lotus (fxc.Lotus, the vehicle hack: StartAbilityRange 150, UnpackTime 2000 ms = 60 ticks, PreparationTime 2000 ms = 60, EffectDuration 15000 ms = 450) is ordered at tick 10 against a USA tank 40 away. '
  + 'BASIS (SpecialAbilityUpdate.cpp:1376, setDisabledUntil HACKED): the order is taken in tick 11; the unpack runs in ticks 13-72, the preparation starts at 72 and the trigger is in the update of tick 11 + 1 + 60 + 60 = 132; the tank is hacked from then for 450 ticks (until tick 582, which clears it).',
  {
    objects: [obj('lotus', 'fxc.Lotus', 'china', 400, 400), obj('tank', 'fxc.Tank', 'usa', 440, 400)],
    commands: [power(10, 'china', 'lotus', 'fxc.PowerLotusVehicle', { target: 'tank' })],
    run: { maxTicks: 620 },
    expect: [disabled('tank', 0, 131), disabled('tank', 1, 132), disabled('tank', 1, 581), disabled('tank', 0, 582)],
  }));

out('black-lotus-cash', base('black-lotus-cash',
  'The Black Lotus cash hack (fxc.Lotus: UnpackTime 6730 ms = 202 ticks, PreparationTime 6000 ms = 180, EffectValue 1000) is ordered at tick 10 against a USA building; the USA has 1,500, China 100. '
  + 'BASIS (SpecialAbilityUpdate.cpp:1478-1527): the steal is min(1000, the victim\'s cash) taken from the victim and deposited to the thief in the update that triggers, tick 11 + 1 + 202 + 180 = 394: 1,500 / 100 before, 500 / 1,100 from then on.',
  {
    players: players(1500, 100),
    objects: [obj('lotus', 'fxc.Lotus', 'china', 400, 400), obj('bld', 'fxc.Building', 'usa', 441, 400)],
    commands: [power(10, 'china', 'lotus', 'fxc.PowerLotusCash', { target: 'bld' })],
    run: { maxTicks: 440 },
    expect: [
      { check: 'money', player: 'usa', is: 1500, atTick: 393 }, { check: 'money', player: 'usa', is: 500, atTick: 394 },
      { check: 'money', player: 'china', is: 100, atTick: 393 }, { check: 'money', player: 'china', is: 1100, atTick: 394 },
    ],
  }));

out('tnt-timed-charge', base('tnt-timed-charge',
  'Colonel Burton-like (fxc.Burton, timed charges: StartAbilityRange 0 = touch, UnpackTime 5500 ms = 165 ticks, SpecialObject fxc.TimedCharge, lifetime 10 s = 300 ticks, flee 100) plants on a USA tank that he touches, ordered at tick 10. '
  + 'BASIS (SpecialAbilityUpdate.cpp:1325, StickyBombUpdate.cpp:97-216): the charge is made in the update that ends the unpack, tick 11 + 1 + 165 = 177, rides the tank (offset 10 up); the lifetime kills it at tick 477 and its death weapon (100 within 20, 50 within 40) hits the tank: 400 before, 300 after. Burton flees 100 east and is out of the blast.',
  {
    objects: [obj('burton', 'fxc.Burton', 'china', 400, 400), obj('tank', 'fxc.Tank', 'usa', 414, 400)],
    commands: [power(10, 'china', 'burton', 'fxc.PowerTimed', { target: 'tank' })],
    run: { maxTicks: 520 },
    expect: [count('china', 'fxc.TimedCharge', 0, 0, 176), count('china', 'fxc.TimedCharge', 1, 1, 177), count('china', 'fxc.TimedCharge', 1, 1, 470), health('tank', 400, 470), count('china', 'fxc.TimedCharge', 0, 0, 480), health('tank', 300, 480)],
  }));

out('tnt-remote-charges', base('tnt-remote-charges',
  'Burton\'s remote charges (UnpackTime 165 ticks, SkipPackingWithNoTarget, MaxSpecialObjects 8, UniqueSpecialObjectTargets) are planted on two USA tanks and then detonated with the no-target use of the same power. '
  + 'BASIS (SpecialAbilityUpdate.cpp:1530-1594, StickyBombUpdate::detonate:231-286): the first charge appears at tick 176 (the always-validating remote module also updates in the step that takes the order, so it is one tick ahead of the timed one); the second order at tick 250 sends him to the second tank (touching range) and the second charge appears later; a no-target order at tick 600 detonates every charge at once '
  + '(skipped packing): both tanks, 74 apart (farther than the blast reach of 34.4 round a tank), take the geometry weapon (100 inside the primary radius 20 plus the tank\'s circle) from their own charge only, 400 to 300, and the charges are gone.',
  {
    objects: [obj('burton', 'fxc.Burton', 'china', 400, 400), obj('a', 'fxc.Tank', 'usa', 414, 400), obj('b', 'fxc.Tank', 'usa', 340, 400)],
    commands: [power(10, 'china', 'burton', 'fxc.PowerRemote', { target: 'a' }), power(250, 'china', 'burton', 'fxc.PowerRemote', { target: 'b' }), power(600, 'china', 'burton', 'fxc.PowerRemote')],
    run: { maxTicks: 650 },
    expect: [count('china', 'fxc.RemoteCharge', 0, 0, 175), count('china', 'fxc.RemoteCharge', 1, 1, 176), count('china', 'fxc.RemoteCharge', 1, 1, 400), count('china', 'fxc.RemoteCharge', 2, 2, 599), count('china', 'fxc.RemoteCharge', 0, 0, 610), health('a', 300, 620), health('b', 300, 620)],
  }));

out('laser-guided', base('laser-guided',
  'A Missile Defender-like unit (fxc.Missileer: StartAbilityRange 200, AbilityAbortRange 250, PreparationTime 1000 ms = 30, PersistentPrepTime 500 ms = 15, laser missile 80 damage, 1 s between shots, range 220) is ordered at tick 10 against a China tank 120 away. '
  + 'BASIS (SpecialAbilityUpdate.cpp:1300-1318, persistent abilities): after the preparation it fires the secondary weapon at the target and again every persistent period when the weapon is ready (every 30 ticks): at least three shots in 140 ticks, each 80 after the base armour, so the tank (400) has 240 or less.',
  {
    objects: [obj('md', 'fxc.Missileer', 'usa', 400, 400), obj('tank', 'fxc.Tank', 'china', 520, 400)],
    commands: [power(10, 'usa', 'md', 'fxc.PowerLaser', { target: 'tank' })],
    run: { maxTicks: 150 },
    expect: [{ check: 'event', type: 'weaponFired', where: { weapon: 'fxc.LaserMissile' }, min: 3 }, { check: 'object', ref: 'tank', field: 'health', max: 240 }],
  }));

out('drones', base('drones',
  'A Crusader-like tank (fxc.Crusader) gets the drone upgrade at tick 5: its upgrade.spawn runs the OCL, which makes a Battle Drone and tells it its master (ObjectCreationList.cpp:1009). '
  + 'BASIS (SlavedUpdate.cpp:93-167): one drone exists from the upgrade on; the tank is killed at tick 100 and the drone, deciding every 7 ticks, finds its master dead, is made unmanned and crashes: none left by tick 110.',
  {
    objects: [obj('tank', 'fxc.Crusader', 'usa', 400, 400)],
    commands: [{ tick: 5, player: 'usa', type: 'debug.setUpgrade', objects: ['tank'], upgrade: 'fxc.UpgDrone', on: true }, { tick: 100, player: 'usa', type: 'debug.kill', objects: ['tank'] }],
    run: { maxTicks: 130 },
    expect: [count('usa', 'fxc.Drone', 0, 0, 4), count('usa', 'fxc.Drone', 1, 1, 10), count('usa', 'fxc.Drone', 1, 1, 99), count('usa', 'fxc.Drone', 0, 0, 110)],
  }));

out('drone-operator', base('drone-operator',
  'The M8 hook: an Operator-like unit (fxc.Operator: spawn SpawnNumber 2, InitialBurst 2, SpawnReplaceDelay 10000 ms = 300 ticks, SpawnedRequireSpawner, spawnCountUpgrades [fxc.UpgSwarm +2]). '
  + 'BASIS (SpawnBehavior.cpp:200-273, 754-783; the count hook is the engine\'s addition, docs/components/spawn.md): the module updates on ticks 1, 16, 31 ... (every 15): two drones from the first update (ids 2 and 3); the drone #2 is killed at tick 30, so a replacement is due at tick 30 + 300 and is made in the first update after it, tick 331 '
  + '(331 = 1 + 15 x 22): one drone at 330, two at 331. The swarm upgrade is granted at tick 400: the module sees the new capacity in its update of tick 406 and queues two more, made at the update of tick 421: two at 420, four at 421. The Operator dying kills them all.',
  {
    objects: [obj('op', 'fxc.Operator', 'usa', 400, 400)],
    commands: [{ tick: 30, player: 'usa', type: 'debug.kill', objects: ['#2'] }, { tick: 400, player: 'usa', type: 'debug.setUpgrade', objects: ['op'], upgrade: 'fxc.UpgSwarm', on: true }, { tick: 500, player: 'usa', type: 'debug.kill', objects: ['op'] }],
    run: { maxTicks: 520 },
    expect: [count('usa', 'fxc.Drone', 2, 2, 20), count('usa', 'fxc.Drone', 1, 1, 31), count('usa', 'fxc.Drone', 1, 1, 330), count('usa', 'fxc.Drone', 2, 2, 331), count('usa', 'fxc.Drone', 2, 2, 420), count('usa', 'fxc.Drone', 4, 4, 421), count('usa', 'fxc.Drone', 0, 0, 510)],
  }));

out('point-defense', base('point-defense',
  'A Paladin-like tank (fxc.Paladin: PointDefenseLaser, PrimaryTargetTypes smallMissile / ballisticMissile, SecondaryTargetTypes infantry, ScanRange 120, laser range 100, 100 damage, a weapon that hits the ground too) has a China infantryman 60 away and a China bomb (a projectile of kind bomb, not a target type) 50 away. '
  + 'BASIS (PointDefenseLaserUpdate.cpp:241-369): the first scan in the update of tick 1 finds no primary target, so the closest secondary one (the infantryman, in range) is shot at once; the bomb is of no listed type and is never shot.',
  {
    objects: [obj('pal', 'fxc.Paladin', 'usa', 400, 400), obj('man', 'fxc.Missileer', 'china', 460, 400), obj('bomb', 'fxc.FallingBomb', 'china', 450, 410)],
    run: { maxTicks: 200 },
    expect: [{ check: 'alive', ref: 'man', is: false }, { check: 'alive', ref: 'bomb', is: true }, { check: 'event', type: 'weaponFired', where: { weapon: 'fxc.PdAll' }, count: 1 }],
  }));

out('deploy', base('deploy',
  'A deploy-style tank (fxc.Deployer: UnpackTime 2000 ms = 60 ticks, tank gun range 150, 40 per shot) is ordered at tick 10 to attack a China building 120 away. '
  + 'BASIS (DeployStyleAIUpdate.cpp:100-277): it must deploy before it fires, so the first shot is not before tick 10 + 60 and the building (600) is untouched at tick 75; the gun\'s shell lands a few ticks after the shot, and by tick 100 the building has taken at least one hit (560 or less).',
  {
    objects: [obj('u', 'fxc.Deployer', 'usa', 400, 400), obj('bld', 'fxc.Building', 'china', 520, 400)],
    commands: [{ tick: 10, player: 'usa', type: 'attackObject', objects: ['u'], target: 'bld' }],
    run: { maxTicks: 110 },
    expect: [health('bld', 600, 75), { check: 'object', ref: 'bld', field: 'health', max: 560, atTick: 100 }],
  }));

out('troop-crawler', base('troop-crawler',
  'A Troop Crawler-like transport (fxc.Crawler, three troopers inside, MembersGetHealedAtLifeRatio 0.5) is ordered at tick 10 to attack a China building 120 away. '
  + 'BASIS (AssaultTransportAIUpdate.cpp:127-333, Weapon.cpp:2519): the dummy deploy weapon fires, the transport learns its designated target, and its three healthy members (not new members: they were inside when it was made) are told to exit and attack it: three released events, and the building is hurt by the troopers\' rifles.',
  {
    objects: [obj('crawler', 'fxc.Crawler', 'usa', 400, 400), obj('bld', 'fxc.Building', 'china', 520, 400)],
    commands: [{ tick: 10, player: 'usa', type: 'attackObject', objects: ['crawler'], target: 'bld' }],
    run: { maxTicks: 330 },
    expect: [{ check: 'event', type: 'released', where: { container: 'crawler' }, count: 3 }, { check: 'object', ref: 'bld', field: 'health', max: 590 }],
  }));

out('combat-chinook', base('combat-chinook',
  'A Combat Chinook-like helicopter (fxc.CombatChinook: four riders that can rappel, NumRopes 2, PerRopeDelay 100..300 ms = 3..9 ticks, RappelSpeed 40, MinDropHeight 30) is given the combat drop to a point 220 away at tick 10. '
  + 'BASIS (ChinookAIUpdate.cpp:343-675, 1225): it flies there, is held, and lets the four riders down the two ropes; every rider ends on the ground, the helicopter is free again. Four released events from the helicopter, four riders alive, none held.',
  {
    objects: [obj('heli', 'fxc.CombatChinook', 'usa', 300, 400)],
    commands: [{ tick: 10, player: 'usa', type: 'combatDrop', objects: ['heli'], pos: [520, 400] }],
    run: { maxTicks: 600 },
    expect: [{ check: 'event', type: 'released', where: { container: 'heli' }, count: 4 }, count('usa', 'fxc.Rappeller', 4, 4), disabled('heli', 0, 600)],
  }));

out('pilot-eject', base('pilot-eject',
  'A vehicle with death.ejectPilot (fxc.PilotTank, GroundCreationList fxc.OclPilot) is destroyed on the ground at tick 10. BASIS (EjectPilotDie.cpp:104-112): the ground list runs: one pilot of the same owner appears where it died; an object more than 9 gravity-ticks above the ground would have used the air list (none here).',
  {
    objects: [obj('tank', 'fxc.PilotTank', 'usa', 400, 400)],
    commands: [{ tick: 10, player: 'usa', type: 'debug.kill', objects: ['tank'] }],
    run: { maxTicks: 40 },
    expect: [count('usa', 'fxc.Pilot', 0, 0, 9), count('usa', 'fxc.Pilot', 1, 1, 12)],
  }));

out('poison', base('poison',
  'A China unit with PoisonedBehavior (fxc.Poisonable: PoisonDamageInterval 100 ms = 3 ticks, PoisonDuration 3000 ms = 90) takes one poison hit of 2 from a USA sprayer 70 away (the sprayer dies at tick 20, after its first shot and before its second, 30 ticks later). '
  + 'BASIS (PoisonedBehavior.cpp:91-195): the hit does 2 at once and starts the poison; it deals the same 2 every 3 ticks for 90 ticks (30 more doses, 60) and stops: 100 - 2 - 60 = 38 for good.',
  {
    objects: [obj('sprayer', 'fxc.Sprayer', 'usa', 400, 400), obj('p', 'fxc.Poisonable', 'china', 470, 400)],
    commands: [{ tick: 2, player: 'usa', type: 'attackObject', objects: ['sprayer'], target: 'p' }, { tick: 20, player: 'usa', type: 'debug.kill', objects: ['sprayer'] }],
    run: { maxTicks: 320 },
    expect: [health('p', 38, 200), health('p', 38, 300)],
  }));

out('cleanup-hazard', base('cleanup-hazard',
  'A cleanup unit (fxc.Hazmat: CleanupHazard ScanRange 100, hazard-cleanup gun range 40, 20 per shot every 500 ms) has a toxin pool (60 health, kind cleanupHazard) 80 away. BASIS (CleanupHazardUpdate.cpp:131-293): the scan at tick 1 finds the pool, the unit walks into range and shoots it three times; the pool is gone and the unit is unharmed.',
  {
    objects: [obj('man', 'fxc.Hazmat', 'usa', 400, 400), obj('toxin', 'fxc.Toxin', 'china', 480, 400)],
    run: { maxTicks: 400 },
    expect: [{ check: 'alive', ref: 'toxin', is: false }, health('man', 100, 400)],
  }));

out('dragon', base('dragon',
  'A Dragon-like flame tank (fxc.Dragon: weapon with ProjectileStreamName fxc.FlameStream, a dumb flame bolt every 100 ms = 3 ticks) is ordered at tick 5 to attack a China building 100 away. BASIS (ProjectileStreamUpdate.cpp:73-153): one stream object exists for the firer while its bolts fly; '
  + 'the tank is killed at tick 100 and the stream dies once its last bolt is gone and its owner is: one stream at tick 60, none at tick 300. Follow-up to Milestone 6b (projectile collision): each bolt now explodes on the building (a weapon with no ProjectileCollidesWith hits structures) from tick 26, so the building burns where it used to be passed through; the stream\'s life, which this scenario pins, is unchanged. The real-data twin is zh/m6b-c-dragon.',
  {
    objects: [obj('dragon', 'fxc.Dragon', 'usa', 400, 400), obj('bld', 'fxc.Building', 'china', 500, 400)],
    commands: [{ tick: 5, player: 'usa', type: 'attackObject', objects: ['dragon'], target: 'bld' }, { tick: 100, player: 'usa', type: 'debug.kill', objects: ['dragon'] }],
    run: { maxTicks: 320 },
    expect: [count('usa', 'fxc.FlameStream', 1, 1, 60), count('usa', 'fxc.FlameStream', 0, 0, 300)],
  }));

out('firestorm', base('firestorm',
  'A firestorm (fxc.Firestorm: radius 10 to 60 over 1000 ms = 30 ticks and back, 20 flame damage every 500 ms = 15 ticks) grows over a China tank 40 away. BASIS (DynamicGeometryInfoUpdate.cpp:77-150, FirestormDynamicGeometryInfoUpdate.cpp:221-266): '
  + 'radius at tick k is 10 + 50 (k - 1) / 30 going out and the mirror coming back (the turn is at tick 31); the first damage scan is at tick 15 (radius 33.3 covers the tank, whose circle is 14.4 and 40 away: 25.6 away) and so on at 30 (radius 58), 45 (38.3): 400 to 380, 360, 340; at tick 60 the radius is 13.3 and the tank is out of reach: 340 for good.',
  {
    objects: [obj('fire', 'fxc.Firestorm', 'usa', 400, 400), obj('tank', 'fxc.Tank', 'china', 440, 400)],
    run: { maxTicks: 200 },
    expect: [health('tank', 400, 14), health('tank', 380, 15), health('tank', 360, 30), health('tank', 340, 45), health('tank', 340, 200)],
  }));

out('hackers', base('hackers',
  'A Hacker (fxc.HackerUnit: UnpackTime 7300 ms = 219 ticks, CashUpdateDelay 2000 ms = 60, RegularCashAmount 5, variation 0) is given the hack-internet order at tick 10 (money 5,000). BASIS (HackInternetAIUpdate.cpp:311-598): the command is taken on tick 10; the unpack takes the updates of ticks 10-228, '
  + 'the hacking state starts in tick 229 with 60 frames, which run down in ticks 230-289, and the next update, tick 290, pays 5; the following payment is 61 ticks later, 351.',
  {
    objects: [obj('h', 'fxc.HackerUnit', 'usa', 400, 400)],
    commands: [{ tick: 10, player: 'usa', type: 'hackInternet', objects: ['h'] }],
    run: { maxTicks: 400 },
    expect: [{ check: 'money', player: 'usa', is: 5000, atTick: 289 }, { check: 'money', player: 'usa', is: 5005, atTick: 290 }, { check: 'money', player: 'usa', is: 5005, atTick: 350 }, { check: 'money', player: 'usa', is: 5010, atTick: 351 }],
  }));

out('ecm-subdual', base('ecm-subdual',
  'An ECM-like tank (fxc.Ecm: subdualVehicle 100 a shot, one shot a second) attacks a USA tank with a subdual cap of 400, 200 health and a heal of 50 every 1000 ms = 30 ticks. BASIS (ActiveBody.cpp:495-520, 1256-1320, SubdualDamageHelper.cpp:48-70): '
  + 'the pool reaches the max health (200) with the second hit and the tank is disabled (subdued); its health never changes. The ECM dies at tick 130; the pool then heals 50 every 30 ticks from the last hit and the tank is free when the pool is under 200, at the latest by tick 400.',
  {
    objects: [obj('ecm', 'fxc.Ecm', 'china', 400, 400), obj('tank', 'fxc.SubdualTank', 'usa', 480, 400)],
    commands: [{ tick: 5, player: 'china', type: 'attackObject', objects: ['ecm'], target: 'tank' }, { tick: 130, player: 'china', type: 'debug.kill', objects: ['ecm'] }],
    run: { maxTicks: 420 },
    expect: [disabled('tank', 0, 20), disabled('tank', 1, 120), health('tank', 200, 120), disabled('tank', 0, 400), health('tank', 200, 400)],
  }));
