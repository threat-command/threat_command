// Owner: WP-C (Milestone 6b). The templates WP-C's tests need beyond `fixture:m6b`, ADDED to it (never an edit of `m6b.ts`): spread the ruleset you are given and append.
// `m6bEngine.ts` applies `extendWithC` (kept as the identity so the phase 0 fixture tests, which pin the exact power list, stay valid); WP-C's own tests and scenarios use
// `fixture:m6bC` (`m6bCEngine.ts`): `m6bCRuleset()` = the phase 0 ruleset plus everything below, and `m6bCParts` = the engine parts plus `fxc.ability`, the stand-in for WP-A's `power.ability`.
//
// Contents (literal values chosen by hand; the specialAbility numbers are the Ranger's own from the INI: unpack 3,000 ms = 90 ticks, prepare 20,000 ms = 600 ticks, pack 2,000 ms = 60 ticks):
//   fxc.Capturer (capture power), fxc.Building (a neutral or enemy structure to capture), fxc.Hacker (building disable), fxc.Lotus (vehicle hack + cash steal), fxc.Burton (timed + remote charges),
//   fxc.Tank (a victim), fxc.Charge / fxc.RemoteCharge (sticky bombs), fxc.Missileer (laser-guided missiles).

import type { Component, ComponentFactory, PowerTarget, RulesetInput } from '../../src';
import { moduleKey } from '../../src/combat/slots';
import { containConfig } from './baseC';
import { slavedConfig } from './m6b';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const turretless = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const die = { key: 'die', type: 'death.destroy', config: {} };
const noSubdual = { subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 };
const body = (type: 'body.active' | 'body.structure', hp: number, extra: Record<string, unknown> = {}) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, ...noSubdual, ...extra } });

/** The stock `SpecialAbilityUpdate` defaults of EA (`SpecialAbilityUpdateModuleData`), overridden per template. */
export const abilityDefaults = {
  specialPower: null as string | null, startsPaused: false, scriptedSpecialPowerOnly: false, startAbilityRange: 10000000, preparationTimeMs: 0, specialObject: null as string | null, maxSpecialObjects: 1,
  specialObjectsPersistWhenOwnerDies: false, alwaysValidateSpecialObjects: false, specialObjectsPersistent: false, uniqueSpecialObjectTargets: false, unpackTimeMs: 0, packTimeMs: 0,
  skipPackingWithNoTarget: false, flipOwnerAfterUnpacking: false, fleeRangeAfterCompletion: 0, loseStealthOnTrigger: false, preTriggerUnstealthTimeMs: 0, abilityAbortRange: 10000000,
  persistentPrepTimeMs: 0, specialObjectAttachToBone: null as string | null, awardXpForTriggering: 0, effectDurationMs: 0, effectValue: 1, approachRequiresLos: false, needToFaceTarget: true,
  persistenceRequiresRecharge: false,
};
export const abilityConfig = (over: Partial<typeof abilityDefaults>) => ({ ...abilityDefaults, ...over });

const dieFilterAll = { deathTypes: ['normal', 'exploded', 'burned', 'crushed', 'poisoned', 'lasered', 'detonated', 'splatted'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [] };
const unit = (id: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
  ...extra,
  kinds: ['selectable', 'infantry', ...(extra.kinds ?? [])],
  components: [body('body.active', 100), { key: 'ai', type: 'ai.basic', config: turretless }, ...(extra.components ?? []), { key: 'physics', type: 'physics', config: {} }, die],
});

const building = (id: string, hp: number, extra: Partial<Obj> = {}): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 100 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const ability = (power: string) => ({ key: `power:${power}`, type: 'fxc.ability', config: { power } });

/** `fxc.ability`: stands in for WP-A's `power.ability` (EA `SpecialAbility`): it registers the power with the kernel and hands the intent to the object's special-power update modules. */
export const fxcAbilityFactory: ComponentFactory = {
  type: 'fxc.ability',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as { power: string };
    return {
      type: 'fxc.ability',
      key: moduleKey(obj, ctx, 'fxc.ability'),
      onCreate() {
        ctx.world.powers.register(obj, cfg.power, {
          initiate(target: PowerTarget) {
            obj.slots.specialPowerUpdate?.initiate(cfg.power, target);
          },
        }, { startsAttack: true, startsPaused: false, scriptOnly: false });
      },
      onBuildComplete() {
        ctx.world.powers.onSpecialPowerCreation(obj);
      },
      writeHash() {},
    };
  },
};
export const fxcFactories: readonly ComponentFactory[] = [fxcAbilityFactory];

const pdWeapon = (id: string, targets: string[]) => ({
  id, damage: { primary: 100, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'lasered' }, range: 100, minRange: 0, projectile: null, projectileSpeed: 999,
  delayBetweenShotsMs: { min: 200, max: 200 }, clipSize: 0, clipReloadMs: 0, targets, bonuses: [],
});
const cmd = (id: string, specialPower: string, options: string[]) => ({ id, action: 'specialPower', object: null, upgrade: null, specialPower, sciences: [], weaponSlot: null, options });
// every fixture power recharges in 100 ms = 3 ticks, so a scenario can order it from tick 10
const power = (id: string, token: string, reloadMs: number) => ({
  id, power: token, reloadMs, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false,
});

/** The identity at the phase 0 chain (see the header). */
export const extendWithC = (ruleset: RulesetInput): RulesetInput => ({ ...ruleset });

/** The phase 0 ruleset plus the WP-C templates. */
export function extendWithCUnits(ruleset: RulesetInput): RulesetInput {
  const objects: Obj[] = [
    // Rangers capture a building: 5 range, 3 s unpack, 20 s prepare, 2 s pack, 15 experience.
    unit('fxc.Capturer', {
      commandSet: 'fxc.SetCapturer',
      components: [
        ability('fxc.PowerCapture'),
        { key: 'cap', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerCapture', startAbilityRange: 5, unpackTimeMs: 3000, preparationTimeMs: 20000, packTimeMs: 2000, awardXpForTriggering: 15 }) },
      ],
    }),
    // The same capturer as a 2050 unit (the template prefix is what the sim keys 2050-only behaviour on): idled after its ability, where a Zero Hour unit stays parked.
    unit('u2050.FxcCapturer', {
      commandSet: 'fxc.SetCapturer',
      components: [
        ability('fxc.PowerCapture'),
        { key: 'cap', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerCapture', startAbilityRange: 5, unpackTimeMs: 3000, preparationTimeMs: 20000, packTimeMs: 2000, awardXpForTriggering: 15 }) },
      ],
    }),
    // The Black Lotus: three abilities, one per power; hacks last 15 s, the steal is 1,000.
    unit('fxc.Lotus', {
      commandSet: 'fxc.SetLotus',
      components: [
        ability('fxc.PowerLotusCapture'),
        { key: 'cap', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerLotusCapture', startAbilityRange: 150, unpackTimeMs: 6730, packTimeMs: 2800, preparationTimeMs: 6000, specialObject: 'fxc.Beam', awardXpForTriggering: 20 }) },
        ability('fxc.PowerLotusVehicle'),
        { key: 'veh', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerLotusVehicle', startAbilityRange: 150, unpackTimeMs: 2000, packTimeMs: 1000, preparationTimeMs: 2000, effectDurationMs: 15000, specialObject: 'fxc.Beam' }) },
        ability('fxc.PowerLotusCash'),
        { key: 'cash', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerLotusCash', startAbilityRange: 150, unpackTimeMs: 6730, packTimeMs: 5800, preparationTimeMs: 6000, effectValue: 1000, specialObject: 'fxc.Beam', awardXpForTriggering: 20 }) },
      ],
    }),
    // The Hacker's building disable: persistent, a 2 s disable renewed every 333 ms.
    unit('fxc.Hacker', {
      commandSet: 'fxc.SetHacker',
      components: [
        ability('fxc.PowerHackerDisable'),
        { key: 'hack', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerHackerDisable', startAbilityRange: 150, unpackTimeMs: 7300, packTimeMs: 5133, preparationTimeMs: 3000, persistentPrepTimeMs: 333, effectDurationMs: 2000, specialObject: 'fxc.Beam' }) },
        { key: 'hunt', type: 'commandButtonHunt', config: {} },
      ],
    }),
    // Colonel Burton: timed and remote charges (touch range, 5.5 s unpack, flee 100).
    unit('fxc.Burton', {
      commandSet: 'fxc.SetBurton',
      components: [
        ability('fxc.PowerTimed'),
        { key: 'timed', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerTimed', startAbilityRange: 0, unpackTimeMs: 5500, specialObject: 'fxc.TimedCharge', maxSpecialObjects: 10, specialObjectsPersistWhenOwnerDies: true, specialObjectsPersistent: true, uniqueSpecialObjectTargets: true, flipOwnerAfterUnpacking: true, fleeRangeAfterCompletion: 100 }) },
        ability('fxc.PowerRemote'),
        { key: 'remote', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerRemote', startAbilityRange: 0, unpackTimeMs: 5500, specialObject: 'fxc.RemoteCharge', maxSpecialObjects: 8, alwaysValidateSpecialObjects: true, specialObjectsPersistent: true, uniqueSpecialObjectTargets: true, skipPackingWithNoTarget: true, flipOwnerAfterUnpacking: true, fleeRangeAfterCompletion: 100 }) },
      ],
    }),
    // A tank to plant charges on.
    {
      id: 'fxc.Tank', kinds: ['selectable', 'vehicle'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], components: [body('body.active', 400), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    building('fxc.Building', 600),
    // The special objects: the laser (no behaviour of its own) and the two charges.
    { id: 'fxc.Beam', kinds: ['immobile'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, components: [body('body.structure', 1), die] },
    {
      id: 'fxc.TimedCharge', kinds: ['immobile'], geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.structure', 10),
        { key: 'sticky', type: 'stickyBomb', config: { offsetZ: 10, geometryBasedDamageWeapon: 'fxc.ChargeBlast' } },
        { key: 'life', type: 'lifetime', config: { minLifetimeMs: 10000, maxLifetimeMs: 10000 } },
        { key: 'boom', type: 'death.fireWeapon', config: { ...mux(), ...dieFilterAll, deathWeapon: 'fxc.ChargeBlast', startsActive: true } },
        die,
      ],
    },
    {
      id: 'fxc.RemoteCharge', kinds: ['immobile'], geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.structure', 10), { key: 'sticky', type: 'stickyBomb', config: { offsetZ: 10, geometryBasedDamageWeapon: 'fxc.ChargeBlast' } }, die],
    },
    // The Missile Defender: a rifle and a laser-guided missile.
    unit('fxc.Missileer', {
      kinds: ['canAttack'],
      commandSet: 'fxc.SetMissileer',
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }, { slot: 'secondary', ref: 'fxc.LaserMissile' }] }],
      components: [
        ability('fxc.PowerLaser'),
        { key: 'laser', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxc.PowerLaser', startAbilityRange: 200, abilityAbortRange: 250, preparationTimeMs: 1000, persistentPrepTimeMs: 500, specialObject: 'fxc.Beam', specialObjectAttachToBone: 'Muzzle01', needToFaceTarget: false }) },
      ],
    }),
    // ---- drones (docs/components/slaved.md): a tank with an upgrade that makes a drone, the drone, and the Operator whose spawn module keeps drones alive
    {
      id: 'fxc.Crusader', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }],
      components: [
        body('body.active', 400), { key: 'ai', type: 'ai.basic', config: turretless },
        { key: 'drones', type: 'upgrade.spawn', config: { ...mux(['fxc.UpgDrone']), ocl: 'fxc.OclDrone' } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    {
      id: 'fxc.Drone', kinds: ['selectable', 'drone'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fxc.DroneLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.DroneGun' }] }],
      components: [body('body.active', 100), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'slaved', type: 'slaved', config: { ...slavedConfig, repairRatePerSecond: 0 } }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    // A drone that mends its master: 30 per second, comes to weld when the master is below 60 percent
    {
      id: 'fxc.RepairDrone', kinds: ['selectable', 'drone'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fxc.DroneLoco'] }],
      components: [body('body.active', 100), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'slaved', type: 'slaved', config: { ...slavedConfig, repairRatePerSecond: 30, repairWhenBelowHealthPercent: 60 } }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    {
      id: 'fxc.Operator', kinds: ['selectable', 'infantry', 'canAttack'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
      components: [
        body('body.active', 180), { key: 'ai', type: 'ai.basic', config: turretless },
        // 2 drones, a new one 10 s (300 ticks) after a loss, 2 more once fxc.UpgSwarm is owned
        { key: 'spawn', type: 'spawn', config: { slavesHaveFreeWill: false, spawnedRequireSpawner: true, spawnNumber: 2, spawnReplaceDelayMs: 10000, spawnTemplates: ['fxc.Drone'], oneShot: false, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 2, spawnCountUpgrades: [{ upgrade: 'fxc.UpgSwarm', add: 2 }] } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    // The same Operator without the hook: the stock shape of the field (inert on stock data)
    {
      id: 'fxc.PlainOperator', kinds: ['selectable', 'infantry'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
      components: [
        body('body.active', 180), { key: 'ai', type: 'ai.basic', config: turretless },
        { key: 'spawn', type: 'spawn', config: { slavesHaveFreeWill: false, spawnedRequireSpawner: false, spawnNumber: 2, spawnReplaceDelayMs: 300, spawnTemplates: ['fxc.Drone'], oneShot: false, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 0 } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    // ---- point defence (docs/components/point-defense.md): the Avenger's laser shoots small missiles within 100, scanning 200 every 33 ticks (the Chinook's ScanRate); the Paladin's also takes infantry
    {
      id: 'fxc.Avenger', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.active', 300), { key: 'ai', type: 'ai.basic', config: turretless },
        { key: 'pd', type: 'pointDefenseLaser', config: { weapon: 'fxc.PdAir', primaryTargetTypes: ['smallMissile', 'ballisticMissile'], secondaryTargetTypes: [], scanRateMs: 1100, scanRange: 200, predictTargetVelocityFactor: 1 } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    {
      id: 'fxc.Paladin', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.active', 300), { key: 'ai', type: 'ai.basic', config: turretless },
        { key: 'pd', type: 'pointDefenseLaser', config: { weapon: 'fxc.PdAll', primaryTargetTypes: ['smallMissile', 'ballisticMissile'], secondaryTargetTypes: ['infantry'], scanRateMs: 1100, scanRange: 120, predictTargetVelocityFactor: 3 } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    // ---- subdual: a tank whose pool caps at 400, subdued from 200 (its max health), healing 50 every 30 ticks; and the ECM that fills it
    {
      id: 'fxc.SubdualTank', kinds: ['selectable', 'vehicle'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
      components: [body('body.active', 200, { subdualDamageCap: 400, subdualHealRateMs: 1000, subdualHealAmount: 50 }), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    {
      id: 'fxc.Ecm', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.Subduer' }] }],
      components: [body('body.active', 200), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    {
      id: 'fxc.Faerie', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.FaerieGun' }] }],
      components: [body('body.active', 200), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    {
      id: 'fxc.Gunner', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.Marksman' }] }],
      components: [body('body.active', 200), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    // ---- hazards (docs/components/hazards.md): poison 100 ms interval (3 ticks), 3,000 ms duration (90 ticks); a cleanup unit and the toxin it sweeps
    unit('fxc.Poisonable', { components: [{ key: 'poison', type: 'poisoned', config: { poisonDamageIntervalMs: 100, poisonDurationMs: 3000 } }] }),
    {
      id: 'fxc.Toxin', kinds: ['cleanupHazard', 'immobile'], geometry: { shape: 'sphere', majorRadius: 10, minorRadius: 10, height: 2 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.structure', 60), die],
    },
    {
      id: 'fxc.Hazmat', kinds: ['selectable', 'infantry', 'canAttack'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.CleanupGun' }] }],
      components: [body('body.active', 100), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'clean', type: 'cleanupHazard', config: { weaponSlot: 'primary', scanRateMs: 500, scanRange: 100 } }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    // ---- pilots (docs/components/pilots.md): a tank that ejects a pilot when destroyed on the ground; the pilot looks for a friendly vehicle to veteran up
    {
      id: 'fxc.PilotTank', kinds: ['selectable', 'vehicle'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], experience: { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: true },
      components: [
        body('body.active', 300), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} },
        { key: 'eject', type: 'death.ejectPilot', config: { ...dieFilterAll, groundOcl: 'fxc.OclPilot', airOcl: null } },
        die,
      ],
    },
    {
      id: 'fxc.Pilot', kinds: ['selectable', 'infantry'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }], experience: { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: true },
      components: [
        body('body.active', 40), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} },
        { key: 'pilot', type: 'crate.veterancy', config: { forbidOwnerPlayer: false, buildingPickup: false, humanOnly: false, pickupScience: null, requiredKindOf: [], forbiddenKindOf: [], addsOwnerVeterancy: false, isPilot: true, effectRange: 0 } },
        { key: 'find', type: 'pilotFindVehicle', config: { scanRateMs: 1000, scanRange: 200, minHealth: 0.5 } },
        die,
      ],
    },
    // ---- deploy style (docs/components/deploy-style.md): 2 s to unpack (60 ticks), 1 s to pack (30 ticks); fires the tank gun only when deployed
    {
      id: 'fxc.Deployer', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }],
      components: [
        body('body.active', 300), { key: 'ai', type: 'ai.deployStyle', config: { ...turretless, packTimeMs: 1000, unpackTimeMs: 2000, turretsFunctionOnlyWhenDeployed: false, turretsMustCenterBeforePacking: false, manualDeployAnimations: false } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    // ---- assault transport (docs/components/assault-transport.md): a crawler with three Rangers inside, which heals riders below 50 percent
    {
      id: 'fxc.Crawler', kinds: ['selectable', 'vehicle', 'canAttack', 'transport'], geometry: { shape: 'box', majorRadius: 14, minorRadius: 9, height: 9 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.DeployWeapon' }] }],
      components: [
        body('body.active', 300), { key: 'ai', type: 'ai.assaultTransport', config: { ...turretless, membersGetHealedAtLifeRatio: 0.5 } },
        { key: 'contain', type: 'container.transport', config: containConfig({ containMax: 5, initialPayload: { object: 'fxc.Trooper', count: 3 }, healthRegenPercentPerSec: 1000, exitDelayMs: 100 }) },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    // a rifleman that fits a transport slot
    unit('fxc.Trooper', {
      kinds: ['canAttack'], transportSlots: 1, weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
    }),
    // ---- hackers (docs/components/hack-internet.md): the Hacker's own numbers (unpack 7,300 ms = 219, pack 5,133 ms = 154, cash every 2,000 ms = 60 ticks or 1,800 ms = 54 inside, 5 / 6 / 8 / 10, 1 xp),
    // with the random variation turned off so the ticks are exact
    {
      id: 'fxc.HackerUnit', kinds: ['selectable', 'infantry'], transportSlots: 1, geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }], experience: { value: [10, 10, 20, 40], required: [0, 100, 200, 400], trainable: true },
      components: [
        body('body.active', 100),
        { key: 'ai', type: 'ai.hackInternet', config: { ...turretless, unpackTimeMs: 7300, packTimeMs: 5133, cashUpdateDelayMs: 2000, cashUpdateDelayFastMs: 1800, regularCashAmount: 5, veteranCashAmount: 6, eliteCashAmount: 8, heroicCashAmount: 10, xpPerCashUpdate: 1, packUnpackVariationFactor: 0 } },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    {
      id: 'fxc.InternetCenter', kinds: ['selectable', 'structure', 'immobile', 'fsInternetCenter'], geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 }, vision: { range: 100 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], buildCompletion: 'placedByPlayer',
      components: [
        body('body.structure', 600, { subdualDamageCap: 600, subdualHealRateMs: 1000, subdualHealAmount: 300 }),
        { key: 'contain', type: 'container.internetHack', config: { ...containConfig({ containMax: 8, exitDelayMs: 0 }), goAggressiveOnExit: true } },
        die,
      ],
    },
    // ---- flame stream (docs/components/projectile-stream.md) and firestorm (firestorm.md)
    {
      id: 'fxc.Dragon', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.FlameGun' }] }],
      components: [body('body.active', 300), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    { id: 'fxc.FlameStream', kinds: ['immobile'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, components: [{ key: 'stream', type: 'projectileStream', config: {} }] },
    {
      id: 'fxc.FlameBolt', kinds: ['projectile'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, layer: 'air', armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.active', 10), { key: 'dumb', type: 'dumbProjectile', config: { firstHeight: 10, secondHeight: 10, firstPercentIndent: 50, secondPercentIndent: 90, flightPathAdjustDistPerSec: 100 } }],
    },
    {
      id: 'fxc.Firestorm', kinds: ['immobile'], geometry: { shape: 'cylinder', majorRadius: 10, minorRadius: 10, height: 5 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [
        body('body.structure', 1000),
        { key: 'fire', type: 'firestormDynamicGeometryInfo', config: { initialDelayMs: 0, initialHeight: 5, initialMajorRadius: 10, finalHeight: 30, finalMajorRadius: 60, transitionTimeMs: 1000, reverseAtTransitionTime: true, delayBetweenDamageFramesMs: 500, damageAmount: 20 } },
      ],
    },
    // ---- the Combat Chinook (docs/components/chinook-drop.md): two ropes, 100..300 ms between riders on a rope, rappelling at 40 a second, dropping from at least 30 up
    {
      id: 'fxc.CombatChinook', kinds: ['selectable', 'vehicle', 'aircraft', 'transport'], geometry: { shape: 'cylinder', majorRadius: 15, minorRadius: 15, height: 10 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.HoverLoco'] }],
      components: [
        body('body.active', 300),
        {
          key: 'ai', type: 'ai.chinook',
          config: {
            ...turretless, maxBoxes: 8, supplyCenterActionDelayMs: 2900, supplyWarehouseActionDelayMs: 1200, supplyWarehouseScanDistance: 700, upgradedSupplyBoost: 60, upgradedSupplyBoostUpgrade: 'fx.UpgradeSupplyLines',
            numRopes: 2, perRopeDelayMinMs: 100, perRopeDelayMaxMs: 300, ropeFinalHeight: 0, rappelSpeed: 40, minDropHeight: 30,
          },
        },
        { key: 'contain', type: 'container.transport', config: containConfig({ containMax: 8, initialPayload: { object: 'fxc.Rappeller', count: 4 }, exitDelayMs: 0 }) },
        { key: 'physics', type: 'physics', config: {} }, die,
      ],
    },
    building('fxc.Hangar', 500, { components: [{ key: 'contain', type: 'container.transport', config: containConfig({ containMax: 8, allowInsideKindOf: ['infantry'] }) }] }),
    unit('fxc.Rappeller', { kinds: ['canAttack', 'canRappel'], transportSlots: 1 }),
    // a poisoner: one dose of the fixture poison gun (2 damage) is all a scenario needs
    {
      id: 'fxc.Sprayer', kinds: ['selectable', 'vehicle', 'canAttack'], geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 }, vision: { range: 250 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxc.PoisonGun' }] }],
      components: [body('body.active', 200), { key: 'ai', type: 'ai.basic', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    {
      id: 'fxc.Wanderer', kinds: ['selectable', 'infantry'], geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 }, vision: { range: 150 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
      components: [body('body.active', 100), { key: 'ai', type: 'ai.wander', config: turretless }, { key: 'physics', type: 'physics', config: {} }, die],
    },
    building('fxc.Poster', 100, { components: [{ key: 'pre', type: 'onCreate.preorder', config: {} }] }),
    { id: 'fxc.SmallMissile', kinds: ['projectile', 'smallMissile'], geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.active', 10), die] },
    { id: 'fxc.FallingBomb', kinds: ['projectile', 'bomb'], geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.active', 10), die] },
  ];
  const weapon = (id: string, primary: number, radius: number, range: number, type = 'explosion') => ({
    id, damage: { primary, primaryRadius: radius, secondary: Math.floor(primary / 2), secondaryRadius: radius * 2, type, deathType: 'exploded' }, range, minRange: 0, projectile: null, projectileSpeed: 999,
    delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [],
  });
  return {
    ...ruleset,
    objects: [...(ruleset.objects ?? []), ...objects],
    weapons: [
      ...(ruleset.weapons ?? []), weapon('fxc.ChargeBlast', 100, 20, 0), weapon('fxc.LaserMissile', 80, 0, 220, 'armorPiercing'),
      { ...pdWeapon('fxc.PdAir', ['air']) }, { ...pdWeapon('fxc.PdAll', ['air', 'ground']) },
      // the Dragon's flame: a dumb projectile every 100 ms, joined into a stream object
      { id: 'fxc.FlameGun', damage: { primary: 10, primaryRadius: 5, secondary: 5, secondaryRadius: 10, type: 'flame', deathType: 'burned' }, range: 150, minRange: 0, projectile: 'fxc.FlameBolt', projectileSpeed: 100, delayBetweenShotsMs: { min: 100, max: 100 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [], projectileStreamName: 'fxc.FlameStream' },
      // the Crawler's dummy shot: no damage, the type `deploy` starts the assault
      { id: 'fxc.DeployWeapon', damage: { primary: 0, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'deploy', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      // poison: 2 per hit; the cleanup gun: 20 hazard-cleanup damage every 500 ms, range 40
      { id: 'fxc.PoisonGun', damage: { primary: 2, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'poison', deathType: 'poisoned' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      { id: 'fxc.CleanupGun', damage: { primary: 20, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'hazardCleanup', deathType: 'normal' }, range: 40, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      // 100 subdual per shot, one shot a second; the faerie gun marks for 5,000 ms (damage 5000 = milliseconds)
      { id: 'fxc.Subduer', damage: { primary: 100, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'subdualVehicle', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
      // 10 damage, doubled against a faerie-fire mark
      { id: 'fxc.Marksman', damage: { primary: 10, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [{ condition: 'targetFaerieFire', field: 'damage', percent: 200 }] },
      { id: 'fxc.FaerieGun', damage: { primary: 5000, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'status', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [], damageStatusType: 'faerieFire' },
      { id: 'fxc.DroneGun', damage: { primary: 3, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 110, minRange: 0, projectile: null, projectileSpeed: 400, delayBetweenShotsMs: { min: 100, max: 100 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    locomotors: [
      ...(ruleset.locomotors ?? []),
      // the Battle Drone's locomotor with a quicker turn and brake (speed 40 and the hover height 50 are its own): the test then sees the slave settle at its guard point
      { id: 'fxc.DroneLoco', surfaces: ['air'], speed: 40, acceleration: 120, braking: 400, lift: 120, turnRateDegPerSec: 360, preferredHeight: 50, appearance: 'hover', zAxis: 'relativeToHighestLayer' },
    ],
    upgrades: [...(ruleset.upgrades ?? []), { id: 'fxc.UpgDrone', type: 'object', cost: { money: 0, buildTimeSec: 1 } }, { id: 'fxc.UpgSwarm', type: 'object', cost: { money: 0, buildTimeSec: 1 } }],
    objectCreationLists: [
      ...(ruleset.objectCreationLists ?? []),
      {
        id: 'fxc.OclPilot',
        steps: [{
          kind: 'createObject', objects: ['fxc.Pilot'], count: 1, disposition: ['likeExisting'], dispositionIntensity: 0, offset: { x: 0, y: 0, z: 0 },
          minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: true,
          skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false,
        }],
      },
      {
        id: 'fxc.OclDrone',
        steps: [{
          kind: 'createObject', objects: ['fxc.Drone'], count: 1, disposition: ['likeExisting'], dispositionIntensity: 0, offset: { x: 0, y: 0, z: 0 },
          minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false,
          skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false,
        }],
      },
    ],
    commandSets: [
      ...(ruleset.commandSets ?? []),
      { id: 'fxc.SetCapturer', slots: [{ slot: 1, command: 'fxc.CmdCapture' }] },
      { id: 'fxc.SetLotus', slots: [{ slot: 1, command: 'fxc.CmdLotusCapture' }, { slot: 2, command: 'fxc.CmdLotusVehicle' }, { slot: 3, command: 'fxc.CmdLotusCash' }] },
      { id: 'fxc.SetHacker', slots: [{ slot: 1, command: 'fxc.CmdHackerDisable' }] },
      { id: 'fxc.SetBurton', slots: [{ slot: 1, command: 'fxc.CmdTimed' }, { slot: 2, command: 'fxc.CmdRemote' }] },
      { id: 'fxc.SetMissileer', slots: [{ slot: 1, command: 'fxc.CmdLaser' }] },
    ],
    commands: [
      ...(ruleset.commands ?? []),
      cmd('fxc.CmdCapture', 'fxc.PowerCapture', ['needTargetEnemyObject', 'needTargetNeutralObject']),
      cmd('fxc.CmdLotusCapture', 'fxc.PowerLotusCapture', ['needTargetEnemyObject', 'needTargetNeutralObject']),
      cmd('fxc.CmdLotusVehicle', 'fxc.PowerLotusVehicle', ['needTargetEnemyObject']),
      cmd('fxc.CmdLotusCash', 'fxc.PowerLotusCash', ['needTargetEnemyObject']),
      cmd('fxc.CmdHackerDisable', 'fxc.PowerHackerDisable', ['needTargetEnemyObject']),
      cmd('fxc.CmdTimed', 'fxc.PowerTimed', ['needTargetEnemyObject']),
      // one button for both uses of the remote charges: with a target it plants, without one it detonates (EA has two buttons for one template)
      cmd('fxc.CmdRemote', 'fxc.PowerRemote', []),
      cmd('fxc.CmdLaser', 'fxc.PowerLaser', ['needTargetEnemyObject']),
    ],
    specialPowers: [
      ...(ruleset.specialPowers ?? []),
      power('fxc.PowerCapture', 'infantryCaptureBuilding', 100),
      power('fxc.PowerLotusCapture', 'blackLotusCaptureBuilding', 100),
      power('fxc.PowerLotusVehicle', 'blackLotusDisableVehicleHack', 100),
      power('fxc.PowerLotusCash', 'blackLotusStealCashHack', 100),
      power('fxc.PowerHackerDisable', 'hackerDisableBuilding', 100),
      power('fxc.PowerTimed', 'timedCharges', 100),
      power('fxc.PowerRemote', 'remoteCharges', 100),
      power('fxc.PowerLaser', 'missileDefenderLaserGuidedMissiles', 100),
    ],
  };
}

void mux;
