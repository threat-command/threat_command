// `fixture:gla`, work package A's templates (GLA milestone): the workers, the stash, holes, salvage, fake buildings, Cash Bounty, the Stinger Site, the Demo Trap, the Scud Storm, the Sneak Attack and
// the GPS Scrambler. Literal values chosen by hand (the numbers in each comment are the INI's, read from the stock data through the pack's unmapped lines), never read at test time. `extendWithA`
// only ADDS templates, weapons, upgrades, sciences, powers, commands, command sets, OCLs, armours and crate data to the phase 0 ruleset; every id starts `fxg.` and ends with nothing that
// phase 0 or another package uses. Component configs follow the gen.rules/5 descriptors, and `tests/worker/fixtureA.test.ts` validates every one of them.
//
//   fxg.WorkerA         ai.worker (Worker block of the stock Worker: Bored 5000 ms / 150, MaxBoxes 1, delays 150 ms, scan 700, boost 8), a stealth module a special power grants, the shoes locomotor swap,
//                       and the command set that builds fxg.BarracksV and fxg.StashA
//   fxg.StashA          a supply centre (dock.supplyCenter) that spawns one free worker and starts it gathering (spawn one-shot + productionExit.supplyCenter)
//   fxg.BarracksV       a Barracks that counts for victory and leaves fxg.HoleBarracksV (HoleMaxHealth 500, WorkerRespawnDelay 20000 ms, regen 0.5 %/s)
//   fxg.SalvagerFull    a salvager of weapons and armour; fxg.DropTank is the enemy vehicle that drops a salvage crate when a salvager kills it
//   fxg.FakeBarracksA   a fake with the Become Real upgrade button and the Detonate button; fxg.RealBarracksA is what it becomes
//   fxg.BountyCC        a command centre with the three Cash Bounty modules (5 / 10 / 20 %)
//   fxg.StingerSite     a hive that keeps three fxg.StingerSoldier at its spawn points (replace delay 30000 ms)
//   fxg.TrapA           a Demo Trap (range 40, proximity / manual / detonate on the secondary / tertiary / primary slot) with its three buttons
//   fxg.ScudSite        a superweapon that fires nine missiles at a target (reload 300000 ms, public timer)
//   fxg.SneakCC         a command centre whose Sneak Attack button places fxg.SneakStart (5000 ms), which becomes fxg.SneakNet
//   fxg.GpsCC           a command centre whose GPS Scrambler button drops fxg.GpsMarkerA (20 -> 100, +10 per update, vehicle and infantry)

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (type: 'body.active' | 'body.structure' | 'body.immortal', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const dieFilter = {
  deathTypes: ['normal', 'none', 'crushed', 'burned', 'exploded', 'poisoned', 'toppled', 'flooded', 'suicided', 'lasered', 'detonated', 'splatted', 'poisonedBeta', 'poisonedGamma'],
  veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [] as string[], requiredStatus: [] as string[],
};
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [] as string[], removesUpgrades: [] as string[], requiresAllTriggers: false });
const aiCommon = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const aiPassive = { ...aiCommon, autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: false } };
const crateCommon = { forbidOwnerPlayer: false, buildingPickup: true, humanOnly: false, pickupScience: null, requiredKindOf: [] as string[], forbiddenKindOf: [] as string[] };
const production = (over: Record<string, unknown> = {}) => ({
  key: 'production', type: 'production',
  config: { maxQueueEntries: 4, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'], ...over },
});
const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
const power = (id: string, reloadMs: number, extra: Record<string, unknown> = {}) => ({
  id, power: id.replace('fxg.', ''), reloadMs, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0,
  radiusCursorRadius: 0, shortcutPower: false, ...extra,
});
const powerBase = (specialPower: string) => ({ specialPower, startsPaused: false, scriptedSpecialPowerOnly: false });
const oclStep = (objects: string[], extra: Record<string, unknown> = {}) => ({
  kind: 'createObject', objects, count: 1, disposition: ['likeExisting'], dispositionIntensity: 0, offset: p3(0, 0),
  minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false,
  skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false, ...extra,
});
/** The stealth module a special power grants (the stock Worker's block, `GrantedBySpecialPower`). */
const grantedStealth = {
  ...mux(), stealthDelayMs: 0, stealthForbiddenConditions: [] as string[], moveThresholdSpeed: 0, innateStealth: false, orderIdleEnemiesToAttackMeUponReveal: true, friendlyOpacityMin: 50,
  friendlyOpacityMax: 100, pulseFrequencyMs: 1000, disguiseFx: null, disguiseRevealFx: null, disguiseTransitionTimeMs: 0, disguiseRevealTransitionTimeMs: 0, disguisesAsTeam: false,
  revealDistanceFromTarget: 0, grantedBySpecialPower: true, hintDetectableConditions: [] as string[], useRiderStealth: false, enemyDetectionEvaEvent: null, ownDetectionEvaEvent: null,
};
const dockGeometry = { start: p3(-40, 0), action: p3(0, 0), end: p3(40, 0), waiting: [p3(-60, 20), p3(-60, -20)] };

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const mobile = (id: string, hp: number, loco: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'sphere', majorRadius: 6, minorRadius: 6, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: [loco] }],
  ...extra,
  kinds: ['selectable', ...(extra.kinds ?? ['vehicle'])],
  components: [body('body.active', hp), ...(extra.components ?? []), { key: 'physics', type: 'physics', config: {} }, die],
});

/** The weapon of a shooter with one weapon set and nothing else. */
const tankSet = [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }];

function extendCore(base: RulesetInput): RulesetInput {
  const objects: Obj[] = [
    // ── the worker and the stash (WorkerAIUpdate block of GLAInfantryWorker; the shoes upgrade is the locomotor swap) ──
    mobile('fxg.WorkerA', 100, 'fx.LegsLoco', {
      kinds: ['infantry', 'dozer', 'harvester', 'salvager'],
      cost: { money: 200, buildTimeSec: 3, refund: 0 },
      buildable: 'yes',
      commandSet: 'fxg.WorkerSet',
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }, { set: 'normalUpgraded', refs: ['fxg.FastLegs'] }],
      components: [
        {
          key: 'ai', type: 'ai.worker',
          config: {
            ...aiCommon, repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150, maxBoxes: 1, supplyCenterActionDelayMs: 150, supplyWarehouseActionDelayMs: 150,
            supplyWarehouseScanDistance: 700, upgradedSupplyBoost: 8,
          },
        },
        { key: 'stealth', type: 'stealth', config: grantedStealth },
        { key: 'shoes', type: 'upgrade.locomotorSet', config: mux(['fxg.Upgrade_GLAWorkerShoes']) },
      ],
    }),
    structure('fxg.StashA', 500, {
      cost: { money: 500, buildTimeSec: 10, refund: 0 },
      buildable: 'yes',
      factoryExitWidth: 30,
      components: [
        { key: 'dock', type: 'dock.supplyCenter', config: { numberApproachPositions: 2, allowsPassthrough: false, geometry: dockGeometry, grantTemporaryStealthMs: 0 } },
        { key: 'create', type: 'onCreate.supplyCenter', config: {} },
        { key: 'exit', type: 'productionExit.supplyCenter', config: { unitCreatePoint: p3(0, 40), naturalRallyPoint: p3(0, 70), grantTemporaryStealthMs: 0 } },
        { key: 'free', type: 'spawn', config: { slavesHaveFreeWill: true, spawnedRequireSpawner: false, spawnNumber: 1, spawnReplaceDelayMs: 0, spawnTemplates: ['fxg.WorkerA'], oneShot: true, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 1 } },
      ],
    }),
    // ── holes ──
    structure('fxg.BarracksV', 700, {
      kinds: ['mpCountForVictory'],
      cost: { money: 600, buildTimeSec: 10, refund: 0 },
      buildable: 'yes',
      isPrerequisite: true,
      components: [{ key: 'hole', type: 'death.rebuildHole', config: { ...dieFilter, holeName: 'fxg.HoleBarracksV', holeMaxHealth: 500 } }],
    }),
    structure('fxg.HoleBarracksV', 500, {
      kinds: ['mpCountForVictory'],
      geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 5 },
      components: [{ key: 'rebuild', type: 'rebuildHole', config: { workerObjectName: 'fxg.WorkerA', workerRespawnDelayMs: 20000, holeHealthRegenPercentPerSecond: 0.5 } }],
    }),
    // a second kind of building, to show the hole is data driven: a Supply Stash hole with a 300 ms delay and 1 %/s regen
    structure('fxg.TinyBldg', 300, {
      kinds: ['mpCountForVictory'],
      cost: { money: 100, buildTimeSec: 2, refund: 0 },
      buildable: 'yes',
      components: [{ key: 'hole', type: 'death.rebuildHole', config: { ...dieFilter, holeName: 'fxg.TinyHole', holeMaxHealth: 80 } }],
    }),
    structure('fxg.TinyHole', 80, {
      kinds: ['mpCountForVictory'],
      geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 5 },
      components: [{ key: 'rebuild', type: 'rebuildHole', config: { workerObjectName: 'fxg.WorkerA', workerRespawnDelayMs: 300, holeHealthRegenPercentPerSecond: 1 } }],
    }),
    // ── salvage ──
    mobile('fxg.SalvagerFull', 200, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack', 'salvager', 'weaponSalvager', 'armorSalvager'],
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      armorSets: [
        { key: '', conditions: [], armor: ARMOR },
        { key: 'c1', conditions: ['crateUpgradeOne'], armor: 'fxg.ArmorC1' },
        { key: 'c2', conditions: ['crateUpgradeTwo'], armor: 'fxg.ArmorC2' },
      ],
      weaponSets: [
        { key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] },
        { key: 'c1', conditions: ['crateUpgradeOne'], weapons: [{ slot: 'primary', ref: 'fxg.GunC1' }] },
        { key: 'c2', conditions: ['crateUpgradeTwo'], weapons: [{ slot: 'primary', ref: 'fxg.GunC2' }] },
      ],
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
    // a GLA vehicle that salvages armour only, and a infantryman that salvages nothing
    mobile('fxg.ArmorSalvager', 200, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack', 'salvager', 'armorSalvager'],
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }, { key: 'c1', conditions: ['crateUpgradeOne'], armor: 'fxg.ArmorC1' }, { key: 'c2', conditions: ['crateUpgradeTwo'], armor: 'fxg.ArmorC2' }],
      weaponSets: tankSet,
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
    mobile('fxg.WeaponSalvager', 200, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack', 'salvager', 'weaponSalvager'],
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      weaponSets: tankSet,
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
    mobile('fxg.PlainSalvager', 200, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack', 'salvager'],
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: false },
      weaponSets: tankSet,
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
    mobile('fxg.NotSalvager', 200, 'fx.TreadLoco', { kinds: ['vehicle', 'canAttack'], weaponSets: tankSet, components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }] }),
    mobile('fxg.DropTank', 40, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack'],
      cost: { money: 800, buildTimeSec: 10, refund: 0 },
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      weaponSets: tankSet,
      components: [{ key: 'ai', type: 'ai.basic', config: aiPassive }, { key: 'drop', type: 'death.dropCrate', config: { ...dieFilter, crateData: ['fxg.SalvageCrateData'] } }],
    }),
    // a salvage crate that always rolls the money branch with a constant range, and one with all chances at 25 %
    { id: 'fxg.SalvageCrateFlat', kinds: ['crate'], geometry: { shape: 'box', majorRadius: 6, minorRadius: 6, height: 6 }, components: [{ key: 'crate', type: 'crate.salvage', config: { ...crateCommon, weaponChancePercent: 100, levelChancePercent: 0, moneyChancePercent: 100, minMoney: 40, maxMoney: 40 } }] },
    { id: 'fxg.SalvageCrateChance', kinds: ['crate'], geometry: { shape: 'box', majorRadius: 6, minorRadius: 6, height: 6 }, components: [{ key: 'crate', type: 'crate.salvage', config: { ...crateCommon, weaponChancePercent: 50, levelChancePercent: 25, moneyChancePercent: 75, minMoney: 25, maxMoney: 75 } }] },
    // ── fake buildings ──
    structure('fxg.FakeBarracksA', 300, {
      cost: { money: 125, buildTimeSec: 5, refund: 0 },
      buildable: 'yes',
      commandSet: 'fxg.FakeSet',
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxg.SuicideGun' }] }],
      components: [
        production(),
        { key: 'ai', type: 'ai.basic', config: aiPassive },
        { key: 'real', type: 'upgrade.replaceObject', config: { ...mux(['fxg.UpgradeBecomeRealA']), replaceObject: 'fxg.RealBarracksA' } },
      ],
    }),
    structure('fxg.RealBarracksA', 700, { cost: { money: 600, buildTimeSec: 10, refund: 0 }, kinds: ['mpCountForVictory'] }),
    // ── Cash Bounty ──
    structure('fxg.BountyCC', 600, {
      kinds: ['commandCenter'],
      components: [
        { key: 'b3', type: 'power.cashBounty', config: { specialPower: 'fxg.PowerBountyA3', bountyPercent: 20 } },
        { key: 'b2', type: 'power.cashBounty', config: { specialPower: 'fxg.PowerBountyA2', bountyPercent: 10 } },
        { key: 'b1', type: 'power.cashBounty', config: { specialPower: 'fxg.PowerBountyA1', bountyPercent: 5 } },
      ],
    }),
    mobile('fxg.Hunter', 300, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack'],
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      weaponSets: tankSet,
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
    // ── the Stinger Site ──
    structure('fxg.StingerSite', 900, {
      cost: { money: 900, buildTimeSec: 15, refund: 0 },
      buildable: 'yes',
      components: [
        { key: 'exit', type: 'productionExit.spawnPoint', config: { spawnPointBoneName: 'SpawnPoint', spawnPoints: [p3(20, 0), p3(-20, 0), p3(0, 20)] } },
        { key: 'spawn', type: 'spawn', config: { slavesHaveFreeWill: false, spawnedRequireSpawner: false, spawnNumber: 3, spawnReplaceDelayMs: 30000, spawnTemplates: ['fxg.StingerSoldier'], oneShot: false, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 3 } },
      ],
    }),
    mobile('fxg.StingerSoldier', 60, 'fx.LegsLoco', {
      kinds: ['infantry', 'canAttack'],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
    // ── the Demo Trap ──
    structure('fxg.TrapA', 100, {
      geometry: { shape: 'box', majorRadius: 4, minorRadius: 4, height: 9 },
      cost: { money: 400, buildTimeSec: 5, refund: 0 },
      buildable: 'yes',
      commandSet: 'fxg.TrapSet',
      weaponSets: [
        { key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxg.DummyGun' }, { slot: 'secondary', ref: 'fxg.DummyGun' }, { slot: 'tertiary', ref: 'fxg.DummyGun' }] },
        { key: 'veteran', conditions: ['veteran'], weapons: [{ slot: 'primary', ref: 'fxg.DummyGun' }, { slot: 'secondary', ref: 'fxg.DummyGun' }, { slot: 'tertiary', ref: 'fxg.DummyGun' }] },
      ],
      components: [
        { key: 'trap', type: 'demoTrap', config: { defaultProximityMode: true, detonationWeaponSlot: 'primary', proximityModeWeaponSlot: 'secondary', manualModeWeaponSlot: 'tertiary', triggerDetonationRange: 40, ignoreTargetTypes: ['projectile', 'unattackable'], scanRateMs: 200, autoDetonationWithFriendsInvolved: true, detonationWeapon: null, detonateWhenKilled: true } },
        { key: 'blast', type: 'death.instant', config: { ...dieFilter, weapons: ['fxg.TrapBlast'] } },
      ],
    }),
    // a trap whose friends veto it and that fires a detonation weapon of its own
    structure('fxg.TrapStrict', 100, {
      geometry: { shape: 'box', majorRadius: 4, minorRadius: 4, height: 9 },
      commandSet: 'fxg.TrapSet',
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxg.DummyGun' }, { slot: 'secondary', ref: 'fxg.DummyGun' }, { slot: 'tertiary', ref: 'fxg.DummyGun' }] }],
      components: [
        { key: 'trap', type: 'demoTrap', config: { defaultProximityMode: false, detonationWeaponSlot: 'primary', proximityModeWeaponSlot: 'secondary', manualModeWeaponSlot: 'tertiary', triggerDetonationRange: 40, ignoreTargetTypes: ['projectile'], scanRateMs: 0, autoDetonationWithFriendsInvolved: false, detonationWeapon: 'fxg.TrapBlast', detonateWhenKilled: false } },
      ],
    }),
    // ── the Scud Storm ──
    structure('fxg.ScudSite', 4000, {
      kinds: ['mpCountForVictory'],
      geometry: { shape: 'box', majorRadius: 40, minorRadius: 40, height: 25 },
      commandSet: 'fxg.ScudSet',
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxg.ScudGun' }] }],
      components: [
        { key: 'ai', type: 'ai.basic', config: aiPassive },
        { key: 'storm', type: 'power.spawn', config: { ...powerBase('fxg.PowerScud'), ocl: 'fxg.OclScud', upgradeOcls: [], createLocation: 'createAtEdgeNearSource', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    // ── the Sneak Attack ──
    structure('fxg.SneakCC', 1000, {
      kinds: ['commandCenter'],
      commandSet: 'fxg.SneakSet',
      components: [
        { key: 'sneak', type: 'power.spawn', config: { ...powerBase('fxg.PowerSneakA'), ocl: 'fxg.OclSneakStart', upgradeOcls: [], createLocation: 'createAtLocation', referenceObject: 'fxg.SneakNet', adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    structure('fxg.SneakStart', 1000, {
      geometry: { shape: 'cylinder', majorRadius: 25, minorRadius: 1, height: 20 },
      kinds: ['mpCountForVictory'],
      components: [
        { key: 'life', type: 'lifetime', config: { minLifetimeMs: 5000, maxLifetimeMs: 5000 } },
        { key: 'net', type: 'death.spawn', config: { ...dieFilter, ocl: 'fxg.OclSneakNet', transferPreviousHealth: false } },
      ],
    }),
    structure('fxg.SneakNet', 1000, {
      geometry: { shape: 'cylinder', majorRadius: 25, minorRadius: 1, height: 20 },
      kinds: ['mpCountForVictory'],
      components: [{ key: 'tunnel', type: 'fxg.tunnel', config: { healFrames: 150 } }],
    }),
    // ── the GPS Scrambler ──
    structure('fxg.GpsCC', 1000, {
      kinds: ['commandCenter'],
      commandSet: 'fxg.GpsSet',
      components: [
        { key: 'gps', type: 'power.spawn', config: { ...powerBase('fxg.PowerGpsA'), ocl: 'fxg.OclGps', upgradeOcls: [], createLocation: 'createAtLocation', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    {
      id: 'fxg.GpsMarkerA', kinds: ['immobile', 'noCollide', 'unattackable'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 },
      components: [{ key: 'grant', type: 'grantStealth', config: { startRadius: 20, finalRadius: 100, radiusGrowRate: 10, kindOf: ['vehicle', 'infantry'] } }, body('body.immortal', 1), die],
    } as Obj,
    // an infantryman that takes the grant (the stock Worker's stealth block) and a tank that has no stealth module at all
    mobile('fxg.Ghost', 100, 'fx.LegsLoco', { kinds: ['infantry'], components: [{ key: 'stealth', type: 'stealth', config: grantedStealth }] }),
    mobile('fxg.Brick', 100, 'fx.TreadLoco', { kinds: ['vehicle'] }),
    mobile('fxg.GhostBuilding', 100, 'fx.LegsLoco', { kinds: ['structure', 'immobile'], components: [{ key: 'stealth', type: 'stealth', config: grantedStealth }] }),
  ];
  const weapon = (id: string, damage: number, range: number, delayMs: number, extra: Record<string, unknown> = {}) => ({
    id, damage: { primary: damage, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range, minRange: 0, projectile: null, projectileSpeed: 400,
    delayBetweenShotsMs: { min: delayMs, max: delayMs }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [], ...extra,
  });
  return {
    ...base,
    objects: [...(base.objects ?? []), ...objects],
    weapons: [
      ...(base.weapons ?? []),
      weapon('fxg.DummyGun', 0, 1, 1000),
      weapon('fxg.TrapBlast', 300, 0, 1000, { damage: { primary: 300, primaryRadius: 60, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' } }),
      weapon('fxg.GunC1', 50, 150, 1000),
      weapon('fxg.GunC2', 60, 150, 1000),
      weapon('fxg.SuicideGun', 500, 1, 1000, { damage: { primary: 500, primaryRadius: 80, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' } }),
      // the Scud Storm's missiles: nine shots 300 ms apart, from anywhere on the map (the real ones are projectiles; the fixture's hit at once so the count is the shots)
      weapon('fxg.ScudGun', 80, 9000, 300, { damage: { primary: 80, primaryRadius: 30, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, targets: ['ground', 'structure'] }),
    ],
    armors: [
      ...(base.armors ?? []),
      { id: 'fxg.ArmorC1', damagePercent: { armorPiercing: 80, smallArms: 80, normal: 80, unresistable: 100 } },
      { id: 'fxg.ArmorC2', damagePercent: { armorPiercing: 60, smallArms: 60, normal: 60, unresistable: 100 } },
    ],
    locomotors: [
      ...(base.locomotors ?? []),
      { id: 'fxg.FastLegs', surfaces: ['ground'], speed: 45, acceleration: 450, braking: 900, turnRateDegPerSec: 360, appearance: 'twoLegs', zAxis: 'noZMotiveForce' },
    ],
    upgrades: [
      ...(base.upgrades ?? []),
      { id: 'fxg.Upgrade_GLAWorkerShoes', type: 'player', cost: { money: 100, buildTimeSec: 10 } },
      { id: 'fxg.UpgradeBecomeRealA', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
    ],
    gameData: { ...(base.gameData ?? {}), hooks: { ...(base.gameData?.hooks ?? {}), workerSupplyBoostUpgrade: 'fxg.Upgrade_GLAWorkerShoes' } },
    sciences: [
      ...(base.sciences ?? []),
      { id: 'fxg.SCIENCE_Bounty1', prerequisites: [], purchaseCost: 1, grantable: true },
      { id: 'fxg.SCIENCE_Bounty2', prerequisites: [], purchaseCost: 1, grantable: true },
      { id: 'fxg.SCIENCE_Bounty3', prerequisites: [], purchaseCost: 1, grantable: true },
    ],
    specialPowers: [
      ...(base.specialPowers ?? []),
      power('fxg.PowerBountyA1', 0, { requiredScience: 'fxg.SCIENCE_Bounty1' }),
      power('fxg.PowerBountyA2', 0, { requiredScience: 'fxg.SCIENCE_Bounty2' }),
      power('fxg.PowerBountyA3', 0, { requiredScience: 'fxg.SCIENCE_Bounty3' }),
      power('fxg.PowerScud', 300000, { publicTimer: true, radiusCursorRadius: 200 }),
      power('fxg.PowerSneakA', 3000),
      power('fxg.PowerGpsA', 3000, { radiusCursorRadius: 100 }),
    ],
    commandSets: [
      ...(base.commandSets ?? []),
      { id: 'fxg.WorkerSet', slots: [{ slot: 1, command: 'fxg.CmdBuildBarracksV' }, { slot: 2, command: 'fxg.CmdBuildStashA' }, { slot: 3, command: 'fxg.CmdBuildFakeA' }, { slot: 4, command: 'fxg.CmdBuildStinger' }, { slot: 5, command: 'fxg.CmdBuildTrap' }] },
      { id: 'fxg.FakeSet', slots: [{ slot: 1, command: 'fxg.CmdBecomeRealA' }, { slot: 2, command: 'fxg.CmdDetonateFakeA' }] },
      { id: 'fxg.TrapSet', slots: [{ slot: 1, command: 'fxg.CmdTrapProximity' }, { slot: 2, command: 'fxg.CmdTrapManual' }, { slot: 5, command: 'fxg.CmdTrapDetonate' }] },
      { id: 'fxg.ScudSet', slots: [{ slot: 1, command: 'fxg.CmdScud' }] },
      { id: 'fxg.SneakSet', slots: [{ slot: 1, command: 'fxg.CmdSneakA' }] },
      { id: 'fxg.GpsSet', slots: [{ slot: 1, command: 'fxg.CmdGpsA' }] },
    ],
    commands: [
      ...(base.commands ?? []),
      cmd('fxg.CmdBuildBarracksV', 'dozerConstruct', { object: 'fxg.BarracksV' }),
      cmd('fxg.CmdBuildStashA', 'dozerConstruct', { object: 'fxg.StashA' }),
      cmd('fxg.CmdBuildFakeA', 'dozerConstruct', { object: 'fxg.FakeBarracksA' }),
      cmd('fxg.CmdBuildStinger', 'dozerConstruct', { object: 'fxg.StingerSite' }),
      cmd('fxg.CmdBuildTrap', 'dozerConstruct', { object: 'fxg.TrapA' }),
      cmd('fxg.CmdBecomeRealA', 'objectUpgrade', { upgrade: 'fxg.UpgradeBecomeRealA' }),
      cmd('fxg.CmdDetonateFakeA', 'fireWeapon', { weaponSlot: 'primary', options: ['okForMultiSelect'] }),
      cmd('fxg.CmdTrapProximity', 'switchWeapon', { weaponSlot: 'secondary', options: ['okForMultiSelect', 'checkLike'] }),
      cmd('fxg.CmdTrapManual', 'switchWeapon', { weaponSlot: 'tertiary', options: ['okForMultiSelect', 'checkLike'] }),
      cmd('fxg.CmdTrapDetonate', 'switchWeapon', { weaponSlot: 'primary', options: ['okForMultiSelect'] }),
      cmd('fxg.CmdScud', 'specialPower', { specialPower: 'fxg.PowerScud', options: ['needTargetPos'] }),
      cmd('fxg.CmdSneakA', 'specialPowerConstruct', { object: 'fxg.SneakStart', specialPower: 'fxg.PowerSneakA' }),
      cmd('fxg.CmdGpsA', 'specialPower', { specialPower: 'fxg.PowerGpsA', options: ['needTargetPos'] }),
    ],
    crates: [
      ...(base.crates ?? []),
      // KilledByType = SALVAGER, KillerScience = SCIENCE_GLA, CreationChance 1.0 (the stock SalvageCrateData)
      { id: 'fxg.SalvageCrateData', creationChance: 1, veterancyLevel: null, killedByType: ['salvager'], killerScience: 'fxg.SCIENCE_Gla', ownedByMaker: false, crates: [{ object: 'fxg.SalvageCrate', weight: 1 }] },
    ],
    objectCreationLists: [
      ...(base.objectCreationLists ?? []),
      { id: 'fxg.OclScud', steps: [{ kind: 'attack', numberOfShots: 9, weaponSlot: 'primary', deliveryDecalRadius: 200 }] },
      { id: 'fxg.OclSneakStart', steps: [oclStep(['fxg.SneakStart'])] },
      { id: 'fxg.OclSneakNet', steps: [oclStep(['fxg.SneakNet'])] },
      { id: 'fxg.OclGps', steps: [oclStep(['fxg.GpsMarkerA'])] },
    ],
  } as RulesetInput;
}

// ── the GLA powers that already work, as synthetic twins: Rebel Ambush 1-3, Emergency Repair 1-3, the Radar Van Scan, the Anthrax Bomb, and the real-timer GPS Scrambler and Sneak Attack ─────
// Their modules were ported in Milestone 6b (power.spawn, createObject with a formation spread, autoHeal, dynamicShroudClearingRange, stealthDetector, deliverPayload); WP-A's job is that
// GLA's data drives them as the stock INI says: the numbers below are the INI's.
const containCoreA = {
  containMax: 6, allowInsideKindOf: ['projectile', 'infantry', 'parachute'], forbidInsideKindOf: [] as string[], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: false,
  damagePercentToUnits: 100, burnedDeathToUnits: false, exitDelayMs: 0, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false, doorOpenTimeMs: 0, exitBone: null, exitPaths: [] as unknown[],
};
const deliveryDataA = {
  deliveryDistance: 450, preOpenDistance: 0, maxAttempts: 1, dropDelayMs: 200, dropOffset: p3(0, 0, 0), dropVariance: p3(0, 0, 0), inheritTransportVelocity: false,
  exitPitchRateDegPerSec: 0, parachuteDirectly: false, visibleItemsDroppedPerInterval: 0, visibleNumBones: 0, visiblePayloadTemplateName: null, visiblePayloadWeaponTemplate: null,
  selfDestructObject: false, fireWeapon: false, diveStartDistance: 0, diveEndDistance: 0, strafingWeaponSlot: null, strafeLength: 0, putInContainer: null,
};
/** SUPERWEAPON_AnthraxBomb's step: the cargo plane, one bomb, DeliveryDistance 140, DropOffset z -10, no drop delay. */
const anthraxStep = {
  kind: 'deliverPayload', transport: 'fxg.CargoPlane', startAtPreferredHeight: true, startAtMaxSpeed: true, formationSize: 1, formationSpacing: 25, weaponConvergenceFactor: 0,
  weaponErrorRadius: 0, delayDeliveryMaxMs: 0, payload: [{ object: 'fxg.AnthraxBombA', count: 1 }], ...deliveryDataA, deliveryDistance: 140, dropDelayMs: 0, dropOffset: p3(0, 0, -10),
};
const ambushStep = (count: number) => oclStep(['fxg.Rebel'], { count, disposition: ['onGroundAligned'], spreadFormation: true, formation: { minDistanceA: 20, minDistanceB: 30, maxDistance: 400 } });
const marker = (id: string, extra: Partial<Obj>): Obj => ({
  id, kinds: ['immobile', 'noCollide', 'unattackable'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], ...extra,
} as Obj);
const repairMarker = (level: number, amount: number): Obj => marker(`fxg.RepairMarker${level}`, {
  components: [
    body('body.immortal', 1),
    { key: 'heal', type: 'autoHeal', config: { ...mux(), singleBurst: true, healingAmount: amount, healingDelayMs: 1, startHealingDelayMs: 0, radius: 100, affectsWholePlayer: false, skipSelfForHealing: false, requiredKindOf: ['vehicle'], forbiddenKindOf: [], initiallyActive: true } },
    { key: 'del', type: 'deletion', config: { minLifetimeMs: 100, maxLifetimeMs: 100 } },
    die,
  ],
});

function extendPowers(base: RulesetInput): RulesetInput {
  const objects: Obj[] = [
    // Rebel Ambush: SCIENCE_RebelAmbush1 gives 4 Rebels, 2 gives 8, 3 gives 16 (UpgradeOCL lists the highest first), Reload 240000 ms on a shared timer
    structure('fxg.AmbushCC', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxg.AmbushSet',
      components: [
        { key: 'ambush', type: 'power.spawn', config: { ...powerBase('fxg.PowerAmbush'), ocl: 'fxg.OclAmbush1', upgradeOcls: [{ science: 'fxg.SCIENCE_RebelAmbush3', ocl: 'fxg.OclAmbush3' }, { science: 'fxg.SCIENCE_RebelAmbush2', ocl: 'fxg.OclAmbush2' }], createLocation: 'createAtLocation', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    // Emergency Repair: the marker heals the vehicles within 100 of it once: 100 / 200 / 300 hit points by science level
    structure('fxg.RepairCC', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxg.RepairSet',
      components: [
        { key: 'repair', type: 'power.spawn', config: { ...powerBase('fxg.PowerRepairA'), ocl: 'fxg.OclRepair1', upgradeOcls: [{ science: 'fxg.SCIENCE_EmergencyRepair3', ocl: 'fxg.OclRepair3' }, { science: 'fxg.SCIENCE_EmergencyRepair2', ocl: 'fxg.OclRepair2' }], createLocation: 'createAtLocation', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    repairMarker(1, 100), repairMarker(2, 200), repairMarker(3, 300),
    // the Radar Van: its Scan starts paused and the Radar Van Scan upgrade starts the timer (Reload 30000 ms); the ping lives 10000 ms, shrinks after 7500 ms over 2500 ms, and detects
    mobile('fxg.RadarVan', 200, 'fx.TreadLoco', {
      commandSet: 'fxg.RadarSet',
      components: [
        // (the stock van has no SpecialPowerCreate: the module's own constructor starts the timer, paused, and the upgrade unpauses it once)
        { key: 'scan', type: 'power.spawn', config: { ...powerBase('fxg.PowerRadarScan'), startsPaused: true, ocl: 'fxg.OclRadarScan', upgradeOcls: [], createLocation: 'createAtLocation', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'unpause', type: 'upgrade.unpausePower', config: { ...mux(['fxg.Upgrade_RadarVanScan']), specialPower: 'fxg.PowerRadarScan' } },
      ],
    }),
    marker('fxg.RadarPing', {
      kinds: ['immobile', 'noCollide', 'unattackable', 'inert'], vision: { range: 150, shroudClearRange: 150 },
      components: [
        body('body.immortal', 1),
        { key: 'range', type: 'dynamicShroudClearingRange', config: { finalVision: 0, changeIntervalMs: 50, shrinkDelayMs: 7500, shrinkTimeMs: 2500, growDelayMs: 0, growTimeMs: 0, growIntervalMs: 0 } },
        { key: 'del', type: 'deletion', config: { minLifetimeMs: 10000, maxLifetimeMs: 10000 } },
        { key: 'detector', type: 'stealthDetector', config: { ...mux(), detectionRateMs: 500, detectionRange: 0, canDetectWhileGarrisoned: false, canDetectWhileContained: false, extraRequiredKindOf: [], extraForbiddenKindOf: [], initiallyDisabled: false } },
        die,
      ],
    }),
    // the Anthrax Bomb: a cargo plane delivers one bomb at DeliveryDistance 140; the bomb falls and dies 40 above the ground, firing AnthraxBombWeapon (200, radius 100, explosion)
    structure('fxg.AnthraxCC', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxg.AnthraxSet',
      components: [
        { key: 'anthrax', type: 'power.spawn', config: { ...powerBase('fxg.PowerAnthrax'), ocl: 'fxg.OclAnthrax', upgradeOcls: [], createLocation: 'createAtEdgeNearTarget', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    mobile('fxg.CargoPlane', 1000, 'fxg.PlaneLoco', {
      kinds: ['aircraft', 'selectable'], geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 }, transportSlots: 0, locomotorSets: [{ set: 'normal', refs: ['fxg.PlaneLoco'] }],
      components: [
        { key: 'contain', type: 'container.transport', config: { ...containCoreA, initialPayload: null, armedRidersUpgradeMyWeaponSet: false, healthRegenPercentPerSec: 0 } },
        { key: 'ai', type: 'ai.deliverPayload', config: { ...aiPassive, doorDelayMs: 0, ...deliveryDataA, deliveryDistance: 150 } },
        { key: 'done', type: 'death.powerCompletion', config: { ...dieFilter, specialPower: 'fxg.PowerAnthrax' } },
      ],
    }),
    mobile('fxg.AnthraxBombA', 100, 'fxg.PlaneLoco', {
      kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 3, minorRadius: 3, height: 3 }, transportSlots: 1, locomotorSets: [],
      components: [
        { key: 'height', type: 'heightDie', config: { targetHeight: 40, targetHeightIncludesStructures: false, onlyWhenMovingDown: false, destroyAttachedParticlesAtHeight: -1, snapToGroundOnDeath: false, initialDelayMs: 0 } },
        { key: 'blast', type: 'death.fireWeapon', config: { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, ...dieFilter, deathWeapon: 'fxg.AnthraxBombWeapon', startsActive: true } },
        { key: 'done', type: 'death.powerCompletion', config: { ...dieFilter, specialPower: 'fxg.PowerAnthrax' } },
      ],
    }),
    // the GPS Scrambler and the Sneak Attack on their real timers (shared-synced, Reload 240000 / 150000 ms, a science each)
    structure('fxg.GpsCCReal', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxg.GpsRealSet',
      components: [
        { key: 'gps', type: 'power.spawn', config: { ...powerBase('fxg.PowerGpsReal'), ocl: 'fxg.OclGps', upgradeOcls: [], createLocation: 'createAtLocation', referenceObject: null, adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
    structure('fxg.SneakCCReal', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxg.SneakRealSet',
      components: [
        { key: 'sneak', type: 'power.spawn', config: { ...powerBase('fxg.PowerSneakReal'), ocl: 'fxg.OclSneakStart', upgradeOcls: [], createLocation: 'createAtLocation', referenceObject: 'fxg.SneakNet', adjustPositionToPassable: false } },
        { key: 'create', type: 'onCreate.specialPower', config: {} },
      ],
    }),
  ];
  return {
    ...base,
    objects: [...(base.objects ?? []), ...objects],
    weapons: [
      ...(base.weapons ?? []),
      { id: 'fxg.AnthraxBombWeapon', damage: { primary: 200, primaryRadius: 100, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'exploded' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 99999, delayBetweenShotsMs: { min: 0, max: 0 }, clipSize: 1, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    locomotors: [
      ...(base.locomotors ?? []),
      { id: 'fxg.PlaneLoco', surfaces: ['air'], speed: 300, acceleration: 3600, braking: 3600, lift: 300, turnRateDegPerSec: 360, preferredHeight: 100, appearance: 'hover', zAxis: 'surfaceRelativeHeight', apply2DFrictionWhenAirborne: true },
    ],
    upgrades: [...(base.upgrades ?? []), { id: 'fxg.Upgrade_RadarVanScan', type: 'object', cost: { money: 0, buildTimeSec: 1 } }],
    sciences: [
      ...(base.sciences ?? []),
      ...['fxg.SCIENCE_RebelAmbush1', 'fxg.SCIENCE_RebelAmbush2', 'fxg.SCIENCE_RebelAmbush3', 'fxg.SCIENCE_EmergencyRepair1', 'fxg.SCIENCE_EmergencyRepair2', 'fxg.SCIENCE_EmergencyRepair3', 'fxg.SCIENCE_AnthraxBomb',
        'fxg.SCIENCE_GPSScrambler', 'fxg.SCIENCE_SneakAttack'].map((id) => ({ id, prerequisites: [] as string[], purchaseCost: 1, grantable: true })),
    ],
    specialPowers: [
      ...(base.specialPowers ?? []),
      power('fxg.PowerAmbush', 240000, { requiredScience: 'fxg.SCIENCE_RebelAmbush1', sharedSyncedTimer: true, shortcutPower: true, radiusCursorRadius: 50 }),
      power('fxg.PowerRepairA', 240000, { requiredScience: 'fxg.SCIENCE_EmergencyRepair1', sharedSyncedTimer: true, shortcutPower: true, radiusCursorRadius: 100 }),
      power('fxg.PowerRadarScan', 30000, { radiusCursorRadius: 150, shortcutPower: true }),
      power('fxg.PowerAnthrax', 360000, { requiredScience: 'fxg.SCIENCE_AnthraxBomb', sharedSyncedTimer: true, shortcutPower: true, radiusCursorRadius: 200 }),
      power('fxg.PowerGpsReal', 240000, { requiredScience: 'fxg.SCIENCE_GPSScrambler', sharedSyncedTimer: true, shortcutPower: true, radiusCursorRadius: 100 }),
      power('fxg.PowerSneakReal', 150000, { requiredScience: 'fxg.SCIENCE_SneakAttack', sharedSyncedTimer: true, shortcutPower: true, radiusCursorRadius: 50 }),
    ],
    commandSets: [
      ...(base.commandSets ?? []),
      { id: 'fxg.AmbushSet', slots: [{ slot: 1, command: 'fxg.CmdAmbush' }] },
      { id: 'fxg.RepairSet', slots: [{ slot: 1, command: 'fxg.CmdRepairA' }] },
      { id: 'fxg.RadarSet', slots: [{ slot: 1, command: 'fxg.CmdRadarScan' }] },
      { id: 'fxg.AnthraxSet', slots: [{ slot: 1, command: 'fxg.CmdAnthrax' }] },
      { id: 'fxg.GpsRealSet', slots: [{ slot: 1, command: 'fxg.CmdGpsReal' }] },
      { id: 'fxg.SneakRealSet', slots: [{ slot: 1, command: 'fxg.CmdSneakReal' }] },
    ],
    commands: [
      ...(base.commands ?? []),
      cmd('fxg.CmdAmbush', 'specialPower', { specialPower: 'fxg.PowerAmbush', sciences: ['fxg.SCIENCE_RebelAmbush1'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fxg.CmdRepairA', 'specialPower', { specialPower: 'fxg.PowerRepairA', sciences: ['fxg.SCIENCE_EmergencyRepair1'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fxg.CmdRadarScan', 'specialPower', { specialPower: 'fxg.PowerRadarScan', options: ['needTargetPos'] }),
      cmd('fxg.CmdAnthrax', 'specialPower', { specialPower: 'fxg.PowerAnthrax', sciences: ['fxg.SCIENCE_AnthraxBomb'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fxg.CmdGpsReal', 'specialPower', { specialPower: 'fxg.PowerGpsReal', sciences: ['fxg.SCIENCE_GPSScrambler'], options: ['needTargetPos', 'needSpecialPowerScience'] }),
      cmd('fxg.CmdSneakReal', 'specialPowerConstruct', { object: 'fxg.SneakStart', specialPower: 'fxg.PowerSneakReal', sciences: ['fxg.SCIENCE_SneakAttack'], options: ['needSpecialPowerScience'] }),
    ],
    objectCreationLists: [
      ...(base.objectCreationLists ?? []),
      { id: 'fxg.OclAmbush1', steps: [ambushStep(4)] },
      { id: 'fxg.OclAmbush2', steps: [ambushStep(8)] },
      { id: 'fxg.OclAmbush3', steps: [ambushStep(16)] },
      { id: 'fxg.OclRepair1', steps: [oclStep(['fxg.RepairMarker1'], { disposition: ['onGroundAligned'] })] },
      { id: 'fxg.OclRepair2', steps: [oclStep(['fxg.RepairMarker2'], { disposition: ['onGroundAligned'] })] },
      { id: 'fxg.OclRepair3', steps: [oclStep(['fxg.RepairMarker3'], { disposition: ['onGroundAligned'] })] },
      { id: 'fxg.OclRadarScan', steps: [oclStep(['fxg.RadarPing'], { disposition: ['onGroundAligned'] })] },
      { id: 'fxg.OclAnthrax', steps: [anthraxStep] },
    ],
  } as RulesetInput;
}

/** `fixture:glaA`'s additions to the phase 0 ruleset: the economy, holes, salvage, fakes, bounty, spawn points, trap, Scud, Sneak Attack and GPS (core) and the twins of the powers that already work (powers). */
export function extendWithA(base: RulesetInput): RulesetInput {
  return extendPowers(extendCore(base));
}
