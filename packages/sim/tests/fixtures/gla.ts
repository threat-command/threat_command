// `fixture:gla`: the synthetic GLA milestone ruleset (plan section 8 item 7), the workers, holes, tunnels and deception counterpart of `fixture:m6b`. Literal values chosen by hand, never read
// from Zero Hour data. Ids start `fxg.`. It spreads `fixture:base` (never edits it) and ADDS; component configs of the new types follow the gen.rules/5 descriptors of
// packages/packs/src/simComponentsV5.ts, and `tests/fixtures/gla.test.ts` validates every config against its descriptor, so a work package that refines a descriptor sees the fixture fail first.
// Each work package adds the templates its own tests need in tests/fixtures/gla{A,B,C,D}.ts (spread this ruleset, never edit it).
//
// Owners of the templates (who extends them):
//   A  fxg.Worker, fxg.Stash (+ fx.SupplyDock for a supply source), fxg.Barracks + fxg.HoleBarracks, fxg.Salvager + fxg.SalvageCrate, fxg.FakeBarracks + fxg.RealBarracks, fxg.GlaCC (Sneak Attack),
//      fxg.TunnelStart / fxg.Tunnel (the tunnel stand-ins are tests/fixtures/glaTest.ts)
//   B  fxg.TunnelA, fxg.TunnelB (stand-in `fxg.tunnel`), fxg.Bike, fxg.Bus, fxg.Nexus + fxg.MobMember, fxg.Sniper + fxg.SnipeGun, fxg.Technical (+ three chassis; P0 build variations)
//   C  fxg.BombTruck (stand-in disguise) + fx.Tank (the enemy vehicle), fxg.Trapped (booby-trappable building), fxg.Hijacker, fxg.Saboteur, fxg.Terrorist (stand-in `fxg.infiltrate`)
//   D  the fixture AI plan (the nine new script kinds)
// The stand-in test modules (`fxg.sneak`, `fxg.tunnel`, `fxg.infiltrate`, `fxg.disguise`, `fxg.rider`) are in tests/fixtures/glaTest.ts: they stand in for the work packages' real modules
// so the phase 0 seams (the tunnel network, enter-and-collide, specialPowerConstruct, power sabotage, the perception function, the scenario checks) are exercised end to end.

import type { RulesetInput } from '../../src';
import { baseRuleset } from './base';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const dieFilter = {
  deathTypes: ['normal', 'none', 'crushed', 'burned', 'exploded', 'poisoned', 'toppled', 'flooded', 'suicided', 'lasered', 'detonated', 'splatted', 'poisonedBeta', 'poisonedGamma'],
  veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [] as string[], requiredStatus: [] as string[],
};
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const aiCommon = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const containCore = {
  containMax: 5, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [] as string[], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: false, damagePercentToUnits: 100,
  burnedDeathToUnits: false, exitDelayMs: 250, numberOfExitPaths: 1, passengersAllowedToFire: false, passengersInTurret: false, doorOpenTimeMs: 0, exitBone: null, exitPaths: [],
};
const crateCommon = { forbidOwnerPlayer: false, buildingPickup: true, humanOnly: false, pickupScience: null, requiredKindOf: [] as string[], forbiddenKindOf: [] as string[] };
const transportKeys = {
  goAggressiveOnExit: true, delayExitInAir: false, weaponBonusPassedToPassengers: false, scatterNearbyOnExit: false, orientLikeContainerOnExit: false, keepContainerVelocityOnExit: false,
  exitPitchRateDegPerSec: 0, destroyRidersWhoAreNotFreeToExit: false,
};

// ── the gen.rules/5 configs, by hand ───────────────────────────────────────────────────────
export const workerConfig = {
  ...aiCommon, repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150, maxBoxes: 1, supplyCenterActionDelayMs: 150, supplyWarehouseActionDelayMs: 150,
  supplyWarehouseScanDistance: 700, upgradedSupplyBoost: 0,
};
export const deathRebuildHoleConfig = { ...dieFilter, holeName: 'fxg.HoleBarracks', holeMaxHealth: 500 };
export const rebuildHoleConfig = { workerObjectName: 'fxg.Worker', workerRespawnDelayMs: 20000, holeHealthRegenPercentPerSecond: 0.5 };
export const replaceObjectConfig = { ...mux(['fxg.UpgradeBecomeReal']), replaceObject: 'fxg.RealBarracks' };
export const salvageConfig = { ...crateCommon, forbiddenKindOf: ['projectile'], weaponChancePercent: 100, levelChancePercent: 25, moneyChancePercent: 75, minMoney: 25, maxMoney: 75 };
export const cashBountyConfig = { specialPower: 'fxg.PowerBounty1', bountyPercent: 5 };
export const spawnPointConfig = { spawnPointBoneName: 'SpawnPoint', spawnPoints: [p3(20, 0), p3(-20, 0), p3(0, 20)] };
export const demoTrapConfig = {
  defaultProximityMode: true, detonationWeaponSlot: 'primary', proximityModeWeaponSlot: 'secondary', manualModeWeaponSlot: 'tertiary', triggerDetonationRange: 40,
  ignoreTargetTypes: ['projectile'], scanRateMs: 200, autoDetonationWithFriendsInvolved: true, detonationWeapon: null, detonateWhenKilled: true,
};
export const grantStealthConfig = { startRadius: 20, finalRadius: 100, radiusGrowRate: 10, kindOf: ['vehicle', 'infantry'] };
export const tunnelConfig = { ...containCore, containMax: 0, allowInsideKindOf: [] as string[], timeForFullHealMs: 5000 };
export const riderChangeConfig = {
  ...containCore, containMax: 1, initialPayload: { object: 'fxg.Rebel', count: 1 }, armedRidersUpgradeMyWeaponSet: false, healthRegenPercentPerSec: 0, ...transportKeys,
  riders: [
    { index: 2, template: 'fxg.Rebel', modelCondition: 'rider2', weaponSetFlag: 'weaponRider2', status: 'rider2', commandSet: null, locomotorSet: 'normal' },
    { index: 5, template: 'fxg.Terrorist', modelCondition: 'rider5', weaponSetFlag: 'weaponRider5', status: 'rider5', commandSet: null, locomotorSet: 'sluggish' },
  ],
  scuttleDelayMs: 1500, scuttleStatus: 'toppled',
};
export const undeadConfig = { maxHealth: 400, initialHealth: 400, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0, secondLifeMaxHealth: 650 };
export const battleBusConfig = {
  ...dieFilter, probabilityModifier: 5, modifierBonusPerOverkillPercent: 20, destructionDelayMs: 0, destructionDelayVarianceMs: 200, throwForce: 100, percentDamageToPassengers: 50,
  emptyHulkDestructionDelayMs: 1000, oclStartUndeath: null, oclHitGround: null, oclFinal: null,
};
export const mobMemberConfig = { mustCatchUpRadius: 40, noNeedToCatchUpRadius: 15, squirrelliness: 0.05, catchUpCrisisBailTimeMs: 1000 };
export const spawnAfterCooldownConfig = { ...mux(), weaponSlot: 'secondary', ocl: null, minShotsToCreateOcl: 4, oclLifetimePerSecondMs: 10000, oclLifetimeMaxCapMs: 180000 };
export const transportV5Config = {
  ...containCore, containMax: 5, initialPayload: null, armedRidersUpgradeMyWeaponSet: false, healthRegenPercentPerSec: 0, ...transportKeys,
};
export const hijackerConfig = { parachuteName: null };

/** A structure of the fixture: box footprint, base armour, `placedByPlayer`. */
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

/** A vehicle or infantry of the fixture: base armour, treads or legs. */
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

const infantry = (id: string, extra: Partial<Obj>): Obj =>
  mobile(id, 100, 'fx.LegsLoco', { kinds: ['infantry', 'canAttack'], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }], ...extra });

const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
const power = (id: string, reloadMs: number, extra: Record<string, unknown> = {}) => ({
  id, power: id.replace('fxg.', ''), reloadMs, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0,
  radiusCursorRadius: 0, shortcutPower: false, ...extra,
});

/** gen.rules/4 gives `ai.chinook` the combat-drop fields; fixture:base predates them, so its supply Chinook gets the fixture values (as `fixture:m6b` does). */
const dropFields = { numRopes: 4, perRopeDelayMinMs: 100, perRopeDelayMaxMs: 300, ropeFinalHeight: 0, rappelSpeed: 40, minDropHeight: 30 };
const withDropFields = (o: Obj): Obj => ({ ...o, components: o.components?.map((c) => (c.type === 'ai.chinook' ? { ...c, config: { ...(c.config as object), ...dropFields } } : c)) });

export function glaRuleset(): RulesetInput {
  const base = baseRuleset();
  const chassis = (id: string, hp: number): Obj => mobile(id, hp, 'fx.TreadLoco', { kinds: ['vehicle', 'canAttack'], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }], components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }] });
  const objects: Obj[] = [
    // ── P0: build variations (the Technical) ──
    { ...chassis('fxg.Technical', 100), buildVariations: ['fxg.TechnicalOne', 'fxg.TechnicalTwo', 'fxg.TechnicalThree'], cost: { money: 500, buildTimeSec: 5, refund: 0 } },
    chassis('fxg.TechnicalOne', 110), chassis('fxg.TechnicalTwo', 120), chassis('fxg.TechnicalThree', 130),
    // ── P0: the Sneak Attack (specialPowerConstruct); the command centre carries the stand-in module ──
    structure('fxg.GlaCC', 1000, {
      kinds: ['commandCenter'], commandSet: 'fxg.GlaCCSet',
      components: [{ key: 'sneak', type: 'fxg.sneak', config: { power: 'fxg.PowerSneak', startObject: 'fxg.TunnelStart' } }],
    }),
    structure('fxg.TunnelStart', 200, { geometry: { shape: 'box', majorRadius: 10, minorRadius: 10, height: 10 } }),
    // ── P0: the tunnel network (two tunnels; the stand-in module delegates to the player's tracker) ──
    structure('fxg.TunnelA', 300, { geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 10 }, components: [{ key: 'tunnel', type: 'fxg.tunnel', config: { healFrames: 150 } }] }),
    structure('fxg.TunnelB', 300, { geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 10 }, components: [{ key: 'tunnel', type: 'fxg.tunnel', config: { healFrames: 150 } }] }),
    // ── passengers / test units ──
    infantry('fxg.Rebel', { components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }, { key: 'u.weapon', type: 'upgrade.weaponSet', config: mux(['fxg.UpgradeRebel']) }, { key: 'u.armor', type: 'upgrade.armorSet', config: mux(['fxg.UpgradeRebel']) }] }),
    infantry('fxg.Terrorist', { components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }, { key: 'infiltrate', type: 'fxg.infiltrate', config: { kind: 'carBomb', effect: 'carBomb' } }], commandSet: 'fxg.TerroristSet' }),
    infantry('fxg.Hijacker', { components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }, { key: 'infiltrate', type: 'fxg.infiltrate', config: { kind: 'hijack', effect: 'hijack' } }], commandSet: 'fxg.HijackerSet' }),
    infantry('fxg.Saboteur', { components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }, { key: 'infiltrate', type: 'fxg.infiltrate', config: { kind: 'sabotage', effect: 'power' } }], commandSet: 'fxg.SaboteurSet' }),
    // ── P0: deception (the stand-in disguise slot); the enemy vehicle is fx.Tank ──
    mobile('fxg.BombTruck', 150, 'fx.TreadLoco', { components: [{ key: 'disguise', type: 'fxg.disguise', config: { asTemplate: 'fx.Tank', asPlayer: 2, afterTicks: 60 } }] }),
    mobile('fxg.Bike', 120, 'fx.TreadLoco', { components: [{ key: 'rider', type: 'fxg.rider', config: { rider: 'fxg.Rebel' } }] }),
    structure('fxg.Trapped', 300, {}),
    // an unarmed `powered` building that consumes 2: it goes dark in a brown-out
    structure('fxg.Radio', 300, { kinds: ['powered'], energy: { production: -2, bonus: 0 } }),
    // ── A: workers, holes, salvage, fakes ──
    mobile('fxg.Worker', 60, 'fx.LegsLoco', { kinds: ['infantry', 'dozer', 'harvester'], components: [{ key: 'ai', type: 'ai.worker', config: workerConfig }] }),
    structure('fxg.Stash', 500, {
      cost: { money: 500, buildTimeSec: 10, refund: 0 }, buildable: 'yes',
      components: [
        { key: 'dock', type: 'dock.supplyCenter', config: { numberApproachPositions: 2, allowsPassthrough: false, geometry: { start: p3(-40, 0), action: p3(0, 0), end: p3(40, 0), waiting: [p3(-60, 20), p3(-60, -20)] }, grantTemporaryStealthMs: 0 } },
        { key: 'create', type: 'onCreate.supplyCenter', config: {} },
      ],
    }),
    structure('fxg.Barracks', 700, {
      cost: { money: 600, buildTimeSec: 10, refund: 0 }, buildable: 'yes', isPrerequisite: true,
      components: [{ key: 'hole', type: 'death.rebuildHole', config: deathRebuildHoleConfig }],
    }),
    structure('fxg.HoleBarracks', 500, { geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 5 }, components: [{ key: 'rebuild', type: 'rebuildHole', config: rebuildHoleConfig }] }),
    mobile('fxg.Salvager', 120, 'fx.TreadLoco', { kinds: ['vehicle', 'canAttack', 'salvager'], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }], components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }] }),
    { id: 'fxg.SalvageCrate', kinds: ['crate'], geometry: { shape: 'box', majorRadius: 6, minorRadius: 6, height: 6 }, components: [{ key: 'crate', type: 'crate.salvage', config: salvageConfig }] },
    structure('fxg.FakeBarracks', 300, { cost: { money: 125, buildTimeSec: 5, refund: 0 }, buildable: 'yes', components: [{ key: 'real', type: 'upgrade.replaceObject', config: replaceObjectConfig }] }),
    structure('fxg.RealBarracks', 700, { cost: { money: 600, buildTimeSec: 10, refund: 0 } }),
    structure('fxg.Bounty', 600, { kinds: ['commandCenter'], components: [{ key: 'bounty', type: 'power.cashBounty', config: cashBountyConfig }] }),
    structure('fxg.Stinger', 400, { components: [{ key: 'exit', type: 'productionExit.spawnPoint', config: spawnPointConfig }] }),
    structure('fxg.DemoTrap', 100, { geometry: { shape: 'box', majorRadius: 8, minorRadius: 8, height: 8 }, components: [{ key: 'trap', type: 'demoTrap', config: demoTrapConfig }] }),
    { id: 'fxg.GpsMarker', kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, components: [{ key: 'grant', type: 'grantStealth', config: grantStealthConfig }] },
    // ── B: containers, riders, transports ──
    { ...mobile('fxg.RealBike', 120, 'fx.TreadLoco', { components: [{ key: 'ride', type: 'container.riderChange', config: riderChangeConfig }] }) },
    { ...mobile('fxg.Bus', 400, 'fx.TreadLoco', {
      components: [
        { key: 'ai', type: 'ai.transport', config: aiCommon },
        { key: 'ride', type: 'container.transport', config: transportV5Config },
        { key: 'undead', type: 'body.undead', config: undeadConfig },
        { key: 'busdie', type: 'slowDeath.battleBus', config: battleBusConfig },
      ],
    }) },
    structure('fxg.RealTunnel', 300, { components: [{ key: 'tunnel', type: 'container.tunnel', config: tunnelConfig }] }),
    mobile('fxg.MobMember', 60, 'fx.LegsLoco', { kinds: ['infantry', 'canAttack'], components: [{ key: 'mob', type: 'mobMemberSlaved', config: mobMemberConfig }] }),
    mobile('fxg.ToxinTruck', 120, 'fx.TreadLoco', { components: [{ key: 'puddle', type: 'spawnAfterCooldown', config: spawnAfterCooldownConfig }] }),
    infantry('fxg.Sniper', { weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxg.SnipeGun' }] }], components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }] }),
    // ── C: the real infiltrate modules (inert in phase 0) ──
    infantry('fxg.RealHijacker', { components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }, { key: 'hijacker', type: 'hijacker', config: hijackerConfig }, { key: 'hijack', type: 'infiltrate.hijack', config: { ...crateCommon, requiredKindOf: ['vehicle'] } }] }),
    infantry('fxg.RealSaboteur', {
      components: [
        { key: 'ai', type: 'ai.basic', config: aiCommon },
        { key: 'power', type: 'infiltrate.powerPlant', config: { ...crateCommon, sabotagePowerDurationMs: 30000 } },
        { key: 'supply', type: 'infiltrate.supplyCenter', config: { ...crateCommon, stealCashAmount: 1000 } },
        { key: 'factory', type: 'infiltrate.militaryFactory', config: { ...crateCommon, sabotageDurationMs: 30000 } },
        { key: 'cc', type: 'infiltrate.commandCenter', config: crateCommon },
        { key: 'super', type: 'infiltrate.superweapon', config: crateCommon },
        { key: 'net', type: 'infiltrate.internetCenter', config: { ...crateCommon, sabotageDurationMs: 15000 } },
        { key: 'fake', type: 'infiltrate.fakeBuilding', config: crateCommon },
      ],
    }),
    infantry('fxg.RealTerrorist', { components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }, { key: 'bomb', type: 'infiltrate.carBomb', config: { ...crateCommon, requiredKindOf: ['vehicle'] } }] }),
  ];
  return {
    ...base,
    objects: [...base.objects.map(withDropFields), ...objects],
    weapons: [
      ...(base.weapons ?? []),
      { id: 'fxg.SnipeGun', damage: { primary: 1, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'killPilot', deathType: 'normal' }, range: 200, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    upgrades: [
      ...(base.upgrades ?? []),
      { id: 'fxg.UpgradeBecomeReal', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
      { id: 'fxg.UpgradeRebel', type: 'object', cost: { money: 0, buildTimeSec: 1 } },
    ],
    sciences: [...(base.sciences ?? []), { id: 'fxg.SCIENCE_Gla', prerequisites: [], purchaseCost: 0, grantable: false }],
    specialPowers: [
      power('fxg.PowerSneak', 3000, { requiredScience: null, radiusCursorRadius: 0 }),
      power('fxg.PowerBounty1', 0),
    ],
    commandSets: [
      ...(base.commandSets ?? []),
      { id: 'fxg.GlaCCSet', slots: [{ slot: 1, command: 'fxg.CmdSneak' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fxg.HijackerSet', slots: [{ slot: 1, command: 'fxg.CmdHijack' }] },
      { id: 'fxg.SaboteurSet', slots: [{ slot: 1, command: 'fxg.CmdSabotage' }] },
      { id: 'fxg.TerroristSet', slots: [{ slot: 1, command: 'fxg.CmdCarBomb' }] },
      { id: 'fxg.Shortcut', slots: [{ slot: 1, command: 'fxg.CmdSneakShortcut' }] },
    ],
    commands: [
      ...(base.commands ?? []),
      cmd('fxg.CmdSneak', 'specialPowerConstruct', { object: 'fxg.TunnelStart', specialPower: 'fxg.PowerSneak', options: [] }),
      cmd('fxg.CmdSneakShortcut', 'specialPowerConstructFromShortcut', { object: 'fxg.TunnelStart', specialPower: 'fxg.PowerSneak', options: [] }),
      cmd('fxg.CmdHijack', 'hijackVehicle', { options: ['needTargetEnemyObject', 'okForMultiSelect', 'contextModeCommand'] }),
      cmd('fxg.CmdCarBomb', 'convertToCarBomb', { options: ['needTargetNeutralObject', 'needTargetAllyObject', 'okForMultiSelect', 'contextModeCommand'] }),
      cmd('fxg.CmdSabotage', 'sabotageBuilding', { options: ['needTargetEnemyObject', 'okForMultiSelect', 'contextModeCommand'] }),
    ],
    factions: [
      {
        id: 'fx.FactionUsa', side: 'fx.usa', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [],
        purchaseScienceSets: [], powerShortcutSet: null,
      },
      {
        id: 'fxg.FactionGla', side: 'fx.gla', playable: true, startMoney: 0, startingBuilding: 'fxg.GlaCC', startingUnits: ['fxg.Worker'], intrinsicSciences: ['fxg.SCIENCE_Gla'],
        purchaseScienceSets: [], powerShortcutSet: 'fxg.Shortcut',
      },
    ],
    // gen.rules/5 game data: the tunnel capacity (stock 10); the rest is fixture:base's
    gameData: { ...(base.gameData ?? {}), maxTunnelCapacity: 10 },
    // The fixture AI plan: one script per new kind (plan 8 item 7), literal and tiny. The layouts are the contract (docs/formats/ruleset-v5.md "Skirmish AI vocabulary"). WP-C's sim kinds and
    // WP-D's vocabulary rows implement them; in phase 0 they are unsupported and reported once.
    skirmishAi: [{
      id: 'fxg.FactionGla',
      sideInfo: { gatherers: { easy: 1, normal: 1, hard: 1 }, baseDefense: null, skillSets: [] },
      buildList: [],
      teams: [{
        name: 'teamTunnel', units: [{ template: 'fxg.Rebel', min: 1, max: 1 }], priority: 1, successIncrease: 1, failureDecrease: 1, maxInstances: 1, productionCondition: null,
        onCreate: null, genericHooks: [], initialIdleFrames: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0,
        onDestroyed: null, onIdle: null, enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: false, destroyedThreshold: 0, singleton: false,
      }],
      scripts: ([
        ai('Triggered', [[{ kind: 'playerTriggeredSpecialPower', args: [{ player: 'this' }, 'fxg.PowerSneak'] }]], [{ kind: 'teamIncreasePriority', args: [{ team: { named: 'teamTunnel' } }] }]),
        ai('Completed', [[{ kind: 'playerCompletedSpecialPower', args: [{ player: 'this' }, 'fxg.PowerSneak'] }]], [{ kind: 'teamGuardInTunnelNetwork', args: [{ team: { named: 'teamTunnel' } }] }]),
        ai('Entered', [[{ kind: 'teamEnteredAreaEntirely', args: [{ team: { named: 'teamTunnel' } }, { area: 'myInner' }, 3] }]], [{ kind: 'setRandomTimer', args: ['timerA', 30, 60] }]),
        ai('Status', [[{ kind: 'teamSomeHaveObjectStatus', args: [{ team: { named: 'teamTunnel' } }, 'stealthed'] }]], [{ kind: 'setRandomMsecTimer', args: ['timerB', 30, 60] }]),
        ai('Build nearest', [[{ kind: 'always', args: [] }]], [{ kind: 'aiBuildTypeNearestTeam', args: [{ player: 'this' }, 'fxg.Barracks', { team: { named: 'teamTunnel' } }] }]),
      ] as unknown) as never,
      objectLists: [],
      attackPrioritySets: [],
      unsupported: [],
    }],
  };
}

function ai(name: string, when: unknown[][], then: unknown[]): Record<string, unknown> {
  return { name, active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 1, when, then, otherwise: [] };
}
