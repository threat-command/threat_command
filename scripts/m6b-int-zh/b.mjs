// zh twins of WP-B (stealth, garrisons, civilians, tech buildings, battle plans, mines) on the real gen.rules/4 ruleset. See ../make-m6b-int-zh-scenarios.mjs.
// Sources named in each description: the INI blocks as the importer's gen.rules/4 pack carries them (re-read independently by m6bOracle.ts / the stock INI) and EA's rules from .ref.
export default function b({ scenario, players, out, obj }) {
  const created = (template, count) => ({ check: 'event', type: 'objectCreated', where: { template }, count });
  const enter = (tick, who, target, player = 'usa') => ({ tick, player, type: 'enter', objects: [who], target });
  const stealth = (viewer, ref, is, atTick) => ({ check: 'stealth', viewer, ref, is, atTick });

  // ---- stealth and detection -------------------------------------------------------------------------------------------------------
  out('m6b-b-stealth', scenario('m6b-b-stealth',
    'Stealth and detection on real objects. The America Pathfinder (stealth: StealthDelay 0, forbidden condition MOVING above MoveThresholdSpeed 3 units/s, InnateStealth) stands at (300, 100): China perceives it as stealthed within a few ticks and its owner sees it. '
    + 'A second Pathfinder at (300, 600) stands 40 from a China Listening Outpost (stealthDetector: DetectionRate 900 ms = 27 ticks, DetectionRange 300): detected, and it stays detected without a gap (each scan marks it for the period plus one tick). A third at (900, 900) is 600 away: stealthed. '
    + 'At tick 80 the first is ordered to (500, 100) at the Pathfinder\'s speed (well above 3): while it walks China perceives it as visible; it is stealthed again once it stands (arrives about tick 380; checked at 690). The Outpost, which is out of range of (300, 100) and (500, 100) (the nearest point is 500 away), never detects it. '
    + 'INDEPENDENT BASIS: EA StealthUpdate.cpp 131-940 (a delay of 0 stealths on the first update; moving above the threshold is a forbidden condition), StealthDetectorUpdate.cpp 88-426 (detector scan every DetectionRate, range 300; an object marked detected for the period plus one tick); the Pathfinder\'s own stealthDetector (range 0 = its vision) in turn detects the stealthed Outpost (a `detected` event from the Pathfinder). RE-RECORDED at the GLA integration (the pilot rules of a gen.rules/5 pack, not the pack format): the Outpost carries two Tank Hunters (initialPayload) and PassengersAllowedToFire Yes. On a gen.rules/4 pack a passenger never turned toward its victim, so the held riders never shot; now ContainModule turns a rider that may fire at its victim (EA TransportContain lets passengers fire), so the Tank Hunters shoot the detected Pathfinder pf2, 40 away, from about tick 59 (TankHunterMissile, 4 damage per hit on the Pathfinder, 120 health). Every stealth expectation above is unchanged and still holds; only the hashes moved. It kills pf2 at tick 515 (31 missiles, 4 damage each after armour, against 120 health); the stealth checks on pf2 are at ticks 60 and 200, before that, and pf and pf3 are never shot at (pf is stealthed or out of sight). Added: pf2 takes at least one hit and dies, and two Pathfinders are alive at tick 690.',
    {
      objects: [
        obj('pf', 'zh.AmericaInfantryPathfinder', 'usa', 300, 100),
        obj('pf2', 'zh.AmericaInfantryPathfinder', 'usa', 300, 600), obj('scan', 'zh.ChinaVehicleListeningOutpost', 'china', 340, 600),
        obj('pf3', 'zh.AmericaInfantryPathfinder', 'usa', 900, 900),
      ],
      commands: [{ tick: 80, player: 'usa', type: 'move', objects: ['pf'], to: [500, 100] }],
      run: { maxTicks: 700 },
      expect: [
        stealth('china', 'pf', 'stealthed', 60), stealth('china', 'pf2', 'detected', 60), stealth('china', 'pf2', 'detected', 200), stealth('china', 'pf3', 'stealthed', 60),
        stealth('china', 'pf', 'visible', 90), stealth('china', 'pf', 'stealthed', 690), stealth('usa', 'pf', 'visible', 60),
        { check: 'event', type: 'detected', where: { id: 'pf2', detector: 'scan' }, min: 1 },
        { check: 'event', type: 'detected', where: { id: 'pf' }, count: 0 },
        { check: 'event', type: 'detected', where: { id: 'pf3' }, count: 0 },
        { check: 'event', type: 'damaged', where: { victim: 'pf2' }, min: 1 },
        { check: 'event', type: 'objectDied', where: { victim: 'pf2' }, min: 1 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaInfantryPathfinder', min: 2, max: 2, atTick: 690 },
      ],
    }));

  out('m6b-b-stealth-fighter', scenario('m6b-b-stealth-fighter',
    'A real America Stealth Fighter (stealth: StealthDelay 1,500 ms = 45 ticks, forbidden condition FIRING_PRIMARY, InnateStealth) at 100 above the ground attacks a China Barracks at (1000, 1000) from tick 5. Its StealthJetMissileWeapon has ClipSize 2 and DelayBetweenShots 200 ms = 6 ticks, so it fires twice, 6 ticks apart '
    + '(the first shot S = 134 in the run, after the flight; S is the only number taken from the flight). INDEPENDENT BASIS: docs/components/stealth.md R1/R2/ST3/ST5 (EA StealthUpdate.cpp): firing drops stealth (stealthRevealed once, at S) and the fighter hides again delay + 1 = 46 ticks after the LAST shot (S + 6): '
    + 'China sees it before it fires (stealthed at 100), visible between the shots and until tick S + 6 + 45 = 185, and stealthed from tick S + 6 + 46 = 186 on (checked at 186 and 300).',
    {
      objects: [obj('f', 'zh.AmericaJetStealthFighter', 'usa', 200, 200, { z: 100 }), obj('bar', 'zh.ChinaBarracks', 'china', 1000, 1000)],
      commands: [{ tick: 5, player: 'usa', type: 'attackObject', objects: ['f'], target: 'bar' }],
      run: { maxTicks: 400 },
      expect: [
        stealth('china', 'f', 'stealthed', 100), stealth('china', 'f', 'visible', 137), stealth('china', 'f', 'visible', 185), stealth('china', 'f', 'stealthed', 186), stealth('china', 'f', 'stealthed', 300),
        { check: 'event', type: 'weaponFired', where: { source: 'f' }, count: 2 },
        { check: 'event', type: 'stealthRevealed', where: { id: 'f' }, count: 1 },
        { check: 'event', type: 'weaponFired', where: { source: 'f', tick: 134 }, count: 1 },
        { check: 'event', type: 'weaponFired', where: { source: 'f', tick: 140 }, count: 1 },
      ],
    }));

  // ---- garrisons --------------------------------------------------------------------------------------------------------------------
  out('m6b-b-garrison', scenario('m6b-b-garrison',
    'Garrisons on real buildings. A USA Fire Base (AmericaFireBase: container.garrison ContainMax 4, ImmuneToClearBuildingAttacks) is entered by five Rangers: four get in, the fifth is refused (it stays outside, alive). A China-owned civilian house (AmericanHome01, ContainMax 10) and a China Bunker '
    + '(ChinaBunker, ContainMax 5, ImmuneToClearBuildingAttacks) each hold two Red Guards. At tick 150 two USA Microwave Tanks are ordered at the house and at the Bunker: their secondary weapon MicrowaveTankBuildingClearer (damage 1, type killGarrisoned, one shot per 100 ms = 3 ticks, range 125) '
    + 'kills floor(1) = 1 occupant per shot. INDEPENDENT BASIS: EA GarrisonContain.cpp / ContainModule (admission is refused over ContainMax) and Body DAMAGE_KILL_GARRISONED (floor(amount) occupants per hit unless the building is immune). The house is emptied (0 occupants by tick 500, two Red Guards killed by the tank), '
    + 'the Bunker keeps both (immune) and the Fire Base keeps its four. Garrison pips: the garrisoned event is emitted once per entry (four at the Fire Base, two each at the others) and once per kill.',
    {
      objects: [
        obj('fb', 'zh.AmericaFireBase', 'usa', 600, 300),
        ...[1, 2, 3, 4, 5].map((i) => obj(`r${i}`, 'zh.AmericaInfantryRanger', 'usa', 540, 260 + 20 * i)),
        obj('home', 'zh.AmericanHome01', 'china', 300, 800), obj('g1', 'zh.ChinaInfantryRedguard', 'china', 250, 800), obj('g2', 'zh.ChinaInfantryRedguard', 'china', 250, 820),
        obj('bunker', 'zh.ChinaBunker', 'china', 900, 800), obj('b1', 'zh.ChinaInfantryRedguard', 'china', 850, 800), obj('b2', 'zh.ChinaInfantryRedguard', 'china', 850, 820),
        obj('mw1', 'zh.AmericaTankMicrowave', 'usa', 300, 1000), obj('mw2', 'zh.AmericaTankMicrowave', 'usa', 900, 1000),
      ],
      commands: [
        ...[1, 2, 3, 4, 5].map((i) => enter(1, `r${i}`, 'fb')), enter(1, 'g1', 'home', 'china'), enter(1, 'g2', 'home', 'china'), enter(1, 'b1', 'bunker', 'china'), enter(1, 'b2', 'bunker', 'china'),
        { tick: 150, player: 'usa', type: 'attackObject', objects: ['mw1'], target: 'home' }, { tick: 150, player: 'usa', type: 'attackObject', objects: ['mw2'], target: 'bunker' },
      ],
      run: { maxTicks: 700 },
      expect: [
        { check: 'garrison', ref: 'fb', count: 4, atTick: 140 }, { check: 'garrison', ref: 'home', count: 2, atTick: 140 }, { check: 'garrison', ref: 'bunker', count: 2, atTick: 140 },
        { check: 'garrison', ref: 'home', count: 0, atTick: 500 }, { check: 'garrison', ref: 'bunker', count: 2, atTick: 500 }, { check: 'garrison', ref: 'fb', count: 4, atTick: 500 },
        { check: 'event', type: 'garrisoned', where: { building: 'fb', entered: true }, count: 4 },
        { check: 'event', type: 'garrisoned', where: { building: 'home', entered: false }, count: 2 },
        { check: 'event', type: 'garrisoned', where: { building: 'bunker', entered: false }, count: 0 },
        { check: 'event', type: 'objectDied', where: { killer: 'mw1' }, count: 2 },
        { check: 'event', type: 'objectDied', where: { killer: 'mw2' }, count: 0 },
        { check: 'alive', ref: 'b1' }, { check: 'alive', ref: 'b2' },
        { check: 'owner', ref: 'bunker', is: 'china', atTick: 500 },
        { check: 'count', owner: 'usa', min: 7, max: 7 },
      ],
    }));

  // ---- civilian collapse -------------------------------------------------------------------------------------------------------------
  out('m6b-b-civilian-collapse', scenario('m6b-b-civilian-collapse',
    'A real civilian high-rise (CivilianHighrise01: container.garrison, structureCollapse: Min/MaxCollapseDelay 500..1,000 ms = 15..30 ticks, CollapseDamping 0, geometry height 81) holds a Red Guard and is killed at tick 10. It stays in the world as a ruin and sinks by its own height. '
    + 'INDEPENDENT BASIS (EA StructureCollapseUpdate.cpp 170-272, the same recurrence m6b-b-collapse-synthetic pins): update k lowers it by (k - 1) a with a = gravity (1 - damping) = 64 / 900 = 0.0711; it has sunk its own height 81 at k = 49 (a x 48 x 49 / 2 = 83.6 >= 81, 47 x 48 gives 80.2), '
    + 'so the FINAL list runs 48 updates after the sink starts, which is 15..30 ticks after the death: 63..78 ticks after it. The INITIAL list goes off at death (once). The Red Guard inside walks out alive (EA DamagePercentToUnits default 0).',
    {
      objects: [obj('tower', 'zh.CivilianHighrise01', 'china', 600, 600), obj('ranger', 'zh.ChinaInfantryRedguard', 'china', 550, 600)],
      commands: [enter(1, 'ranger', 'tower', 'china'), { tick: 10, player: 'china', type: 'debug.kill', objects: ['tower'] }],
      run: { maxTicks: 300 },
      expect: [
        { check: 'event', type: 'oclRequested', where: { ocl: 'zh.OCL_StructureCollapseInitial' }, count: 1 },
        { check: 'event', type: 'oclRequested', where: { ocl: 'zh.OCL_StructureCollapseFinal' }, count: 1 },
        { check: 'interval', from: { event: 'objectDied', where: { victim: 'tower' } }, to: { event: 'oclRequested', where: { ocl: 'zh.OCL_StructureCollapseFinal' } }, min: 63, max: 78 },
        { check: 'alive', ref: 'ranger' },
      ],
    }));

  // ---- tech buildings --------------------------------------------------------------------------------------------------------------
  out('m6b-b-tech-buildings', scenario('m6b-b-tech-buildings',
    'A real Oil Derrick (TechOilDerrick: autoDeposit DepositTiming 12,000 ms = 360 ticks, DepositAmount 200, InitialCaptureBonus 1,000) placed for America pays America 200 at ticks 360, 720 and 1,080: money 100 + 600 = 700 at tick 1,100, and nothing to China. A scenario-placed '
    + 'derrick gets no capture bonus (EA AutoDepositUpdate.cpp 105-216: the bonus is armed by a change of owner, not by creation). INDEPENDENT BASIS: deposit tick = creation + DepositTiming, then every DepositTiming; the owner must be a player. The capture bonus and the derrick changing hands are in m6b-c-capture.',
    {
      players: players({ money: 100 }, { money: 0 }),
      objects: [obj('derrick', 'zh.TechOilDerrick', 'usa', 300, 300)],
      run: { maxTicks: 1100 },
      expect: [
        { check: 'money', player: 'usa', is: 100, atTick: 359 }, { check: 'money', player: 'usa', is: 300, atTick: 361 }, { check: 'money', player: 'usa', is: 500, atTick: 721 },
        { check: 'money', player: 'usa', is: 700, atTick: 1100 }, { check: 'money', player: 'china', is: 0, atTick: 1100 },
      ],
    }));
  out('m6b-b-refinery', scenario('m6b-b-refinery',
    'A real Oil Refinery (TechOilRefinery: onCreate.grantUpgrade Upgrade_CostReduction to the owner, upgrade.costModifier -10 percent on vehicles) owned by America makes its vehicles 10 percent cheaper. A War Factory (powered by two Power Plants) queues an America Humvee (BuildCost 700) at tick 10: '
    + 'America pays 700 x 0.9 = 630 (5,000 - 630 = 4,370 at tick 12). INDEPENDENT BASIS: Object INI BuildCost 700, EA UpgradeCostModifier / ProductionUpdate cost modifiers (the percentage applies to the template\'s KindOf VEHICLE). Without the refinery the same order costs the full 700 (m5-b scenarios).',
    {
      players: players({ money: 5000 }, { money: 0 }),
      objects: [obj('wf', 'zh.AmericaWarFactory', 'usa', 300, 300), obj('pp', 'zh.AmericaPowerPlant', 'usa', 400, 300), obj('pp2', 'zh.AmericaPowerPlant', 'usa', 450, 300), obj('ref', 'zh.TechOilRefinery', 'usa', 600, 600)],
      commands: [{ tick: 10, player: 'usa', type: 'train', objects: ['wf'], template: 'zh.AmericaVehicleHumvee' }],
      run: { maxTicks: 100 },
      expect: [{ check: 'money', player: 'usa', is: 5000, atTick: 9 }, { check: 'money', player: 'usa', is: 4370, atTick: 12 }, { check: 'event', type: 'productionQueued', count: 1 }],
    }));
  out('m6b-b-reinforcement-pad', scenario('m6b-b-reinforcement-pad',
    'A real Reinforcement Pad (TechReinforcementPad: periodicSpawn MinDelay = MaxDelay = 120,000 ms = 3,600 ticks, CreateAtEdge, FactionTriggered, OCL_ReinforcementPadUSAVehicle for FactionAmerica) owned by America delivers an America Crusader by cargo plane and parachute. '
    + 'INDEPENDENT BASIS: EA OCLUpdate.cpp 124-250: a faction-triggered spawner owned by a player starts its timer at its first update (tick 1) and runs the OWNER\'S side\'s list when the delay has passed: nothing at tick 3,600 (no plane), then at tick 3,601 one AmericaJetCargoPlane with one AmericaTankCrusader (created with the plane, as the paradrop\'s Rangers are), the plane delivers once.',
    {
      objects: [obj('pad', 'zh.TechReinforcementPad', 'usa', 600, 600)],
      run: { maxTicks: 4500 },
      expect: [
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetCargoPlane', min: 0, max: 0, atTick: 3600 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaJetCargoPlane', min: 1, max: 1, atTick: 3602 },
        created('zh.AmericaJetCargoPlane', 1), created('zh.AmericaTankCrusader', 1),
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 0, max: 0, atTick: 3600 },
        { check: 'templateCount', owner: 'usa', template: 'zh.AmericaTankCrusader', min: 1, max: 1, atTick: 4500 },
        { check: 'event', type: 'payloadDelivered', count: 1 },
      ],
    }));

  // ---- mines --------------------------------------------------------------------------------------------------------------------------
  out('m6b-b-mines', scenario('m6b-b-mines',
    'Mines on real objects. A China Barracks (geometry box 36 x 44: bounding circle radius sqrt(36^2 + 44^2) = 56.85) is given Upgrade_ChinaMines at tick 5: generateMinefield (smart border, always circular) lays one ring of ChinaStandardMine (cylinder radius 30) at the footprint plus the mine radius: 56.85 + 30 = 86.85 '
    + '(EA GenerateMinefieldBehavior.cpp 400-433: the do-while repeats only while the ring radius is below DistanceAroundObject 40, and 86.85 is not), ceil(2 PI x 86.85 / 60) = 10 mines. An America Dozer (a stealthDetector with ExtraRequiredKindOf mine, range = its vision; its DozerMineDisarmingWeapon in the mineClearingDetail weapon set) stands 80 east of the ring\'s east mine (686.85, 600) and fires its mine-clearing '
    + 'weapon at it at tick 60: it finds the stealthed mine, disarms it without setting it off and takes no damage (its 250 health, AmericaVehicleDozer). An America Crusader then drives across the ring toward the south from tick 200 and sets off at least one virtual mine (StructureMineWeapon: 100 damage, landMine, mineDetonated). '
    + 'INDEPENDENT BASIS: EA GenerateMinefieldBehavior.cpp 378-457 (ring count from the circumference over the mine diameter), MinefieldBehavior.cpp 275-335 (things clearing mines are immune while they collide; an enemy crossing the ring sets off one virtual mine per overlap).',
    {
      objects: [obj('barracks', 'zh.ChinaBarracks', 'china', 600, 600), obj('dozer', 'zh.AmericaVehicleDozer', 'usa', 767, 600), obj('tank', 'zh.AmericaTankCrusader', 'usa', 600, 400)],
      commands: [
        { tick: 5, player: 'china', type: 'debug.setUpgrade', objects: ['barracks'], upgrade: 'zh.Upgrade_ChinaMines', on: true },
        { tick: 60, player: 'usa', type: 'fireWeapon', objects: ['dozer'], slot: 'primary', pos: [686.85, 600] },
        { tick: 200, player: 'usa', type: 'move', objects: ['tank'], to: [600, 800] },
      ],
      run: { maxTicks: 700 },
      expect: [
        { check: 'templateCount', owner: 'china', template: 'zh.ChinaStandardMine', min: 10, max: 10, atTick: 30 },
        { check: 'position', ref: 'dozer', near: [686.85, 600], within: 60, byTick: 300 },
        { check: 'object', ref: 'dozer', field: 'health', is: 250 },
        { check: 'event', type: 'mineDetonated', where: { victim: 'dozer' }, count: 0 },
        { check: 'event', type: 'mineDetonated', min: 1 },
      ],
    }));

  // ---- battle plans --------------------------------------------------------------------------------------------------------------------
  out('m6b-b-battle-plans', scenario('m6b-b-battle-plans',
    'Battle plans on a real USA Strategy Center (battlePlan: each plan animation 7,000 ms = 210 ticks, HoldTheLinePlanArmorDamageScalar 0.9, BattlePlanChangeParalyzeTime 5,000 ms = 150 ticks). The center chooses Hold the Line at tick 1; the plan is active 210 ticks later. '
    + 'A China Red Guard (RedguardMachineGun: 15 smallArms per 1,000 ms = 30 ticks, range 100; HumanArmor takes 100 percent of smallArms) shoots a Ranger from tick 5 to tick 100 (before the plan is active): every hit is 15. A second Red Guard (200 away, it walks into range) is ordered at the first Ranger at tick 215 (the plan is active): '
    + 'every hit is 15 x 0.9 = 13.5. At tick 520 the center changes to Bombardment: the pack starts at once and the Hold the Line bonus ends, so the hits after tick 520 are 15 again and the members are paralysed for 150 ticks from the start of the pack: the Ranger is disabled at 600 and free at 690 (520 + 150 = 670). '
    + 'INDEPENDENT BASIS: docs/components/battle-plans.md R1, R3, R6 (EA BattlePlanUpdate.cpp 322-403, Player.cpp 3406-3640): the player\'s plan counts only while ACTIVE; a member takes damage x the scalar; packing paralyses members for 150 ticks from the start of the pack.',
    {
      objects: [
        obj('centre', 'zh.AmericaStrategyCenter', 'usa', 500, 500),
        obj('r1', 'zh.AmericaInfantryRanger', 'usa', 700, 700), obj('e1', 'zh.ChinaInfantryRedguard', 'china', 900, 700),
        obj('r2', 'zh.AmericaInfantryRanger', 'usa', 700, 900), obj('e2', 'zh.ChinaInfantryRedguard', 'china', 740, 900),
      ],
      commands: [
        { tick: 1, player: 'usa', type: 'battlePlan', objects: ['centre'], plan: 'holdTheLine' },
        { tick: 5, player: 'china', type: 'attackObject', objects: ['e2'], target: 'r2' }, { tick: 100, player: 'china', type: 'debug.kill', objects: ['e2'] },
        { tick: 215, player: 'china', type: 'attackObject', objects: ['e1'], target: 'r1' },
        { tick: 520, player: 'usa', type: 'battlePlan', objects: ['centre'], plan: 'bombardment' },
      ],
      run: { maxTicks: 700 },
      expect: [
        { check: 'event', type: 'damaged', where: { victim: 'r2', amount: 15 }, min: 3 },
        { check: 'event', type: 'damaged', where: { victim: 'r2', amount: 13.5 }, count: 0 },
        { check: 'event', type: 'damaged', where: { victim: 'r1', amount: 13.5 }, min: 3 },
        { check: 'event', type: 'damaged', where: { victim: 'r1', amount: 15 }, min: 2 },
        { check: 'object', ref: 'r1', field: 'disabled', is: false, atTick: 510 },
        { check: 'object', ref: 'r1', field: 'disabled', is: true, atTick: 600 },
        { check: 'object', ref: 'r1', field: 'disabled', is: false, atTick: 690 },
      ],
    }));
}
