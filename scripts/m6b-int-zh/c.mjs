// zh twins of WP-C (unit abilities, drones, point defence, hackers and the rest) on the real gen.rules/4 ruleset. See ../make-m6b-int-zh-scenarios.mjs.
// Timelines use the synthetic twins' derivation (SpecialAbilityUpdate.cpp): an order written at tick T is taken in the step of T + 1, the module wakes a tick later, unpacks, prepares, and the update that
// reaches zero triggers: T + 1 + 1 + unpack + preparation. All unit values are the stock INI's (SpecialAbility modules as the importer carries them, re-read by m6bOracle.ts). A special ability is ready
// after its own ReloadTime counted from the unit's creation: orders are given after it.
export default function c({ scenario, players, out, obj }) {
  const sp = (tick, who, power, target, player) => ({ tick, player, type: 'specialPower', objects: [who], power, ...(target === undefined ? {} : { target }) });
  const kill = (tick, who, player = 'usa') => ({ tick, player, type: 'debug.kill', objects: [who] });
  const created = (template, count) => ({ check: 'event', type: 'objectCreated', where: { template }, count });
  const tc = (owner, template, min, max, atTick) => ({ check: 'templateCount', owner, template, min, max, atTick });

  // ---- capture (Ranger takes an Oil Derrick) ---------------------------------------------------------------------------------------
  const CAP = 'zh.SpecialAbilityRangerCaptureBuilding';
  out('m6b-c-capture', scenario('m6b-c-capture',
    'A real America Ranger (specialAbility SpecialAbilityRangerCaptureBuilding: StartAbilityRange 5, UnpackTime 3,000 ms = 90 ticks, PreparationTime 20,000 ms = 600 ticks, AwardXPForTriggering 15; the power\'s ReloadTime 15,000 ms = 450 ticks counts from his creation) '
    + 'stands touching a China-owned Oil Derrick (TechOilDerrick: autoDeposit every 360 ticks, 200 each, InitialCaptureBonus 1,000), and the player has Upgrade_InfantryCaptureBuilding. He is ordered at tick 460 (the power is ready from tick 450). INDEPENDENT BASIS '
    + '(SpecialAbilityUpdate.cpp 192-476, triggerAbilityEffect 1426, AutoDepositUpdate.cpp 105-216): the order is taken in the step of tick 461, the module wakes on 462 and unpacks 90 ticks, the preparation (power fired once, at its start, tick 552) counts 600 down and the update that reaches zero '
    + 'captures: 460 + 1 + 1 + 90 + 600 = 1,152. The owner changes then and not before (ownerChanged once, reason capture), the 15 experience are 15 skill points, the capture bonus 1,000 is paid at once (the derrick has run past its first period, which armed it) and the deposit period '
    + 'restarts: America gets 200 at 1,152 + 360 = 1,512; China was paid 200 at ticks 360, 720 and 1,080 (5,000 + 600 = 5,600 at 1,151).',
    {
      players: players({ upgrades: ['zh.Upgrade_InfantryCaptureBuilding'] }),
      objects: [obj('ranger', 'zh.AmericaInfantryRanger', 'usa', 400, 400), obj('derrick', 'zh.TechOilDerrick', 'china', 440, 400)],
      commands: [sp(460, 'ranger', CAP, 'derrick', 'usa')],
      run: { maxTicks: 1600 },
      expect: [
        { check: 'owner', ref: 'derrick', is: 'china', atTick: 1151 }, { check: 'owner', ref: 'derrick', is: 'usa', atTick: 1152 },
        { check: 'event', type: 'ownerChanged', where: { id: 'derrick', reason: 'capture' }, count: 1 },
        { check: 'power', player: 'usa', power: CAP, fired: 1 },
        { check: 'event', type: 'specialPowerFired', where: { tick: 552 }, count: 1 },
        { check: 'rank', player: 'usa', field: 'skillPoints', is: 15, atTick: 1200 },
        { check: 'money', player: 'china', is: 5600, atTick: 1151 },
        { check: 'money', player: 'usa', is: 5000, atTick: 1151 }, { check: 'money', player: 'usa', is: 6000, atTick: 1152 },
        { check: 'money', player: 'usa', is: 6000, atTick: 1511 }, { check: 'money', player: 'usa', is: 6200, atTick: 1512 },
      ],
    }));

  // ---- Black Lotus ---------------------------------------------------------------------------------------------------------------------
  out('m6b-c-black-lotus-cash', scenario('m6b-c-black-lotus-cash',
    'The real Black Lotus cash hack (SpecialAbilityBlackLotusStealCashHack: StartAbilityRange 150, UnpackTime 6,730 ms = 202 ticks, PreparationTime 6,000 ms = 180, EffectValue 1,000; ReloadTime 2,000 ms = 60) is ordered at tick 70 against an America Barracks 100 away; America has 1,500, China 100. '
    + 'INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1478-1527): the power is fired at the start of the preparation, 70 + 1 + 1 + 202 = 274; the steal is min(1,000, the victim\'s cash) taken from the victim and deposited to the thief in the update that triggers, 274 + 180 = 454: '
    + '1,500 / 100 before, 500 / 1,100 from then on.',
    {
      players: players({ money: 1500 }, { money: 100 }),
      objects: [obj('lotus', 'zh.ChinaInfantryBlackLotus', 'china', 400, 400), obj('bld', 'zh.AmericaBarracks', 'usa', 500, 400)],
      commands: [sp(70, 'lotus', 'zh.SpecialAbilityBlackLotusStealCashHack', 'bld', 'china')],
      run: { maxTicks: 500 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 274 }, count: 1 },
        { check: 'money', player: 'usa', is: 1500, atTick: 453 }, { check: 'money', player: 'usa', is: 500, atTick: 454 },
        { check: 'money', player: 'china', is: 100, atTick: 453 }, { check: 'money', player: 'china', is: 1100, atTick: 454 },
      ],
    }));
  out('m6b-c-black-lotus-vehicle', scenario('m6b-c-black-lotus-vehicle',
    'The real Black Lotus vehicle hack (SpecialAbilityBlackLotusDisableVehicleHack: StartAbilityRange 150, UnpackTime 2,000 ms = 60 ticks, PreparationTime 2,000 ms = 60, EffectDuration 15,000 ms = 450) is ordered at tick 10 against an America Dozer 40 away (unarmed, so nothing fights). '
    + 'INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1376, setDisabledUntil HACKED): power fired at the start of the preparation, 10 + 1 + 1 + 60 = 72; the trigger is at 72 + 60 = 132; the Dozer is hacked from then for 450 ticks (until tick 582, which clears it).',
    {
      objects: [obj('lotus', 'zh.ChinaInfantryBlackLotus', 'china', 400, 400), obj('tank', 'zh.AmericaVehicleDozer', 'usa', 440, 400)],
      commands: [sp(10, 'lotus', 'zh.SpecialAbilityBlackLotusDisableVehicleHack', 'tank', 'china')],
      run: { maxTicks: 620 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 72 }, count: 1 },
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 131 }, { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 132 },
        { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 581 }, { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 582 },
      ],
    }));
  out('m6b-c-black-lotus-capture', scenario('m6b-c-black-lotus-capture',
    'The real Black Lotus capture (SpecialAbilityBlackLotusCaptureBuilding: StartAbilityRange 150, UnpackTime 6,730 ms = 202 ticks, PreparationTime 6,000 ms = 180) is ordered at tick 10 against an America Barracks 100 away. INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 192-476): '
    + 'power fired at the start of the preparation, 10 + 1 + 1 + 202 = 214; the owner changes at the trigger, 214 + 180 = 394 (ownerChanged once, reason capture), and not before.',
    {
      objects: [obj('lotus', 'zh.ChinaInfantryBlackLotus', 'china', 400, 400), obj('bld', 'zh.AmericaBarracks', 'usa', 500, 400)],
      commands: [sp(10, 'lotus', 'zh.SpecialAbilityBlackLotusCaptureBuilding', 'bld', 'china')],
      run: { maxTicks: 440 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 214 }, count: 1 },
        { check: 'owner', ref: 'bld', is: 'usa', atTick: 393 }, { check: 'owner', ref: 'bld', is: 'china', atTick: 394 },
        { check: 'event', type: 'ownerChanged', where: { id: 'bld', reason: 'capture' }, count: 1 },
      ],
    }));

  // ---- hackers ---------------------------------------------------------------------------------------------------------------------------
  out('m6b-c-hacker-disable', scenario('m6b-c-hacker-disable',
    'The real Hacker (SpecialAbilityHackerDisableBuilding: StartAbilityRange 150, UnpackTime 7,300 ms = 219 ticks, PreparationTime 3,000 ms = 90, PersistentPrepTime 333 ms = 10, EffectDuration 2,000 ms = 60; ReloadTime 500 ms = 15) is ordered at tick 20 against an America Barracks 100 away. '
    + 'INDEPENDENT BASIS (SpecialAbilityUpdate.cpp, a persistent ability): the order is taken in the step of tick 21; the unpack ends at 20 + 1 + 1 + 219 = 241 (power fired once), the preparation counts 90 more and the Barracks is disabled (hacked) in the update of tick 331 and again every 10 ticks '
    + '(the last renewal before the Hacker dies is 591); he is killed in the step of tick 601: the renewal of tick 591 set the disable to run to tick 651, so the Barracks is still disabled at tick 650 and free at tick 651.',
    {
      objects: [obj('hk', 'zh.ChinaInfantryHacker', 'china', 400, 400), obj('bld', 'zh.AmericaBarracks', 'usa', 500, 400)],
      commands: [sp(20, 'hk', 'zh.SpecialAbilityHackerDisableBuilding', 'bld', 'china'), kill(600, 'hk', 'china')],
      run: { maxTicks: 700 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 241 }, count: 1 },
        { check: 'object', ref: 'bld', field: 'disabled', is: false, atTick: 330 }, { check: 'object', ref: 'bld', field: 'disabled', is: true, atTick: 331 },
        { check: 'object', ref: 'bld', field: 'disabled', is: true, atTick: 500 }, { check: 'object', ref: 'bld', field: 'disabled', is: true, atTick: 650 },
        { check: 'object', ref: 'bld', field: 'disabled', is: false, atTick: 651 },
      ],
    }));
  out('m6b-c-hackers', scenario('m6b-c-hackers',
    'A real Hacker (ai.hackInternet: UnpackTime 7,300 ms = 219 ticks varied by PackUnpackVariationFactor 0.5, i.e. 110 to 329 ticks, CashUpdateDelay 2,000 ms = 60, RegularCashAmount 5) is given the hack-internet order at tick 10 (China, 5,000 credits). INDEPENDENT BASIS (HackInternetAIUpdate.cpp 311-598): '
    + 'it unpacks, then pays 5 every CashUpdateDelay + 1 = 61 ticks. With the variation the first payment lands between 10 + 110 + 61 = 181 and 10 + 329 + 61 = 400 (nothing before tick 170, 5,005 at least at tick 410), and in the 700 ticks of the run the number of payments is between 5 '
    + '(first at 400: 400, 461, 522, 583, 644) and 9 (first at 181: 181, 242, ... 669); every payment is 5 (never 10). The same order without the variation is the synthetic m6b-c-hackers (5,005 at tick 290, 5,010 at 351).',
    {
      players: players({}, { money: 5000 }),
      objects: [obj('h', 'zh.ChinaInfantryHacker', 'china', 400, 400)],
      commands: [{ tick: 10, player: 'china', type: 'hackInternet', objects: ['h'] }],
      run: { maxTicks: 700 },
      expect: [
        { check: 'money', player: 'china', is: 5000, atTick: 170 }, { check: 'money', player: 'china', min: 5005, atTick: 410 },
        { check: 'event', type: 'moneyChanged', where: { reason: 'hack', delta: 5 }, min: 5, max: 9 },
        { check: 'event', type: 'moneyChanged', where: { reason: 'hack', delta: 10 }, count: 0 },
      ],
    }));

  // ---- laser-guided missiles ---------------------------------------------------------------------------------------------------------
  out('m6b-c-laser-guided', scenario('m6b-c-laser-guided',
    'A real America Missile Defender (SpecialAbilityMissileDefenderLaserGuidedMissiles: StartAbilityRange 200, AbilityAbortRange 250, PreparationTime 1,000 ms = 30, PersistentPrepTime 500 ms = 15; MissileDefenderLaserGuidedMissileWeapon 40 armour-piercing) is ordered at tick 10 against a China Battlemaster 120 away. '
    + 'INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1300-1318, a persistent ability): the power is fired at 10 + 1 + 1 = 12; after the preparation (30) the module fires the secondary weapon at the target and again every persistent period when the weapon is ready: at ticks 42, 57, 72 ... 147 '
    + '= 8 shots in 150 ticks (every 15), plus the one the unit fired by itself at tick 5 before the order: 9 shots of that weapon. Each hit deals 40 (at least six hits on the tank in the run).',
    {
      objects: [obj('md', 'zh.AmericaInfantryMissileDefender', 'usa', 400, 400), obj('tank', 'zh.ChinaTankBattleMaster', 'china', 520, 400)],
      commands: [sp(10, 'md', 'zh.SpecialAbilityMissileDefenderLaserGuidedMissiles', 'tank', 'usa')],
      run: { maxTicks: 150 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 12 }, count: 1 },
        { check: 'event', type: 'weaponFired', where: { source: 'md', weapon: 'zh.MissileDefenderLaserGuidedMissileWeapon' }, count: 9 },
        { check: 'event', type: 'weaponFired', where: { source: 'md', weapon: 'zh.MissileDefenderLaserGuidedMissileWeapon', tick: 42 }, count: 1 },
        { check: 'event', type: 'damaged', where: { victim: 'tank', source: 'md', amount: 40, damageType: 'armorPiercing' }, min: 6 },
      ],
    }));

  // ---- Colonel Burton's charges and the Tank Hunter's TNT -----------------------------------------------------------------------------
  out('m6b-c-tnt-timed-charge', scenario('m6b-c-tnt-timed-charge',
    'Colonel Burton\'s timed charge (SpecialAbilityColonelBurtonTimedCharges: StartAbilityRange 0 = touch, UnpackTime 5,500 ms = 165 ticks, SpecialObject TimedC4Charge, FleeRangeAfterCompletion 100) is planted on a China Barracks he touches, ordered at tick 10. The TimedC4Charge has Lifetime 20,000 ms = 600 ticks '
    + 'and its slowDeath fires BurtonC4ChargeWeapon (2,000 primary within 25, 150 within 75) in the final phase. INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1325, StickyBombUpdate.cpp 97-216, SlowDeathBehavior.cpp 347-378): the charge is made in the update that ends the unpack, 10 + 1 + 1 + 165 = 177 (power fired once); '
    + 'it rides the Barracks; the lifetime ends it at 177 + 600 = 777 and its death weapon hits the Barracks in the next tick (destruction delay 1 ms): its 1,000 health is gone (Burton\'s two idle rifle shots at tick 4 and 7 took 20 each, the weapon deals the 960 left): destroyed at 778. '
    + 'Burton flees 100, past the 75 reach of the secondary blast, and lives. (This scenario fails on a build whose slow-death phases read `weapon` instead of the importer\'s `weapons`: stock slow-death weapons never fired before this integration.)',
    {
      objects: [obj('burton', 'zh.AmericaInfantryColonelBurton', 'usa', 400, 400), obj('bld', 'zh.ChinaBarracks', 'china', 468.5, 400)],
      commands: [sp(10, 'burton', 'zh.SpecialAbilityColonelBurtonTimedCharges', 'bld', 'usa')],
      run: { maxTicks: 800 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 177 }, count: 1 },
        tc('usa', 'zh.TimedC4Charge', 0, 0, 176), tc('usa', 'zh.TimedC4Charge', 1, 1, 177), tc('usa', 'zh.TimedC4Charge', 1, 1, 776), tc('usa', 'zh.TimedC4Charge', 0, 0, 778),
        { check: 'event', type: 'damaged', where: { victim: 'bld', damageType: 'explosion', tick: 778 }, count: 1 },
        { check: 'event', type: 'objectDied', where: { victim: 'bld', tick: 778 }, count: 1 },
        { check: 'alive', ref: 'bld', is: false },
        { check: 'alive', ref: 'burton' },
      ],
    }));
  out('m6b-c-tnt-remote-charges', scenario('m6b-c-tnt-remote-charges',
    'Burton\'s remote charge (SpecialAbilityColonelBurtonRemoteCharges: UnpackTime 165 ticks, SkipPackingWithNoTarget, MaxSpecialObjects 8, UniqueSpecialObjectTargets, AlwaysValidateSpecialObjects; RemoteC4Charge has no lifetime) is planted on a China Barracks at tick 10 and detonated with the no-target use of the same power at tick 400. '
    + 'INDEPENDENT BASIS (SpecialAbilityUpdate.cpp 1530-1594, StickyBombUpdate::detonate 231-286): the charge appears at tick 176 (the always-validating remote module also updates in the step that takes the order, so it is one tick ahead of the timed one) and waits: it is still there at tick 399 and the Barracks stands '
    + '(it lost only Burton\'s two idle rifle shots, 2 x 20); the no-target order at 400 detonates it (skipped packing): the charge is gone by 410 and the Barracks, which takes the weapon\'s 2,000, is destroyed. The no-target order goes through the Detonate button (Command_ColonelBurtonDetonateCharges, no target needed), not through the plant button that needs one (the stock set has both for one power); a second one at 420, with no charge left, is accepted and does nothing (no refusal).',
    {
      objects: [obj('burton', 'zh.AmericaInfantryColonelBurton', 'usa', 400, 400), obj('bld', 'zh.ChinaBarracks', 'china', 468.5, 400)],
      commands: [sp(10, 'burton', 'zh.SpecialAbilityColonelBurtonRemoteCharges', 'bld', 'usa'), sp(400, 'burton', 'zh.SpecialAbilityColonelBurtonRemoteCharges', undefined, 'usa'), sp(420, 'burton', 'zh.SpecialAbilityColonelBurtonRemoteCharges', undefined, 'usa')],
      run: { maxTicks: 500 },
      expect: [
        tc('usa', 'zh.RemoteC4Charge', 0, 0, 175), tc('usa', 'zh.RemoteC4Charge', 1, 1, 176), tc('usa', 'zh.RemoteC4Charge', 1, 1, 399), tc('usa', 'zh.RemoteC4Charge', 0, 0, 410),
        { check: 'object', ref: 'bld', field: 'health', is: 960, atTick: 399 },
        { check: 'alive', ref: 'bld', is: false },
        { check: 'event', type: 'commandRejected', count: 0 },
      ],
    }));
  out('m6b-c-tnt-tank-hunter', scenario('m6b-c-tnt-tank-hunter',
    'The Tank Hunter\'s TNT (SpecialAbilityTankHunterTNTAttack: StartAbilityRange 5, UnpackTime 0, SpecialObject TNTStickyBomb; ReloadTime 7,500 ms = 225 ticks) is planted on an America Barracks he touches, ordered at tick 230. The TNTStickyBomb has Lifetime 10,000 ms = 300 ticks and its slowDeath fires TNTDetonationWeapon (500 primary within 10, 150 within 50). '
    + 'INDEPENDENT BASIS (SpecialAbilityUpdate.cpp, StickyBombUpdate.cpp): the charge is made at 230 + 1 + 1 = 232 (power fired once); it dies at 232 + 300 = 532 and, a tick later, its death weapon deals 500 to the Barracks (StructureArmor takes explosion in full). '
    + 'Between 409 and 532 the Hunter\'s own missiles (20 each on a structure, a shot per 30 ticks) also hit: the Barracks ends below 500 health.',
    {
      objects: [obj('th', 'zh.ChinaInfantryTankHunter', 'china', 400, 400), obj('bld', 'zh.AmericaBarracks', 'usa', 468.5, 400)],
      commands: [sp(230, 'th', 'zh.SpecialAbilityTankHunterTNTAttack', 'bld', 'china')],
      run: { maxTicks: 700 },
      expect: [
        { check: 'event', type: 'specialPowerFired', where: { tick: 232 }, count: 1 },
        tc('china', 'zh.TNTStickyBomb', 1, 1, 232), tc('china', 'zh.TNTStickyBomb', 1, 1, 531), tc('china', 'zh.TNTStickyBomb', 0, 0, 533),
        { check: 'event', type: 'damaged', where: { victim: 'bld', amount: 500, damageType: 'explosion' }, count: 1 },
        { check: 'health', ref: 'bld', min: 1, max: 499 },
      ],
    }));

  // ---- ECM subdual -----------------------------------------------------------------------------------------------------------------------
  out('m6b-c-ecm-subdual', scenario('m6b-c-ecm-subdual',
    'A real China ECM Tank (ECMTankVehicleDisabler: 24 subdualVehicle damage per shot, one shot per 100 ms = 3 ticks, range 200) attacks an America Crusader (480 health, SubdualDamageCap 960, SubdualHealRate 50 per 500 ms = 15 ticks) from tick 5; it is killed at tick 130. '
    + 'INDEPENDENT BASIS (ActiveBody.cpp 495-520, 1256-1320, SubdualDamageHelper.cpp 48-70): subdual damage fills a pool that never changes the health; the vehicle is disabled (subdued) when the pool reaches its maximum health (480 = 20 shots, tick 63 at the earliest), the cap is 960, '
    + 'and after the ECM dies the pool heals 50 every 15 ticks until it is under 480: from a full 960 that is 10 steps = 150 ticks, so the Crusader is free by tick 400 at the latest. At no time does its health change. The ECM fires at 6, 9, 12 ...',
    {
      objects: [obj('ecm', 'zh.ChinaTankECM', 'china', 400, 400), obj('tank', 'zh.AmericaTankCrusader', 'usa', 520, 400)],
      commands: [{ tick: 5, player: 'china', type: 'attackObject', objects: ['ecm'], target: 'tank' }, kill(130, 'ecm', 'china')],
      run: { maxTicks: 600 },
      expect: [
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 20 }, { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 120 },
        { check: 'object', ref: 'tank', field: 'health', is: 480, atTick: 120 },
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 400 },
        { check: 'event', type: 'weaponFired', where: { source: 'ecm', weapon: 'zh.ECMTankVehicleDisabler', tick: 6 }, count: 1 },
        { check: 'event', type: 'weaponFired', where: { source: 'ecm', weapon: 'zh.ECMTankVehicleDisabler', tick: 9 }, count: 1 },
      ],
    }));

  // ---- drones ------------------------------------------------------------------------------------------------------------------------------
  out('m6b-c-drones', scenario('m6b-c-drones',
    'A real America Crusader gets Upgrade_AmericaBattleDrone at tick 5 (upgrade.spawn: OCL_AmericanBattleDrone, one AmericaVehicleBattleDrone with `slaved`: GuardMaxRange 35, AttackRange 75) and attacks a China Battlemaster 200 away; the Crusader is killed at tick 400. INDEPENDENT BASIS '
    + '(SlavedUpdate.cpp, UpgradeModule): the upgrade makes exactly one drone in the same tick (created at tick 5, owned by America; the Scout and Hellfire upgrades conflict with it so there is no other), which follows the master and is gone within a few ticks of the master\'s death (the run: 4). '
    + 'The Crusader\'s shells (a shot per 60 ticks) destroy the Battlemaster by the time it dies itself.',
    {
      objects: [obj('tank', 'zh.AmericaTankCrusader', 'usa', 400, 400), obj('e', 'zh.ChinaTankBattleMaster', 'china', 600, 400)],
      commands: [{ tick: 5, player: 'usa', type: 'debug.setUpgrade', objects: ['tank'], upgrade: 'zh.Upgrade_AmericaBattleDrone', on: true }, { tick: 10, player: 'usa', type: 'attackObject', objects: ['tank'], target: 'e' }, kill(400, 'tank')],
      run: { maxTicks: 500 },
      expect: [
        created('zh.AmericaVehicleBattleDrone', 1), { check: 'event', type: 'objectCreated', where: { template: 'zh.AmericaVehicleBattleDrone', tick: 5 }, count: 1 },
        tc('usa', 'zh.AmericaVehicleBattleDrone', 1, 1, 399), tc('usa', 'zh.AmericaVehicleBattleDrone', 0, 0, 412),
        { check: 'alive', ref: 'e', is: false },
      ],
    }));

  // ---- point defence ---------------------------------------------------------------------------------------------------------------------
  out('m6b-c-point-defense', scenario('m6b-c-point-defense',
    'A real America Avenger (pointDefenseLaser: AvengerPointDefenseLaserOne and Two, 100 laser damage every 500 ms, PrimaryTargetTypes SMALL_MISSILE and BALLISTIC_MISSILE, scan every tick) is attacked by two China Tank Hunters 160 away (TankHunterMissileLauncher: a missile every 1,000 ms = 30 ticks, 40 damage, range 175). '
    + 'INDEPENDENT BASIS (PointDefenseLaserUpdate.cpp): the laser shoots down each missile that comes within its scan range, killing it with deathType lasered before it lands: the first two launched at tick 16 die at 27 and 30, none reaches the Avenger '
    + '(300 health, untouched), and at least four missiles are launched in the 300 ticks.',
    {
      objects: [obj('av', 'zh.AmericaTankAvenger', 'usa', 400, 400), obj('th1', 'zh.ChinaInfantryTankHunter', 'china', 560, 400), obj('th2', 'zh.ChinaInfantryTankHunter', 'china', 560, 430)],
      commands: [{ tick: 5, player: 'china', type: 'attackObject', objects: ['th1'], target: 'av' }, { tick: 5, player: 'china', type: 'attackObject', objects: ['th2'], target: 'av' }],
      run: { maxTicks: 300 },
      expect: [
        { check: 'event', type: 'projectileLaunched', min: 4 },
        { check: 'event', type: 'objectDied', where: { deathType: 'lasered', tick: 27 }, count: 1 },
        { check: 'event', type: 'objectDied', where: { deathType: 'lasered', tick: 30 }, count: 1 },
        { check: 'event', type: 'damaged', where: { victim: 'av', damageType: 'infantryMissile' }, count: 0 },
        { check: 'health', ref: 'av', min: 300, max: 300 },
      ],
    }));

  // ---- deploy (Nuke Cannon) ---------------------------------------------------------------------------------------------------------------
  out('m6b-c-deploy', scenario('m6b-c-deploy',
    'A real China Nuke Cannon (ai.deployStyle: UnpackTime 3,333 ms = 100 ticks, TurretsFunctionOnlyWhenDeployed; NukeCannonGun 400 explosion, a shot per 10,000 ms = 300 ticks, range 350) is ordered at tick 10 to attack an America Barracks (1,000 health) 500 away. '
    + 'INDEPENDENT BASIS (DeployStyleAIUpdate.cpp): it drives into range (150 units), then unpacks for 100 ticks and only then fires (its first shot is at S = 194 in the run, the one number taken from the drive); the second shot is a full reload later, S + 300 = 494 (two shots in the 600 ticks, '
    + 'never a third); each shell lands 73 ticks after it is fired (75 before the projectile collision of the follow-up to Milestone 6b: the shell now explodes where it first touches the Barracks, not at its centre) and deals 400 to the Barracks (StructureArmor takes explosion in full): 1,000 - 800 = 200 left at tick 600, plus the Barracks\' slow base regeneration (BaseRegenerateUpdate, 21 health in the run): between 200 and 250.',
    {
      objects: [obj('nc', 'zh.ChinaVehicleNukeLauncher', 'china', 400, 400), obj('bld', 'zh.AmericaBarracks', 'usa', 900, 400)],
      commands: [{ tick: 10, player: 'china', type: 'attackObject', objects: ['nc'], target: 'bld' }],
      run: { maxTicks: 600 },
      expect: [
        { check: 'event', type: 'weaponFired', where: { source: 'nc', weapon: 'zh.NukeCannonGun' }, count: 2 },
        { check: 'event', type: 'weaponFired', where: { source: 'nc', tick: 194 }, count: 1 }, { check: 'event', type: 'weaponFired', where: { source: 'nc', tick: 494 }, count: 1 },
        { check: 'event', type: 'damaged', where: { victim: 'bld', amount: 400, damageType: 'explosion' }, count: 2 },
        { check: 'health', ref: 'bld', min: 200, max: 250 },
      ],
    }));

  // ---- pilot -------------------------------------------------------------------------------------------------------------------------------
  out('m6b-c-pilot-eject', scenario('m6b-c-pilot-eject',
    'A real America Crusader made veteran at tick 5 (debug.setVeterancy) is killed at tick 30; a second Crusader of the same computer-controlled player stands 120 away. INI: death.ejectPilot (VeterancyLevels VETERAN ELITE HEROIC, GroundOCL OCL_EjectPilotOnGround), the pilot has pilotFindVehicle (ScanRate 1,000 ms = 30, ScanRange 300, MinHealth 0.5). '
    + 'INDEPENDENT BASIS (EjectPilotDie / PilotFindVehicleUpdate, docs/components/pilots.md R1 R2): the pilot (AmericaInfantryPilot) is made at the death tick, inherits the veteran level, and a computer player\'s idle pilot walks into the nearest friendly '
    + 'vehicle his crate would promote: the second Crusader becomes veteran and the pilot is consumed. A human player\'s pilot would wait for orders (a unit test pins it).',
    {
      players: players({ type: 'computer' }),
      objects: [obj('tank', 'zh.AmericaTankCrusader', 'usa', 400, 400), obj('tank2', 'zh.AmericaTankCrusader', 'usa', 520, 400)],
      commands: [{ tick: 5, player: 'usa', type: 'debug.setVeterancy', objects: ['tank'], level: 'veteran' }, kill(30, 'tank')],
      run: { maxTicks: 600 },
      expect: [
        { check: 'event', type: 'objectCreated', where: { template: 'zh.AmericaInfantryPilot', tick: 30 }, count: 1 },
        { check: 'event', type: 'veterancyChanged', where: { id: 'tank', to: 'veteran' }, count: 1 },
        { check: 'event', type: 'veterancyChanged', where: { id: 'tank2', to: 'veteran' }, count: 1 },
        tc('usa', 'zh.AmericaInfantryPilot', 1, 1, 31), tc('usa', 'zh.AmericaInfantryPilot', 0, 0, 600),
      ],
    }));

  // ---- Helix napalm bomb --------------------------------------------------------------------------------------------------------------------
  const NAP = 'zh.SpecialAbilityHelixNapalmBomb';
  out('m6b-c-helix-bomb', scenario('m6b-c-helix-bomb',
    'A real China Helix (power.ability on SpecialAbilityHelixNapalmBomb with StartsPaused, ReloadTime 10,000 ms = 300 ticks; specialAbility: StartAbilityRange 3, UnpackTime 500 ms = 15, SpecialObject NapalmBomb) gets Upgrade_HelixNapalmBomb at tick 5 (which unpauses the power) and is ordered at tick 320 to bomb an America Barracks at (600, 400). '
    + 'INDEPENDENT BASIS (SpecialPowerModule.cpp, SpecialAbilityUpdate.cpp): the power is ready 300 ticks after the unpause, tick 305; the Helix flies to the spot and drops the NapalmBomb (made once), which deals NapalmBombWeapon (75 primary within 5, 40 within 30; explosion) to the Barracks: 75 on it.',
    {
      players: players({ type: 'computer' }, {}),
      objects: [obj('hx', 'zh.ChinaVehicleHelix', 'china', 400, 400, { z: 60 }), obj('bld', 'zh.AmericaBarracks', 'usa', 600, 400)],
      commands: [{ tick: 5, player: 'china', type: 'debug.setUpgrade', objects: ['hx'], upgrade: 'zh.Upgrade_HelixNapalmBomb', on: true }, { tick: 320, player: 'china', type: 'specialPower', objects: ['hx'], power: NAP, pos: [600, 400] }],
      run: { maxTicks: 600 },
      expect: [
        { check: 'power', player: 'china', power: NAP, ready: false, atTick: 304 }, { check: 'power', player: 'china', power: NAP, ready: true, atTick: 305 },
        { check: 'event', type: 'specialPowerFired', count: 1 }, created('zh.NapalmBomb', 1),
        { check: 'event', type: 'damaged', where: { victim: 'bld', amount: 75, damageType: 'explosion' }, count: 1 },
        { check: 'event', type: 'commandRejected', count: 0 },
      ],
    }));

  // ---- troop crawler ----------------------------------------------------------------------------------------------------------------------------
  out('m6b-c-troop-crawler', scenario('m6b-c-troop-crawler',
    'A real China Troop Crawler (container.transport ContainMax 8, InitialPayload 8 Red Guards, ExitDelay 250 ms = 8 ticks, ai.assaultTransport) is ordered at tick 10 to attack an America Barracks 200 away. INDEPENDENT BASIS (AssaultTransportAIUpdate.cpp, TransportContain): '
    + 'the 8 Red Guards are made inside it at tick 1 (8 contained events); on the attack order they leave one per exit delay, the first at tick 12 and every 8 after it (12, 20 ... 68), all 8, and attack the Barracks: it takes damage from them.',
    {
      objects: [obj('tc', 'zh.ChinaVehicleTroopCrawler', 'china', 400, 400), obj('bld', 'zh.AmericaBarracks', 'usa', 600, 400)],
      commands: [{ tick: 10, player: 'china', type: 'attackObject', objects: ['tc'], target: 'bld' }],
      run: { maxTicks: 600 },
      expect: [
        { check: 'event', type: 'contained', where: { container: 'tc' }, count: 8 }, created('zh.ChinaInfantryRedguard', 8),
        { check: 'event', type: 'released', where: { container: 'tc' }, count: 8 },
        { check: 'event', type: 'released', where: { container: 'tc', tick: 12 }, count: 1 }, { check: 'event', type: 'released', where: { container: 'tc', tick: 68 }, count: 1 },
        { check: 'event', type: 'damaged', where: { victim: 'bld' }, min: 1 },
      ],
    }));
}
