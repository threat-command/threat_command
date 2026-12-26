// zh twins of WP-A (powers and superweapons) on the real gen.rules/4 ruleset. See ../make-m6b-int-zh-scenarios.mjs.
// Sources named below: the INI blocks (SpecialPower.ini, ObjectCreationList.ini, Weapon.ini, the object INIs) as the importer's `gen.rules/4` pack carries them and as
// `m6bOracle.ts` re-reads them independently; the EA rules from `.ref/.../GameLogic`. Ticks are 30 per second.
export default function a({ scenario, players, out, fire, fireAt, buy, obj }) {
  const power = (player, id, extra) => ({ check: 'power', player, power: id, ...extra });
  const created = (template, count) => ({ check: 'event', type: 'objectCreated', where: { template }, count });

  // ---- shared timer + purchase -------------------------------------------------------------------------------------------------------
  const A10 = 'zh.SuperweaponA10ThunderboltMissileStrike';
  out('m6b-a-shared-timer', scenario('m6b-a-shared-timer',
    'Two real USA Command Centers (power.spawn on SuperweaponA10ThunderboltMissileStrike, ReloadTime 240,000 ms = 7,200 ticks, shared-synced, science SCIENCE_A10ThunderboltMissileStrike1 whose prerequisites are SCIENCE_AMERICA and SCIENCE_Rank3, cost 1) '
    + 'share one countdown. The player starts at rank 3, which grants the purchase points of ranks 1, 2 and 3 (1 + 1 + 1 = 3, GameData ranks), buys the science at tick 100 (it needs SCIENCE_AMERICA, which the kernel grants from the faction\'s '
    + 'IntrinsicSciences: the scenario lists no science) and has 2 points left. Both centres are ready at once; the first fires at tick 200: specialPowerFired once, and the shared table holds 200 + 7,200 = 7,400, so BOTH centres are recharging '
    + '(not ready at tick 7,399), both ready at 7,400, and the SECOND centre fires at tick 7,500 (the table, not the module, decides). INDEPENDENT BASIS: EA Player.cpp shared special-power table, SpecialPowerModule.cpp isReady, the INI values above.',
    {
      players: players({ rank: 3 }),
      objects: [obj('a', 'zh.AmericaCommandCenter', 'usa', 200, 200), obj('b', 'zh.AmericaCommandCenter', 'usa', 400, 200)],
      commands: [buy(100, 'zh.SCIENCE_A10ThunderboltMissileStrike1'), fire(200, 'a', A10, [1000, 1000]), fire(7500, 'b', A10, [1000, 1000])],
      run: { maxTicks: 7900 },
      expect: [
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_AMERICA', owns: true, atTick: 1 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_A10ThunderboltMissileStrike1', owns: false, atTick: 99 },
        { check: 'science', player: 'usa', science: 'zh.SCIENCE_A10ThunderboltMissileStrike1', owns: true, atTick: 101 },
        { check: 'rank', player: 'usa', field: 'purchasePoints', is: 3, atTick: 99 },
        { check: 'rank', player: 'usa', field: 'purchasePoints', is: 2, atTick: 101 },
        power('usa', A10, { ready: true, atTick: 150 }),
        power('usa', A10, { ready: false, atTick: 300 }),
        power('usa', A10, { ready: false, atTick: 7399 }),
        power('usa', A10, { ready: true, atTick: 7400 }),
        power('usa', A10, { fired: 1, atTick: 7499 }),
        power('usa', A10, { fired: 2 }),
        { check: 'event', type: 'specialPowerFired', count: 2 },
        { check: 'event', type: 'commandRejected', count: 0 },
      ],
    }));

  // ---- A-10 Thunderbolt strike ---------------------------------------------------------------------------------------------------------
  out('m6b-a-a10', scenario('m6b-a-a10',
    'The real USA Command Center fires SuperweaponA10ThunderboltMissileStrike (science owned) at tick 100 at a China Barracks (1,000 health) at (1000, 1000). INI: OCL SUPERWEAPON_A10ThunderboltMissileStrike1 = one AmericaJetA10Thunderbolt '
    + '(DeliverPayload, DeliveryDistance 450, no payload objects; VisiblePayloadTemplateName A10ThunderboltMissile, VisibleNumBones 6, VisibleItemsDroppedPerInterval 2, DropDelay 500 ms = 15 ticks, strafe 450); the missile weapon '
    + 'A10ThunderboltMissileWeapon deals 200 (primary radius 50, explosion) and the jet\'s A10ThunderboltVulcan 10 per shot (smallArms; the Barracks\' StructureArmor takes 50 percent of it: 5). INDEPENDENT BASIS: EA DeliverPayloadAIUpdate.cpp lines 794-880 create the visible payload '
    + 'in groups of VisibleItemsDroppedPerInterval until VisibleNumBones are out: 6 missiles in 3 groups of 2, one group per drop interval; one aircraft is made, one payloadDelivered. EA Weapon.cpp 1121-1136 sets a SpecialPowerCompletionDie creator only for a weapon\'s own projectile, '
    + 'and these missiles are made by the delivery update (their creator stays INVALID_ID), so the plan\'s "death.powerCompletion fires once" does NOT apply to the A-10: specialPowerCompleted stays 0 here (a bomber that drops tagged bombs fires it: m6b-a-carpet-bomb). '
    + 'The Barracks takes four full 200 hits (the run: the groups\' damage events on the Barracks) and the Vulcan\'s shots at 5: it stands with 100 to 120 health. The power recharges 240,000 ms = 7,200 ticks after the fire: not ready at 7,299, ready at 7,300.',
    {
      players: players({ sciences: ['zh.SCIENCE_A10ThunderboltMissileStrike1'] }),
      objects: [obj('cc', 'zh.AmericaCommandCenter', 'usa', 200, 200), obj('bar', 'zh.ChinaBarracks', 'china', 1000, 1000)],
      commands: [fire(100, 'cc', A10, [1000, 1000])],
      run: { maxTicks: 7400 },
      expect: [
        power('usa', A10, { ready: true, atTick: 99 }),
        power('usa', A10, { ready: false, atTick: 150 }),
        power('usa', A10, { ready: false, atTick: 7299 }),
        power('usa', A10, { ready: true, atTick: 7300 }),
        { check: 'event', type: 'specialPowerFired', count: 1 },
        created('zh.AmericaJetA10Thunderbolt', 1),
        created('zh.A10ThunderboltMissile', 6),
        { check: 'event', type: 'payloadDelivered', count: 1 },
        { check: 'event', type: 'specialPowerCompleted', count: 0 },
        { check: 'event', type: 'damaged', where: { victim: 'bar', amount: 200, damageType: 'explosion' }, count: 4 },
        { check: 'health', ref: 'bar', min: 100, max: 120 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetA10Thunderbolt', min: 0, max: 0, atTick: 7400 },
      ],
    }));

  // ---- paradrop ----------------------------------------------------------------------------------------------------------------------
  out('m6b-a-paradrop', scenario('m6b-a-paradrop',
    'The real USA Command Center fires SuperweaponParadropAmerica (science SCIENCE_Paradrop1 owned) at (1000, 1000) at tick 100. INI: OCL SUPERWEAPON_Paradrop1 = one AmericaJetCargoPlane carrying 5 AmericaInfantryRanger each put in an AmericaParachute '
    + '(PutInContainer, ParachuteDirectly), DropDelay 150 ms, MaxAttempts 4. INDEPENDENT BASIS: EA ObjectCreationList.cpp DeliverPayloadNugget creates every payload object with its parachute when the plane is made (tick 100: 5 Rangers, 5 parachutes, 5 Rangers contained in their chutes and 5 chutes contained in the plane = 10 contained events, '
    + 'all owned by the caster: EA TransportContain.cpp 171-183 judges a zero-slot parachute by the Ranger inside it, so the plane CARRIES them), the plane delivers once over the target (payloadDelivered 1), lets the 5 chutes go and the chutes let the 5 Rangers go (10 released events) and every Ranger is on the ground afterwards: at tick 900 the caster owns 5 Rangers and no parachute (a parachute is deleted when its passenger lands) and no plane. The power is spent '
    + 'for 240,000 ms = 7,200 ticks (ready at 99, not ready at 150).',
    {
      players: players({ sciences: ['zh.SCIENCE_Paradrop1'] }),
      objects: [obj('cc', 'zh.AmericaCommandCenter', 'usa', 200, 200)],
      commands: [fire(100, 'cc', 'zh.SuperweaponParadropAmerica', [1000, 1000])],
      run: { maxTicks: 900 },
      expect: [
        power('usa', 'zh.SuperweaponParadropAmerica', { ready: true, atTick: 99 }),
        power('usa', 'zh.SuperweaponParadropAmerica', { ready: false, atTick: 150 }),
        created('zh.AmericaJetCargoPlane', 1),
        created('zh.AmericaInfantryRanger', 5),
        created('zh.AmericaParachute', 5),
        { check: 'event', type: 'contained', count: 10 },
        { check: 'event', type: 'released', count: 10 },
        { check: 'event', type: 'payloadDelivered', count: 1 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaInfantryRanger', min: 5, max: 5, atTick: 900 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaParachute', min: 0, max: 0, atTick: 900 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetCargoPlane', min: 0, max: 0, atTick: 900 },
      ],
    }));

  // ---- carpet bomb (China) -----------------------------------------------------------------------------------------------------------
  const CARPET = 'zh.Early_SuperweaponChinaCarpetBomb';
  out('m6b-a-carpet-bomb', scenario('m6b-a-carpet-bomb',
    'The real China Command Center (command set slot 2, Early_Command_ChinaCarpetBomb) fires Early_SuperweaponChinaCarpetBomb (science Early_SCIENCE_ChinaCarpetBomb owned; ReloadTime 150,000 ms = 4,500 ticks) at an America Barracks (1,000 health) at (1000, 1000) '
    + 'at tick 100. INI: OCL SUPERWEAPON_ChinaCarpetBomb = one ChinaJetCarpetBomber with 10 ChinaCarpetBomb (DeliveryDistance 350, DropDelay 300 ms = 9 ticks, DropOffset z -2). INDEPENDENT BASIS: EA creates the 10 bombs with the bomber (tick 100) and '
    + 'releases one every DropDelay + 1 = 10 ticks, the first bomb carries the power\'s completion die (EA ObjectCreationList.cpp 466-488: payload item 0), so specialPowerCompleted fires once; the bombs that land on the Barracks deal 300 each '
    + '(explosion vs StructureArmor) and the last one 100: the Barracks (1,000 health) is destroyed. Recharge 4,500 ticks: not ready at 4,599, ready at 4,600.',
    {
      players: players({}, { sciences: ['zh.Early_SCIENCE_ChinaCarpetBomb'] }),
      objects: [obj('cc', 'zh.ChinaCommandCenter', 'china', 200, 200), obj('t1', 'zh.AmericaBarracks', 'usa', 1000, 1000)],
      commands: [fire(100, 'cc', CARPET, [1000, 1000], 'china')],
      run: { maxTicks: 4700 },
      expect: [
        power('china', CARPET, { ready: true, atTick: 99 }),
        power('china', CARPET, { ready: false, atTick: 150 }),
        power('china', CARPET, { ready: false, atTick: 4599 }),
        power('china', CARPET, { ready: true, atTick: 4600 }),
        { check: 'event', type: 'specialPowerFired', count: 1 },
        created('zh.ChinaJetCarpetBomber', 1),
        created('zh.ChinaCarpetBomb', 10),
        { check: 'event', type: 'released', count: 10 },
        { check: 'event', type: 'payloadDelivered', count: 1 },
        { check: 'event', type: 'specialPowerCompleted', count: 1 },
        { check: 'alive', ref: 't1', is: false },
      ],
    }));

  // ---- cash hack, levels 1 to 3 ------------------------------------------------------------------------------------------------------
  const HACK = 'zh.SuperweaponCashHack';
  out('m6b-a-cash-hack', scenario('m6b-a-cash-hack',
    'The real China Command Center (power.cashHack on SuperweaponCashHack; MoneyAmount 1,000, UpgradeMoneyAmount 2,000 with SCIENCE_CashHack2 and 4,000 with SCIENCE_CashHack3; ReloadTime 240,000 ms = 7,200 ticks, shared) hacks an America Supply Center. '
    + 'China starts at rank 3 (3 purchase points) with 100 credits, America has 9,000. SCIENCE_CashHack1 (prerequisites SCIENCE_CHINA, intrinsic, and SCIENCE_Rank3) is bought at tick 10, the hack at tick 100 moves 1,000: China 1,100, America 8,000. '
    + 'CashHack2 is bought at tick 200, the second hack at tick 7,400 (ready at 100 + 7,200 = 7,300) moves 2,000: China 3,100, America 6,000. CashHack3 is bought at tick 7,450, the third hack at tick 14,700 (ready at 7,400 + 7,200 = 14,600) moves 4,000: China 7,100, America 2,000. '
    + 'A hack inside the reload is refused: one at tick 150 (notReady) leaves the money unchanged. INDEPENDENT BASIS: SpecialPower.ini and the object INI above, EA CashHackSpecialPower.cpp (the amount is that of the highest science owned).',
    {
      players: players({ money: 9000 }, { money: 100, rank: 3 }),
      objects: [obj('cc', 'zh.ChinaCommandCenter', 'china', 200, 200), obj('bank', 'zh.AmericaSupplyCenter', 'usa', 600, 200)],
      commands: [
        buy(10, 'zh.SCIENCE_CashHack1', 'china'), fireAt(100, 'cc', HACK, 'bank', 'china'), fireAt(150, 'cc', HACK, 'bank', 'china'), buy(200, 'zh.SCIENCE_CashHack2', 'china'),
        fireAt(7400, 'cc', HACK, 'bank', 'china'), buy(7450, 'zh.SCIENCE_CashHack3', 'china'), fireAt(14700, 'cc', HACK, 'bank', 'china'),
      ],
      run: { maxTicks: 14800 },
      expect: [
        { check: 'science', player: 'china', science: 'zh.SCIENCE_CHINA', owns: true, atTick: 1 },
        { check: 'money', player: 'china', is: 100, atTick: 99 },
        { check: 'money', player: 'china', is: 1100, atTick: 101 },
        { check: 'money', player: 'usa', is: 8000, atTick: 101 },
        { check: 'money', player: 'china', is: 1100, atTick: 7399 },
        { check: 'money', player: 'china', is: 3100, atTick: 7401 },
        { check: 'money', player: 'usa', is: 6000, atTick: 7401 },
        { check: 'money', player: 'china', is: 3100, atTick: 14699 },
        { check: 'money', player: 'china', is: 7100, atTick: 14701 },
        { check: 'money', player: 'usa', is: 2000 },
        { check: 'event', type: 'specialPowerFired', count: 3 },
        { check: 'event', type: 'commandRejected', where: { reason: 'notReady' }, count: 1 },
        { check: 'event', type: 'sciencePurchased', count: 3 },
        { check: 'rank', player: 'china', field: 'purchasePoints', is: 0 },
      ],
    }));

  // ---- Particle Uplink Cannon --------------------------------------------------------------------------------------------------------
  const PUC = 'zh.SuperweaponParticleUplinkCannon';
  out('m6b-a-particle-cannon', scenario('m6b-a-particle-cannon',
    'A real USA Particle Cannon (AmericaParticleCannonUplink: consumes 10 energy; two AmericaPowerPlant make 2 x 5) is built complete at tick 0 and fires at a China Barracks (1,000 health) at (1000, 1000) at tick 7,300. INI: SuperweaponParticleUplinkCannon ReloadTime '
    + '240,000 ms = 7,200 ticks, public timer, no science, counted from the structure\'s completion: not ready at tick 7,199, ready at 7,200 (specialPowerReady once). The module (particleUplinkCannon) has TotalFiringMs 10,000 and TotalDamagePulses 40; '
    + 'the run\'s centre pulses deal 200 particleBeam damage (400 DamagePerSecond over the swath) and the trail remnants 30. INDEPENDENT BASIS: the Barracks has 1,000 health and takes a centre pulse every 9 ticks (docs/components/superweapons.md P2, pulse k at B + 9 k): '
    + 'at most 1,000 / 200 = 5 centre pulses can be needed and at least 1 is dealt, so the number of 200 pulses on it is 1 to 5, and the Barracks is destroyed within the 700 ticks after the fire (the beam lasts 300 + 60). Without the second power plant the cannon is '
    + 'underpowered and the fire is refused sourceDisabled: the scenario has both plants and expects no commandRejected.',
    {
      objects: [obj('pc', 'zh.AmericaParticleCannonUplink', 'usa', 200, 200), obj('pp', 'zh.AmericaPowerPlant', 'usa', 300, 200), obj('pp2', 'zh.AmericaPowerPlant', 'usa', 400, 200), obj('bar', 'zh.ChinaBarracks', 'china', 1000, 1000)],
      commands: [fire(7300, 'pc', PUC, [1000, 1000])],
      run: { maxTicks: 8000 },
      expect: [
        power('usa', PUC, { ready: false, atTick: 7199 }),
        power('usa', PUC, { ready: true, atTick: 7200 }),
        { check: 'event', type: 'specialPowerReady', count: 1 },
        { check: 'event', type: 'specialPowerFired', count: 1 },
        { check: 'event', type: 'commandRejected', count: 0 },
        { check: 'event', type: 'damaged', where: { source: 'pc', amount: 200, damageType: 'particleBeam' }, min: 1, max: 5 },
        { check: 'alive', ref: 'bar', is: false },
      ],
    }));

  // ---- Neutron missile -----------------------------------------------------------------------------------------------------------------
  const NEUTRON = 'zh.SuperweaponNeutronMissile';
  out('m6b-a-neutron-missile', scenario('m6b-a-neutron-missile',
    'A real China Nuclear Missile Launcher (ChinaNuclearMissileLauncher: consumes 10 energy; two ChinaPowerPlant make 2 x 10) is built complete at tick 0 and launches SuperweaponNeutronMissile (ReloadTime 360,000 ms = 10,800 ticks, public timer, no science) at an America Barracks '
    + '(1,000 health) at (1000, 1000) at tick 10,900. INI: OCL SUPERWEAPON_NeutronMissile fires NeutronMissileWeapon. INDEPENDENT BASIS: not ready at tick 10,799, ready at 10,800 (once); after the launch the missile object is made (projectileLaunched once), flies to the target and '
    + 'its blast deals the weapon\'s full damage inside the blast\'s inner radius (docs/components/superweapons.md N2): the Barracks (1,000 health) is destroyed by tick 12,000.',
    {
      objects: [obj('nm', 'zh.ChinaNuclearMissileLauncher', 'china', 200, 200), obj('pp', 'zh.ChinaPowerPlant', 'china', 300, 200), obj('pp2', 'zh.ChinaPowerPlant', 'china', 400, 200), obj('bar', 'zh.AmericaBarracks', 'usa', 1000, 1000)],
      commands: [fire(10900, 'nm', NEUTRON, [1000, 1000], 'china')],
      run: { maxTicks: 12000 },
      expect: [
        power('china', NEUTRON, { ready: false, atTick: 10799 }),
        power('china', NEUTRON, { ready: true, atTick: 10800 }),
        { check: 'event', type: 'specialPowerReady', count: 1 },
        { check: 'event', type: 'specialPowerFired', count: 1 },
        { check: 'event', type: 'projectileLaunched', count: 1 },
        created('zh.NeutronMissile', 1),
        { check: 'alive', ref: 'bar', is: false },
        { check: 'event', type: 'commandRejected', count: 0 },
      ],
    }));

  // ---- EMP pulse ------------------------------------------------------------------------------------------------------------------------
  const EMP = 'zh.SuperweaponEMPPulse';
  out('m6b-a-emp-pulse', scenario('m6b-a-emp-pulse',
    'The real China Command Center fires SuperweaponEMPPulse (science SCIENCE_EMPPulse owned, ReloadTime 360,000 ms = 10,800 ticks) at tick 100 at an America Crusader, an America Barracks and an America Power Plant at (1000, 1000), (1100, 1000) and (1050, 1100). '
    + 'INI: OCL SUPERWEAPON_EMPPulse = one ChinaJetCargoPlane with one EMPPulseBomb; the bomb spawns an EMPPulseEffectSpheroid (emp: DisabledDuration 30,000 ms = 900 ticks, Lifetime 3,000 ms = 90 ticks, EffectRadius 200). '
    + 'INDEPENDENT BASIS: EA EMPUpdate.cpp disables every object within 200 (3-D bounding spheres) that is not EMP-hardened, for DisabledDuration; the spheroid lives 90 ticks. The bomb lands at tick 420 (the run: released at 354); the enemy Crusader and Power Plant are '
    + 'disabled at tick 430 and are free again after 420 + 900 = 1,320: disabled at 1,300, enabled at 1,400. The Barracks (a faction structure, KINDOF_FS_FACTORY) is disabled the same way, '
    + 'but the Power Plant is NOT: EA EMPUpdate.cpp 276-279 skips a structure that is not a faction structure, and KINDOFMASK_FS (KindOf.cpp 169-182) has no FS_POWER, so a Power Plant is never disabled by an EMP pulse (the plan\'s "all structures" reading is wrong). The sphere object is gone 90 ticks after it is made. Not ready at 150 (the recharge is 10,800 ticks).',
    {
      players: players({}, { sciences: ['zh.SCIENCE_EMPPulse'] }),
      objects: [obj('cc', 'zh.ChinaCommandCenter', 'china', 200, 200), obj('tank', 'zh.AmericaTankCrusader', 'usa', 1000, 1000), obj('bar', 'zh.AmericaBarracks', 'usa', 1100, 1000), obj('plant', 'zh.AmericaPowerPlant', 'usa', 1050, 1100)],
      commands: [fire(100, 'cc', EMP, [1000, 1000], 'china')],
      run: { maxTicks: 1500 },
      expect: [
        power('china', EMP, { ready: false, atTick: 150 }),
        { check: 'event', type: 'specialPowerFired', count: 1 },
        created('zh.EMPPulseBomb', 1),
        created('zh.EMPPulseEffectSpheroid', 1),
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 300 },
        { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 430 },
        { check: 'object', ref: 'bar', field: 'disabled', is: true, atTick: 430 },
        { check: 'object', ref: 'plant', field: 'disabled', is: false, atTick: 430 },
        { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 1300 },
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 1400 },
        { check: 'object', ref: 'bar', field: 'disabled', is: true, atTick: 1300 },
        { check: 'object', ref: 'bar', field: 'disabled', is: false, atTick: 1400 },
        { check: 'templateCount', owner: 'china', template: 'zh.EMPPulseEffectSpheroid', min: 0, max: 0, atTick: 600 },
      ],
    }));

  // ---- Leaflet drop ---------------------------------------------------------------------------------------------------------------------
  const LEAFLET = 'zh.SuperweaponLeafletDrop';
  out('m6b-a-leaflet-drop', scenario('m6b-a-leaflet-drop',
    'The real USA Command Center fires SuperweaponLeafletDrop (science SCIENCE_LeafletDrop owned, ReloadTime 300,000 ms = 9,000 ticks) at tick 100 at a China Dozer at (1000, 1000); a China Barracks stands 60 away and an America Dozer (the caster\'s own) 50 away (unarmed vehicles, so nothing fights). '
    + 'INI: OCL SUPERWEAPON_LeafletDrop = one AmericaJetB52 with one LeafletContainer; leafletDrop: DisabledDuration 20,000 ms = 600 ticks, Delay 2,500 ms = 75 ticks, AffectRadius 110. INDEPENDENT BASIS: docs/components/leaflet-drop.md L1 and L2 (EA LeafletDropBehavior.cpp): '
    + 'the container sleeps for the delay, so the effect happens when it lands (HeightDie; tick L, 423 in the run, after the plane released it at 355), and every ENEMY infantry or vehicle within 110 of it is disabled for 600 ticks: the China Dozer is disabled from L to L + 600 '
    + '(about 1,023): disabled at 440 and at 990, free at 1,100; the Barracks (a structure) and the caster\'s own Dozer are never disabled. specialPowerCompleted fires once, when the container dies.',
    {
      players: players({ sciences: ['zh.SCIENCE_LeafletDrop'] }),
      objects: [obj('cc', 'zh.AmericaCommandCenter', 'usa', 200, 200), obj('tank', 'zh.ChinaVehicleDozer', 'china', 1000, 1000), obj('bar', 'zh.ChinaBarracks', 'china', 1000, 1060), obj('own', 'zh.AmericaVehicleDozer', 'usa', 1000, 950)],
      commands: [fire(100, 'cc', LEAFLET, [1000, 1000])],
      run: { maxTicks: 1500 },
      expect: [
        power('usa', LEAFLET, { ready: false, atTick: 150 }),
        { check: 'event', type: 'specialPowerFired', count: 1 },
        created('zh.LeafletContainer', 1),
        { check: 'event', type: 'specialPowerCompleted', count: 1 },
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 300 },
        { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 440 },
        { check: 'object', ref: 'tank', field: 'disabled', is: true, atTick: 990 },
        { check: 'object', ref: 'tank', field: 'disabled', is: false, atTick: 1100 },
        { check: 'object', ref: 'bar', field: 'disabled', is: false, atTick: 600 },
        { check: 'object', ref: 'own', field: 'disabled', is: false, atTick: 600 },
      ],
    }));

  // ---- Spectre gunship -------------------------------------------------------------------------------------------------------------------
  const SPECTRE = 'zh.SuperweaponSpectreGunship';
  out('m6b-a-spectre', scenario('m6b-a-spectre',
    'The real USA Command Center (spectreGunshipDeployment: CreateLocation CREATE_AT_EDGE_FARTHEST_FROM_TARGET) fires SuperweaponSpectreGunship (science SCIENCE_SpectreGunshipSolo owned, ReloadTime 240,000 ms = 7,200 ticks) at tick 100 at a China Barracks '
    + '(1,000 health) at (1000, 1000). INI: AmericaJetSpectreGunship spectreGunship: GunshipOrbitRadius 250, OrbitTime 15,000 ms = 450 ticks, AttackAreaRadius 200, TargetingReticleRadius 25, HowitzerFiringRate 300 ms, weapons SpectreGunshipGattlingCannon and SpectreHowitzerGun. '
    + 'INDEPENDENT BASIS: EA SpectreGunshipDeploymentUpdate.cpp makes one gunship at the edge farthest from the target, which orbits for 450 ticks from the first tick it is within '
    + '250 of the target, then leaves the map and is deleted: it exists at tick 150 (made at 100, far from the target) and is gone at tick 1,500; the howitzer alone (SpectreHowitzerGun: 80 damage, one shell every 777 ms = 23.3 ticks, so 450 / 23.3 = 19 shells = 1,540 over the orbit) plus the gattling gun (90 every 3 ticks) destroy the Barracks (1,000 health). The fire counts '
    + 'once for the Command Center (the gunship\'s own module also reports it). Recharge 7,200 ticks: not ready at 150, ready at 7,300.',
    {
      players: players({ sciences: ['zh.SCIENCE_SpectreGunshipSolo'] }),
      objects: [obj('cc', 'zh.AmericaCommandCenter', 'usa', 200, 200), obj('bar', 'zh.ChinaBarracks', 'china', 1000, 1000)],
      commands: [fire(100, 'cc', SPECTRE, [1000, 1000])],
      run: { maxTicks: 7400 },
      expect: [
        power('usa', SPECTRE, { ready: true, atTick: 99 }),
        power('usa', SPECTRE, { ready: false, atTick: 150 }),
        power('usa', SPECTRE, { ready: false, atTick: 7299 }),
        power('usa', SPECTRE, { ready: true, atTick: 7300 }),
        { check: 'event', type: 'specialPowerFired', where: { source: 'cc' }, count: 1 },
        created('zh.AmericaJetSpectreGunship', 1),
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetSpectreGunship', min: 1, max: 1, atTick: 150 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetSpectreGunship', min: 0, max: 0, atTick: 1500 },
        { check: 'alive', ref: 'bar', is: false },
      ],
    }));
}
