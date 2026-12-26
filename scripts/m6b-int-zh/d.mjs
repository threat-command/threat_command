// zh twins written after projectile collision (the follow-up to Milestone 6b): the Dragon's flame, the Combat Chinook, poison, cleanup, the firestorm, a continuous spawner and the two
// WP-D system twins, all on the real gen.rules/4 ruleset. See ../make-m6b-int-zh-scenarios.mjs. Every number below is the stock INI's (read straight from INIZH.big.stock.bak by hand while
// writing this, not from a run of the importer) and EA's rules from .ref; none is read back from a run of the sim. A bound is a bound the rules give; an exact tick is one they pin.
export default function d({ scenario, players, out, obj }) {
  const tc = (owner, template, min, max, atTick) => ({ check: 'templateCount', owner, template, min, max, atTick });
  const ev = (type, where, extra) => ({ check: 'event', type, where, ...extra });

  // ---- the Dragon Tank's flame ----------------------------------------------------------------------------------------------------------
  out('m6b-c-dragon', scenario('m6b-c-dragon',
    'A real China Dragon Tank (ChinaTankDragon: DragonTankFlameWeapon, AttackRange 75, DelayBetweenShots 40 ms = ceil(1.2) = 2 ticks, DamageType FLAME, PrimaryDamage 10, ProjectileCollidesWith ENEMIES STRUCTURES WALLS SHRUBBERY, '
    + 'ProjectileObject DragonTankFlameProjectile = a MissileAIUpdate with TryToFollowTarget No, InitialVelocity 120/s, FuelLifetime 350 ms = 11 ticks, DetonateOnNoFuel, thrust locomotor 300/s) is ordered at tick 5 to attack an America Ranger 60 away '
    + '(180 health, HumanArmor takes FLAME at 150 percent; a cylinder of radius 7). The flame has no victim of its own (it does not follow its target), so it can only explode on what its weapon says it collides with: ENEMIES, and the Ranger is one. '
    + 'INDEPENDENT BASIS (Weapon.cpp:666 shouldProjectileCollideWith, MissileAIUpdate.cpp:303 projectileHandleCollision): before projectile collision existed in the sim no flame ever hit anything (the missile flew through its target); now the flame bolts, one per shot, explode on the Ranger. '
    + 'Shots every 2 ticks from the order tick 5: 5, 7, 9 ... Each hit deals 10 x 150 percent = 15, so the 180-health Ranger takes exactly 12 hits and dies of the 12th, burned (the hits are one per shot, all with the same flight, so 11 shots = 22 ticks from the first hit to the death). '
    + 'The flight to the Ranger\'s side (60 - 7 - 2 = 51 units) takes at least 6 ticks at the locomotor\'s top speed of 300/s = 10 a tick and, from the initial 4 a tick accelerating 2.4 a tick, about 7: between 6 and 10 ticks after the shot. The Ranger fires back (5 small arms, 1.25 after the Dragon\'s armour) and the Dragon survives.',
    {
      objects: [obj('dragon', 'zh.ChinaTankDragon', 'china', 400, 400), obj('ranger', 'zh.AmericaInfantryRanger', 'usa', 460, 400)],
      commands: [{ tick: 5, player: 'china', type: 'attackObject', objects: ['dragon'], target: 'ranger' }],
      run: { maxTicks: 100 },
      expect: [
        ev('weaponFired', { source: 'dragon', weapon: 'zh.DragonTankFlameWeapon', tick: 5 }, { count: 1 }),
        ev('weaponFired', { source: 'dragon', weapon: 'zh.DragonTankFlameWeapon', tick: 7 }, { count: 1 }),
        ev('weaponFired', { source: 'dragon', weapon: 'zh.DragonTankFlameWeapon', tick: 6 }, { count: 0 }),
        ev('damaged', { victim: 'ranger', source: 'dragon', damageType: 'flame', amount: 15 }, { count: 12 }),
        { check: 'interval', from: { event: 'weaponFired', where: { source: 'dragon' } }, to: { event: 'damaged', where: { victim: 'ranger', source: 'dragon' } }, min: 6, max: 10 },
        { check: 'interval', from: { event: 'damaged', where: { victim: 'ranger', source: 'dragon' } }, to: { event: 'objectDied', where: { victim: 'ranger' } }, min: 22, max: 22 },
        ev('objectDied', { victim: 'ranger', deathType: 'burned' }, { count: 1 }),
        { check: 'alive', ref: 'ranger', is: false },
        { check: 'alive', ref: 'dragon' },
      ],
    }));

  // ---- the Combat Chinook --------------------------------------------------------------------------------------------------------------
  out('m6b-c-combat-chinook', scenario('m6b-c-combat-chinook',
    'A real America Chinook (ChinookAIUpdate: NumRopes 4, PerRopeDelayMin 900 ms = 27 ticks, PerRopeDelayMax 1,500 ms = 45, RappelSpeed 30/s, MinDropHeight 40; TransportContain 8 slots; ChinookLocomotor 150/s, PreferredHeight 100) takes four America Rangers aboard '
    + '(all four enter at tick 1) and is given the combat drop (`combatDrop`) at tick 120 to a point 220 away. INDEPENDENT BASIS (ChinookAIUpdate.cpp 343-675, AIRappelState): it flies to the point (200 of the 220 at 5 a tick = at least 40 ticks, so nothing leaves it before tick 160), '
    + 'is held there, and lets its riders down the ropes: there are 4 ropes and 4 riders, the first drop of each rope comes a random 0 to 18 ticks (PerRopeDelayMax - Min) after the drop starts, so all four riders are released (four `released` events, none sooner than the flight allows) and every rider ends on the ground, alive. '
    + 'At tick 700 (the rappel is 1 a tick from a hover of about 100: a hundred ticks at most) the four Rangers are out of the helicopter, owned by the caster, and the Chinook is alive.',
    {
      objects: [
        obj('chin', 'zh.AmericaVehicleChinook', 'usa', 300, 400),
        obj('r1', 'zh.AmericaInfantryRanger', 'usa', 290, 380), obj('r2', 'zh.AmericaInfantryRanger', 'usa', 295, 380), obj('r3', 'zh.AmericaInfantryRanger', 'usa', 300, 380), obj('r4', 'zh.AmericaInfantryRanger', 'usa', 305, 380),
      ],
      commands: [
        ...['r1', 'r2', 'r3', 'r4'].map((r) => ({ tick: 1, player: 'usa', type: 'enter', objects: [r], target: 'chin' })),
        { tick: 120, player: 'usa', type: 'combatDrop', objects: ['chin'], pos: [520, 400] },
      ],
      run: { maxTicks: 700 },
      expect: [
        ev('contained', { container: 'chin' }, { count: 4 }),
        ...['r1', 'r2', 'r3', 'r4'].map((r) => ({ check: 'object', ref: r, field: 'contained', is: 1, atTick: 160 })),
        ev('released', { container: 'chin' }, { count: 4 }),
        ...['r1', 'r2', 'r3', 'r4'].map((r) => ({ check: 'object', ref: r, field: 'contained', is: 0, atTick: 700 })),
        tc('usa', 'zh.AmericaInfantryRanger', 4, 4, 700),
        { check: 'alive', ref: 'chin' },
        ev('commandRejected', {}, { count: 0 }),
      ],
    }));

  // ---- poison -----------------------------------------------------------------------------------------------------------------------------
  out('m6b-c-poison', scenario('m6b-c-poison',
    'A real GLA Toxin Tractor (ToxinTruckGun: PrimaryDamage 10, AttackRange 100, DamageType POISON, DeathType POISONED, ProjectileCollidesWith ENEMIES STRUCTURES WALLS SHRUBBERY, DelayBetweenShots 40 ms = 2 ticks, a stream of toxin bolts) is ordered at tick 1 against an America Ranger 50 away and '
    + 'killed at tick 2, after its one shot (tick 1; the shot at tick 3 never comes). Every infantryman has PoisonedBehavior (the Ranger: PoisonDamageInterval 100 ms = 3 ticks, PoisonDuration 3,000 ms = 90). INDEPENDENT BASIS (PoisonedBehavior.cpp 91-195): the bolt, which outlives the tractor, '
    + 'explodes on the Ranger (its intended target, which a projectile always collides with) and deals 10 (HumanArmor lists no POISON line: 100 percent); that starts the poison, which takes the damage the bolt actually dealt (10, as unresistable damage with the death type of the poisoner, so it cannot re-poison) '
    + 'every 3 ticks until 90 ticks after the hit: up to 30 doses. The Ranger has 180 health: 10 from the hit and 17 doses of 10 leave 0, so it dies of the 17th dose, 17 x 3 = 51 ticks after the hit, poisoned (the 13 doses it would have taken after that never come). '
    + 'One poison hit, 17 unresistable doses of 10, no other damage, one death.',
    {
      objects: [obj('truck', 'zh.GLAVehicleToxinTruck', 'china', 400, 400), obj('ranger', 'zh.AmericaInfantryRanger', 'usa', 450, 400)],
      commands: [{ tick: 1, player: 'china', type: 'attackObject', objects: ['truck'], target: 'ranger' }, { tick: 2, player: 'china', type: 'debug.kill', objects: ['truck'] }],
      run: { maxTicks: 200 },
      expect: [
        ev('weaponFired', { source: 'truck', weapon: 'zh.ToxinTruckGun' }, { count: 1 }),
        ev('damaged', { victim: 'ranger', damageType: 'poison', amount: 10 }, { count: 1 }),
        ev('damaged', { victim: 'ranger', damageType: 'unresistable', amount: 10 }, { count: 17 }),
        ev('damaged', { victim: 'ranger' }, { count: 18 }),
        { check: 'interval', from: { event: 'damaged', where: { victim: 'ranger', damageType: 'poison' } }, to: { event: 'objectDied', where: { victim: 'ranger' } }, min: 51, max: 51 },
        ev('objectDied', { victim: 'ranger', deathType: 'poisoned' }, { count: 1 }),
        { check: 'alive', ref: 'truck', is: false },
      ],
    }));

  // ---- cleanup of a toxin pool ------------------------------------------------------------------------------------------------------------
  out('m6b-c-cleanup-hazard', scenario('m6b-c-cleanup-hazard',
    'A real America Biohazard Tech (CleanupHazardUpdate: ScanRate 1,000 ms = 30 ticks, ScanRange 100; BioHazardTechCleanHazardWeapon: PrimaryDamage 4, DamageType HAZARD_CLEANUP, AttackRange 100, DelayBetweenShots 40 ms = 2 ticks, a stream like the Dragon\'s) has a toxin pool '
    + '(PoisonFieldSmall: KindOf CLEANUP_HAZARD, 100 health, HazardousMaterialArmor takes HAZARD_CLEANUP at 100 percent and everything else at 0, a LifetimeUpdate of 10,000 ms = 300 ticks) 70 away. '
    + 'INDEPENDENT BASIS (CleanupHazardUpdate.cpp 131-293, Weapon.cpp:666): the unit finds the pool in range, shoots it (its stream collides with the pool: ENEMIES STRUCTURES WALLS SHRUBBERY, and the pool is the weapon\'s intended target) and the pool takes 4 a hit: 100 / 4 = 25 hits, one per shot 2 ticks apart, so '
    + '24 x 2 = 48 ticks from the first hit to the pool\'s death. The pool is gone long before its 300-tick lifetime would end it (it is not alive at tick 100), and the unit, which the pool\'s own weapon does not reach, keeps its 100 health. A pool with no cleaner dies of its lifetime at tick 300.',
    {
      objects: [obj('man', 'zh.AmericaInfantryBiohazardTech', 'usa', 400, 400), obj('pool', 'zh.PoisonFieldSmall', 'china', 470, 400)],
      commands: [],
      run: { maxTicks: 200 },
      expect: [
        tc('china', 'zh.PoisonFieldSmall', 1, 1, 5),
        ev('damaged', { victim: 'pool', source: 'man', damageType: 'hazardCleanup', amount: 4 }, { count: 25 }),
        { check: 'interval', from: { event: 'damaged', where: { victim: 'pool' } }, to: { event: 'objectDied', where: { victim: 'pool' } }, min: 48, max: 48 },
        tc('china', 'zh.PoisonFieldSmall', 0, 0, 100),
        { check: 'alive', ref: 'pool', is: false },
        { check: 'object', ref: 'man', field: 'health', is: 100, atTick: 150 },
      ],
    }));

  // ---- the firestorm ------------------------------------------------------------------------------------------------------------------------
  out('m6b-c-firestorm', scenario('m6b-c-firestorm',
    'A real FirestormSmall (FirestormDynamicGeometryInfoUpdate: InitialDelay 800 ms = 24 ticks, radius 1 growing to 90 over TransitionTime 3,000 ms = 90 ticks and back (ReverseAtTransitionTime), DelayBetweenDamageFrames 500 ms = 15 ticks, DamageAmount 100 flame; LifetimeUpdate 6,000 ms = 180 ticks) '
    + 'is placed at (400, 400) with a China Battle Master (a 13 x 9 box: bounding circle sqrt(169 + 81) = 15.8; TankArmor takes FLAME at 25 percent: a scan deals 25) 70 away. INDEPENDENT BASIS (DynamicGeometryInfoUpdate.cpp 100-150, FirestormDynamicGeometryInfoUpdate.cpp 100-266): '
    + 'the countdown starts at 24 and the update that takes it to 0 is the first: it sets the radius to the initial 1 and, as the last damage frame is 0, scans at once (tick 24); after that a scan every 15 ticks: 24, 39, 54, 69, 84, 99, 114, 129, 144, 159, 174. The radius at the update j ticks after the start (tick 24 + j) is 1 + 89 j / 90 while it grows '
    + '(to 90 at j = 90, tick 114; the update after it, j = 91, turns round and is still 90) and 90 - 89 (j - 91) / 90 on the way back. A scan reaches an object whose bounding circle edge is within the radius of the centre: the Battle Master\'s is 70 - 15.8 = 54.2 away, so the scans at 69 (radius 45.5) and 159 (46.5) '
    + 'miss, and 84 (60.3), 99 (75.2), 114 (90), 129 (76.2) and 144 (61.3) hit: five hits of 25 (the tank also catches fire, FlammableUpdate, whose own burn damage is a different amount). The firestorm itself is destroyed by its lifetime at tick 180.',
    {
      objects: [obj('fire', 'zh.FirestormSmall', 'usa', 400, 400), obj('tank', 'zh.ChinaTankBattleMaster', 'china', 470, 400)],
      commands: [],
      run: { maxTicks: 200 },
      expect: [
        ev('damaged', { victim: 'tank', source: 'fire', damageType: 'flame', amount: 25 }, { count: 5 }),
        ...[84, 99, 114, 129, 144].map((t) => ev('damaged', { victim: 'tank', source: 'fire', amount: 25, tick: t }, { count: 1 })),
        ...[69, 159].map((t) => ev('damaged', { victim: 'tank', source: 'fire', amount: 25, tick: t }, { count: 0 })),
        tc('usa', 'zh.FirestormSmall', 1, 1, 170), tc('usa', 'zh.FirestormSmall', 0, 0, 190),
      ],
    }));

  // ---- a continuous spawner (the stock stand-in for the drone operator) ----------------------------------------------------------------------
  out('m6b-c-spawn-stinger-site', scenario('m6b-c-spawn-stinger-site',
    'The M6b drone-operator twin is the engine\'s own hook (`spawnCountUpgrades`, inert on every stock object; Milestone 8 uses it), so the synthetic `m6b-c-drone-operator` is its only twin. The module behind it, SpawnBehavior, does run on stock objects, and this is its real-data twin: a GLA Stinger Site '
    + '(SpawnBehavior: SpawnNumber 3, SpawnReplaceDelay 30,000 ms = 900 ticks, SpawnTemplateName GLAInfantryStingerSoldier, SpawnedRequireSpawner Yes, CanReclaimOrphans No) owned by China. INDEPENDENT BASIS (SpawnBehavior.cpp 200-273, 604, 754, 142): the module keeps three soldiers alive: '
    + 'all three exist by tick 30 (the module updates every 15 ticks and makes them over its first updates); one is killed at tick 40, so two remain; its replacement is due `SpawnReplaceDelay` after the death, 40 + 900 = 940, and is made by the first update after that (a slave is made when the tick is greater than its due tick): tick 941, so two at 940 and three at 941; '
    + 'when the site is killed at tick 1,100 the soldiers it needs die with it (SpawnedRequireSpawner): none at tick 1,110.',
    {
      objects: [obj('site', 'zh.GLAStingerSite', 'china', 400, 400)],
      commands: [{ tick: 40, player: 'china', type: 'debug.kill', objects: ['#2'] }, { tick: 1100, player: 'china', type: 'debug.kill', objects: ['site'] }],
      run: { maxTicks: 1120 },
      expect: [
        tc('china', 'zh.GLAInfantryStingerSoldier', 3, 3, 30),
        tc('china', 'zh.GLAInfantryStingerSoldier', 2, 2, 41), tc('china', 'zh.GLAInfantryStingerSoldier', 2, 2, 940),
        tc('china', 'zh.GLAInfantryStingerSoldier', 3, 3, 941), tc('china', 'zh.GLAInfantryStingerSoldier', 3, 3, 1099),
        tc('china', 'zh.GLAInfantryStingerSoldier', 0, 0, 1110),
      ],
    }));

  // ---- WP-D: sciences and the Paladin ------------------------------------------------------------------------------------------------------
  const PAL = 'zh.SCIENCE_PaladinTank';
  out('m6b-d-science-purchase', scenario('m6b-d-science-purchase',
    'Buying sciences on the real ruleset (GameData ranks: SkillPointsNeeded 0, 800, 1,500, 2,500, 5,000 and SciencePurchasePointsGranted 1, 1, 1, 1, 3; SCIENCE_PaladinTank and SCIENCE_SpyDrone and SCIENCE_StealthFighter: PrerequisiteSciences SCIENCE_AMERICA, SCIENCE_Rank1, cost 1; '
    + 'SCIENCE_A10ThunderboltMissileStrike1: SCIENCE_AMERICA, SCIENCE_Rank3, cost 1). INDEPENDENT BASIS (Player.cpp attemptToPurchaseScience, canPurchaseScience; the refusals in order alreadyOwned, prerequisites, noPurchasePoints): America starts at rank 1 with 1 purchase point and SCIENCE_AMERICA (the faction\'s intrinsic science). '
    + 'Tick 5: the A-10 strike needs rank 3, so it is refused `prerequisites` even though a point is free. Tick 8: the Paladin (rank 1) is bought: `sciencePurchased` once, 0 points left. Tick 12: Spy Drone (rank 1) is refused `noPurchasePoints`. Tick 20: 1,500 skill points (`debug.addSkillPoints`) take it through ranks 2 (800) and 3 (1,500): level 3, '
    + 'and the two ranks grant 1 + 1 = 2 points. Tick 25: the A-10 strike is bought (1 point left); tick 28: Spy Drone is bought (0 left); tick 31: Stealth Fighter is refused `noPurchasePoints`. Three purchases, three refusals (two for no points, one for prerequisites).',
    {
      objects: [obj('cc', 'zh.AmericaCommandCenter', 'usa', 200, 200)],
      commands: [
        { tick: 5, player: 'usa', type: 'purchaseScience', science: 'zh.SCIENCE_A10ThunderboltMissileStrike1' },
        { tick: 8, player: 'usa', type: 'purchaseScience', science: PAL },
        { tick: 12, player: 'usa', type: 'purchaseScience', science: 'zh.SCIENCE_SpyDrone' },
        { tick: 20, player: 'usa', type: 'debug.addSkillPoints', to: 'usa', amount: 1500 },
        { tick: 25, player: 'usa', type: 'purchaseScience', science: 'zh.SCIENCE_A10ThunderboltMissileStrike1' },
        { tick: 28, player: 'usa', type: 'purchaseScience', science: 'zh.SCIENCE_SpyDrone' },
        { tick: 31, player: 'usa', type: 'purchaseScience', science: 'zh.SCIENCE_StealthFighter' },
      ],
      run: { maxTicks: 60 },
      expect: [
        { check: 'rank', player: 'usa', field: 'level', is: 1, atTick: 1 }, { check: 'rank', player: 'usa', field: 'purchasePoints', is: 1, atTick: 1 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_AMERICA', owns: true, atTick: 1 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_A10ThunderboltMissileStrike1', owns: false, atTick: 6 },
        { check: 'science', player: 'usa', science: PAL, owns: false, atTick: 7 }, { check: 'science', player: 'usa', science: PAL, owns: true, atTick: 8 },
        { check: 'rank', player: 'usa', field: 'purchasePoints', is: 1, atTick: 7 }, { check: 'rank', player: 'usa', field: 'purchasePoints', is: 0, atTick: 9 },
        { check: 'rank', player: 'usa', field: 'level', is: 1, atTick: 19 }, { check: 'rank', player: 'usa', field: 'level', is: 3, atTick: 21 }, { check: 'rank', player: 'usa', field: 'purchasePoints', is: 2, atTick: 21 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_A10ThunderboltMissileStrike1', owns: true, atTick: 26 }, { check: 'rank', player: 'usa', field: 'purchasePoints', is: 1, atTick: 26 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_SpyDrone', owns: true, atTick: 29 }, { check: 'rank', player: 'usa', field: 'purchasePoints', is: 0, atTick: 29 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_StealthFighter', owns: false, atTick: 40 },
        ev('sciencePurchased', { player: 1 }, { count: 3 }),
        ev('commandRejected', { reason: 'prerequisites' }, { count: 1 }), ev('commandRejected', { reason: 'noPurchasePoints' }, { count: 2 }), ev('commandRejected', {}, { count: 3 }),
      ],
    }));
  out('m6b-d-paladin-unlock', scenario('m6b-d-paladin-unlock',
    'A real America War Factory builds the Paladin (AmericaTankPaladin: BuildCost 1,100, Prerequisites AmericaWarFactory and SCIENCE_PaladinTank) only once the science is owned. INDEPENDENT BASIS (ProductionPrerequisite, Player::canBuild; INI Prerequisites): at tick 5 the order to train a Paladin is refused `prerequisites` '
    + '(no science: nothing queued); the science (rank 1, cost 1, the one point America starts with) is bought at tick 8; the same order at tick 15 is accepted: the Paladin is queued and starts building at once (`productionQueued`, `productionStarted`, once each).',
    {
      objects: [obj('wf', 'zh.AmericaWarFactory', 'usa', 400, 400), obj('cc', 'zh.AmericaCommandCenter', 'usa', 200, 200)],
      commands: [
        { tick: 5, player: 'usa', type: 'train', objects: ['wf'], template: 'zh.AmericaTankPaladin' },
        { tick: 8, player: 'usa', type: 'purchaseScience', science: PAL },
        { tick: 15, player: 'usa', type: 'train', objects: ['wf'], template: 'zh.AmericaTankPaladin' },
      ],
      run: { maxTicks: 60 },
      expect: [
        ev('commandRejected', { commandType: 'train', reason: 'prerequisites', tick: 5 }, { count: 1 }),
        ev('productionQueued', { ref: 'zh.AmericaTankPaladin', tick: 6 }, { count: 0 }), ev('productionQueued', { ref: 'zh.AmericaTankPaladin' }, { count: 1 }),
        ev('productionQueued', { ref: 'zh.AmericaTankPaladin', tick: 15 }, { count: 1 }), ev('productionStarted', { ref: 'zh.AmericaTankPaladin', tick: 15 }, { count: 1 }),
        { check: 'science', player: 'usa', science: PAL, owns: true, atTick: 9 },
        ev('commandRejected', {}, { count: 1 }),
      ],
    }));
}
