// Validators for the ruleset files (schema gen.rules/1) (rules.ts, docs/formats/ruleset.md) in the style of validate.ts: hand-written,
// dependency-free, every problem reported with a JSON path.
//
// Each object shape lists its keys in `SHAPES` (validate.ts) and its field types in `FIELDS` below; the key lists
// must agree (tests/schemaSync.test.ts), and `shapeSchema` renders the same table as JSON Schema, which is how
// schemas/{rules,skin-unmapped,provenance,rules-report}.schema.json are produced and checked.
import { validateComponentConfig } from './simComponents';
import { isSimComponentTypeV2, validateComponentConfigV2 } from './simComponentsV2';
import { isSimComponentTypeV3, validateComponentConfigV3 } from './simComponentsV3';
import { isSimComponentTypeV4, validateComponentConfigV4 } from './simComponentsV4';
import { isSimComponentTypeV5, validateComponentConfigV5 } from './simComponentsV5';
import { isSimComponentTypeEngine, validateComponentConfigEngine } from './simComponentsEngine';
import { isSimComponentTypeM3b, validateComponentConfigM3b } from './simComponentsM3b';
import { isSimComponentTypeU2050, validateComponentConfigU2050 } from './simComponents2050';
import { DOCTRINE_FEATURES_V6 } from './rules';
import { Ctx, SHAPES, result } from './validate';
import type { ShapeName, ValidationResult } from './validate';
import type { GameDataAiDataV3, GameDataHooksV6, GameDataVisionV3, ProvenanceFileV0, RulesFileV0, RulesFileV2, RulesFileV3, RulesFileV4, RulesFileV5, RulesFileV6, RulesKindV0, RulesKindV2, RulesKindV3, RulesKindV4, RulesKindV5, RulesKindV6, RulesReportV0, SkinUnmappedFileV0 } from './rules';

// ── vocabulary ────────────────────────────────────────────────────────────────

/** The kinds in the order files, skin leftovers and provenance sort by. */
export const RULES_KINDS: readonly RulesKindV0[] = [
  'objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands',
  'objectCreationLists', 'factions', 'gameData',
];
/** The kinds of a gen.rules/2 pack: the twelve of gen.rules/1 plus `crates` (decision M5-D4), in sort order. */
export const RULES_KINDS_V2: readonly RulesKindV2[] = [...RULES_KINDS, 'crates'];
/** The kinds of a gen.rules/3 pack: the thirteen of gen.rules/2 plus `skirmishAi` (decision M6-D3), in sort order. */
export const RULES_KINDS_V3: readonly RulesKindV3[] = [...RULES_KINDS_V2, 'skirmishAi'];
/** The kinds of a gen.rules/4 pack: the same fourteen (Milestone 6b adds fields to entries, not kinds). */
export const RULES_KINDS_V4: readonly RulesKindV4[] = RULES_KINDS_V3;
/** The kinds of a gen.rules/5 pack: the same fourteen (the GLA milestone adds fields to entries, not kinds). */
export const RULES_KINDS_V5: readonly RulesKindV5[] = RULES_KINDS_V4;
/** The kinds of a gen.rules/6 pack: the same fourteen (two-paths TP3 adds `gameData.hooks`, not kinds). */
export const RULES_KINDS_V6: readonly RulesKindV6[] = RULES_KINDS_V5;
export const RULES_SCHEMA = 'gen.rules/1';
/** The schema Milestone 5 writes (types in rules.ts `RulesFileV2`, schema file rules-v2.schema.json). `threat-command migrate-rules --to 2` reads RULES_SCHEMA. */
export const RULES_SCHEMA_V2 = 'gen.rules/2';
/** The schema Milestone 6 writes (types in rules.ts `RulesFileV3`, schema file rules-v3.schema.json). `threat-command migrate-rules --to 3` reads RULES_SCHEMA_V2. */
export const RULES_SCHEMA_V3 = 'gen.rules/3';
/** The schema Milestone 6b writes (types in rules.ts `RulesFileV4`, schema file rules-v4.schema.json). `threat-command migrate-rules --to 4` reads RULES_SCHEMA_V3. */
export const RULES_SCHEMA_V4 = 'gen.rules/4';
/** The schema the GLA milestone writes (types in rules.ts `RulesFileV5`, schema file rules-v5.schema.json). `threat-command migrate-rules --to 5` reads RULES_SCHEMA_V4. */
export const RULES_SCHEMA_V5 = 'gen.rules/5';
/** The schema two-paths TP3 writes (types in rules.ts `RulesFileV6`, schema file rules-v6.schema.json, docs/formats/ruleset-v6.md). `threat-command migrate-rules --to 6` reads RULES_SCHEMA_V5. */
export const RULES_SCHEMA_V6 = 'gen.rules/6';
/** The schema the previous milestone wrote; `threat-command migrate-rules` reads it. */
export const RULES_SCHEMA_V0 = 'gen.rules/0';
export const SKIN_UNMAPPED_SCHEMA = 'gen.skin-unmapped/0';
export const PROVENANCE_SCHEMA = 'gen.provenance/0';
export const RULES_REPORT_SCHEMA = 'gen.rules-report/0';

export const BUILDABLE_VALUES = ['yes', 'ignorePrerequisites', 'no', 'aiOnly'] as const;
export const GEOMETRY_SHAPES = ['sphere', 'cylinder', 'box'] as const;
export const WEAPON_SLOT_NAMES = ['primary', 'secondary', 'tertiary'] as const;
export const LOCOMOTOR_SET_NAMES = ['normal', 'normalUpgraded', 'freefall', 'wander', 'panic', 'taxiing', 'supersonic', 'sluggish'] as const;
export const AUTO_RELOAD_VALUES = ['yes', 'no', 'returnToBase'] as const;
export const PRE_ATTACK_TYPES = ['perShot', 'perAttack', 'perClip'] as const;
export const UPGRADE_TYPE_VALUES = ['player', 'object'] as const;
/** `gameData.vision.mode`: the fog of war (default) or the 2050 open map (docs/plans/base-shield.md). */
export const VISION_MODES = ['shroud', 'open'] as const;
export const GROUP_PRIORITY_VALUES = ['back', 'middle', 'front'] as const;

/** The shape of each kind's entries. */
export const ENTRY_SHAPE: Readonly<Record<RulesKindV0, ShapeName>> = {
  objects: 'objectEntry', weapons: 'weaponEntry', armors: 'armorEntry', locomotors: 'locomotorEntry', upgrades: 'upgradeEntry',
  sciences: 'scienceEntry', specialPowers: 'specialPowerEntry', commandSets: 'commandSetEntry', commands: 'commandEntry',
  objectCreationLists: 'objectCreationListEntry', factions: 'factionEntry', gameData: 'gameDataEntry',
};

/** The shape of each kind's entries at schema 2: objects, creation lists and gameData change, `crates` is new. */
export const ENTRY_SHAPE_V2: Readonly<Record<RulesKindV2, ShapeName>> = {
  ...ENTRY_SHAPE, objects: 'objectEntryV2', objectCreationLists: 'objectCreationListEntryV2', gameData: 'gameDataEntryV2', crates: 'crateEntry',
};

/** The shape of each kind's entries at schema 3: objects and gameData change, `skirmishAi` is new. */
export const ENTRY_SHAPE_V3: Readonly<Record<RulesKindV3, ShapeName>> = {
  ...ENTRY_SHAPE_V2, objects: 'objectEntryV3', gameData: 'gameDataEntryV3', skirmishAi: 'skirmishAiEntry',
};

/** The shape of each kind's entries at schema 4: objects, specialPowers, factions and creation lists change. */
export const ENTRY_SHAPE_V4: Readonly<Record<RulesKindV4, ShapeName>> = {
  ...ENTRY_SHAPE_V3, objects: 'objectEntryV4', specialPowers: 'specialPowerEntryV4', factions: 'factionEntryV4', objectCreationLists: 'objectCreationListEntryV4',
};

/** The shape of each kind's entries at schema 5: objects and gameData change (components grow; `maxTunnelCapacity`). */
export const ENTRY_SHAPE_V5: Readonly<Record<RulesKindV5, ShapeName>> = {
  ...ENTRY_SHAPE_V4, objects: 'objectEntryV5', gameData: 'gameDataEntryV5',
};

/** The shape of each kind's entries at schema 6: `gameData` gains `hooks`; every other kind is as at schema 5. */
export const ENTRY_SHAPE_V6: Readonly<Record<RulesKindV6, ShapeName>> = {
  ...ENTRY_SHAPE_V5, gameData: 'gameDataEntryV6',
};

export const AI_DIFFICULTY_VALUES = ['easy', 'normal', 'hard'] as const;
export const AI_CMP_VALUES = ['lt', 'le', 'eq', 'ge', 'gt', 'ne'] as const;
export const AI_AREA_TOKENS = ['myInner', 'myOuter', 'enemyInner', 'enemyOuter'] as const;
export const AI_PLAYER_TOKENS = ['this', 'enemy', 'neutral'] as const;
export const AI_TEAM_TOKENS = ['this', 'default'] as const;

export const BUILD_COMPLETION_VALUES = ['appearsAtRallyPoint', 'placedByPlayer'] as const;
export const OCL_STEP_KINDS = ['createObject', 'fireWeapon', 'applyRandomForce', 'attack'] as const;
export const VETERANCY_LEVEL_NAMES = ['regular', 'veteran', 'elite', 'heroic'] as const;

// ── field types ───────────────────────────────────────────────────────────────

export type FieldType =
  | { t: 'str'; nonEmpty?: boolean }
  | { t: 'num' }
  | { t: 'int'; min?: number }
  | { t: 'bool' }
  | { t: 'enum'; values: readonly string[] }
  | { t: 'literal'; value: string }
  | { t: 'nullable'; of: FieldType }
  | { t: 'array'; of: FieldType; length?: number }
  | { t: 'obj'; shape: ShapeName }
  | { t: 'union'; shapes: readonly ShapeName[] }
  /** an object whose `tag` key names its shape (`oclStep`: `kind`) */
  | { t: 'tagged'; tag: string; shapes: Readonly<Record<string, ShapeName>> }
  | { t: 'recordNum' }
  | { t: 'recordJson' }
  | { t: 'unmapped' }
  /** a rules file's entry list: each item is checked against its kind's shape by `validateRulesFile` */
  | { t: 'entries' }
  /** the same at schema 2 */
  | { t: 'entriesV2' }
  /** the same at schema 3 */
  | { t: 'entriesV3' }
  /** the same at schema 4 */
  | { t: 'entriesV4' }
  /** the same at schema 5 */
  | { t: 'entriesV5' }
  | { t: 'entriesV6' }
  /** any JSON value (a script argument; `aiStep` checks its tagged forms) */
  | { t: 'json' };

const str: FieldType = { t: 'str' };
const id: FieldType = { t: 'str', nonEmpty: true };
const num: FieldType = { t: 'num' };
const bool: FieldType = { t: 'bool' };
const unm: FieldType = { t: 'unmapped' };
const entries: FieldType = { t: 'entries' };
const entriesV2: FieldType = { t: 'entriesV2' };
const entriesV3: FieldType = { t: 'entriesV3' };
const entriesV4: FieldType = { t: 'entriesV4' };
const entriesV5: FieldType = { t: 'entriesV5' };
const entriesV6: FieldType = { t: 'entriesV6' };
const json: FieldType = { t: 'json' };
const int = (min?: number): FieldType => (min === undefined ? { t: 'int' } : { t: 'int', min });
const oneOf = (values: readonly string[]): FieldType => ({ t: 'enum', values });
const lit = (value: string): FieldType => ({ t: 'literal', value });
const nullable = (of: FieldType): FieldType => ({ t: 'nullable', of });
const arr = (of: FieldType, length?: number): FieldType => (length === undefined ? { t: 'array', of } : { t: 'array', of, length });
const obj = (shape: ShapeName): FieldType => ({ t: 'obj', shape });
const strs: FieldType = arr(str);
const ids: FieldType = arr(id);

export type FieldTable = Readonly<Record<string, FieldType>>;

/** Field types of every ruleset shape (and the two older shapes the report reuses). Keys per shape = `SHAPES`. */
export const FIELDS: Partial<Readonly<Record<ShapeName, FieldTable>>> = {
  generator: { name: id, version: id },
  reportDiagnostic: { severity: id, code: id, message: str },
  rulesFile: { schema: lit(RULES_SCHEMA), kind: oneOf(RULES_KINDS), entries },
  rulesFileV2: { schema: lit(RULES_SCHEMA_V2), kind: oneOf(RULES_KINDS_V2), entries: entriesV2 },
  rulesFileV3: { schema: lit(RULES_SCHEMA_V3), kind: oneOf(RULES_KINDS_V3), entries: entriesV3 },
  rulesFileV4: { schema: lit(RULES_SCHEMA_V4), kind: oneOf(RULES_KINDS_V4), entries: entriesV4 },
  rulesFileV5: { schema: lit(RULES_SCHEMA_V5), kind: oneOf(RULES_KINDS_V5), entries: entriesV5 },
  rulesFileV6: { schema: lit(RULES_SCHEMA_V6), kind: oneOf(RULES_KINDS_V6), entries: entriesV6 },
  unmappedBlock: { block: id, entries: unm },
  cost: { money: int(), buildTimeSec: num },
  objectCost: { money: int(), buildTimeSec: num, refund: int() },
  prereqObjects: { anyOfObjects: arr(id) },
  prereqScience: { science: id },
  prereqUpgrade: { upgrade: id },
  prereqWithoutUpgrade: { withoutUpgrade: id },
  armorSet: { key: str, conditions: strs, armor: nullable(id) },
  weaponSetWeapon: { slot: oneOf(WEAPON_SLOT_NAMES), ref: id },
  weaponSet: {
    key: str, conditions: strs, weapons: arr(obj('weaponSetWeapon')), shareReloadTime: bool, lockSharedAcrossSets: bool, unmapped: unm,
  },
  locomotorSet: { set: oneOf(LOCOMOTOR_SET_NAMES), refs: ids },
  component: { key: id, type: id, config: { t: 'recordJson' }, unmapped: unm },
  vision: { range: num, shroudClearRange: num, revealToAllRange: num },
  energy: { production: int(), bonus: int() },
  crush: { crusherLevel: int(), crushableLevel: int() },
  experience: { value: arr(int(), 4), required: arr(int(), 4), trainable: bool },
  geometry: { shape: oneOf(GEOMETRY_SHAPES), majorRadius: num, minorRadius: num, height: num, small: bool },
  objectEntry: {
    id, label: nullable(str), faction: id, general: nullable(id), category: id, kinds: strs, cost: obj('objectCost'),
    buildable: oneOf(BUILDABLE_VALUES), prerequisites: arr({ t: 'union', shapes: ['prereqObjects', 'prereqScience'] }),
    buildVariations: ids, commandSet: nullable(id), vision: obj('vision'), energy: obj('energy'), transportSlots: int(),
    crush: obj('crush'), experience: obj('experience'), geometry: obj('geometry'), armorSets: arr(obj('armorSet')),
    weaponSets: arr(obj('weaponSet')), locomotorSets: arr(obj('locomotorSet')), components: arr(obj('component')), unmapped: unm,
  },
  weaponDamage: { primary: num, primaryRadius: num, secondary: num, secondaryRadius: num, type: id, deathType: id },
  delayRange: { min: int(), max: int() },
  weaponBonus: { condition: id, field: id, percent: num },
  weaponEntry: {
    id, damage: obj('weaponDamage'), range: num, minRange: num, projectile: nullable(id), projectileSpeed: num,
    delayBetweenShotsMs: obj('delayRange'), clipSize: int(), clipReloadMs: int(), autoReload: oneOf(AUTO_RELOAD_VALUES),
    preAttackDelayMs: int(), preAttackType: oneOf(PRE_ATTACK_TYPES), radiusDamageAffects: strs, targets: strs,
    bonuses: arr(obj('weaponBonus')),
    scatter: obj('weaponScatter'), targetPitch: obj('targetPitch'), projectileCollidesWith: strs, shotsPerBarrel: int(),
    autoReloadWhenIdleMs: int(0), acceptableAimDeltaDeg: num, damageDealtAtSelfPosition: bool, radiusDamageAngleDeg: num,
    leechRange: bool, continuousFire: obj('continuousFire'), minProjectileSpeed: num, scaleProjectileSpeed: bool,
    shockWave: obj('shockWave'), requestAssistRange: num, unmapped: unm,
    projectileStreamName: nullable(id), damageStatusType: nullable(id), historicBonus: obj('historicBonus'), continueAttackRange: num, missileCallsOnDie: bool,
    capableOfFollowingWaypoints: bool, fireOcl: nullable(id), projectileDetonationOcl: nullable(id),
    allowAttackGarrisonedBldgs: bool, scrapPerShot: int(0), bunkerBuster: nullable(id), fireOclEveryShots: int(2), fireOclAtVictim: bool,
  },
  historicBonus: { timeMs: int(0), radius: num, count: int(0), weapon: nullable(id) },
  weaponScatter: { radius: num, vsInfantry: num, targetScalar: num, targets: arr(obj('point2')) },
  point2: { x: num, y: num },
  targetPitch: { minDeg: num, maxDeg: num },
  continuousFire: { oneShots: int(), twoShots: int(), coastMs: int(0) },
  shockWave: { amount: num, radius: num, taperOff: num },
  armorEntry: { id, damagePercent: { t: 'recordNum' } },
  locomotorEntry: {
    id, surfaces: strs, speed: num, speedDamaged: num, minSpeed: num, minTurnSpeed: num, acceleration: num,
    accelerationDamaged: num, braking: num, lift: num, liftDamaged: num, turnRateDegPerSec: num, turnRateDamagedDegPerSec: num,
    preferredHeight: num, appearance: id, zAxis: id,
    preferredHeightDamping: num, circlingRadius: num, extra2DFrictionPerSec: num, speedLimitZ: num, maxThrustAngleDeg: num,
    groupMovementPriority: oneOf(GROUP_PRIORITY_VALUES), allowAirborneMotiveForce: bool, apply2DFrictionWhenAirborne: bool,
    airborneTargetingHeight: num, worksWhenDead: bool, stickToGround: bool, canMoveBackwards: bool, downhillOnly: bool,
    turnPivotOffset: num, closeEnoughDist: num, closeEnoughDist3D: bool, slideIntoPlaceTimeMs: num, wanderWidthFactor: num,
    wanderLengthFactor: num, wanderAboutPointRadius: num, rudderCorrectionDeg: num, rudderCorrectionRate: num,
    elevatorCorrectionDeg: num, elevatorCorrectionRate: num, presentation: obj('locomotorPresentation'), unmapped: unm,
  },
  locomotorPresentation: {
    accelerationPitchLimitDeg: num, decelerationPitchLimitDeg: num, bounceAmountDegPerSec: num, pitchStiffness: num,
    rollStiffness: num, pitchDamping: num, rollDamping: num, thrustRoll: num, thrustWobbleRate: num, thrustMinWobble: num,
    thrustMaxWobble: num, pitchInDirectionOfZVelFactor: num, forwardVelocityPitchFactor: num, lateralVelocityRollFactor: num,
    forwardAccelerationPitchFactor: num, lateralAccelerationRollFactor: num, uniformAxialDamping: num, hasSuspension: bool,
    frontWheelTurnAngleDeg: num, maximumWheelExtension: num, maximumWheelCompression: num,
  },
  gameDataEntry: {
    id, gravity: num, unitDamagedThreshold: num, unitReallyDamagedThreshold: num, partitionCellSize: num,
    movementPenaltyDamageState: id, baseRegenHealthPercentPerSecond: num, baseRegenDelayMs: int(0), defaultStartingCash: int(0),
    defaultStructureRubbleHeight: num, healthBonusPercent: obj('healthBonusPercent'), weaponBonuses: arr(obj('weaponBonus')),
    ai: obj('gameDataAi'), unmapped: unm,
  },
  healthBonusPercent: { regular: num, veteran: num, elite: num, heroic: num },
  gameDataAi: {
    guardInnerModifierAi: num, guardOuterModifierAi: num, guardInnerModifierHuman: num, guardOuterModifierHuman: num,
    guardChaseUnitsDurationMs: int(0), guardEnemyScanRateMs: int(0), guardEnemyReturnScanRateMs: int(0), alertRangeModifier: num,
    aggressiveRangeModifier: num, attackPriorityDistanceModifier: num, forceIdleMs: int(0), attackUsesLineOfSight: bool,
    attackIgnoreInsignificantBuildings: bool, enableRepulsors: bool, repulsedDistance: num, wallHeight: num,
    maxRetaliationDistance: num, retaliationFriendsRadius: num, infantryPathfindDiameter: int(1), vehiclePathfindDiameter: int(1),
    minInfantryForGroup: int(0), minVehiclesForGroup: int(0), minDistanceForGroup: num, distanceRequiresGroup: num,
  },
  upgradeEntry: { id, label: nullable(str), type: oneOf(UPGRADE_TYPE_VALUES), cost: obj('cost'), builtin: bool, playerEffects: obj('playerEffects'), unmapped: unm },
  playerEffects: { cost: arr(obj('playerEffectChange')), buildTime: arr(obj('playerEffectChange')), quantity: arr(obj('playerEffectQuantity')), factors: { t: 'recordNum' } },
  playerEffectChange: { kinds: ids, objects: ids, percent: num },
  playerEffectQuantity: { object: id, quantity: num },
  scienceEntry: { id, label: nullable(str), prerequisites: ids, purchaseCost: int(), grantable: bool, excludes: ids, grantsUpgrades: ids, grantsSciences: ids, unmapped: unm },
  specialPowerEntry: {
    id, power: id, reloadMs: int(), requiredScience: nullable(id), publicTimer: bool, sharedSyncedTimer: bool, unmapped: unm,
  },
  commandSetSlot: { slot: int(1), command: id },
  commandSetEntry: { id, slots: arr(obj('commandSetSlot')), unmapped: unm },
  commandEntry: {
    id, action: id, object: nullable(id), upgrade: nullable(id), specialPower: nullable(id), sciences: ids,
    weaponSlot: nullable(oneOf(WEAPON_SLOT_NAMES)), options: strs, unmapped: unm,
  },
  objectCreationListEntry: { id, unmapped: unm },
  factionEntry: {
    id, label: nullable(str), side: str, baseSide: str, playable: bool, startMoney: int(), startingBuilding: nullable(id),
    startingUnits: ids, intrinsicSciences: ids, unmapped: unm,
  },
  skinUnmappedFile: { schema: lit(SKIN_UNMAPPED_SCHEMA), entries: arr(obj('skinUnmappedEntry')) },
  skinUnmappedEntry: { kind: oneOf(RULES_KINDS_V3), id, entries: unm },
  provenanceFile: { schema: lit(PROVENANCE_SCHEMA), entries: arr(obj('provenanceEntry')) },
  provenanceEntry: {
    kind: oneOf(RULES_KINDS_V3), id, file: id, line: int(0), endLine: int(0), copiedFrom: nullable(id),
    redefinedAt: arr(obj('provenanceSite')), components: arr(obj('provenanceComponent')),
  },
  provenanceSite: { file: id, line: int(1) },
  provenanceComponent: { key: id, file: id, line: int(1), sourceType: id },
  rulesReport: {
    schema: lit(RULES_REPORT_SCHEMA), generator: obj('generator'), totals: { t: 'recordNum' }, byStore: arr(obj('reportStore')),
    unaccounted: arr(obj('unaccountedLine')), unresolvedRefs: arr(obj('unresolvedRef')), diagnostics: arr(obj('reportDiagnostic')),
  },
  reportStore: { store: id, total: int(0), native: int(0), unmapped: int(0), skin: int(0), superseded: int(0) },
  unaccountedLine: { file: id, line: int(1), key: id },
  unresolvedRef: { kind: oneOf(RULES_KINDS_V3), id, field: id, target: id },
  // gen.rules/2 (Milestone 5)
  objectEntryV2: {
    id, label: nullable(str), faction: id, general: nullable(id), category: id, kinds: strs, cost: obj('objectCost'),
    buildable: oneOf(BUILDABLE_VALUES), prerequisites: arr({ t: 'union', shapes: ['prereqObjects', 'prereqScience'] }),
    buildVariations: ids, commandSet: nullable(id), vision: obj('vision'), energy: obj('energy'), transportSlots: int(),
    crush: obj('crush'), experience: obj('experience'), geometry: obj('geometry'), armorSets: arr(obj('armorSet')),
    weaponSets: arr(obj('weaponSet')), locomotorSets: arr(obj('locomotorSet')),
    buildCompletion: oneOf(BUILD_COMPLETION_VALUES), isForbidden: bool, isPrerequisite: bool, isBridge: bool,
    factoryExitWidth: num, factoryExtraBibWidth: num, maxSimultaneousOfType: int(), maxSimultaneousBySuperweaponRule: bool, maxSimultaneousLinkKey: nullable(id),
    fence: nullable(obj('fence')), skillPointValue: nullable(arr(int(), 4)), enterGuard: bool, hijackGuard: bool,
    components: arr(obj('componentV2')), unmapped: unm,
  },
  fence: { width: num, xOffset: num },
  componentV2: { key: id, type: id, config: { t: 'recordJson' }, unmapped: unm },
  gameDataEntryV2: {
    id, gravity: num, unitDamagedThreshold: num, unitReallyDamagedThreshold: num, partitionCellSize: num,
    movementPenaltyDamageState: id, baseRegenHealthPercentPerSecond: num, baseRegenDelayMs: int(0), defaultStartingCash: int(0),
    defaultStructureRubbleHeight: num, healthBonusPercent: obj('healthBonusPercent'), weaponBonuses: arr(obj('weaponBonus')),
    ai: obj('gameDataAi'), valuePerSupplyBox: int(0), buildSpeed: num, minDistFromEdgeOfMapForBuild: num, supplyBuildBorder: num,
    allowedHeightVariationForBuilding: num, minLowEnergyProductionSpeed: num, maxLowEnergyProductionSpeed: num,
    lowEnergyPenaltyModifier: num, multipleFactory: num, refundPercent: num, sellPercentage: num, ranks: arr(obj('rank')), unmapped: unm,
  },
  rank: { level: int(1), skillPointsNeeded: int(0), sciencesGranted: ids, sciencePurchasePointsGranted: int(0) },
  crateEntry: {
    id, creationChance: num, veterancyLevel: nullable(oneOf(VETERANCY_LEVEL_NAMES)), killedByType: strs, killerScience: nullable(id),
    ownedByMaker: bool, crates: arr(obj('crateObject')), unmapped: unm,
  },
  crateObject: { object: id, weight: num },
  objectCreationListEntryV2: {
    id, steps: arr({
      t: 'tagged', tag: 'kind',
      shapes: { createObject: 'oclCreateObjectStep', fireWeapon: 'oclFireWeaponStep', applyRandomForce: 'oclApplyRandomForceStep', attack: 'oclAttackStep' },
    }),
    unmapped: unm,
  },
  point3: { x: num, y: num, z: num },
  oclForce: { minMagnitude: num, maxMagnitude: num, minPitchDeg: num, maxPitchDeg: num },
  oclFormation: { minDistanceA: num, minDistanceB: num, maxDistance: num },
  oclCreateObjectStep: {
    kind: lit('createObject'), objects: ids, count: int(0), disposition: strs, dispositionIntensity: num, offset: obj('point3'),
    minHealthPercent: num, maxHealthPercent: num, minLifetimeMs: int(0), maxLifetimeMs: int(0), containInsideSourceObject: bool,
    inheritsVeterancy: bool, skipIfSignificantlyAirborne: bool, requiresLivePlayer: bool, preserveLayer: bool, invulnerableTimeMs: int(0),
    spreadFormation: bool, force: obj('oclForce'), spinRateDegPerSec: num, yawRateDegPerSec: num, rollRateDegPerSec: num,
    pitchRateDegPerSec: num, orientInForceDirection: bool, formation: obj('oclFormation'), putInContainer: nullable(id),
    ignorePrimaryObstacle: bool, diesOnBadLand: bool,
  },
  oclFireWeaponStep: { kind: lit('fireWeapon'), weapon: id },
  oclApplyRandomForceStep: { kind: lit('applyRandomForce'), spinRate: num, minForce: num, maxForce: num, minPitchDeg: num, maxPitchDeg: num },
  oclAttackStep: { kind: lit('attack'), numberOfShots: int(), weaponSlot: oneOf(WEAPON_SLOT_NAMES), deliveryDecalRadius: num },
  // gen.rules/3 (Milestone 6)
  objectEntryV3: {
    id, label: nullable(str), faction: id, general: nullable(id), category: id, kinds: strs, cost: obj('objectCost'),
    buildable: oneOf(BUILDABLE_VALUES), prerequisites: arr({ t: 'union', shapes: ['prereqObjects', 'prereqScience'] }),
    buildVariations: ids, commandSet: nullable(id), vision: obj('vision'), energy: obj('energy'), transportSlots: int(),
    crush: obj('crush'), experience: obj('experience'), geometry: obj('geometry'), armorSets: arr(obj('armorSet')),
    weaponSets: arr(obj('weaponSet')), locomotorSets: arr(obj('locomotorSet')),
    buildCompletion: oneOf(BUILD_COMPLETION_VALUES), isForbidden: bool, isPrerequisite: bool, isBridge: bool,
    factoryExitWidth: num, factoryExtraBibWidth: num, maxSimultaneousOfType: int(), maxSimultaneousBySuperweaponRule: bool, maxSimultaneousLinkKey: nullable(id),
    fence: nullable(obj('fence')), skillPointValue: nullable(arr(int(), 4)), enterGuard: bool, hijackGuard: bool,
    components: arr(obj('componentV3')), unmapped: unm,
  },
  componentV3: { key: id, type: id, config: { t: 'recordJson' }, unmapped: unm },
  gameDataAiData: {
    structureSeconds: num, teamSeconds: num, wealthy: num, poor: num, structuresWealthyRate: num, structuresPoorRate: num,
    teamsWealthyRate: num, teamsPoorRate: num, teamResourcesToStart: num, maxRecruitRadius: num, skirmishBaseDefenseExtraDistance: num,
    rotateSkirmishBases: bool, supplyCenterSafeRadius: num, rebuildDelaySeconds: num, dozerBoredRadiusModifier: num, crushesInfantry: bool,
    retaskIdleSupplyTrucks: bool,
  },
  gameDataVision: { unlookPersistDurationMs: int(0), fogAlpha: int(0), shroudAlpha: int(0), shroudColor: arr(int(0), 3), mode: oneOf(VISION_MODES), holeScale: num, strikeHoleScale: num },
  gameDataEntryV3: {
    id, gravity: num, unitDamagedThreshold: num, unitReallyDamagedThreshold: num, partitionCellSize: num,
    movementPenaltyDamageState: id, baseRegenHealthPercentPerSecond: num, baseRegenDelayMs: int(0), defaultStartingCash: int(0),
    defaultStructureRubbleHeight: num, healthBonusPercent: obj('healthBonusPercent'), weaponBonuses: arr(obj('weaponBonus')),
    ai: obj('gameDataAi'), valuePerSupplyBox: int(0), buildSpeed: num, minDistFromEdgeOfMapForBuild: num, supplyBuildBorder: num,
    allowedHeightVariationForBuilding: num, minLowEnergyProductionSpeed: num, maxLowEnergyProductionSpeed: num,
    lowEnergyPenaltyModifier: num, multipleFactory: num, refundPercent: num, sellPercentage: num, ranks: arr(obj('rank')),
    aiData: obj('gameDataAiData'), vision: obj('gameDataVision'), unmapped: unm,
  },
  skirmishAiEntry: {
    id, sideInfo: obj('aiSideInfo'), buildList: arr(obj('aiBuildEntry')), teams: arr(obj('aiTeam')), scripts: arr(obj('aiScript')),
    objectLists: arr(obj('aiObjectList')), attackPrioritySets: arr(obj('aiPrioritySet')), unsupported: arr(obj('aiUnsupported')), unmapped: unm,
    doctrine: obj('aiDoctrine'), general: id,
    scriptOffsets: oneOf(['derived']), center: obj('point2'), radius: num,
  },
  aiDoctrine: { features: arr(oneOf(DOCTRINE_FEATURES_V6)) },
  aiSideInfo: { gatherers: obj('aiGatherers'), baseDefense: nullable(id), skillSets: arr(ids) },
  aiGatherers: { easy: int(0), normal: int(0), hard: int(0) },
  aiBuildEntry: { template: id, pos: obj('point2'), angleDeg: num, rebuilds: int(), initiallyBuilt: bool, automatic: bool },
  aiTeam: {
    name: id, units: arr(obj('aiTeamUnit')), priority: int(), successIncrease: int(), failureDecrease: int(), maxInstances: int(0),
    productionCondition: nullable(id), onCreate: nullable(id), genericHooks: ids, initialIdleFrames: int(0), autoReinforce: bool,
    recruitable: bool, executeActionsOnCreate: bool, aggressiveness: int(),
    onDestroyed: nullable(id), onIdle: nullable(id), enemySighted: nullable(id), allClear: nullable(id), onUnitDestroyed: nullable(id),
    attackCommonTarget: bool, destroyedThreshold: num, singleton: bool,
  },
  aiTeamUnit: { template: id, min: int(0), max: int(0) },
  aiScript: {
    name: id, active: bool, oneShot: bool, difficulties: arr(oneOf(AI_DIFFICULTY_VALUES)), subroutine: bool, delaySeconds: int(0),
    when: arr(arr(obj('aiStep'))), then: arr(obj('aiStep')), otherwise: arr(obj('aiStep')),
  },
  aiStep: { kind: id, args: arr(json) },
  aiObjectList: { name: id, templates: ids },
  aiPrioritySet: { name: id, defaultPriority: int(), entries: arr(obj('aiPriorityEntry')) },
  aiPriorityEntry: { template: id, priority: int() },
  aiUnsupported: { kind: id, scripts: int(0) },
  // gen.rules/4 (Milestone 6b)
  objectEntryV4: {
    id, label: nullable(str), faction: id, general: nullable(id), category: id, kinds: strs, cost: obj('objectCost'),
    buildable: oneOf(BUILDABLE_VALUES), prerequisites: arr({ t: 'union', shapes: ['prereqObjects', 'prereqScience'] }),
    buildVariations: ids, commandSet: nullable(id), vision: obj('vision'), energy: obj('energy'), transportSlots: int(),
    crush: obj('crush'), experience: obj('experience'), geometry: obj('geometry'), armorSets: arr(obj('armorSet')),
    weaponSets: arr(obj('weaponSet')), locomotorSets: arr(obj('locomotorSet')),
    buildCompletion: oneOf(BUILD_COMPLETION_VALUES), isForbidden: bool, isPrerequisite: bool, isBridge: bool,
    factoryExitWidth: num, factoryExtraBibWidth: num, maxSimultaneousOfType: int(), maxSimultaneousBySuperweaponRule: bool, maxSimultaneousLinkKey: nullable(id),
    fence: nullable(obj('fence')), skillPointValue: nullable(arr(int(), 4)), enterGuard: bool, hijackGuard: bool,
    components: arr(obj('componentV4')), unmapped: unm,
  },
  componentV4: { key: id, type: id, config: { t: 'recordJson' }, unmapped: unm },
  specialPowerEntryV4: {
    id, power: id, reloadMs: int(), requiredScience: nullable(id), publicTimer: bool, sharedSyncedTimer: bool, detectionTimeMs: int(0),
    viewObjectDurationMs: int(0), viewObjectRange: num, radiusCursorRadius: num, shortcutPower: bool, unmapped: unm,
  },
  purchaseScienceSet: { rank: int(1), commandSet: id },
  factionEntryV4: {
    id, label: nullable(str), side: str, baseSide: str, playable: bool, startMoney: int(), startingBuilding: nullable(id),
    startingUnits: ids, intrinsicSciences: ids, purchaseScienceSets: arr(obj('purchaseScienceSet')), powerShortcutSet: nullable(id), brownoutTiers: obj('brownoutTiers'), generals: arr(obj('factionGeneral')), ranks: arr(obj('rank')), unmapped: unm,
  },
  factionGeneral: { id, label: str, upgrade: id, purchaseScienceSets: arr(obj('purchaseScienceSet')) },
  brownoutTiers: { fireDeficit: int(1), offlineDeficit: int(1) },
  objectCreationListEntryV4: {
    id, steps: arr({
      t: 'tagged', tag: 'kind',
      shapes: {
        createObject: 'oclCreateObjectStep', fireWeapon: 'oclFireWeaponStep', applyRandomForce: 'oclApplyRandomForceStep', attack: 'oclAttackStep',
        deliverPayload: 'oclDeliverPayloadStep',
      },
    }),
    unmapped: unm,
  },
  oclPayloadItem: { object: id, count: int(0) },
  oclDeliverPayloadStep: {
    kind: lit('deliverPayload'), transport: nullable(id), startAtPreferredHeight: bool, startAtMaxSpeed: bool, formationSize: int(0), formationSpacing: num,
    weaponConvergenceFactor: num, weaponErrorRadius: num, delayDeliveryMaxMs: int(0), payload: arr(obj('oclPayloadItem')), deliveryDistance: num,
    preOpenDistance: num, maxAttempts: int(), dropDelayMs: int(0), dropOffset: obj('point3'), dropVariance: obj('point3'), inheritTransportVelocity: bool,
    exitPitchRateDegPerSec: num, parachuteDirectly: bool, visibleItemsDroppedPerInterval: int(0), visibleNumBones: int(0),
    visiblePayloadTemplateName: nullable(id), visiblePayloadWeaponTemplate: nullable(id), selfDestructObject: bool, fireWeapon: bool, diveStartDistance: num,
    diveEndDistance: num, strafingWeaponSlot: nullable(oneOf(WEAPON_SLOT_NAMES)), strafeLength: num, putInContainer: nullable(id),
  },
  // gen.rules/5 (the GLA milestone)
  objectEntryV5: {
    id, label: nullable(str), faction: id, general: nullable(id), category: id, kinds: strs, cost: obj('objectCost'),
    buildable: oneOf(BUILDABLE_VALUES), prerequisites: arr({ t: 'union', shapes: ['prereqObjects', 'prereqScience', 'prereqUpgrade', 'prereqWithoutUpgrade'] }),
    buildVariations: ids, commandSet: nullable(id), vision: obj('vision'), energy: obj('energy'), transportSlots: int(),
    crush: obj('crush'), experience: obj('experience'), geometry: obj('geometry'), armorSets: arr(obj('armorSet')),
    weaponSets: arr(obj('weaponSet')), locomotorSets: arr(obj('locomotorSet')),
    buildCompletion: oneOf(BUILD_COMPLETION_VALUES), isForbidden: bool, isPrerequisite: bool, isBridge: bool,
    factoryExitWidth: num, factoryExtraBibWidth: num, maxSimultaneousOfType: int(), maxSimultaneousBySuperweaponRule: bool, maxSimultaneousLinkKey: nullable(id),
    fence: nullable(obj('fence')), skillPointValue: nullable(arr(int(), 4)), enterGuard: bool, hijackGuard: bool,
    components: arr(obj('componentV5')), unmapped: unm,
  },
  componentV5: { key: id, type: id, config: { t: 'recordJson' }, unmapped: unm },
  gameDataEntryV5: {
    id, gravity: num, unitDamagedThreshold: num, unitReallyDamagedThreshold: num, partitionCellSize: num,
    movementPenaltyDamageState: id, baseRegenHealthPercentPerSecond: num, baseRegenDelayMs: int(0), defaultStartingCash: int(0),
    defaultStructureRubbleHeight: num, healthBonusPercent: obj('healthBonusPercent'), weaponBonuses: arr(obj('weaponBonus')),
    ai: obj('gameDataAi'), valuePerSupplyBox: int(0), buildSpeed: num, minDistFromEdgeOfMapForBuild: num, supplyBuildBorder: num,
    allowedHeightVariationForBuilding: num, minLowEnergyProductionSpeed: num, maxLowEnergyProductionSpeed: num,
    lowEnergyPenaltyModifier: num, multipleFactory: num, refundPercent: num, sellPercentage: num, ranks: arr(obj('rank')),
    aiData: obj('gameDataAiData'), vision: obj('gameDataVision'), maxTunnelCapacity: int(0), unmapped: unm,
  },
  // gen.rules/6 (two-paths TP3)
  gameDataEntryV6: {
    id, gravity: num, unitDamagedThreshold: num, unitReallyDamagedThreshold: num, partitionCellSize: num,
    movementPenaltyDamageState: id, baseRegenHealthPercentPerSecond: num, baseRegenDelayMs: int(0), defaultStartingCash: int(0),
    defaultStructureRubbleHeight: num, healthBonusPercent: obj('healthBonusPercent'), weaponBonuses: arr(obj('weaponBonus')),
    ai: obj('gameDataAi'), valuePerSupplyBox: int(0), buildSpeed: num, minDistFromEdgeOfMapForBuild: num, supplyBuildBorder: num,
    allowedHeightVariationForBuilding: num, minLowEnergyProductionSpeed: num, maxLowEnergyProductionSpeed: num,
    lowEnergyPenaltyModifier: num, multipleFactory: num, refundPercent: num, sellPercentage: num, ranks: arr(obj('rank')),
    aiData: obj('gameDataAiData'), vision: obj('gameDataVision'), maxTunnelCapacity: int(0), hooks: obj('gameDataHooks'), zeroPowerFullSpeed: bool, pausePowersWhenDisabled: bool, symmetricFootprints: bool, friendlyFire: bool, unmapped: unm,
  },
  gameDataHooks: {
    veteranUpgrade: nullable(id), eliteUpgrade: nullable(id), heroicUpgrade: nullable(id), nationalismUpgrade: nullable(id), fanaticismUpgrade: nullable(id),
    workerSupplyBoostUpgrade: nullable(id), bridgeTemplate: nullable(id),
  },
};

// ── JSON Schema rendering ─────────────────────────────────────────────────────

type Json = { [key: string]: unknown };

function typeSchema(t: FieldType): Json {
  switch (t.t) {
    case 'str': return t.nonEmpty ? { type: 'string', minLength: 1 } : { type: 'string' };
    case 'num': return { type: 'number' };
    case 'int': return t.min === undefined ? { type: 'integer' } : { type: 'integer', minimum: t.min };
    case 'bool': return { type: 'boolean' };
    case 'enum': return { enum: [...t.values] };
    case 'literal': return { const: t.value };
    case 'nullable': return { anyOf: [typeSchema(t.of), { type: 'null' }] };
    case 'array': return t.length === undefined
      ? { type: 'array', items: typeSchema(t.of) }
      : { type: 'array', items: typeSchema(t.of), minItems: t.length, maxItems: t.length };
    case 'obj': return { $ref: `#/$defs/${t.shape}` };
    case 'union': return { oneOf: t.shapes.map((s) => ({ $ref: `#/$defs/${s}` })) };
    case 'tagged': return { oneOf: Object.values(t.shapes).map((s) => ({ $ref: `#/$defs/${s}` })) };
    case 'recordNum': return { type: 'object', additionalProperties: { type: 'number' } };
    case 'recordJson': return { type: 'object', additionalProperties: { $ref: '#/$defs/jsonValue' } };
    case 'unmapped': return { type: 'array', items: { $ref: '#/$defs/unmappedEntry' } };
    case 'entries': return { type: 'array', items: { oneOf: Object.values(ENTRY_SHAPE).map((s) => ({ $ref: `#/$defs/${s}` })) } };
    case 'entriesV2': return { type: 'array', items: { oneOf: Object.values(ENTRY_SHAPE_V2).map((s) => ({ $ref: `#/$defs/${s}` })) } };
    case 'entriesV3': return { type: 'array', items: { oneOf: Object.values(ENTRY_SHAPE_V3).map((s) => ({ $ref: `#/$defs/${s}` })) } };
    case 'entriesV4': return { type: 'array', items: { oneOf: Object.values(ENTRY_SHAPE_V4).map((s) => ({ $ref: `#/$defs/${s}` })) } };
    case 'entriesV5': return { type: 'array', items: { oneOf: Object.values(ENTRY_SHAPE_V5).map((s) => ({ $ref: `#/$defs/${s}` })) } };
    case 'entriesV6': return { type: 'array', items: { oneOf: Object.values(ENTRY_SHAPE_V6).map((s) => ({ $ref: `#/$defs/${s}` })) } };
    case 'json': return { $ref: '#/$defs/jsonValue' };
  }
}

/** The JSON Schema object for one shape, rendered from `SHAPES` and `FIELDS`. */
export function shapeSchema(shape: ShapeName): Json {
  const fields = FIELDS[shape];
  if (!fields) throw new Error(`no field table for shape "${shape}"`);
  const spec = SHAPES[shape];
  const properties: Json = {};
  for (const key of [...spec.required, ...spec.optional]) properties[key] = typeSchema(fields[key] as FieldType);
  return { type: 'object', required: [...spec.required], properties, additionalProperties: false, 'x-shape': shape };
}

/** Definitions every rules schema file may reference. */
export const SHARED_DEFS: Readonly<Record<string, Json>> = {
  jsonValue: { description: 'Any JSON value.', type: ['null', 'boolean', 'number', 'string', 'array', 'object'] },
  unmappedEntry: {
    description: 'One verbatim source line ("Key value value") or one verbatim block.',
    anyOf: [{ type: 'string', minLength: 1, pattern: '^[^\\u0000-\\u0020=]+( [^\\u0000-\\u0020=]+)*$' }, { $ref: '#/$defs/unmappedBlock' }],
  },
};

/** The four ruleset schema files: root shape and the other shapes each file defines. */
export const RULES_SCHEMA_FILES: Readonly<Record<string, { title: string; root: ShapeName; defs: readonly ShapeName[] }>> = {
  'rules.schema.json': {
    title: RULES_SCHEMA,
    root: 'rulesFile',
    defs: [
      'unmappedBlock', 'cost', 'objectCost', 'prereqObjects', 'prereqScience', 'armorSet', 'weaponSetWeapon', 'weaponSet', 'locomotorSet',
      'component', 'vision', 'energy', 'crush', 'experience', 'geometry', 'objectEntry', 'weaponDamage', 'delayRange', 'weaponBonus',
      'weaponScatter', 'point2', 'targetPitch', 'continuousFire', 'shockWave', 'historicBonus', 'weaponEntry', 'armorEntry', 'locomotorPresentation',
      'locomotorEntry', 'upgradeEntry', 'playerEffects', 'playerEffectChange', 'playerEffectQuantity', 'scienceEntry', 'specialPowerEntry', 'commandSetSlot', 'commandSetEntry', 'commandEntry',
      'objectCreationListEntry', 'factionEntry', 'healthBonusPercent', 'gameDataAi', 'gameDataEntry',
    ],
  },
  'rules-v2.schema.json': {
    title: RULES_SCHEMA_V2,
    root: 'rulesFileV2',
    defs: [
      'unmappedBlock', 'cost', 'objectCost', 'prereqObjects', 'prereqScience', 'armorSet', 'weaponSetWeapon', 'weaponSet', 'locomotorSet',
      'componentV2', 'vision', 'energy', 'crush', 'experience', 'geometry', 'fence', 'objectEntryV2', 'weaponDamage', 'delayRange', 'weaponBonus',
      'weaponScatter', 'point2', 'point3', 'targetPitch', 'continuousFire', 'shockWave', 'historicBonus', 'weaponEntry', 'armorEntry', 'locomotorPresentation',
      'locomotorEntry', 'upgradeEntry', 'playerEffects', 'playerEffectChange', 'playerEffectQuantity', 'scienceEntry', 'specialPowerEntry', 'commandSetSlot', 'commandSetEntry', 'commandEntry',
      'oclForce', 'oclFormation', 'oclCreateObjectStep', 'oclFireWeaponStep', 'oclApplyRandomForceStep', 'oclAttackStep',
      'objectCreationListEntryV2', 'factionEntry', 'healthBonusPercent', 'gameDataAi', 'rank', 'gameDataEntryV2', 'crateObject', 'crateEntry',
    ],
  },
  'rules-v3.schema.json': {
    title: RULES_SCHEMA_V3,
    root: 'rulesFileV3',
    defs: [
      'unmappedBlock', 'cost', 'objectCost', 'prereqObjects', 'prereqScience', 'armorSet', 'weaponSetWeapon', 'weaponSet', 'locomotorSet',
      'componentV3', 'vision', 'energy', 'crush', 'experience', 'geometry', 'fence', 'objectEntryV3', 'weaponDamage', 'delayRange', 'weaponBonus',
      'weaponScatter', 'point2', 'point3', 'targetPitch', 'continuousFire', 'shockWave', 'historicBonus', 'weaponEntry', 'armorEntry', 'locomotorPresentation',
      'locomotorEntry', 'upgradeEntry', 'playerEffects', 'playerEffectChange', 'playerEffectQuantity', 'scienceEntry', 'specialPowerEntry', 'commandSetSlot', 'commandSetEntry', 'commandEntry',
      'oclForce', 'oclFormation', 'oclCreateObjectStep', 'oclFireWeaponStep', 'oclApplyRandomForceStep', 'oclAttackStep',
      'objectCreationListEntryV2', 'factionEntry', 'healthBonusPercent', 'gameDataAi', 'rank', 'gameDataAiData', 'gameDataVision', 'gameDataEntryV3',
      'crateObject', 'crateEntry', 'aiSideInfo', 'aiGatherers', 'aiBuildEntry', 'aiTeam', 'aiTeamUnit', 'aiScript', 'aiStep', 'aiObjectList',
      'aiPrioritySet', 'aiPriorityEntry', 'aiUnsupported', 'aiDoctrine', 'skirmishAiEntry',
    ],
  },
  'rules-v4.schema.json': {
    title: RULES_SCHEMA_V4,
    root: 'rulesFileV4',
    defs: [
      'unmappedBlock', 'cost', 'objectCost', 'prereqObjects', 'prereqScience', 'armorSet', 'weaponSetWeapon', 'weaponSet', 'locomotorSet',
      'componentV4', 'vision', 'energy', 'crush', 'experience', 'geometry', 'fence', 'objectEntryV4', 'weaponDamage', 'delayRange', 'weaponBonus',
      'weaponScatter', 'point2', 'point3', 'targetPitch', 'continuousFire', 'shockWave', 'historicBonus', 'weaponEntry', 'armorEntry', 'locomotorPresentation',
      'locomotorEntry', 'upgradeEntry', 'playerEffects', 'playerEffectChange', 'playerEffectQuantity', 'scienceEntry', 'specialPowerEntryV4', 'commandSetSlot', 'commandSetEntry', 'commandEntry',
      'oclForce', 'oclFormation', 'oclCreateObjectStep', 'oclFireWeaponStep', 'oclApplyRandomForceStep', 'oclAttackStep', 'oclPayloadItem',
      'oclDeliverPayloadStep', 'objectCreationListEntryV4', 'purchaseScienceSet', 'factionEntryV4', 'factionGeneral', 'brownoutTiers', 'healthBonusPercent', 'gameDataAi', 'rank',
      'gameDataAiData', 'gameDataVision', 'gameDataEntryV3', 'crateObject', 'crateEntry', 'aiSideInfo', 'aiGatherers', 'aiBuildEntry', 'aiTeam', 'aiTeamUnit',
      'aiScript', 'aiStep', 'aiObjectList', 'aiPrioritySet', 'aiPriorityEntry', 'aiUnsupported', 'aiDoctrine', 'skirmishAiEntry',
    ],
  },
  'rules-v5.schema.json': {
    title: RULES_SCHEMA_V5,
    root: 'rulesFileV5',
    defs: [
      'unmappedBlock', 'cost', 'objectCost', 'prereqObjects', 'prereqScience', 'prereqUpgrade', 'prereqWithoutUpgrade', 'armorSet', 'weaponSetWeapon', 'weaponSet', 'locomotorSet',
      'componentV5', 'vision', 'energy', 'crush', 'experience', 'geometry', 'fence', 'objectEntryV5', 'weaponDamage', 'delayRange', 'weaponBonus',
      'weaponScatter', 'point2', 'point3', 'targetPitch', 'continuousFire', 'shockWave', 'historicBonus', 'weaponEntry', 'armorEntry', 'locomotorPresentation',
      'locomotorEntry', 'upgradeEntry', 'playerEffects', 'playerEffectChange', 'playerEffectQuantity', 'scienceEntry', 'specialPowerEntryV4', 'commandSetSlot', 'commandSetEntry', 'commandEntry',
      'oclForce', 'oclFormation', 'oclCreateObjectStep', 'oclFireWeaponStep', 'oclApplyRandomForceStep', 'oclAttackStep', 'oclPayloadItem',
      'oclDeliverPayloadStep', 'objectCreationListEntryV4', 'purchaseScienceSet', 'factionEntryV4', 'factionGeneral', 'brownoutTiers', 'healthBonusPercent', 'gameDataAi', 'rank',
      'gameDataAiData', 'gameDataVision', 'gameDataEntryV5', 'crateObject', 'crateEntry', 'aiSideInfo', 'aiGatherers', 'aiBuildEntry', 'aiTeam', 'aiTeamUnit',
      'aiScript', 'aiStep', 'aiObjectList', 'aiPrioritySet', 'aiPriorityEntry', 'aiUnsupported', 'aiDoctrine', 'skirmishAiEntry',
    ],
  },
  'rules-v6.schema.json': {
    title: RULES_SCHEMA_V6,
    root: 'rulesFileV6',
    defs: [
      'unmappedBlock', 'cost', 'objectCost', 'prereqObjects', 'prereqScience', 'prereqUpgrade', 'prereqWithoutUpgrade', 'armorSet', 'weaponSetWeapon', 'weaponSet', 'locomotorSet',
      'componentV5', 'vision', 'energy', 'crush', 'experience', 'geometry', 'fence', 'objectEntryV5', 'weaponDamage', 'delayRange', 'weaponBonus',
      'weaponScatter', 'point2', 'point3', 'targetPitch', 'continuousFire', 'shockWave', 'historicBonus', 'weaponEntry', 'armorEntry', 'locomotorPresentation',
      'locomotorEntry', 'upgradeEntry', 'playerEffects', 'playerEffectChange', 'playerEffectQuantity', 'scienceEntry', 'specialPowerEntryV4', 'commandSetSlot', 'commandSetEntry', 'commandEntry',
      'oclForce', 'oclFormation', 'oclCreateObjectStep', 'oclFireWeaponStep', 'oclApplyRandomForceStep', 'oclAttackStep', 'oclPayloadItem',
      'oclDeliverPayloadStep', 'objectCreationListEntryV4', 'purchaseScienceSet', 'factionEntryV4', 'factionGeneral', 'brownoutTiers', 'healthBonusPercent', 'gameDataAi', 'rank',
      'gameDataAiData', 'gameDataVision', 'gameDataHooks', 'gameDataEntryV6', 'crateObject', 'crateEntry', 'aiSideInfo', 'aiGatherers', 'aiBuildEntry', 'aiTeam', 'aiTeamUnit',
      'aiScript', 'aiStep', 'aiObjectList', 'aiPrioritySet', 'aiPriorityEntry', 'aiUnsupported', 'aiDoctrine', 'skirmishAiEntry',
    ],
  },
  'skin-unmapped.schema.json': { title: SKIN_UNMAPPED_SCHEMA, root: 'skinUnmappedFile', defs: ['skinUnmappedEntry', 'unmappedBlock'] },
  'provenance.schema.json': { title: PROVENANCE_SCHEMA, root: 'provenanceFile', defs: ['provenanceEntry', 'provenanceSite', 'provenanceComponent'] },
  'rules-report.schema.json': {
    title: RULES_REPORT_SCHEMA,
    root: 'rulesReport',
    defs: ['generator', 'reportStore', 'unaccountedLine', 'unresolvedRef', 'reportDiagnostic'],
  },
};

/** The full text of one of the four ruleset schema files, rendered from `SHAPES` and `FIELDS`. */
export function renderRulesSchema(file: string): string {
  const spec = RULES_SCHEMA_FILES[file];
  if (!spec) throw new Error(`not a ruleset schema file: ${file}`);
  const root: Json = { $schema: 'https://json-schema.org/draft/2020-12/schema', title: spec.title, ...shapeSchema(spec.root) };
  if (spec.root === 'rulesFile') {
    // an entry must match the shape of the file's kind
    root.allOf = RULES_KINDS.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { entries: { items: { $ref: `#/$defs/${ENTRY_SHAPE[kind]}` } } } },
    }));
  }
  if (spec.root === 'rulesFileV2') {
    root.allOf = RULES_KINDS_V2.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { entries: { items: { $ref: `#/$defs/${ENTRY_SHAPE_V2[kind]}` } } } },
    }));
  }
  if (spec.root === 'rulesFileV3') {
    root.allOf = RULES_KINDS_V3.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { entries: { items: { $ref: `#/$defs/${ENTRY_SHAPE_V3[kind]}` } } } },
    }));
  }
  if (spec.root === 'rulesFileV4') {
    root.allOf = RULES_KINDS_V4.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { entries: { items: { $ref: `#/$defs/${ENTRY_SHAPE_V4[kind]}` } } } },
    }));
  }
  if (spec.root === 'rulesFileV5') {
    root.allOf = RULES_KINDS_V5.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { entries: { items: { $ref: `#/$defs/${ENTRY_SHAPE_V5[kind]}` } } } },
    }));
  }
  if (spec.root === 'rulesFileV6') {
    root.allOf = RULES_KINDS_V6.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { entries: { items: { $ref: `#/$defs/${ENTRY_SHAPE_V6[kind]}` } } } },
    }));
  }
  const defs: Json = {};
  for (const shape of spec.defs) defs[shape] = shapeSchema(shape);
  const text = JSON.stringify({ ...root, $defs: defs });
  for (const name of Object.keys(SHARED_DEFS)) if (text.includes(`#/$defs/${name}`)) defs[name] = SHARED_DEFS[name];
  return JSON.stringify({ ...root, $defs: defs }, null, 2) + '\n';
}

// ── checker ───────────────────────────────────────────────────────────────────

/** A source line is its tokens joined by single spaces; tokens hold no whitespace, control byte or '='. */
const LINE = /^[^\u0000- =]+(?: [^\u0000- =]+)*$/;

function checkUnmapped(c: Ctx, v: unknown, path: string): void {
  if (!c.array(v, path)) return;
  v.forEach((e, i) => {
    const p = `${path}[${i}]`;
    if (typeof e === 'string') {
      if (!LINE.test(e)) c.err(p, `not a source line (tokens separated by single spaces, no '=' or control bytes): ${JSON.stringify(e)}`);
      return;
    }
    if (c.object(e, p, 'unmappedBlock')) {
      if (c.str(e.block, `${p}.block`, true) && !LINE.test(e.block)) c.err(`${p}.block`, 'not a block header (tokens separated by single spaces)');
      checkUnmapped(c, e.entries, `${p}.entries`);
    }
  });
}

function checkJson(c: Ctx, v: unknown, path: string): void {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return;
  if (typeof v === 'number') { if (!Number.isFinite(v)) c.err(path, 'expected a finite number'); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => checkJson(c, x, `${path}[${i}]`)); return; }
  if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) checkJson(c, x, `${path}[${JSON.stringify(k)}]`); return; }
  c.err(path, 'not a JSON value');
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkType(c: Ctx, v: unknown, path: string, t: FieldType): void {
  if (v === undefined) return; // a missing key is reported by the parent shape
  switch (t.t) {
    case 'str': c.str(v, path, t.nonEmpty ?? false); return;
    case 'num': c.num(v, path); return;
    case 'int':
      if (c.num(v, path)) {
        if (!Number.isInteger(v)) c.err(path, 'expected an integer');
        else if (t.min !== undefined && v < t.min) c.err(path, `must be >= ${t.min}`);
      }
      return;
    case 'bool': c.bool(v, path); return;
    case 'enum': c.enumOf(v, path, t.values); return;
    case 'literal': c.literal(v, path, t.value); return;
    case 'nullable': if (v !== null) checkType(c, v, path, t.of); return;
    case 'array':
      if (c.array(v, path)) {
        if (t.length !== undefined && v.length !== t.length) c.err(path, `expected exactly ${t.length} items`);
        v.forEach((x, i) => checkType(c, x, `${path}[${i}]`, t.of));
      }
      return;
    case 'obj': checkShape(c, v, path, t.shape); return;
    case 'union': {
      if (!isRecord(v)) { c.err(path, 'expected an object'); return; }
      const hit = t.shapes.find((s) => SHAPES[s].required.some((k) => k in v));
      if (hit === undefined) c.err(path, `expected one of: ${t.shapes.map((s) => `{${SHAPES[s].required.join(', ')}}`).join(' | ')}`);
      else checkShape(c, v, path, hit);
      return;
    }
    case 'tagged': {
      if (!isRecord(v)) { c.err(path, 'expected an object'); return; }
      const tag = v[t.tag];
      const shape = typeof tag === 'string' ? t.shapes[tag] : undefined;
      if (shape === undefined) c.err(`${path}.${t.tag}`, `expected one of: ${Object.keys(t.shapes).join(', ')}`);
      else checkShape(c, v, path, shape);
      return;
    }
    case 'recordNum':
      if (!isRecord(v)) c.err(path, 'expected an object');
      else for (const [k, x] of Object.entries(v)) c.num(x, `${path}[${JSON.stringify(k)}]`);
      return;
    case 'recordJson':
      if (!isRecord(v)) c.err(path, 'expected an object');
      else checkJson(c, v, path);
      return;
    case 'unmapped': checkUnmapped(c, v, path); return;
    case 'entries': c.array(v, path); return;
    case 'entriesV2': c.array(v, path); return;
    case 'entriesV3': c.array(v, path); return;
    case 'entriesV4': c.array(v, path); return;
    case 'entriesV5': c.array(v, path); return;
    case 'entriesV6': c.array(v, path); return;
    case 'json': checkJson(c, v, path); return;
  }
}

function checkShape(c: Ctx, v: unknown, path: string, shape: ShapeName): void {
  if (!c.object(v, path, shape)) return;
  const fields = FIELDS[shape];
  if (!fields) throw new Error(`no field table for shape "${shape}"`);
  for (const [key, t] of Object.entries(fields)) checkType(c, v[key], `${path}.${key}`, t);
  AFTER[shape]?.(c, v, path);
}

// ── rules beyond field types ──────────────────────────────────────────────────

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** An entry's key in its file: its id, and for a 2050 general's plan (a `skirmishAi` entry: it has a `buildList`, and `general`; an object's `general` is another field) the id and the general's upgrade, so a faction's plans are told apart. */
const entryKey = (e: Record<string, unknown>): string => (typeof e.general === 'string' && Array.isArray(e.buildList) ? `${String(e.id)}|${e.general}` : String(e.id));

function checkSortedUnique(c: Ctx, values: readonly string[], path: string, what: string): void {
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1] as string;
    const cur = values[i] as string;
    if (prev === cur) c.err(`${path}[${i}]`, `duplicate ${what} "${cur}"`);
    else if (prev > cur) { c.err(path, `${what}s must be sorted ascending (UTF-16 order): "${prev}" before "${cur}"`); return; }
  }
}

/** A set's `key` is its conditions joined by '+', and the conditions are sorted and unique (the overlay address). */
function checkSetKey(c: Ctx, s: Record<string, unknown>, path: string): void {
  const conditions = strList(s.conditions);
  checkSortedUnique(c, conditions, `${path}.conditions`, 'condition');
  if (typeof s.key === 'string' && s.key !== conditions.join('+')) {
    c.err(`${path}.key`, `must be the conditions joined by '+' (${JSON.stringify(conditions.join('+'))}); got ${JSON.stringify(s.key)}`);
  }
}

/** A ladder holds one command set per rank. */
function uniqueSetRanks(c: Ctx, sets: unknown, path: string): void {
  if (!Array.isArray(sets)) return;
  const seen = new Set<unknown>();
  sets.forEach((s, i) => {
    const rank = isRecord(s) ? s.rank : undefined;
    if (rank === undefined) return;
    if (seen.has(rank)) c.err(`${path}[${i}].rank`, `rank ${String(rank)} appears twice`);
    seen.add(rank);
  });
}

function uniqueKeys(c: Ctx, items: unknown, path: string, key: string, what: string): void {
  if (!Array.isArray(items)) return;
  c.unique(items.map((x) => (isRecord(x) ? x[key] : undefined)).filter((x): x is string => typeof x === 'string'), path, what);
}

/** One script argument (`AiArgV3`): a number, string or boolean, or an object with exactly one of the keys `cmp`, `area`, `player`, `team`. */
function checkAiArg(c: Ctx, a: unknown, path: string): void {
  if (typeof a === 'number') { if (!Number.isFinite(a)) c.err(path, 'expected a finite number'); return; }
  if (typeof a === 'string' || typeof a === 'boolean') return;
  if (!isRecord(a)) { c.err(path, 'expected a number, string, boolean or a { cmp | area | player | team } token'); return; }
  const keys = Object.keys(a);
  const tag = keys[0];
  if (keys.length !== 1 || tag === undefined) { c.err(path, 'a token object has exactly one key: cmp, area, player or team'); return; }
  const value = a[tag];
  const named = (v: unknown, p: string, words: readonly string[]): void => {
    if (typeof v === 'string') { if (!words.includes(v)) c.err(p, `expected one of: ${words.join(', ')}`); return; }
    if (isRecord(v) && Object.keys(v).length === 1) {
      const n = Object.values(v)[0];
      if (typeof n === 'string' && n.length > 0 && (tag === 'area' ? 'map' in v : 'named' in v)) return;
    }
    c.err(p, `expected one of: ${words.join(', ')}, or { ${tag === 'area' ? 'map' : 'named'}: name }`);
  };
  switch (tag) {
    case 'cmp': c.enumOf(value, `${path}.cmp`, AI_CMP_VALUES); return;
    case 'area': named(value, `${path}.area`, AI_AREA_TOKENS); return;
    case 'player': named(value, `${path}.player`, AI_PLAYER_TOKENS); return;
    case 'team': named(value, `${path}.team`, AI_TEAM_TOKENS); return;
    default: c.err(`${path}.${tag}`, 'unknown token key (expected cmp, area, player or team)');
  }
}

const AFTER: Partial<Record<ShapeName, (c: Ctx, v: Record<string, unknown>, path: string) => void>> = {
  armorSet: (c, v, path) => checkSetKey(c, v, path),
  weaponSet: (c, v, path) => {
    checkSetKey(c, v, path);
    uniqueKeys(c, v.weapons, `${path}.weapons`, 'slot', 'weapon slot');
  },
  component: (c, v, path) => {
    // a component of an M4 type carries exactly its typed config (packages/packs/src/simComponents.ts)
    if (typeof v.type !== 'string' || !isRecord(v.config)) return;
    for (const issue of validateComponentConfig(v.type, v.config).errors) c.err(`${path}.config${issue.path === '' ? '' : `.${issue.path}`}`, issue.message);
  },
  componentV2: (c, v, path) => {
    // an M4 type carries its typed config, an M5 type (simComponentsV2.ts) its own; any other type is not constrained
    if (typeof v.type !== 'string' || !isRecord(v.config)) return;
    const issues = isSimComponentTypeV2(v.type) ? validateComponentConfigV2(v.type, v.config).errors : validateComponentConfig(v.type, v.config).errors;
    for (const issue of issues) c.err(`${path}.config${issue.path === '' ? '' : `.${issue.path}`}`, issue.message);
  },
  componentV3: (c, v, path) => {
    // an M6 type carries its descriptor (simComponentsV3.ts), an M5 type its own, an M4 type its typed config; any other type is not constrained
    if (typeof v.type !== 'string' || !isRecord(v.config)) return;
    const issues = isSimComponentTypeV3(v.type)
      ? validateComponentConfigV3(v.type, v.config).errors
      : isSimComponentTypeV2(v.type) ? validateComponentConfigV2(v.type, v.config).errors : validateComponentConfig(v.type, v.config).errors;
    for (const issue of issues) c.err(`${path}.config${issue.path === '' ? '' : `.${issue.path}`}`, issue.message);
  },
  componentV4: (c, v, path) => {
    // an M6b type carries its descriptor (simComponentsV4.ts), an M6 type its own (V3), an M5 type its own, an M4 type its typed config
    if (typeof v.type !== 'string' || !isRecord(v.config)) return;
    const issues = isSimComponentTypeM3b(v.type)
      ? validateComponentConfigM3b(v.type, v.config).errors
      : isSimComponentTypeV4(v.type)
      ? validateComponentConfigV4(v.type, v.config).errors
      : isSimComponentTypeV3(v.type)
        ? validateComponentConfigV3(v.type, v.config).errors
        : isSimComponentTypeV2(v.type) ? validateComponentConfigV2(v.type, v.config).errors : validateComponentConfig(v.type, v.config).errors;
    for (const issue of issues) c.err(`${path}.config${issue.path === '' ? '' : `.${issue.path}`}`, issue.message);
  },
  componentV5: (c, v, path) => {
    // a GLA type carries its descriptor (simComponentsV5.ts), an M3b or M6b type its own, then V3, V2 and the M4 typed configs
    if (typeof v.type !== 'string' || !isRecord(v.config)) return;
    const issues = isSimComponentTypeU2050(v.type)
      ? validateComponentConfigU2050(v.type, v.config).errors
      : isSimComponentTypeEngine(v.type)
      ? validateComponentConfigEngine(v.type, v.config).errors
      : isSimComponentTypeV5(v.type)
      ? validateComponentConfigV5(v.type, v.config).errors
      : isSimComponentTypeM3b(v.type)
      ? validateComponentConfigM3b(v.type, v.config).errors
      : isSimComponentTypeV4(v.type)
      ? validateComponentConfigV4(v.type, v.config).errors
      : isSimComponentTypeV3(v.type)
        ? validateComponentConfigV3(v.type, v.config).errors
        : isSimComponentTypeV2(v.type) ? validateComponentConfigV2(v.type, v.config).errors : validateComponentConfig(v.type, v.config).errors;
    for (const issue of issues) c.err(`${path}.config${issue.path === '' ? '' : `.${issue.path}`}`, issue.message);
  },
  objectEntryV5: (c, v, path) => {
    uniqueKeys(c, v.armorSets, `${path}.armorSets`, 'key', 'armor set key');
    uniqueKeys(c, v.weaponSets, `${path}.weaponSets`, 'key', 'weapon set key');
    uniqueKeys(c, v.locomotorSets, `${path}.locomotorSets`, 'set', 'locomotor set');
    uniqueKeys(c, v.components, `${path}.components`, 'key', 'component key');
  },
  gameDataEntryV5: (c, v, path) => {
    if (!Array.isArray(v.ranks)) return;
    v.ranks.forEach((r, i) => {
      const n = isRecord(r) ? r.level : undefined;
      if (typeof n === 'number' && n !== i + 1) c.err(`${path}.ranks[${i}].level`, `ranks must be numbered 1, 2, 3 ... in order; got ${n} at position ${i + 1}`);
    });
  },
  gameDataEntryV6: (c, v, path) => {
    if (!Array.isArray(v.ranks)) return;
    v.ranks.forEach((r, i) => {
      const n = isRecord(r) ? r.level : undefined;
      if (typeof n === 'number' && n !== i + 1) c.err(`${path}.ranks[${i}].level`, `ranks must be numbered 1, 2, 3 ... in order; got ${n} at position ${i + 1}`);
    });
  },
  objectEntryV4: (c, v, path) => {
    uniqueKeys(c, v.armorSets, `${path}.armorSets`, 'key', 'armor set key');
    uniqueKeys(c, v.weaponSets, `${path}.weaponSets`, 'key', 'weapon set key');
    uniqueKeys(c, v.locomotorSets, `${path}.locomotorSets`, 'set', 'locomotor set');
    uniqueKeys(c, v.components, `${path}.components`, 'key', 'component key');
  },
  purchaseScienceSet: (c, v, path) => {
    if (typeof v.rank === 'number' && ![1, 2, 3, 4, 5].includes(v.rank)) c.err(`${path}.rank`, 'expected 1 to 5 (Zero Hour: the Rank1, Rank3 and Rank8 sets, Rank8 holds the rank-5 buys; 2050: one set per rank, the card sets at ranks 2 to 5)');
  },
  factionEntryV4: (c, v, path) => {
    const tiers = v.brownoutTiers;
    if (isRecord(tiers) && typeof tiers.fireDeficit === 'number' && typeof tiers.offlineDeficit === 'number' && tiers.offlineDeficit < tiers.fireDeficit) {
      c.err(`${path}.brownoutTiers.offlineDeficit`, 'the offline tier (3) cannot start before the slower-fire tier (2): offlineDeficit must be at least fireDeficit');
    }
    uniqueSetRanks(c, v.purchaseScienceSets, `${path}.purchaseScienceSets`);
    if (Array.isArray(v.ranks)) {
      v.ranks.forEach((r, i) => {
        const n = isRecord(r) ? r.level : undefined;
        if (typeof n === 'number' && n !== i + 1) c.err(`${path}.ranks[${i}].level`, `ranks must be numbered 1, 2, 3 ... in order; got ${n} at position ${i + 1}`);
      });
    }
    if (!Array.isArray(v.generals)) return;
    const ids = new Set<unknown>();
    const upgrades = new Set<unknown>();
    v.generals.forEach((g, i) => {
      if (!isRecord(g)) return;
      if (ids.has(g.id)) c.err(`${path}.generals[${i}].id`, `general ${String(g.id)} appears twice`);
      if (upgrades.has(g.upgrade)) c.err(`${path}.generals[${i}].upgrade`, `upgrade ${String(g.upgrade)} belongs to two generals of one faction`);
      ids.add(g.id);
      upgrades.add(g.upgrade);
      uniqueSetRanks(c, g.purchaseScienceSets, `${path}.generals[${i}].purchaseScienceSets`);
    });
  },
  objectEntryV3: (c, v, path) => {
    uniqueKeys(c, v.armorSets, `${path}.armorSets`, 'key', 'armor set key');
    uniqueKeys(c, v.weaponSets, `${path}.weaponSets`, 'key', 'weapon set key');
    uniqueKeys(c, v.locomotorSets, `${path}.locomotorSets`, 'set', 'locomotor set');
    uniqueKeys(c, v.components, `${path}.components`, 'key', 'component key');
  },
  gameDataEntryV3: (c, v, path) => {
    if (!Array.isArray(v.ranks)) return;
    v.ranks.forEach((r, i) => {
      const n = isRecord(r) ? r.level : undefined;
      if (typeof n === 'number' && n !== i + 1) c.err(`${path}.ranks[${i}].level`, `ranks must be numbered 1, 2, 3 ... in order; got ${n} at position ${i + 1}`);
    });
  },
  aiStep: (c, v, path) => {
    // arguments are numbers, strings, booleans or one of the tagged tokens of plan 6.4 (`AiArgV3`)
    if (!Array.isArray(v.args)) return;
    v.args.forEach((a, i) => checkAiArg(c, a, `${path}.args[${i}]`));
  },
  aiScript: (c, v, path) => {
    checkSortedUnique(c, strList(v.difficulties).slice().sort(), `${path}.difficulties`, 'difficulty');
    // `when` may be empty: a script with no condition group never fires in the game (`ScriptEngine::evaluateConditions`), and the importer drops the empty AND
    // groups the game skips; an always-true script says so with an `always` condition
    void v.when;
  },
  skirmishAiEntry: (c, v, path) => {
    uniqueKeys(c, v.teams, `${path}.teams`, 'name', 'team name');
    uniqueKeys(c, v.objectLists, `${path}.objectLists`, 'name', 'object list name');
    uniqueKeys(c, v.attackPrioritySets, `${path}.attackPrioritySets`, 'name', 'attack priority set name');
    // team script references are not checked: the stock lists name scripts they do not define (a missing production condition never builds the team,
    // `TeamPrototype::evaluateProductionCondition`), and the importer reports each as a warning
  },
  objectEntryV2: (c, v, path) => {
    uniqueKeys(c, v.armorSets, `${path}.armorSets`, 'key', 'armor set key');
    uniqueKeys(c, v.weaponSets, `${path}.weaponSets`, 'key', 'weapon set key');
    uniqueKeys(c, v.locomotorSets, `${path}.locomotorSets`, 'set', 'locomotor set');
    uniqueKeys(c, v.components, `${path}.components`, 'key', 'component key');
  },
  gameDataEntryV2: (c, v, path) => {
    if (!Array.isArray(v.ranks)) return;
    v.ranks.forEach((r, i) => {
      const n = isRecord(r) ? r.level : undefined;
      if (typeof n === 'number' && n !== i + 1) c.err(`${path}.ranks[${i}].level`, `ranks must be numbered 1, 2, 3 ... in order; got ${n} at position ${i + 1}`);
    });
  },
  objectEntry: (c, v, path) => {
    uniqueKeys(c, v.armorSets, `${path}.armorSets`, 'key', 'armor set key');
    uniqueKeys(c, v.weaponSets, `${path}.weaponSets`, 'key', 'weapon set key');
    uniqueKeys(c, v.locomotorSets, `${path}.locomotorSets`, 'set', 'locomotor set');
    uniqueKeys(c, v.components, `${path}.components`, 'key', 'component key');
  },
  commandSetEntry: (c, v, path) => {
    if (!Array.isArray(v.slots)) return;
    let last = 0;
    v.slots.forEach((s, i) => {
      const n = isRecord(s) ? s.slot : undefined;
      if (typeof n !== 'number') return;
      if (n <= last) c.err(`${path}.slots[${i}].slot`, `slots must be strictly ascending; ${n} follows ${last}`);
      last = n;
    });
  },
  armorEntry: (c, v, path) => {
    if (isRecord(v.damagePercent)) checkSortedUnique(c, Object.keys(v.damagePercent), `${path}.damagePercent`, 'damage type key');
  },
  provenanceEntry: (c, v, path) => {
    // line 0 is the span of an entry created in code (the built-in veterancy upgrades), and only of those
    for (const k of ['line', 'endLine'] as const) {
      if (typeof v[k] === 'number' && v[k] < 1 && v.copiedFrom !== 'builtin') c.err(`${path}.${k}`, "must be >= 1 unless copiedFrom is 'builtin'");
    }
    if (typeof v.line === 'number' && typeof v.endLine === 'number' && v.endLine < v.line) c.err(`${path}.endLine`, 'must be >= line');
    uniqueKeys(c, v.components, `${path}.components`, 'key', 'component key');
  },
};

/**
 * 2050 promotion cards: a science's `excludes` must name sciences of the file, never itself, and be symmetric (if A excludes B, B excludes A), so the verdict reads one side and still refuses
 * both orders. The importer never writes the field, so a Zero Hour file has nothing to check.
 */
function checkScienceExcludes(c: Ctx, entries: unknown[], path: string): void {
  const byId = new Map<string, unknown>();
  for (const e of entries) if (isRecord(e) && typeof e.id === 'string') byId.set(e.id, e);
  entries.forEach((e, i) => {
    if (!isRecord(e) || typeof e.id !== 'string' || !Array.isArray(e.excludes)) return;
    for (const x of e.excludes) {
      if (typeof x !== 'string') continue;
      const other = byId.get(x);
      if (x === e.id) c.err(`${path}[${i}].excludes`, `"${e.id}" excludes itself`);
      else if (other === undefined) c.err(`${path}[${i}].excludes`, `"${x}" is not a science of the file`);
      else if (!isRecord(other) || !Array.isArray(other.excludes) || !other.excludes.includes(e.id)) c.err(`${path}[${i}].excludes`, `"${e.id}" excludes "${x}" but "${x}" does not exclude "${e.id}" (excludes must be symmetric)`);
    }
  });
}

/**
 * 2050 generals: a science's `grantsSciences` must name sciences of the file and never itself (a grant is added directly, so a cycle is harmless to the sim, but a name that is not a science would
 * be granted as nothing). `grantsUpgrades` names upgrades, which live in another file: the sim and the toolchain check those against the whole pack. Zero Hour files carry neither field.
 */
function checkScienceGrants(c: Ctx, entries: unknown[], path: string): void {
  const ids = new Set<string>();
  for (const e of entries) if (isRecord(e) && typeof e.id === 'string') ids.add(e.id);
  entries.forEach((e, i) => {
    if (!isRecord(e) || typeof e.id !== 'string' || !Array.isArray(e.grantsSciences)) return;
    for (const x of e.grantsSciences) {
      if (typeof x !== 'string') continue;
      if (x === e.id) c.err(`${path}[${i}].grantsSciences`, `"${e.id}" grants itself`);
      else if (!ids.has(x)) c.err(`${path}[${i}].grantsSciences`, `"${x}" is not a science of the file`);
    }
  });
}

/** The factors whose presence is the effect, so a value of 0 is meaningful (Firewalkers' `heat.splash` 0: no splash). Every other factor must be above 0. */
const PRESENCE_FACTORS: readonly string[] = ['heat.splash'];

/**
 * 2050 player effects: only a player upgrade carries `playerEffects`; each `cost` or `buildTime` change selects by at least one kind or object; a factor is a positive number (a product of
 * factors is what a mechanic reads, and zero or a negative would silence or invert it).
 */
function checkUpgradePlayerEffects(c: Ctx, entries: unknown[], path: string): void {
  entries.forEach((e, i) => {
    if (!isRecord(e) || !isRecord(e.playerEffects)) return;
    const fx = e.playerEffects;
    const at = `${path}[${i}].playerEffects`;
    if (e.type !== 'player') c.err(at, 'only a player upgrade may carry playerEffects');
    for (const key of ['cost', 'buildTime'] as const) {
      const list = fx[key];
      if (!Array.isArray(list)) continue;
      list.forEach((ch, j) => {
        if (!isRecord(ch)) return;
        const kinds = Array.isArray(ch.kinds) ? ch.kinds.length : 0;
        const objects = Array.isArray(ch.objects) ? ch.objects.length : 0;
        if (kinds + objects === 0) c.err(`${at}.${key}[${j}]`, 'a change must select by at least one kind or object');
        if (typeof ch.percent === 'number' && !(ch.percent > -100)) c.err(`${at}.${key}[${j}].percent`, 'percent must be above -100 (a change of -100 or less would make the object free or negative)');
      });
    }
    if (isRecord(fx.factors)) {
      for (const [name, x] of Object.entries(fx.factors)) {
        if (typeof x !== 'number') continue;
        if (PRESENCE_FACTORS.includes(name) ? !(x >= 0) : !(x > 0)) c.err(`${at}.factors[${JSON.stringify(name)}]`, PRESENCE_FACTORS.includes(name) ? 'a factor must be 0 or above' : 'a factor must be above 0');
      }
    }
    if (Array.isArray(fx.quantity)) {
      const seen = new Set<string>();
      fx.quantity.forEach((q, j) => {
        if (!isRecord(q)) return;
        if (typeof q.quantity === 'number' && !(Number.isInteger(q.quantity) && q.quantity >= 1)) c.err(`${at}.quantity[${j}].quantity`, 'quantity must be an integer of at least 1');
        if (typeof q.object === 'string') {
          if (seen.has(q.object)) c.err(`${at}.quantity[${j}].object`, `quantity for "${q.object}" is named twice`);
          seen.add(q.object);
        }
      });
    }
  });
}

/** Entries sorted by (kind order, id) with no repeated pair; used by the skin and provenance files. */
function checkKindIdOrder(c: Ctx, entries: unknown, path: string): void {
  if (!Array.isArray(entries)) return;
  let prev: { rank: number; id: string } | null = null;
  entries.forEach((e, i) => {
    if (!isRecord(e) || typeof e.id !== 'string') return;
    const rank = RULES_KINDS_V3.indexOf(e.kind as RulesKindV3);
    if (rank < 0) return;
    if (prev) {
      if (rank === prev.rank && e.id === prev.id) c.err(`${path}[${i}]`, `duplicate entry ${String(e.kind)} "${e.id}"`);
      else if (rank < prev.rank || (rank === prev.rank && e.id < prev.id)) {
        c.err(`${path}[${i}]`, `entries must be sorted by kind (${RULES_KINDS_V3.join(', ')}) then id; ${String(e.kind)} "${e.id}" is out of order`);
      }
    }
    prev = { rank, id: e.id };
  });
}

// ── public validators ─────────────────────────────────────────────────────────

/** Ctx.object ignores `undefined` (a missing key); a whole missing document is an error. */
function document(c: Ctx, v: unknown, shape: ShapeName): void {
  if (v === undefined) c.err('$', 'missing document');
  else checkShape(c, v, '$', shape);
}

/**
 * One `zh-rules/rules/<kind>.json`: the envelope, every entry against its kind's shape, ids sorted and unique. A file
 * whose `schema` is `gen.rules/2` is checked against the schema-2 shapes (`validateRulesFileV2`).
 */
export function validateRulesFile(v: unknown): ValidationResult<RulesFileV0> {
  if (isRecord(v) && v.schema === RULES_SCHEMA_V2) return validateRulesFileV2(v) as unknown as ValidationResult<RulesFileV0>;
  if (isRecord(v) && v.schema === RULES_SCHEMA_V3) return validateRulesFileV3(v) as unknown as ValidationResult<RulesFileV0>;
  if (isRecord(v) && v.schema === RULES_SCHEMA_V4) return validateRulesFileV4(v) as unknown as ValidationResult<RulesFileV0>;
  if (isRecord(v) && v.schema === RULES_SCHEMA_V5) return validateRulesFileV5(v) as unknown as ValidationResult<RulesFileV0>;
  if (isRecord(v) && v.schema === RULES_SCHEMA_V6) return validateRulesFileV6(v) as unknown as ValidationResult<RulesFileV0>;
  const c = new Ctx();
  if (v === undefined) c.err('$', 'missing document');
  else if (c.object(v, '$', 'rulesFile')) {
    c.literal(v.schema, '$.schema', RULES_SCHEMA);
    c.enumOf(v.kind, '$.kind', RULES_KINDS);
    const kind = RULES_KINDS.find((k) => k === v.kind);
    if (c.array(v.entries, '$.entries')) {
      v.entries.forEach((e, i) => {
        if (kind) checkShape(c, e, `$.entries[${i}]`, ENTRY_SHAPE[kind]);
      });
      checkSortedUnique(c, v.entries.map((e) => (isRecord(e) && typeof e.id === 'string' ? entryKey(e) : '')).filter((x) => x !== ''), '$.entries', 'id');
      if (v.kind === 'sciences') { checkScienceExcludes(c, v.entries, '$.entries'); checkScienceGrants(c, v.entries, '$.entries'); }
      if (v.kind === 'upgrades') checkUpgradePlayerEffects(c, v.entries, '$.entries');
    }
  }
  return result(c, v);
}

export function validateSkinUnmapped(v: unknown): ValidationResult<SkinUnmappedFileV0> {
  const c = new Ctx();
  document(c, v, 'skinUnmappedFile');
  if (isRecord(v)) checkKindIdOrder(c, v.entries, '$.entries');
  return result(c, v);
}

export function validateProvenance(v: unknown): ValidationResult<ProvenanceFileV0> {
  const c = new Ctx();
  document(c, v, 'provenanceFile');
  if (isRecord(v)) checkKindIdOrder(c, v.entries, '$.entries');
  return result(c, v);
}

export function validateRulesReport(v: unknown): ValidationResult<RulesReportV0> {
  const c = new Ctx();
  document(c, v, 'rulesReport');
  return result(c, v);
}

/** One `zh-rules/rules/<kind>.json` at schema `gen.rules/2`: component configs of the M5 types are checked against their descriptors. */
export function validateRulesFileV2(v: unknown): ValidationResult<RulesFileV2> {
  const c = new Ctx();
  if (v === undefined) c.err('$', 'missing document');
  else if (c.object(v, '$', 'rulesFileV2')) {
    c.literal(v.schema, '$.schema', RULES_SCHEMA_V2);
    c.enumOf(v.kind, '$.kind', RULES_KINDS_V2);
    const kind = RULES_KINDS_V2.find((k) => k === v.kind);
    if (c.array(v.entries, '$.entries')) {
      v.entries.forEach((e, i) => {
        if (kind) checkShape(c, e, `$.entries[${i}]`, ENTRY_SHAPE_V2[kind]);
      });
      checkSortedUnique(c, v.entries.map((e) => (isRecord(e) && typeof e.id === 'string' ? entryKey(e) : '')).filter((x) => x !== ''), '$.entries', 'id');
      if (v.kind === 'sciences') { checkScienceExcludes(c, v.entries, '$.entries'); checkScienceGrants(c, v.entries, '$.entries'); }
      if (v.kind === 'upgrades') checkUpgradePlayerEffects(c, v.entries, '$.entries');
    }
  }
  return result(c, v);
}

/** One `zh-rules/rules/<kind>.json` at schema `gen.rules/3`: M6 component configs are checked against their descriptors, a `skirmishAi` entry against its shape. */
export function validateRulesFileV3(v: unknown): ValidationResult<RulesFileV3> {
  const c = new Ctx();
  if (v === undefined) c.err('$', 'missing document');
  else if (c.object(v, '$', 'rulesFileV3')) {
    c.literal(v.schema, '$.schema', RULES_SCHEMA_V3);
    c.enumOf(v.kind, '$.kind', RULES_KINDS_V3);
    const kind = RULES_KINDS_V3.find((k) => k === v.kind);
    if (c.array(v.entries, '$.entries')) {
      v.entries.forEach((e, i) => {
        if (kind) checkShape(c, e, `$.entries[${i}]`, ENTRY_SHAPE_V3[kind]);
      });
      checkSortedUnique(c, v.entries.map((e) => (isRecord(e) && typeof e.id === 'string' ? entryKey(e) : '')).filter((x) => x !== ''), '$.entries', 'id');
      if (v.kind === 'sciences') { checkScienceExcludes(c, v.entries, '$.entries'); checkScienceGrants(c, v.entries, '$.entries'); }
      if (v.kind === 'upgrades') checkUpgradePlayerEffects(c, v.entries, '$.entries');
    }
  }
  return result(c, v);
}

/** One `zh-rules/rules/<kind>.json` at schema `gen.rules/4`: M6b component configs are checked against their descriptors, the new fields of powers, factions and creation lists against their shapes. */
export function validateRulesFileV4(v: unknown): ValidationResult<RulesFileV4> {
  const c = new Ctx();
  if (v === undefined) c.err('$', 'missing document');
  else if (c.object(v, '$', 'rulesFileV4')) {
    c.literal(v.schema, '$.schema', RULES_SCHEMA_V4);
    c.enumOf(v.kind, '$.kind', RULES_KINDS_V4);
    const kind = RULES_KINDS_V4.find((k) => k === v.kind);
    if (c.array(v.entries, '$.entries')) {
      v.entries.forEach((e, i) => {
        if (kind) checkShape(c, e, `$.entries[${i}]`, ENTRY_SHAPE_V4[kind]);
      });
      checkSortedUnique(c, v.entries.map((e) => (isRecord(e) && typeof e.id === 'string' ? entryKey(e) : '')).filter((x) => x !== ''), '$.entries', 'id');
      if (v.kind === 'sciences') { checkScienceExcludes(c, v.entries, '$.entries'); checkScienceGrants(c, v.entries, '$.entries'); }
      if (v.kind === 'upgrades') checkUpgradePlayerEffects(c, v.entries, '$.entries');
    }
  }
  return result(c, v);
}

/** One `zh-rules/rules/<kind>.json` at schema `gen.rules/5`: GLA component configs are checked against their descriptors (simComponentsV5.ts), `gameData` carries `maxTunnelCapacity`. */
export function validateRulesFileV5(v: unknown): ValidationResult<RulesFileV5> {
  const c = new Ctx();
  if (v === undefined) c.err('$', 'missing document');
  else if (c.object(v, '$', 'rulesFileV5')) {
    c.literal(v.schema, '$.schema', RULES_SCHEMA_V5);
    c.enumOf(v.kind, '$.kind', RULES_KINDS_V5);
    const kind = RULES_KINDS_V5.find((k) => k === v.kind);
    if (c.array(v.entries, '$.entries')) {
      v.entries.forEach((e, i) => {
        if (kind) checkShape(c, e, `$.entries[${i}]`, ENTRY_SHAPE_V5[kind]);
      });
      checkSortedUnique(c, v.entries.map((e) => (isRecord(e) && typeof e.id === 'string' ? entryKey(e) : '')).filter((x) => x !== ''), '$.entries', 'id');
      if (v.kind === 'sciences') { checkScienceExcludes(c, v.entries, '$.entries'); checkScienceGrants(c, v.entries, '$.entries'); }
      if (v.kind === 'upgrades') checkUpgradePlayerEffects(c, v.entries, '$.entries');
    }
  }
  return result(c, v);
}

/** One `<pack>/rules/<kind>.json` at schema `gen.rules/6`: as schema 5, and `gameData` carries `hooks`. */
export function validateRulesFileV6(v: unknown): ValidationResult<RulesFileV6> {
  const c = new Ctx();
  if (v === undefined) c.err('$', 'missing document');
  else if (c.object(v, '$', 'rulesFileV6')) {
    c.literal(v.schema, '$.schema', RULES_SCHEMA_V6);
    c.enumOf(v.kind, '$.kind', RULES_KINDS_V6);
    const kind = RULES_KINDS_V6.find((k) => k === v.kind);
    if (c.array(v.entries, '$.entries')) {
      v.entries.forEach((e, i) => {
        if (kind) checkShape(c, e, `$.entries[${i}]`, ENTRY_SHAPE_V6[kind]);
      });
      checkSortedUnique(c, v.entries.map((e) => (isRecord(e) && typeof e.id === 'string' ? entryKey(e) : '')).filter((x) => x !== ''), '$.entries', 'id');
      if (v.kind === 'sciences') { checkScienceExcludes(c, v.entries, '$.entries'); checkScienceGrants(c, v.entries, '$.entries'); }
      if (v.kind === 'upgrades') checkUpgradePlayerEffects(c, v.entries, '$.entries');
    }
  }
  return result(c, v);
}

// ── converter seams (decision M6-D3: earlier versions stay valid) ─────────────────────

/** Stock `AIData.ini` values (plan 3.1): what a v2 pack's `gameData` reads as at schema 3 until a re-import fills the real ones. */
export const DEFAULT_AI_DATA_V3: Readonly<GameDataAiDataV3> = {
  structureSeconds: 0, teamSeconds: 10, wealthy: 7000, poor: 2000, structuresWealthyRate: 2, structuresPoorRate: 0.6, teamsWealthyRate: 2,
  teamsPoorRate: 0.6, teamResourcesToStart: 0.1, maxRecruitRadius: 500, skirmishBaseDefenseExtraDistance: 150, rotateSkirmishBases: false,
  supplyCenterSafeRadius: 300, rebuildDelaySeconds: 30, dozerBoredRadiusModifier: 2, crushesInfantry: true,
};
/** Stock `GlobalData.ini` fog values (plan 3.5). */
export const DEFAULT_VISION_V3: Readonly<GameDataVisionV3> = { unlookPersistDurationMs: 5000, fogAlpha: 127, shroudAlpha: 0, shroudColor: [255, 255, 255] };

/**
 * gen.rules/2 -> gen.rules/3 for one file, the part that needs no mappers or game data: the schema literal changes and a `gameData`
 * entry gains the stock `aiData` and `vision` defaults. Every kind but `objects` is complete after this. An `objects` file is returned with its
 * components as they were: a gen.rules/2 pack names the Milestone 6 module types (`flammable`, `stealth`, `parkingPlace` ...) with an EMPTY config
 * because no mapper existed, and an empty config is not valid at schema 3 (the descriptors of simComponentsV3.ts are strict). The importer's
 * `migrate-rules --to 3` (importer rules/migrateV3.ts, WP-C) re-runs the v3 mappers over the components' `unmapped` rows to fill them; the skirmish AI
 * and the parking geometry also need the install (`--data`), and without it the migration warns that they are absent. Pure.
 */
export function upgradeRulesFileV2(file: RulesFileV2): RulesFileV3 {
  const entries = file.kind === 'gameData'
    ? file.entries.map((e) => ({ ...e, aiData: { ...DEFAULT_AI_DATA_V3 }, vision: { ...DEFAULT_VISION_V3, shroudColor: [...DEFAULT_VISION_V3.shroudColor] as [number, number, number] } }))
    : file.entries;
  return { schema: RULES_SCHEMA_V3, kind: file.kind, entries };
}

/**
 * gen.rules/3 -> gen.rules/4 for one file, the part that needs no mappers or game data (decision M6b-D2): the schema literal changes, a `specialPowers`
 * entry gains the native keys with their defaults (0 / false: the radius, view-object and detection keys are still in the pack's `unmapped` and skin until the
 * importer's `migrate-rules --to 4 --data` re-reads them), and a `factions` entry gains empty `purchaseScienceSets` and a null `powerShortcutSet`. Object creation
 * lists keep their steps (a `deliverPayload` nugget is in `unmapped`, as at schema 3). An `objects` file is returned with its components as they were: a
 * gen.rules/3 pack names the Milestone 6b module types (`power.spawn`, `container.garrison` ...) with an EMPTY config, which is not valid at schema 4 (the
 * descriptors of simComponentsV4.ts are strict); the importer's migration re-runs the v4 mappers over the components' `unmapped` rows to fill them. Pure.
 */
export function upgradeRulesFileV3(file: RulesFileV3): RulesFileV4 {
  let entries: unknown[] = file.entries;
  if (file.kind === 'specialPowers') {
    entries = file.entries.map((e) => ({ ...e, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false }));
  } else if (file.kind === 'factions') {
    entries = file.entries.map((e) => ({ ...e, purchaseScienceSets: [], powerShortcutSet: null }));
  } else if (file.kind === 'objects') {
    // `ai.chinook` gained the combat-drop fields in gen.rules/4: an older Chinook gets values that never drop (no ropes), which is what it did.
    const drop = { numRopes: 0, perRopeDelayMinMs: 0, perRopeDelayMaxMs: 0, ropeFinalHeight: 0, rappelSpeed: 0, minDropHeight: 0 };
    entries = file.entries.map((e) => {
      const comps = (e as { components?: { type: string; config: object }[] }).components;
      if (comps === undefined || !comps.some((c) => c.type === 'ai.chinook')) return e;
      return { ...e, components: comps.map((c) => (c.type === 'ai.chinook' ? { ...c, config: { ...drop, ...c.config } } : c)) };
    });
  }
  return { schema: RULES_SCHEMA_V4, kind: file.kind, entries: entries as RulesFileV4['entries'] };
}

/** Stock `GameData.ini` `MaxTunnelCapacity`: what a v4 pack's `gameData` reads as at schema 5 until a re-import (or `migrate-rules --to 5`) fills the file's own value. */
export const DEFAULT_MAX_TUNNEL_CAPACITY_V5 = 10;

/**
 * gen.rules/4 -> gen.rules/5 for one file, the part that needs no mappers or game data (decision G-D1): the schema literal changes and a `gameData` entry gains
 * `maxTunnelCapacity` (the stock 10; the file's own `MaxTunnelCapacity` is still in `unmapped` until the importer's `migrate-rules --to 5` re-reads it). Every kind but
 * `objects` is complete after this. An `objects` file is returned with its components as they were: a gen.rules/4 pack names the GLA module types (`ai.worker`,
 * `container.tunnel`, `infiltrate.*` ...) with an EMPTY config, which is not valid at schema 5 (the descriptors of simComponentsV5.ts are strict); the importer's migration
 * re-runs the v5 mappers over the components' `unmapped` rows to fill them. Pure.
 */
export function upgradeRulesFileV4(file: RulesFileV4): RulesFileV5 {
  const entries = file.kind === 'gameData'
    ? file.entries.map((e) => ({ ...e, maxTunnelCapacity: DEFAULT_MAX_TUNNEL_CAPACITY_V5 }))
    : file.entries;
  return { schema: RULES_SCHEMA_V5, kind: file.kind, entries: entries as RulesFileV5['entries'] };
}

/** A `gameData.hooks` value with no slot filled: what a v5 pack's `gameData` reads as at schema 6 until the importer's `migrate-rules --to 6` (or a re-import) derives the ids. */
export function emptyGameDataHooksV6(): GameDataHooksV6 {
  return { veteranUpgrade: null, eliteUpgrade: null, heroicUpgrade: null, nationalismUpgrade: null, fanaticismUpgrade: null, workerSupplyBoostUpgrade: null, bridgeTemplate: null };
}

/**
 * gen.rules/5 -> gen.rules/6 for one file, the part that needs no other file (two-paths TP3): the schema literal changes and a `gameData` entry gains empty
 * `hooks`. The importer's `migrate-rules --to 6` fills the hooks from the pack's own ids and resolves the AI plans' command-button names to ids. Pure.
 */
export function upgradeRulesFileV5(file: RulesFileV5): RulesFileV6 {
  const entries = file.kind === 'gameData'
    ? file.entries.map((e) => ({ ...e, hooks: emptyGameDataHooksV6() }))
    : file.entries;
  return { schema: RULES_SCHEMA_V6, kind: file.kind, entries: entries as RulesFileV6['entries'] };
}
