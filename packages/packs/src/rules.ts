// Ruleset gen.rules/1: the engine-facing rules. Engine names only; source data the engine does not run yet
// stays in `unmapped`, verbatim. Spec: docs/formats/ruleset.md. The `V0` suffix on the type names is the lineage of
// the file shapes (the v0 → v1 changes are marked "v1" below); v1 adds the `gameData` kind, typed component configs
// (packages/packs/src/simComponents.ts) and the new weapon and locomotor fields.

/** One verbatim source line or block. A field is its tokens joined by single spaces ("MaxHealth 480.0");
 *  tokens never contain spaces or '=', so this is lossless at token level. A block keeps its header
 *  tokens ("Behavior SlowDeathBehavior ModuleTag_04") and its entries in source order. */
export type UnmappedEntryV0 = string | UnmappedBlockV0;
export interface UnmappedBlockV0 { block: string; entries: UnmappedEntryV0[] }

export type JsonValueV0 = null | boolean | number | string | JsonValueV0[] | { [key: string]: JsonValueV0 };

export type RulesKindV0 = 'objects' | 'weapons' | 'armors' | 'locomotors' | 'upgrades' | 'sciences'
  | 'specialPowers' | 'commandSets' | 'commands' | 'objectCreationLists' | 'factions' | 'gameData';

/** zh-rules/rules/<kind>.json. Entries sorted by id (UTF-16 code units); ids unique within the file. */
export interface RulesFileV0<E extends { id: string } = { id: string }> { schema: 'gen.rules/1'; kind: RulesKindV0; entries: E[] }

export interface CostV0 { money: number; buildTimeSec: number }
/**
 * All entries must hold. `anyOfObjects`: at least one of these objects exists. `science`: the player owns that science. `upgrade` (gen.rules/5 and later, optional; Zero Hour
 * never uses it): the player owns that player-type upgrade (a 2050 skirmish mode, a bought upgrade). `withoutUpgrade` (2050 generals, optional; Zero Hour never uses it): the
 * player does NOT own that player upgrade, which is how a general removes a unit from the roster (docs/plans/2050-generals-build.md section 2).
 */
export type PrerequisiteV0 = { anyOfObjects: string[] } | { science: string } | { upgrade: string } | { withoutUpgrade: string };
/** `key` = the set's conditions sorted and joined by '+', '' for none; stable overlay address. */
export interface ArmorSetV0 { key: string; conditions: string[]; armor: string | null }
export type WeaponSlotNameV0 = 'primary' | 'secondary' | 'tertiary';
export interface WeaponSetV0 { key: string; conditions: string[]; weapons: { slot: WeaponSlotNameV0; ref: string }[]; shareReloadTime: boolean; lockSharedAcrossSets: boolean; unmapped: UnmappedEntryV0[] }
export type LocomotorSetNameV0 = 'normal' | 'normalUpgraded' | 'freefall' | 'wander' | 'panic' | 'taxiing' | 'supersonic' | 'sluggish';
export interface LocomotorSetV0 { set: LocomotorSetNameV0; refs: string[] }
/** One per source behaviour/body module. `key` is the module tag, opaque and unique within the entry.
 *  `type` is the engine component type from the module map ('body.active', 'slowDeath.jet', 'lifetime').
 *  `unmapped` holds at most one block: the module verbatim minus the fields already in `config`. */
export interface ComponentV0 { key: string; type: string; config: { [field: string]: JsonValueV0 }; unmapped: UnmappedEntryV0[] }
/** Native config of every `body.*` component (v1 adds the subdual fields; see simComponents.ts BodyConfig). */
export interface BodyConfigV0 { maxHealth: number; initialHealth: number; subdualDamageCap: number; subdualHealRateMs: number; subdualHealAmount: number }

export interface ObjectEntryV0 {
  id: string; label: string | null;
  faction: string; general: string | null; category: string; kinds: string[];
  cost: CostV0 & { refund: number };
  buildable: 'yes' | 'ignorePrerequisites' | 'no' | 'aiOnly';
  prerequisites: PrerequisiteV0[];
  buildVariations: string[];
  commandSet: string | null;
  vision: { range: number; shroudClearRange: number; revealToAllRange: number };
  energy: { production: number; bonus: number };
  transportSlots: number;
  crush: { crusherLevel: number; crushableLevel: number };
  experience: { value: number[]; required: number[]; trainable: boolean };   // 4 levels each
  geometry: { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number; small: boolean };
  armorSets: ArmorSetV0[]; weaponSets: WeaponSetV0[]; locomotorSets: LocomotorSetV0[];
  components: ComponentV0[];
  unmapped: UnmappedEntryV0[];
}
export interface WeaponEntryV0 {
  id: string;
  damage: { primary: number; primaryRadius: number; secondary: number; secondaryRadius: number; type: string; deathType: string };
  range: number; minRange: number;
  projectile: string | null; projectileSpeed: number;
  delayBetweenShotsMs: { min: number; max: number };
  clipSize: number; clipReloadMs: number; autoReload: 'yes' | 'no' | 'returnToBase';
  preAttackDelayMs: number; preAttackType: 'perShot' | 'perAttack' | 'perClip';
  radiusDamageAffects: string[];
  targets: string[];                                    // set anti-mask bits: 'ground', 'airborneVehicle', …
  bonuses: { condition: string; field: string; percent: number }[];
  // v1 natives (WeaponTemplate constructor values when the key is absent)
  scatter: { radius: number; vsInfantry: number; targetScalar: number; targets: { x: number; y: number }[] };
  targetPitch: { minDeg: number; maxDeg: number };                  // MinTargetPitch / MaxTargetPitch, -180 .. 180
  projectileCollidesWith: string[];                                 // WEAPON_COLLIDE_* bits, default ['structures']
  shotsPerBarrel: number;
  autoReloadWhenIdleMs: number;
  acceptableAimDeltaDeg: number;
  damageDealtAtSelfPosition: boolean;
  radiusDamageAngleDeg: number;                                     // 180: a full circle
  leechRange: boolean;                                              // LeechRangeWeapon
  continuousFire: { oneShots: number; twoShots: number; coastMs: number };   // shots needed (INT_MAX when never), coast time
  minProjectileSpeed: number; scaleProjectileSpeed: boolean;        // MinWeaponSpeed, ScaleWeaponSpeed (distance/s)
  shockWave: { amount: number; radius: number; taperOff: number };
  requestAssistRange: number;
  // gen.rules/4 (Milestone 6b WP-C keys, optional so older packs stay valid; a schema-4 import always writes them)
  /** `ProjectileStreamName`: the stream object a weapon like the Dragon's flame adds every projectile to. */
  projectileStreamName?: string | null;
  /** `DamageStatusType`: the object status a `status` damage weapon applies (`faerieFire`). */
  damageStatusType?: string | null;
  /** `HistoricBonusTime/Radius/Count/Weapon`: the bonus weapon that fires when `count` shots land within `radius` inside `timeMs`. */
  historicBonus?: { timeMs: number; radius: number; count: number; weapon: string | null };
  continueAttackRange?: number;
  missileCallsOnDie?: boolean;
  capableOfFollowingWaypoints?: boolean;
  fireOcl?: string | null;
  projectileDetonationOcl?: string | null;
  // gen.rules/5 (GLA milestone, optional: written only when the INI carries the line, 17 stock weapons)
  /** `AllowAttackGarrisonedBldgs`: the weapon may target a garrisoned neutral building (read by the sim as `weapon.native.allowAttackGarrisonedBldgs`). */
  allowAttackGarrisonedBldgs?: boolean;
  /** 2050 only (FI-6c-7): the scrap each shot costs its owner; the weapon cannot fire with less (read by the sim as `weapon.native.scrapPerShot`). Set on a bunker-buster weapon, it is the price of one buster shot. */
  scrapPerShot?: number;
  /** 2050 only (K10): the `fireOcl` list runs on every Nth shot of the object, not every shot (read by the sim as `weapon.native.fireOclEveryShots`). */
  fireOclEveryShots?: number;
  /** 2050 only (K10): the `fireOcl` list runs where the shot lands, not at the firer (read by the sim as `weapon.native.fireOclAtVictim`). */
  fireOclAtVictim?: boolean;
  /** 2050 only: the id of this weapon's bunker-buster, fired instead of the weapon's own shot at a structure when the owner holds the buster's `scrapPerShot` (read by the sim as `weapon.native.bunkerBuster`). */
  bunkerBuster?: string | null;
  unmapped: UnmappedEntryV0[];
}
export interface ArmorEntryV0 { id: string; damagePercent: { [damageType: string]: number } }   // all 38 types, keys sorted
export interface LocomotorEntryV0 {
  id: string; surfaces: string[];
  speed: number; speedDamaged: number; minSpeed: number; minTurnSpeed: number;          // distance/s
  acceleration: number; accelerationDamaged: number; braking: number;                    // distance/s²
  lift: number; liftDamaged: number;                                                     // distance/s²
  turnRateDegPerSec: number; turnRateDamagedDegPerSec: number;
  preferredHeight: number; appearance: string; zAxis: string;
  // v1 natives (LocomotorTemplate constructor values when the key is absent)
  preferredHeightDamping: number; circlingRadius: number; extra2DFrictionPerSec: number;
  speedLimitZ: number;                                                                   // distance/s
  maxThrustAngleDeg: number; groupMovementPriority: 'back' | 'middle' | 'front';
  allowAirborneMotiveForce: boolean; apply2DFrictionWhenAirborne: boolean; airborneTargetingHeight: number;
  worksWhenDead: boolean; stickToGround: boolean; canMoveBackwards: boolean; downhillOnly: boolean;
  turnPivotOffset: number; closeEnoughDist: number; closeEnoughDist3D: boolean; slideIntoPlaceTimeMs: number;
  wanderWidthFactor: number; wanderLengthFactor: number; wanderAboutPointRadius: number;
  rudderCorrectionDeg: number; rudderCorrectionRate: number; elevatorCorrectionDeg: number; elevatorCorrectionRate: number;
  /** Tilt, bounce and suspension factors: rules data the client reads for presentation only (decision D10). */
  presentation: {
    accelerationPitchLimitDeg: number; decelerationPitchLimitDeg: number; bounceAmountDegPerSec: number;
    pitchStiffness: number; rollStiffness: number; pitchDamping: number; rollDamping: number;
    thrustRoll: number; thrustWobbleRate: number; thrustMinWobble: number; thrustMaxWobble: number;
    pitchInDirectionOfZVelFactor: number; forwardVelocityPitchFactor: number; lateralVelocityRollFactor: number;
    forwardAccelerationPitchFactor: number; lateralAccelerationRollFactor: number; uniformAxialDamping: number;
    hasSuspension: boolean; frontWheelTurnAngleDeg: number; maximumWheelExtension: number; maximumWheelCompression: number;
  };
  unmapped: UnmappedEntryV0[];
}
/**
 * 2050 player effects (optional; Zero Hour never writes them; docs/plans/2050-generals-build.md section 3): what owning a player upgrade does to its owner. `cost` and `buildTime` change what the
 * objects they select cost and take to build, by `percent` as authored (25 = 25 percent more, -25 = a quarter off); an entry selects an object by any of its `kinds` or by `objects`.
 * `factors` are named per-player multipliers a faction mechanic reads (`air.rearm`, `mesh.reach`, `mesh.bonus`).
 */
export interface PlayerEffectChangeV0 { kinds?: string[]; objects?: string[]; percent: number }
export interface PlayerEffectQuantityV0 { object: string; quantity: number }
export interface PlayerEffectsV0 { cost?: PlayerEffectChangeV0[]; buildTime?: PlayerEffectChangeV0[]; quantity?: PlayerEffectQuantityV0[]; factors?: Record<string, number> }
export interface UpgradeEntryV0 { id: string; label: string | null; type: 'player' | 'object'; cost: CostV0; builtin: boolean; playerEffects?: PlayerEffectsV0; unmapped: UnmappedEntryV0[] }
/**
 * `excludes` (2050 only; the importer never writes it): sciences that cannot be held together with this one (a promotion card and its rival). Absent: none. `grantsUpgrades` and `grantsSciences`
 * (2050 only, optional): owning the science grants those player upgrades and those sciences, once (a general's card: docs/plans/2050-generals-build.md amendment 1).
 */
export interface ScienceEntryV0 { id: string; label: string | null; prerequisites: string[]; purchaseCost: number; grantable: boolean; excludes?: string[]; grantsUpgrades?: string[]; grantsSciences?: string[]; unmapped: UnmappedEntryV0[] }
export interface SpecialPowerEntryV0 { id: string; power: string; reloadMs: number; requiredScience: string | null; publicTimer: boolean; sharedSyncedTimer: boolean; unmapped: UnmappedEntryV0[] }
export interface CommandSetEntryV0 { id: string; slots: { slot: number; command: string }[]; unmapped: UnmappedEntryV0[] }
export interface CommandEntryV0 {
  id: string; action: string;                                   // 'unitBuild', 'dozerConstruct', 'playerUpgrade', …
  object: string | null; upgrade: string | null; specialPower: string | null; sciences: string[];
  weaponSlot: WeaponSlotNameV0 | null; options: string[];
  unmapped: UnmappedEntryV0[];
}
export interface ObjectCreationListEntryV0 { id: string; unmapped: UnmappedEntryV0[] }
/**
 * v1: the one `zh.GameData` entry (rules/gameData.json): GlobalData and AIData globals the sim reads, in the INI's
 * units (the content compiler converts). Everything else in those two stores stays in `unmapped`.
 */
export interface GameDataEntryV0 {
  id: string;
  gravity: number;                                       // distance/s^2, negative (stock -64)
  unitDamagedThreshold: number; unitReallyDamagedThreshold: number; partitionCellSize: number;
  movementPenaltyDamageState: string;                    // body damage state from which movement slows
  baseRegenHealthPercentPerSecond: number; baseRegenDelayMs: number; defaultStartingCash: number; defaultStructureRubbleHeight: number;
  healthBonusPercent: { regular: number; veteran: number; elite: number; heroic: number };   // HealthBonus_*, regular 100
  weaponBonuses: { condition: string; field: string; percent: number }[];                   // the global WeaponBonus table
  ai: {
    guardInnerModifierAi: number; guardOuterModifierAi: number; guardInnerModifierHuman: number; guardOuterModifierHuman: number;
    guardChaseUnitsDurationMs: number; guardEnemyScanRateMs: number; guardEnemyReturnScanRateMs: number;
    alertRangeModifier: number; aggressiveRangeModifier: number; attackPriorityDistanceModifier: number; forceIdleMs: number;
    attackUsesLineOfSight: boolean; attackIgnoreInsignificantBuildings: boolean;
    enableRepulsors: boolean; repulsedDistance: number; wallHeight: number;
    maxRetaliationDistance: number; retaliationFriendsRadius: number;
    infantryPathfindDiameter: number; vehiclePathfindDiameter: number;
    minInfantryForGroup: number; minVehiclesForGroup: number; minDistanceForGroup: number; distanceRequiresGroup: number;
  };
  unmapped: UnmappedEntryV0[];
}
export interface FactionEntryV0 {
  id: string; label: string | null; side: string; baseSide: string; playable: boolean;
  startMoney: number; startingBuilding: string | null; startingUnits: string[]; intrinsicSciences: string[];
  unmapped: UnmappedEntryV0[];
}

// ── gen.rules/2 (Milestone 5, plan section 7) ────────────────────────────────────────────
// Phase 0 defines the shapes; WP-C writes the mappers, the validators (validateRules.ts) and the regenerated schemas.
// v2 is v1 plus: object natives lifted out of `unmapped`, typed configs for the M5 component types
// (simComponentsV2.ts), the `crates` kind, ranks and economy fields in `gameData`, and `steps[]` in object creation lists.
// Everything else (weapons, armors, locomotors, upgrades, sciences, specialPowers, commandSets, commands, factions) is
// unchanged and keeps its V0 type name. `threat-command migrate-rules` converts 1 -> 2 (importer rules/migrateV2.ts).

export type RulesKindV2 = RulesKindV0 | 'crates';

/** zh-rules/rules/<kind>.json at schema 2. */
export interface RulesFileV2<E extends { id: string } = { id: string }> { schema: 'gen.rules/2'; kind: RulesKindV2; entries: E[] }

/** v2 object natives (all 2,114 stock objects carry the first four; plan 7 item 2). Defaults are the template constructor's. */
export interface ObjectNativesV2 {
  buildCompletion: 'appearsAtRallyPoint' | 'placedByPlayer';
  isForbidden: boolean;
  isPrerequisite: boolean;
  isBridge: boolean;
  factoryExitWidth: number;
  factoryExtraBibWidth: number;
  maxSimultaneousOfType: number;
  /** `MaxSimultaneousOfType = DeterminedBySuperweaponRestriction` (25 stock superweapons): the limit comes from the match's superweapon rule, `maxSimultaneousOfType` is 0. Added by WP-C. */
  maxSimultaneousBySuperweaponRule: boolean;
  maxSimultaneousLinkKey: string | null;
  fence: { width: number; xOffset: number } | null;
  /** Skill points granted for a kill, per victim veterancy level (regular .. heroic), or null (use the experience value). */
  skillPointValue: number[] | null;
  enterGuard: boolean;
  hijackGuard: boolean;
}
export interface ObjectEntryV2 extends ObjectEntryV0, ObjectNativesV2 {}

/** One rank of `Rank.ini` (decision M5-D4). `sciencesGranted` are ids (`zh.SCIENCE_Rank3`). */
export interface RankV2 { level: number; skillPointsNeeded: number; sciencesGranted: string[]; sciencePurchasePointsGranted: number }

/** `gameData` at schema 2: the v1 entry plus the economy keys of plan 5.6. Percent fields hold INI percents (50), not fractions. */
export interface GameDataEntryV2 extends GameDataEntryV0 {
  valuePerSupplyBox: number;
  buildSpeed: number;
  minDistFromEdgeOfMapForBuild: number;
  supplyBuildBorder: number;
  allowedHeightVariationForBuilding: number;
  minLowEnergyProductionSpeed: number;
  maxLowEnergyProductionSpeed: number;
  lowEnergyPenaltyModifier: number;
  multipleFactory: number;
  refundPercent: number;
  sellPercentage: number;
  ranks: RankV2[];
}

/** `CrateData` (decision M5-D4): `death.dropCrate` references an entry by id. */
export interface CrateEntryV2 {
  id: string;
  creationChance: number;
  veterancyLevel: 'regular' | 'veteran' | 'elite' | 'heroic' | null;
  killedByType: string[];
  killerScience: string | null;
  ownedByMaker: boolean;
  crates: { object: string; weight: number }[];
  unmapped: UnmappedEntryV0[];
}

/** Object creation list steps (plan 6.3). `deliverPayload` stays in `unmapped`; `createDebris` and presentation keys go to the skin (M5-D3). */
export interface OclCreateObjectStepV2 {
  kind: 'createObject';
  /** `ObjectNames`. EA's parser keeps every other token (1st, 3rd ...), see docs/formats/ruleset.md. */
  objects: string[];
  /** `Count`: objects created per run (each picks one of `objects` at random). */
  count: number;
  /** Engine disposition names: likeExisting, onGroundAligned, sendItFlying, sendItUp, randomForce, inheritVelocity, floating, whirling. */
  disposition: string[];
  dispositionIntensity: number;
  offset: { x: number; y: number; z: number };
  minHealthPercent: number;
  maxHealthPercent: number;
  minLifetimeMs: number;
  maxLifetimeMs: number;
  containInsideSourceObject: boolean;
  inheritsVeterancy: boolean;
  skipIfSignificantlyAirborne: boolean;
  requiresLivePlayer: boolean;
  preserveLayer: boolean;
  invulnerableTimeMs: number;
  spreadFormation: boolean;
  // Refinements by WP-C (M5 plan 6.3): the keys `GenericObjectCreationNugget::reallyCreate` reads for the dispositions.
  /** `MinForceMagnitude` .. `MaxForcePitch`: the force of `randomForce`. Pitch in degrees. */
  force: { minMagnitude: number; maxMagnitude: number; minPitchDeg: number; maxPitchDeg: number };
  /** `SpinRate`, `YawRate`, `RollRate`, `PitchRate` in degrees per second; -1 = not given (derived from the intensity). */
  spinRateDegPerSec: number;
  yawRateDegPerSec: number;
  rollRateDegPerSec: number;
  pitchRateDegPerSec: number;
  orientInForceDirection: boolean;
  /** `MinDistanceAFormation`, `MinDistanceBFormation`, `MaxDistanceFormation` of the spread formation. */
  formation: { minDistanceA: number; minDistanceB: number; maxDistance: number };
  /** `PutInContainer`: an object (`zh.<name>`) created first, the new objects ride inside it. */
  putInContainer: string | null;
  ignorePrimaryObstacle: boolean;
  diesOnBadLand: boolean;
}
export interface OclFireWeaponStepV2 { kind: 'fireWeapon'; weapon: string }
export interface OclApplyRandomForceStepV2 { kind: 'applyRandomForce'; spinRate: number; minForce: number; maxForce: number; minPitchDeg: number; maxPitchDeg: number }
export interface OclAttackStepV2 { kind: 'attack'; numberOfShots: number; weaponSlot: WeaponSlotNameV0; deliveryDecalRadius: number }
export type OclStepV2 = OclCreateObjectStepV2 | OclFireWeaponStepV2 | OclApplyRandomForceStepV2 | OclAttackStepV2;
export interface ObjectCreationListEntryV2 { id: string; steps: OclStepV2[]; unmapped: UnmappedEntryV0[] }

// ── gen.rules/3 (Milestone 6, plan sections 6.4 and 7.3) ─────────────────────────────────
// Phase 0 defines the shapes; WP-C writes the mappers (importer rules/map/skirmishAi, rules/map/components, rules/migrateV3.ts),
// refines the validators and regenerates schemas/rules-v3.schema.json. v3 is v2 plus: the `skirmishAi` kind (one entry per
// playable faction, id = the faction id), the AIData globals and fog-of-war display values in `gameData`, and typed configs for the
// M6 component types (simComponentsV3.ts, validated in `components`). Everything else keeps its V0/V2 type. Units follow the ruleset
// convention (INI units: seconds, milliseconds, degrees); the sim's content compiler converts. `threat-command migrate-rules --to 3` converts 2 -> 3
// (importer rules/migrateV3.ts); `upgradeRulesFileV2` (validateRules.ts) is the pure seam: a v2 file read as v3.

export type RulesKindV3 = RulesKindV2 | 'skirmishAi';

/** zh-rules/rules/<kind>.json at schema 3. */
export interface RulesFileV3<E extends { id: string } = { id: string }> { schema: 'gen.rules/3'; kind: RulesKindV3; entries: E[] }

/** Objects keep their v2 shape; only the component types their `components` may carry grow (simComponentsV3.ts). */
export type ObjectEntryV3 = ObjectEntryV2;

/** `AIData.ini` skirmish globals (plan 3.1), in the INI's units. Stock values in the comments. */
export interface GameDataAiDataV3 {
  structureSeconds: number;                 // 0
  teamSeconds: number;                      // 10
  wealthy: number;                          // 7000
  poor: number;                             // 2000
  structuresWealthyRate: number;            // 2.0 (StructuresWealthyMod)
  structuresPoorRate: number;               // 0.6
  teamsWealthyRate: number;                 // 2.0
  teamsPoorRate: number;                    // 0.6
  teamResourcesToStart: number;             // 0.1
  maxRecruitRadius: number;                 // 500
  skirmishBaseDefenseExtraDistance: number; // 150
  rotateSkirmishBases: boolean;             // false
  supplyCenterSafeRadius: number;           // 300
  rebuildDelaySeconds: number;              // 30
  dozerBoredRadiusModifier: number;         // 2
  crushesInfantry: boolean;                 // true
  /** 2050 AI: a supply centre whose nearest source is empty or an enemy's sends its idle harvesters to a centre that still has boxes. Absent = false (the Zero Hour behaviour). */
  retaskIdleSupplyTrucks?: boolean;
}

/** Fog of war display and persistence (`GlobalData.ini`): `UnlookPersistDuration` 5000, `FogAlpha` 127, `ShroudAlpha` 0, `ShroudColor` 255 255 255. */
export interface GameDataVisionV3 {
  unlookPersistDurationMs: number; fogAlpha: number; shroudAlpha: number; shroudColor: [number, number, number];
  /** 2050 (docs/plans/base-shield.md): `open` = every player has the whole map explored and only base shields hide ground; absent or `shroud` = the fog of war. */
  mode?: 'open' | 'shroud';
  /** Open map only: the factor on every looker's range (a hole round an enemy unit inside a shield). Absent = 1. */
  holeScale?: number;
  /** Open map only: the factor on a superweapon's strike radius for the hole it opens in a shield (`strikeSight`, `bore`). Absent = `holeScale`. */
  strikeHoleScale?: number;
}

export interface GameDataEntryV3 extends GameDataEntryV2 {
  aiData: GameDataAiDataV3;
  vision: GameDataVisionV3;
}

/** One argument of a compiled script condition or action (plan 6.4 `AiArg`): a number, string or boolean, or a tagged token. */
export type AiArgV3 =
  | number | string | boolean
  | { cmp: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne' }
  | { area: 'myInner' | 'myOuter' | 'enemyInner' | 'enemyOuter' | { map: string } }
  | { player: 'this' | 'enemy' | 'neutral' | { named: string } }
  | { team: 'this' | 'default' | { named: string } };
export interface AiConditionV3 { kind: string; args: AiArgV3[] }
export interface AiActionV3 { kind: string; args: AiArgV3[] }

export interface AiScriptV3 {
  name: string;
  /** Group activity is folded into this flag at import. */
  active: boolean;
  oneShot: boolean;
  difficulties: ('easy' | 'normal' | 'hard')[];
  subroutine: boolean;
  /** `DelayEvaluation` in seconds (0 = every frame). */
  delaySeconds: number;
  /** An OR of ANDs. */
  when: AiConditionV3[][];
  then: AiActionV3[];
  otherwise: AiActionV3[];
}

export interface AiTeamV3 {
  name: string;
  units: { template: string; min: number; max: number }[];
  priority: number;
  successIncrease: number;
  failureDecrease: number;
  maxInstances: number;
  /** Name of the script whose truth makes the team a candidate, or null. */
  productionCondition: string | null;
  onCreate: string | null;
  genericHooks: string[];
  initialIdleFrames: number;
  autoReinforce: boolean;
  recruitable: boolean;
  executeActionsOnCreate: boolean;
  aggressiveness: number;
  // Milestone 6 WP-C additions (the team keys EA's `TeamTemplateInfo` reads that the first draft left out; every one is used by stock scripts).
  /** `teamOnDestroyedScript`: runs when the team is destroyed (see `destroyedThreshold`). */
  onDestroyed: string | null;
  /** `teamOnIdleScript`. */
  onIdle: string | null;
  /** `teamEnemySightedScript` and `teamAllClearScript`. */
  enemySighted: string | null;
  allClear: string | null;
  /** `teamOnUnitDestroyedScript`. */
  onUnitDestroyed: string | null;
  /** `teamAttackCommonTarget`: the members pick one victim together. */
  attackCommonTarget: boolean;
  /** `teamDestroyedThreshold`: fraction of the members that must be lost before the team counts as destroyed (0..1). */
  destroyedThreshold: number;
  /** `teamIsSingleton`: the player's default team (`teamSkirmish<Faction>`) is the only singleton in the skirmish lists. */
  singleton: boolean;
}

/** One entry of `SkirmishBuildList` (plan 3.1): position relative to the list's command centre, EA angle in degrees. */
export interface AiBuildEntryV3 { template: string; pos: { x: number; y: number }; angleDeg: number; rebuilds: number; initiallyBuilt: boolean; automatic: boolean }

/** The skirmish AI of one playable faction: `AIData` side info and build list, the team templates and the compiled skirmish scripts. */
export interface SkirmishAiEntryV3 {
  /** The faction id (`zh.FactionAmerica`). */
  id: string;
  /**
   * 2050 generals (docs/plans/2050-ai-roster-d2.md, "A general is an overlay"): the player upgrade of a general (`u2050.Upgrade_GeneralSkyward`). Present: this is the plan of a computer player that owns that upgrade,
   * and a second entry of the same faction id; the entry without it is the faction's own (Standard). Absent (every Zero Hour plan): the faction's one plan.
   */
  general?: string;
  sideInfo: { gatherers: { easy: number; normal: number; hard: number }; baseDefense: string | null; skillSets: string[][] };
  buildList: AiBuildEntryV3[];
  teams: AiTeamV3[];
  scripts: AiScriptV3[];
  objectLists: { name: string; templates: string[] }[];
  attackPrioritySets: { name: string; defaultPriority: number; entries: { template: string; priority: number }[] }[];
  /** The import ledger: condition and action kinds the compiler could not map, with the number of scripts using each. Inert in the sim. */
  unsupported: { kind: string; scripts: number }[];
  unmapped: UnmappedEntryV0[];
  /** 2050 (docs/plans/2050-ai-roster.md): optional. Present: the plan runs the doctrine layer for the features it lists. Absent (every Zero Hour plan): the plan engine alone. */
  doctrine?: AiDoctrineV6;
  /** 2050 (FI-6): `"derived"` = each delayed script's first evaluation frame comes from the seed and the script's name, not from the controller stream. Absent (every Zero Hour plan): drawn in file order, as EA's engine does. */
  scriptOffsets?: 'derived';
  /** 2050 (FI-6): the base centre and radius in build-list coordinates (placed with the entries). Absent (every Zero Hour plan): computed from the build list. */
  center?: { x: number; y: number };
  radius?: number;
}
/** The doctrine features a plan may switch on (the sim's `DOCTRINE_FEATURES` lists the same six; a test holds them equal). */
export const DOCTRINE_FEATURES_V6 = ['ledger', 'composition', 'abilities', 'powers', 'purchases', 'support'] as const;
export interface AiDoctrineV6 { features: (typeof DOCTRINE_FEATURES_V6)[number][] }

// ── gen.rules/4 (Milestone 6b, docs/plans/milestone-6b.md section 6) ─────────────────────
// Phase 0 defines the shapes; WP-D writes the mappers (importer rules/map/components/m6b*.ts, rules/map/{specialPowers,objectCreationLists,factions}.ts,
// rules/migrateV4.ts), refines the validators and regenerates schemas/rules-v4.schema.json. v4 is v3 plus: native fields on `specialPowers` (the radius the AI
// targets with, the view-object keys, the shortcut flag) taken out of `unmapped` and the skin, `purchaseScienceSets` and `powerShortcutSet` on `factions`, the
// `deliverPayload` step in object creation lists, and typed configs for the M6b component types (simComponentsV4.ts, validated in `components`). The kinds are
// the same as at schema 3. `threat-command migrate-rules --to 4` converts 3 -> 4 (importer rules/migrateV4.ts); `upgradeRulesFileV3` (validateRules.ts) is the pure seam.

export type RulesKindV4 = RulesKindV3;

/** zh-rules/rules/<kind>.json at schema 4. */
export interface RulesFileV4<E extends { id: string } = { id: string }> { schema: 'gen.rules/4'; kind: RulesKindV4; entries: E[] }

/** Objects keep their v3 shape; only the component types their `components` may carry grow (simComponentsV4.ts). */
export type ObjectEntryV4 = ObjectEntryV3;
/** `gameData` is unchanged at schema 4. */
export type GameDataEntryV4 = GameDataEntryV3;

/**
 * `SpecialPowerTemplate` (EA `SpecialPower.cpp:195-212`). `power` is the template's `Enum` (the engine's power id). `radiusCursorRadius` is the radius EA's AI
 * targets superweapons with (`ScriptActions.cpp:4176`), so it moved out of the skin. `detectionTimeMs`, `viewObject*` and `shortcutPower` likewise.
 */
export interface SpecialPowerEntryV4 {
  id: string;
  power: string;
  reloadMs: number;
  requiredScience: string | null;
  publicTimer: boolean;
  sharedSyncedTimer: boolean;
  detectionTimeMs: number;
  viewObjectDurationMs: number;
  viewObjectRange: number;
  radiusCursorRadius: number;
  shortcutPower: boolean;
  unmapped: UnmappedEntryV0[];
}

/**
 * The science-purchase command sets of a side by rank: `PurchaseScienceCommandSetRank1`, `Rank3` and `Rank8` (the rank-5 buys). 2050 may write any rank 1 to 5 (one set per rank, so a
 * ladder of four picks at ranks 2 to 5).
 */
export interface PurchaseScienceSetV4 { rank: 1 | 2 | 3 | 4 | 5; commandSet: string }
/**
 * 2050 general (docs/plans/2050-generals-build.md section 3): a player upgrade granted at tick 0 and the ladder it brings. A player who owns `upgrade` has `purchaseScienceSets` as the
 * active promotion ladder instead of the faction's own.
 */
export interface FactionGeneralV4 { id: string; label: string; upgrade: string; purchaseScienceSets: PurchaseScienceSetV4[] }
export interface FactionEntryV4 extends FactionEntryV0 {
  purchaseScienceSets: PurchaseScienceSetV4[];
  /** `SpecialPowerShortcutCommandSet`, or null. */
  powerShortcutSet: string | null;
  /**
   * 2050 (docs/components/power-upkeep.md): optional. Present: the faction's brown-out has tiers by deficit (demand minus supply). Any deficit is tier 1 (production slows, as for every
   * faction); a deficit of `fireDeficit` or more is tier 2 (the units that carry `powerUpkeep` fire slower); `offlineDeficit` or more is tier 3 (the `powered` objects go offline, which for
   * a tiered faction they do only here). Absent: today's single brown-out (every `powered` object offline from the first point of deficit).
   */
  brownoutTiers?: BrownoutTiersV6;
  /** 2050: optional. The faction's generals, each with its own promotion ladder. Absent in every Zero Hour pack. */
  generals?: FactionGeneralV4[];
  /** 2050: optional. The faction's own rank table in place of `gameData.ranks` (numbered 1, 2, 3 ... in order). Absent: the ruleset's table, as in every Zero Hour pack and every older rules version. */
  ranks?: RankV2[];
}
/** The deficit thresholds of a tiered brown-out (power points). `offlineDeficit` is at least `fireDeficit`. */
export interface BrownoutTiersV6 { fireDeficit: number; offlineDeficit: number }

/** `DeliverPayload` nugget of an object creation list (`ObjectCreationList.cpp:249`, `DeliverPayloadAIUpdate.cpp:60`). Durations in ms, rates in degrees per second. */
export interface OclDeliverPayloadStepV4 {
  kind: 'deliverPayload';
  transport: string | null;
  startAtPreferredHeight: boolean;
  startAtMaxSpeed: boolean;
  formationSize: number;
  formationSpacing: number;
  weaponConvergenceFactor: number;
  weaponErrorRadius: number;
  delayDeliveryMaxMs: number;
  payload: { object: string; count: number }[];
  deliveryDistance: number;
  preOpenDistance: number;
  maxAttempts: number;
  dropDelayMs: number;
  dropOffset: { x: number; y: number; z: number };
  dropVariance: { x: number; y: number; z: number };
  inheritTransportVelocity: boolean;
  exitPitchRateDegPerSec: number;
  parachuteDirectly: boolean;
  visibleItemsDroppedPerInterval: number;
  visibleNumBones: number;
  visiblePayloadTemplateName: string | null;
  visiblePayloadWeaponTemplate: string | null;
  selfDestructObject: boolean;
  fireWeapon: boolean;
  diveStartDistance: number;
  diveEndDistance: number;
  strafingWeaponSlot: WeaponSlotNameV0 | null;
  strafeLength: number;
  putInContainer: string | null;
}
export type OclStepV4 = OclStepV2 | OclDeliverPayloadStepV4;
export interface ObjectCreationListEntryV4 { id: string; steps: OclStepV4[]; unmapped: UnmappedEntryV0[] }

// ── gen.rules/5 (the GLA milestone, docs/plans/milestone-gla.md section 6) ─────────────────────
// Phase 0 defines the shapes; WP-D writes the mappers (importer rules/map/components/gla*.ts, rules/migrateV5.ts), refines the descriptors of simComponentsV5.ts and
// regenerates schemas/rules-v5.schema.json. v5 is v4 plus: typed configs for the GLA component types (simComponentsV5.ts, validated in `components`; `container.transport`
// gains eight optional keys and `body.undead` its second life) and `maxTunnelCapacity` on `gameData`. The kinds are the same as at schema 4.
// `threat-command migrate-rules --to 5` converts 4 -> 5 (importer rules/migrateV5.ts); `upgradeRulesFileV4` (validateRules.ts) is the pure seam.

export type RulesKindV5 = RulesKindV4;

/** zh-rules/rules/<kind>.json at schema 5. */
export interface RulesFileV5<E extends { id: string } = { id: string }> { schema: 'gen.rules/5'; kind: RulesKindV5; entries: E[] }

/** Objects keep their v4 shape; only the component types their `components` may carry grow (simComponentsV5.ts). */
export type ObjectEntryV5 = ObjectEntryV4;

/** `GameData.ini` `MaxTunnelCapacity` (stock 10): the passengers all of a player's tunnels hold together. */
export interface GameDataEntryV5 extends GameDataEntryV4 {
  maxTunnelCapacity: number;
}

// ── gen.rules/6 (two-paths TP3, docs/plans/two-paths.md section 6.2, docs/formats/ruleset-v6.md) ─────────────────────
// v6 is v5 plus `gameData.hooks`: the engine's few named upgrade and template slots, as ruleset ids (null when the ruleset has none), so the sim never guesses an id
// from a name or a pack prefix. A skirmish AI plan's command-button arguments hold the ruleset id of the button, resolved by the importer. The sim's default rank table
// is empty: a ruleset's ranks come from `gameData.ranks`. `upgradeRulesFileV5` (validateRules.ts) is the pure seam; `threat-command migrate-rules --to 6` converts a pack.

export type RulesKindV6 = RulesKindV5;

/** <pack>/rules/<kind>.json at schema 6. */
export interface RulesFileV6<E extends { id: string } = { id: string }> { schema: 'gen.rules/6'; kind: RulesKindV6; entries: E[] }

/** The engine-named slots of `gameData.hooks`; each holds a ruleset id or null. */
export interface GameDataHooksV6 {
  /** The player upgrade a unit gains at veterancy `veteran`, `elite` and `heroic` (EA `getVetUpgradeName`). */
  veteranUpgrade: string | null;
  eliteUpgrade: string | null;
  heroicUpgrade: string | null;
  /** The player upgrades that enable the horde morale bonuses. */
  nationalismUpgrade: string | null;
  fanaticismUpgrade: string | null;
  /** The player upgrade a worker's supply boost reads (EA `WorkerAIUpdate::getUpgradedSupplyBoost`). */
  workerSupplyBoostUpgrade: string | null;
  /** The template a map-placed bridge is built from. */
  bridgeTemplate: string | null;
}

export interface GameDataEntryV6 extends GameDataEntryV5 {
  hooks: GameDataHooksV6;
  /**
   * Optional (absent: false, EA's rule). EA's energy ratio of a player with nothing producing and nothing drawing power is 0 (production when consumption is 0), which slows every
   * build to `MinLowEnergyProductionSpeed`; a game whose side has no power at all (the 2050 Fray) or that has not yet built a consumer would build at half speed for no reason.
   * True: 0 produced and 0 consumed is full power. Zero Hour leaves it off (docs/decisions.md G-S1).
   */
  zeroPowerFullSpeed?: boolean;
  /**
   * True: an edge of any disabled type but `held` pauses every special power of the object, as EA's `Object::setDisabled` does (a superweapon whose building is off does not count down).
   * Zero Hour's recorded scenarios were made without it, so the stock ruleset leaves it off and only the 2050 content turns it on (docs/components/disabled.md R7).
   */
  pausePowersWhenDisabled?: boolean;
  /**
   * True: a box footprint is walked centred on the object and assigned to cells without EA's half-unit shift toward +x/+y, so a building and its point mirror cover mirrored cells.
   * Zero Hour keeps EA's raster (off); only the 2050 content turns it on.
   */
  symmetricFootprints?: boolean;
  /**
   * False: a weapon's, blast's or field's damage does nothing to an object of the shooter's own side or an ally's (wrecks and other neutral objects are still hit; healing, self-destruction and the
   * Trojan pulse and Deep Bore ability costs are exempt, packages/sim/src/combat/friendlyFire.ts). Absent or true is EA's rule: friends take damage. Only the 2050 content turns it off.
   */
  friendlyFire?: boolean;
}

/** zh-skin/unmapped.json: presentation data still in source form, keyed by the ruleset entry it belongs to.
 *  Sorted by kind, then id. */
export interface SkinUnmappedFileV0 { schema: 'gen.skin-unmapped/0'; entries: { kind: RulesKindV3; id: string; entries: UnmappedEntryV0[] }[] }

/** zh-rules/provenance.json. Engine code never reads it. Sorted by kind, then id. */
export interface ProvenanceFileV0 { schema: 'gen.provenance/0'; entries: ProvenanceEntryV0[] }
export interface ProvenanceEntryV0 {
  kind: RulesKindV3; id: string; file: string; line: number; endLine: number;
  copiedFrom: string | null;                      // 'DefaultThingTemplate', a reskin parent, 'DefaultUpgrade', 'builtin'
  redefinedAt: { file: string; line: number }[];
  components: { key: string; file: string; line: number; sourceType: string }[];
}

/** <out>/rules-report.json, beside import-report.json. */
export type DispositionV0 = 'native' | 'unmapped' | 'skin' | 'superseded';
export interface RulesReportV0 {
  schema: 'gen.rules-report/0';
  generator: { name: string; version: string };
  totals: Record<string, number>;                 // entries per kind, propertiesTotal, properties<Disposition>, propertiesUnaccounted, refsUnresolved, moduleTypesWithoutRow, unknownKeys
  byStore: { store: string; total: number; native: number; unmapped: number; skin: number; superseded: number }[];
  unaccounted: { file: string; line: number; key: string }[];
  unresolvedRefs: { kind: RulesKindV3; id: string; field: string; target: string }[];
  diagnostics: { severity: string; code: string; message: string }[];
}
