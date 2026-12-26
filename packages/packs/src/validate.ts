// Hand-written validators for the v0 pack schemas (see schema.ts and docs/formats/*.md).
// No dependencies. Each validator returns every problem it finds, with a JSON path, so a
// bad file produces one useful report rather than the first error only.
//
// `SHAPES` is the single table of object shapes. The validators read their required keys
// from it, and tests/schemaSync.test.ts compares it with the JSON Schema files in
// ../schemas, so the two cannot drift apart silently.

import type {
  ImportReportV0,
  PackManifestV0,
  SkinBindingsV0,
  UnitsFileV0,
  VisualStatesV0,
} from './schema';

export interface ValidationIssue { path: string; message: string }
export interface ValidationResult<T> { ok: boolean; errors: ValidationIssue[]; value?: T }

/** Required and optional keys per object shape. Keys not listed here are rejected. */
export const SHAPES = {
  packManifest: { required: ['schema', 'id', 'kind', 'version', 'dependencies', 'generator'], optional: [] },
  dependency: { required: ['id', 'version'], optional: [] },
  generator: { required: ['name', 'version'], optional: [] },
  units: { required: ['schema', 'factions', 'units'], optional: [] },
  faction: { required: ['id', 'label', 'faction', 'isBase', 'playable'], optional: [] },
  unit: { required: ['id', 'label', 'faction', 'general', 'category', 'kinds', 'variations'], optional: [] },
  bindings: { required: ['schema', 'bindings'], optional: [] },
  binding: { required: ['visualStates'], optional: [] },
  visualStates: { required: ['schema', 'id', 'parts', 'warnings'], optional: [] },
  part: {
    required: ['key', 'renderer', 'attachTo', 'teamColor', 'ignoreConditions', 'defaultState', 'states', 'transitions'],
    optional: ['note'],
  },
  attachTo: { required: ['part', 'bone'], optional: [] },
  state: {
    required: ['conditions', 'model', 'animations', 'animationMode', 'animationFlags', 'speedRange', 'hiddenNodes', 'transitionKey', 'finishKey', 'turrets'],
    optional: [],
  },
  transition: {
    required: ['fromKey', 'toKey', 'model', 'animations', 'animationMode', 'animationFlags', 'speedRange', 'hiddenNodes', 'turrets'],
    optional: [],
  },
  animRef: { required: ['asset', 'clip', 'idle', 'distanceCovered'], optional: [] },
  turret: { required: ['slot', 'yawNode', 'pitchNode', 'artYawDeg', 'artPitchDeg'], optional: [] },
  importReport: { required: ['schema', 'generator', 'profile', 'archives', 'excluded', 'totals', 'files', 'objects'], optional: [] },
  reportArchive: { required: ['file', 'dir', 'entries'], optional: [] },
  reportExcluded: { required: ['file', 'reason'], optional: [] },
  reportFile: { required: ['path', 'archive', 'kind', 'status', 'outputs', 'diagnostics'], optional: [] },
  reportObject: { required: ['id', 'status', 'diagnostics'], optional: [] },
  reportDiagnostic: { required: ['severity', 'code', 'message'], optional: [] },
  // ── ruleset v0 (rules.ts, docs/formats/ruleset.md); field types live in validateRules.ts ──
  rulesFile: { required: ['schema', 'kind', 'entries'], optional: [] },
  unmappedBlock: { required: ['block', 'entries'], optional: [] },
  cost: { required: ['money', 'buildTimeSec'], optional: [] },
  objectCost: { required: ['money', 'buildTimeSec', 'refund'], optional: [] },
  prereqObjects: { required: ['anyOfObjects'], optional: [] },
  prereqScience: { required: ['science'], optional: [] },
  prereqUpgrade: { required: ['upgrade'], optional: [] },
  prereqWithoutUpgrade: { required: ['withoutUpgrade'], optional: [] },
  armorSet: { required: ['key', 'conditions', 'armor'], optional: [] },
  weaponSetWeapon: { required: ['slot', 'ref'], optional: [] },
  weaponSet: { required: ['key', 'conditions', 'weapons', 'shareReloadTime', 'lockSharedAcrossSets', 'unmapped'], optional: [] },
  locomotorSet: { required: ['set', 'refs'], optional: [] },
  component: { required: ['key', 'type', 'config', 'unmapped'], optional: [] },
  vision: { required: ['range', 'shroudClearRange', 'revealToAllRange'], optional: [] },
  energy: { required: ['production', 'bonus'], optional: [] },
  crush: { required: ['crusherLevel', 'crushableLevel'], optional: [] },
  experience: { required: ['value', 'required', 'trainable'], optional: [] },
  geometry: { required: ['shape', 'majorRadius', 'minorRadius', 'height', 'small'], optional: [] },
  objectEntry: {
    required: [
      'id', 'label', 'faction', 'general', 'category', 'kinds', 'cost', 'buildable', 'prerequisites', 'buildVariations',
      'commandSet', 'vision', 'energy', 'transportSlots', 'crush', 'experience', 'geometry', 'armorSets', 'weaponSets',
      'locomotorSets', 'components', 'unmapped',
    ],
    optional: [],
  },
  weaponDamage: { required: ['primary', 'primaryRadius', 'secondary', 'secondaryRadius', 'type', 'deathType'], optional: [] },
  delayRange: { required: ['min', 'max'], optional: [] },
  weaponBonus: { required: ['condition', 'field', 'percent'], optional: [] },
  weaponEntry: {
    required: [
      'id', 'damage', 'range', 'minRange', 'projectile', 'projectileSpeed', 'delayBetweenShotsMs', 'clipSize', 'clipReloadMs',
      'autoReload', 'preAttackDelayMs', 'preAttackType', 'radiusDamageAffects', 'targets', 'bonuses',
      'scatter', 'targetPitch', 'projectileCollidesWith', 'shotsPerBarrel', 'autoReloadWhenIdleMs', 'acceptableAimDeltaDeg',
      'damageDealtAtSelfPosition', 'radiusDamageAngleDeg', 'leechRange', 'continuousFire', 'minProjectileSpeed',
      'scaleProjectileSpeed', 'shockWave', 'requestAssistRange', 'unmapped',
    ],
    optional: ['projectileStreamName', 'damageStatusType', 'historicBonus', 'continueAttackRange', 'missileCallsOnDie', 'capableOfFollowingWaypoints', 'fireOcl', 'projectileDetonationOcl', 'allowAttackGarrisonedBldgs', 'scrapPerShot', 'bunkerBuster', 'fireOclEveryShots', 'fireOclAtVictim'],
  },
  weaponScatter: { required: ['radius', 'vsInfantry', 'targetScalar', 'targets'], optional: [] },
  point2: { required: ['x', 'y'], optional: [] },
  targetPitch: { required: ['minDeg', 'maxDeg'], optional: [] },
  continuousFire: { required: ['oneShots', 'twoShots', 'coastMs'], optional: [] },
  shockWave: { required: ['amount', 'radius', 'taperOff'], optional: [] },
  historicBonus: { required: ['timeMs', 'radius', 'count', 'weapon'], optional: [] },
  armorEntry: { required: ['id', 'damagePercent'], optional: [] },
  locomotorEntry: {
    required: [
      'id', 'surfaces', 'speed', 'speedDamaged', 'minSpeed', 'minTurnSpeed', 'acceleration', 'accelerationDamaged', 'braking',
      'lift', 'liftDamaged', 'turnRateDegPerSec', 'turnRateDamagedDegPerSec', 'preferredHeight', 'appearance', 'zAxis',
      'preferredHeightDamping', 'circlingRadius', 'extra2DFrictionPerSec', 'speedLimitZ', 'maxThrustAngleDeg',
      'groupMovementPriority', 'allowAirborneMotiveForce', 'apply2DFrictionWhenAirborne', 'airborneTargetingHeight',
      'worksWhenDead', 'stickToGround', 'canMoveBackwards', 'downhillOnly', 'turnPivotOffset', 'closeEnoughDist',
      'closeEnoughDist3D', 'slideIntoPlaceTimeMs', 'wanderWidthFactor', 'wanderLengthFactor', 'wanderAboutPointRadius',
      'rudderCorrectionDeg', 'rudderCorrectionRate', 'elevatorCorrectionDeg', 'elevatorCorrectionRate', 'presentation', 'unmapped',
    ],
    optional: [],
  },
  locomotorPresentation: {
    required: [
      'accelerationPitchLimitDeg', 'decelerationPitchLimitDeg', 'bounceAmountDegPerSec', 'pitchStiffness', 'rollStiffness',
      'pitchDamping', 'rollDamping', 'thrustRoll', 'thrustWobbleRate', 'thrustMinWobble', 'thrustMaxWobble',
      'pitchInDirectionOfZVelFactor', 'forwardVelocityPitchFactor', 'lateralVelocityRollFactor', 'forwardAccelerationPitchFactor',
      'lateralAccelerationRollFactor', 'uniformAxialDamping', 'hasSuspension', 'frontWheelTurnAngleDeg', 'maximumWheelExtension',
      'maximumWheelCompression',
    ],
    optional: [],
  },
  gameDataEntry: {
    required: [
      'id', 'gravity', 'unitDamagedThreshold', 'unitReallyDamagedThreshold', 'partitionCellSize', 'movementPenaltyDamageState',
      'baseRegenHealthPercentPerSecond', 'baseRegenDelayMs', 'defaultStartingCash', 'defaultStructureRubbleHeight',
      'healthBonusPercent', 'weaponBonuses', 'ai', 'unmapped',
    ],
    optional: [],
  },
  healthBonusPercent: { required: ['regular', 'veteran', 'elite', 'heroic'], optional: [] },
  gameDataAi: {
    required: [
      'guardInnerModifierAi', 'guardOuterModifierAi', 'guardInnerModifierHuman', 'guardOuterModifierHuman',
      'guardChaseUnitsDurationMs', 'guardEnemyScanRateMs', 'guardEnemyReturnScanRateMs', 'alertRangeModifier',
      'aggressiveRangeModifier', 'attackPriorityDistanceModifier', 'forceIdleMs', 'attackUsesLineOfSight',
      'attackIgnoreInsignificantBuildings', 'enableRepulsors', 'repulsedDistance', 'wallHeight', 'maxRetaliationDistance',
      'retaliationFriendsRadius', 'infantryPathfindDiameter', 'vehiclePathfindDiameter', 'minInfantryForGroup',
      'minVehiclesForGroup', 'minDistanceForGroup', 'distanceRequiresGroup',
    ],
    optional: [],
  },
  upgradeEntry: { required: ['id', 'label', 'type', 'cost', 'builtin', 'unmapped'], optional: ['playerEffects'] },
  playerEffects: { required: [], optional: ['cost', 'buildTime', 'quantity', 'factors'] },
  playerEffectChange: { required: ['percent'], optional: ['kinds', 'objects'] },
  playerEffectQuantity: { required: ['object', 'quantity'], optional: [] },
  scienceEntry: { required: ['id', 'label', 'prerequisites', 'purchaseCost', 'grantable', 'unmapped'], optional: ['excludes', 'grantsUpgrades', 'grantsSciences'] },
  specialPowerEntry: { required: ['id', 'power', 'reloadMs', 'requiredScience', 'publicTimer', 'sharedSyncedTimer', 'unmapped'], optional: [] },
  commandSetSlot: { required: ['slot', 'command'], optional: [] },
  commandSetEntry: { required: ['id', 'slots', 'unmapped'], optional: [] },
  commandEntry: { required: ['id', 'action', 'object', 'upgrade', 'specialPower', 'sciences', 'weaponSlot', 'options', 'unmapped'], optional: [] },
  objectCreationListEntry: { required: ['id', 'unmapped'], optional: [] },
  // gen.rules/2 (Milestone 5)
  rulesFileV2: { required: ['schema', 'kind', 'entries'], optional: [] },
  objectEntryV2: {
    required: [
      'id', 'label', 'faction', 'general', 'category', 'kinds', 'cost', 'buildable', 'prerequisites', 'buildVariations',
      'commandSet', 'vision', 'energy', 'transportSlots', 'crush', 'experience', 'geometry', 'armorSets', 'weaponSets',
      'locomotorSets', 'buildCompletion', 'isForbidden', 'isPrerequisite', 'isBridge', 'factoryExitWidth', 'factoryExtraBibWidth',
      'maxSimultaneousOfType', 'maxSimultaneousBySuperweaponRule', 'maxSimultaneousLinkKey', 'fence', 'skillPointValue', 'enterGuard', 'hijackGuard',
      'components', 'unmapped',
    ],
    optional: [],
  },
  fence: { required: ['width', 'xOffset'], optional: [] },
  componentV2: { required: ['key', 'type', 'config', 'unmapped'], optional: [] },
  gameDataEntryV2: {
    required: [
      'id', 'gravity', 'unitDamagedThreshold', 'unitReallyDamagedThreshold', 'partitionCellSize', 'movementPenaltyDamageState',
      'baseRegenHealthPercentPerSecond', 'baseRegenDelayMs', 'defaultStartingCash', 'defaultStructureRubbleHeight',
      'healthBonusPercent', 'weaponBonuses', 'ai', 'valuePerSupplyBox', 'buildSpeed', 'minDistFromEdgeOfMapForBuild',
      'supplyBuildBorder', 'allowedHeightVariationForBuilding', 'minLowEnergyProductionSpeed', 'maxLowEnergyProductionSpeed',
      'lowEnergyPenaltyModifier', 'multipleFactory', 'refundPercent', 'sellPercentage', 'ranks', 'unmapped',
    ],
    optional: [],
  },
  rank: { required: ['level', 'skillPointsNeeded', 'sciencesGranted', 'sciencePurchasePointsGranted'], optional: [] },
  crateEntry: {
    required: ['id', 'creationChance', 'veterancyLevel', 'killedByType', 'killerScience', 'ownedByMaker', 'crates', 'unmapped'],
    optional: [],
  },
  crateObject: { required: ['object', 'weight'], optional: [] },
  objectCreationListEntryV2: { required: ['id', 'steps', 'unmapped'], optional: [] },
  point3: { required: ['x', 'y', 'z'], optional: [] },
  oclForce: { required: ['minMagnitude', 'maxMagnitude', 'minPitchDeg', 'maxPitchDeg'], optional: [] },
  oclFormation: { required: ['minDistanceA', 'minDistanceB', 'maxDistance'], optional: [] },
  oclCreateObjectStep: {
    required: [
      'kind', 'objects', 'count', 'disposition', 'dispositionIntensity', 'offset', 'minHealthPercent', 'maxHealthPercent',
      'minLifetimeMs', 'maxLifetimeMs', 'containInsideSourceObject', 'inheritsVeterancy', 'skipIfSignificantlyAirborne',
      'requiresLivePlayer', 'preserveLayer', 'invulnerableTimeMs', 'spreadFormation', 'force', 'spinRateDegPerSec',
      'yawRateDegPerSec', 'rollRateDegPerSec', 'pitchRateDegPerSec', 'orientInForceDirection', 'formation', 'putInContainer',
      'ignorePrimaryObstacle', 'diesOnBadLand',
    ],
    optional: [],
  },
  oclFireWeaponStep: { required: ['kind', 'weapon'], optional: [] },
  oclApplyRandomForceStep: { required: ['kind', 'spinRate', 'minForce', 'maxForce', 'minPitchDeg', 'maxPitchDeg'], optional: [] },
  oclAttackStep: { required: ['kind', 'numberOfShots', 'weaponSlot', 'deliveryDecalRadius'], optional: [] },
  factionEntry: {
    required: ['id', 'label', 'side', 'baseSide', 'playable', 'startMoney', 'startingBuilding', 'startingUnits', 'intrinsicSciences', 'unmapped'],
    optional: [],
  },
  // gen.rules/3 (Milestone 6)
  rulesFileV3: { required: ['schema', 'kind', 'entries'], optional: [] },
  objectEntryV3: {
    required: [
      'id', 'label', 'faction', 'general', 'category', 'kinds', 'cost', 'buildable', 'prerequisites', 'buildVariations',
      'commandSet', 'vision', 'energy', 'transportSlots', 'crush', 'experience', 'geometry', 'armorSets', 'weaponSets',
      'locomotorSets', 'buildCompletion', 'isForbidden', 'isPrerequisite', 'isBridge', 'factoryExitWidth', 'factoryExtraBibWidth',
      'maxSimultaneousOfType', 'maxSimultaneousBySuperweaponRule', 'maxSimultaneousLinkKey', 'fence', 'skillPointValue', 'enterGuard', 'hijackGuard',
      'components', 'unmapped',
    ],
    optional: [],
  },
  componentV3: { required: ['key', 'type', 'config', 'unmapped'], optional: [] },
  gameDataAiData: {
    required: [
      'structureSeconds', 'teamSeconds', 'wealthy', 'poor', 'structuresWealthyRate', 'structuresPoorRate', 'teamsWealthyRate',
      'teamsPoorRate', 'teamResourcesToStart', 'maxRecruitRadius', 'skirmishBaseDefenseExtraDistance', 'rotateSkirmishBases',
      'supplyCenterSafeRadius', 'rebuildDelaySeconds', 'dozerBoredRadiusModifier', 'crushesInfantry',
    ],
    optional: ['retaskIdleSupplyTrucks'],
  },
  gameDataVision: { required: ['unlookPersistDurationMs', 'fogAlpha', 'shroudAlpha', 'shroudColor'], optional: ['mode', 'holeScale', 'strikeHoleScale'] },
  gameDataEntryV3: {
    required: [
      'id', 'gravity', 'unitDamagedThreshold', 'unitReallyDamagedThreshold', 'partitionCellSize', 'movementPenaltyDamageState',
      'baseRegenHealthPercentPerSecond', 'baseRegenDelayMs', 'defaultStartingCash', 'defaultStructureRubbleHeight',
      'healthBonusPercent', 'weaponBonuses', 'ai', 'valuePerSupplyBox', 'buildSpeed', 'minDistFromEdgeOfMapForBuild',
      'supplyBuildBorder', 'allowedHeightVariationForBuilding', 'minLowEnergyProductionSpeed', 'maxLowEnergyProductionSpeed',
      'lowEnergyPenaltyModifier', 'multipleFactory', 'refundPercent', 'sellPercentage', 'ranks', 'aiData', 'vision', 'unmapped',
    ],
    optional: [],
  },
  skirmishAiEntry: {
    required: ['id', 'sideInfo', 'buildList', 'teams', 'scripts', 'objectLists', 'attackPrioritySets', 'unsupported', 'unmapped'],
    optional: ['doctrine', 'general', 'scriptOffsets', 'center', 'radius'],
  },
  aiDoctrine: { required: ['features'], optional: [] },
  aiSideInfo: { required: ['gatherers', 'baseDefense', 'skillSets'], optional: [] },
  aiGatherers: { required: ['easy', 'normal', 'hard'], optional: [] },
  aiBuildEntry: { required: ['template', 'pos', 'angleDeg', 'rebuilds', 'initiallyBuilt', 'automatic'], optional: [] },
  aiTeam: {
    required: [
      'name', 'units', 'priority', 'successIncrease', 'failureDecrease', 'maxInstances', 'productionCondition', 'onCreate',
      'genericHooks', 'initialIdleFrames', 'autoReinforce', 'recruitable', 'executeActionsOnCreate', 'aggressiveness',
      'onDestroyed', 'onIdle', 'enemySighted', 'allClear', 'onUnitDestroyed', 'attackCommonTarget', 'destroyedThreshold', 'singleton',
    ],
    optional: [],
  },
  aiTeamUnit: { required: ['template', 'min', 'max'], optional: [] },
  aiScript: { required: ['name', 'active', 'oneShot', 'difficulties', 'subroutine', 'delaySeconds', 'when', 'then', 'otherwise'], optional: [] },
  /** A script condition or action: an engine `kind` and its arguments (plan 6.4). */
  aiStep: { required: ['kind', 'args'], optional: [] },
  aiObjectList: { required: ['name', 'templates'], optional: [] },
  aiPrioritySet: { required: ['name', 'defaultPriority', 'entries'], optional: [] },
  aiPriorityEntry: { required: ['template', 'priority'], optional: [] },
  aiUnsupported: { required: ['kind', 'scripts'], optional: [] },
  // gen.rules/4 (Milestone 6b)
  rulesFileV4: { required: ['schema', 'kind', 'entries'], optional: [] },
  objectEntryV4: {
    required: [
      'id', 'label', 'faction', 'general', 'category', 'kinds', 'cost', 'buildable', 'prerequisites', 'buildVariations',
      'commandSet', 'vision', 'energy', 'transportSlots', 'crush', 'experience', 'geometry', 'armorSets', 'weaponSets',
      'locomotorSets', 'buildCompletion', 'isForbidden', 'isPrerequisite', 'isBridge', 'factoryExitWidth', 'factoryExtraBibWidth',
      'maxSimultaneousOfType', 'maxSimultaneousBySuperweaponRule', 'maxSimultaneousLinkKey', 'fence', 'skillPointValue', 'enterGuard', 'hijackGuard',
      'components', 'unmapped',
    ],
    optional: [],
  },
  componentV4: { required: ['key', 'type', 'config', 'unmapped'], optional: [] },
  specialPowerEntryV4: {
    required: [
      'id', 'power', 'reloadMs', 'requiredScience', 'publicTimer', 'sharedSyncedTimer', 'detectionTimeMs', 'viewObjectDurationMs', 'viewObjectRange',
      'radiusCursorRadius', 'shortcutPower', 'unmapped',
    ],
    optional: [],
  },
  purchaseScienceSet: { required: ['rank', 'commandSet'], optional: [] },
  factionEntryV4: {
    required: [
      'id', 'label', 'side', 'baseSide', 'playable', 'startMoney', 'startingBuilding', 'startingUnits', 'intrinsicSciences', 'purchaseScienceSets',
      'powerShortcutSet', 'unmapped',
    ],
    optional: ['brownoutTiers', 'generals', 'ranks'],
  },
  factionGeneral: { required: ['id', 'label', 'upgrade', 'purchaseScienceSets'], optional: [] },
  brownoutTiers: { required: ['fireDeficit', 'offlineDeficit'], optional: [] },
  objectCreationListEntryV4: { required: ['id', 'steps', 'unmapped'], optional: [] },
  oclPayloadItem: { required: ['object', 'count'], optional: [] },
  oclDeliverPayloadStep: {
    required: [
      'kind', 'transport', 'startAtPreferredHeight', 'startAtMaxSpeed', 'formationSize', 'formationSpacing', 'weaponConvergenceFactor', 'weaponErrorRadius',
      'delayDeliveryMaxMs', 'payload', 'deliveryDistance', 'preOpenDistance', 'maxAttempts', 'dropDelayMs', 'dropOffset', 'dropVariance',
      'inheritTransportVelocity', 'exitPitchRateDegPerSec', 'parachuteDirectly', 'visibleItemsDroppedPerInterval', 'visibleNumBones', 'visiblePayloadTemplateName',
      'visiblePayloadWeaponTemplate', 'selfDestructObject', 'fireWeapon', 'diveStartDistance', 'diveEndDistance', 'strafingWeaponSlot', 'strafeLength',
      'putInContainer',
    ],
    optional: [],
  },
  // gen.rules/5 (the GLA milestone)
  rulesFileV5: { required: ['schema', 'kind', 'entries'], optional: [] },
  objectEntryV5: {
    required: [
      'id', 'label', 'faction', 'general', 'category', 'kinds', 'cost', 'buildable', 'prerequisites', 'buildVariations',
      'commandSet', 'vision', 'energy', 'transportSlots', 'crush', 'experience', 'geometry', 'armorSets', 'weaponSets',
      'locomotorSets', 'buildCompletion', 'isForbidden', 'isPrerequisite', 'isBridge', 'factoryExitWidth', 'factoryExtraBibWidth',
      'maxSimultaneousOfType', 'maxSimultaneousBySuperweaponRule', 'maxSimultaneousLinkKey', 'fence', 'skillPointValue', 'enterGuard', 'hijackGuard',
      'components', 'unmapped',
    ],
    optional: [],
  },
  componentV5: { required: ['key', 'type', 'config', 'unmapped'], optional: [] },
  gameDataEntryV5: {
    required: [
      'id', 'gravity', 'unitDamagedThreshold', 'unitReallyDamagedThreshold', 'partitionCellSize', 'movementPenaltyDamageState',
      'baseRegenHealthPercentPerSecond', 'baseRegenDelayMs', 'defaultStartingCash', 'defaultStructureRubbleHeight',
      'healthBonusPercent', 'weaponBonuses', 'ai', 'valuePerSupplyBox', 'buildSpeed', 'minDistFromEdgeOfMapForBuild',
      'supplyBuildBorder', 'allowedHeightVariationForBuilding', 'minLowEnergyProductionSpeed', 'maxLowEnergyProductionSpeed',
      'lowEnergyPenaltyModifier', 'multipleFactory', 'refundPercent', 'sellPercentage', 'ranks', 'aiData', 'vision', 'maxTunnelCapacity', 'unmapped',
    ],
    optional: [],
  },
  // gen.rules/6 (two-paths TP3)
  rulesFileV6: { required: ['schema', 'kind', 'entries'], optional: [] },
  gameDataEntryV6: {
    required: [
      'id', 'gravity', 'unitDamagedThreshold', 'unitReallyDamagedThreshold', 'partitionCellSize', 'movementPenaltyDamageState',
      'baseRegenHealthPercentPerSecond', 'baseRegenDelayMs', 'defaultStartingCash', 'defaultStructureRubbleHeight',
      'healthBonusPercent', 'weaponBonuses', 'ai', 'valuePerSupplyBox', 'buildSpeed', 'minDistFromEdgeOfMapForBuild',
      'supplyBuildBorder', 'allowedHeightVariationForBuilding', 'minLowEnergyProductionSpeed', 'maxLowEnergyProductionSpeed',
      'lowEnergyPenaltyModifier', 'multipleFactory', 'refundPercent', 'sellPercentage', 'ranks', 'aiData', 'vision', 'maxTunnelCapacity', 'hooks', 'unmapped',
    ],
    optional: ['zeroPowerFullSpeed', 'pausePowersWhenDisabled', 'symmetricFootprints', 'friendlyFire'],
  },
  gameDataHooks: {
    required: ['veteranUpgrade', 'eliteUpgrade', 'heroicUpgrade', 'nationalismUpgrade', 'fanaticismUpgrade', 'workerSupplyBoostUpgrade', 'bridgeTemplate'],
    optional: [],
  },
  skinUnmappedFile: { required: ['schema', 'entries'], optional: [] },
  skinUnmappedEntry: { required: ['kind', 'id', 'entries'], optional: [] },
  provenanceFile: { required: ['schema', 'entries'], optional: [] },
  provenanceEntry: { required: ['kind', 'id', 'file', 'line', 'endLine', 'copiedFrom', 'redefinedAt', 'components'], optional: [] },
  provenanceSite: { required: ['file', 'line'], optional: [] },
  provenanceComponent: { required: ['key', 'file', 'line', 'sourceType'], optional: [] },
  rulesReport: { required: ['schema', 'generator', 'totals', 'byStore', 'unaccounted', 'unresolvedRefs', 'diagnostics'], optional: [] },
  reportStore: { required: ['store', 'total', 'native', 'unmapped', 'skin', 'superseded'], optional: [] },
  unaccountedLine: { required: ['file', 'line', 'key'], optional: [] },
  unresolvedRef: { required: ['kind', 'id', 'field', 'target'], optional: [] },
} as const;

export type ShapeName = keyof typeof SHAPES;

export const PACK_KINDS = ['ruleset', 'skin', 'overlay', 'unit', 'maps'] as const;
export const RENDERERS = ['model', 'tree', 'none', 'unsupported'] as const;
export const ANIMATION_MODES = ['manual', 'loop', 'once', 'pingPong', 'loopBackwards', 'onceBackwards'] as const;
export const TURRET_SLOTS = ['main', 'alt'] as const;
export const REPORT_FILE_KINDS = ['model', 'animation', 'hierarchy', 'texture', 'emitter', 'box', 'other'] as const;
export const REPORT_FILE_STATUSES = ['ok', 'partial', 'failed', 'skipped'] as const;
export const REPORT_OBJECT_STATUSES = ['ok', 'partial', 'failed'] as const;

/**
 * A pack path is relative to the pack root, uses '/' separators, has no empty, '.' or '..'
 * segments, no backslash, no scheme and no NUL. Pack readers apply the same rule.
 */
export function isSafePackPath(p: unknown): p is string {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes('\0') || p.includes(':')) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/** @internal shared with validateRules.ts */
export class Ctx {
  readonly errors: ValidationIssue[] = [];
  err(path: string, message: string): void { this.errors.push({ path, message }); }

  object(v: unknown, path: string, shape: ShapeName): v is Record<string, unknown> {
    if (v === undefined) return false; // missing key: already reported by the parent
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      this.err(path, 'expected an object');
      return false;
    }
    const rec = v as Record<string, unknown>;
    const spec = SHAPES[shape];
    for (const key of spec.required) {
      if (!Object.prototype.hasOwnProperty.call(rec, key) || rec[key] === undefined) this.err(`${path}.${key}`, 'missing required key');
    }
    const allowed = new Set<string>([...spec.required, ...spec.optional]);
    for (const key of Object.keys(rec)) {
      if (!allowed.has(key)) this.err(`${path}.${key}`, 'unknown key');
    }
    return true;
  }

  literal(v: unknown, path: string, expected: string): void {
    if (v === undefined) return;
    if (v !== expected) this.err(path, `expected "${expected}", got ${JSON.stringify(v)}`);
  }
  str(v: unknown, path: string, nonEmpty = false): v is string {
    if (v === undefined) return false;
    if (typeof v !== 'string') { this.err(path, 'expected a string'); return false; }
    if (nonEmpty && v.length === 0) { this.err(path, 'must not be empty'); return false; }
    return true;
  }
  nullableStr(v: unknown, path: string): void { if (v !== null) this.str(v, path); }
  bool(v: unknown, path: string): void { if (v !== undefined && typeof v !== 'boolean') this.err(path, 'expected a boolean'); }
  num(v: unknown, path: string): v is number {
    if (v === undefined) return false;
    if (typeof v !== 'number' || !Number.isFinite(v)) { this.err(path, 'expected a finite number'); return false; }
    return true;
  }
  enumOf(v: unknown, path: string, allowed: readonly string[]): void {
    if (v === undefined) return;
    if (typeof v !== 'string' || !allowed.includes(v)) this.err(path, `expected one of ${allowed.join(', ')}; got ${JSON.stringify(v)}`);
  }
  array(v: unknown, path: string): v is unknown[] {
    if (v === undefined) return false;
    if (!Array.isArray(v)) { this.err(path, 'expected an array'); return false; }
    return true;
  }
  strArray(v: unknown, path: string): v is string[] {
    if (!this.array(v, path)) return false;
    let ok = true;
    v.forEach((s, i) => { if (!this.str(s, `${path}[${i}]`)) ok = false; });
    return ok;
  }
  packPath(v: unknown, path: string): void {
    if (v !== undefined && !isSafePackPath(v)) this.err(path, `not a safe pack path: ${JSON.stringify(v)}`);
  }
  nullablePackPath(v: unknown, path: string): void { if (v !== null) this.packPath(v, path); }
  each(v: unknown, path: string, fn: (item: unknown, p: string) => void): void {
    if (this.array(v, path)) v.forEach((item, i) => fn(item, `${path}[${i}]`));
  }
  unique(ids: string[], path: string, what: string): void {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) this.err(path, `duplicate ${what} "${id}"`);
      seen.add(id);
    }
  }
}

/** @internal shared with validateRules.ts */
export function result<T>(ctx: Ctx, value: unknown): ValidationResult<T> {
  return ctx.errors.length === 0 ? { ok: true, errors: [], value: value as T } : { ok: false, errors: ctx.errors };
}

export function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map((i) => `${i.path}: ${i.message}`).join('\n');
}

// ── pack manifest ─────────────────────────────────────────────────────────────

export function validatePackManifest(v: unknown): ValidationResult<PackManifestV0> {
  const c = new Ctx();
  if (c.object(v, '$', 'packManifest')) {
    c.literal(v.schema, '$.schema', 'gen.pack/0');
    c.str(v.id, '$.id', true);
    c.enumOf(v.kind, '$.kind', PACK_KINDS);
    c.str(v.version, '$.version', true);
    c.each(v.dependencies, '$.dependencies', (d, p) => {
      if (c.object(d, p, 'dependency')) { c.str(d.id, `${p}.id`, true); c.str(d.version, `${p}.version`, true); }
    });
    if (c.object(v.generator, '$.generator', 'generator')) {
      c.str(v.generator.name, '$.generator.name', true);
      c.str(v.generator.version, '$.generator.version', true);
    }
  }
  return result(c, v);
}

// ── units ─────────────────────────────────────────────────────────────────────

export function validateUnits(v: unknown): ValidationResult<UnitsFileV0> {
  const c = new Ctx();
  if (c.object(v, '$', 'units')) {
    c.literal(v.schema, '$.schema', 'gen.units/0');
    const factionIds: string[] = [];
    c.each(v.factions, '$.factions', (f, p) => {
      if (!c.object(f, p, 'faction')) return;
      if (c.str(f.id, `${p}.id`, true)) factionIds.push(f.id);
      c.nullableStr(f.label, `${p}.label`);
      c.str(f.faction, `${p}.faction`, true);
      c.bool(f.isBase, `${p}.isBase`);
      c.bool(f.playable, `${p}.playable`);
    });
    c.unique(factionIds, '$.factions', 'faction id');
    const known = new Set(factionIds);
    const unitIds: string[] = [];
    c.each(v.units, '$.units', (u, p) => {
      if (!c.object(u, p, 'unit')) return;
      if (c.str(u.id, `${p}.id`, true)) unitIds.push(u.id);
      c.nullableStr(u.label, `${p}.label`);
      c.str(u.faction, `${p}.faction`, true);
      if (c.str(u.general, `${p}.general`, true) && Array.isArray(v.factions) && !known.has(u.general)) {
        c.err(`${p}.general`, `unknown faction id "${u.general}"`);
      }
      c.str(u.category, `${p}.category`, true);
      c.strArray(u.kinds, `${p}.kinds`);
      c.strArray(u.variations, `${p}.variations`);
    });
    c.unique(unitIds, '$.units', 'unit id');
  }
  return result(c, v);
}

// ── skin bindings ─────────────────────────────────────────────────────────────

export function validateBindings(v: unknown): ValidationResult<SkinBindingsV0> {
  const c = new Ctx();
  if (c.object(v, '$', 'bindings')) {
    c.literal(v.schema, '$.schema', 'gen.skin-bindings/0');
    const b = v.bindings;
    if (typeof b !== 'object' || b === null || Array.isArray(b)) {
      c.err('$.bindings', 'expected an object');
    } else {
      for (const [id, binding] of Object.entries(b)) {
        const p = `$.bindings[${JSON.stringify(id)}]`;
        if (id.length === 0) c.err(p, 'empty binding id');
        if (c.object(binding, p, 'binding')) c.packPath(binding.visualStates, `${p}.visualStates`);
      }
    }
  }
  return result(c, v);
}

// ── visual states ─────────────────────────────────────────────────────────────

function checkSortedUnique(c: Ctx, nodes: string[], path: string): void {
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1] as string;
    const cur = nodes[i] as string;
    if (prev === cur) c.err(`${path}[${i}]`, `duplicate hidden node "${cur}"`);
    else if (prev > cur) { c.err(path, `hiddenNodes must be sorted ascending (UTF-16 order): "${prev}" before "${cur}"`); return; }
  }
}

/** Fields shared by VisualStateV0 and VisualTransitionV0. */
function checkAnimatedBody(c: Ctx, s: Record<string, unknown>, p: string): void {
  c.nullablePackPath(s.model, `${p}.model`);
  c.each(s.animations, `${p}.animations`, (a, ap) => {
    if (!c.object(a, ap, 'animRef')) return;
    c.nullablePackPath(a.asset, `${ap}.asset`);
    c.str(a.clip, `${ap}.clip`, true);
    c.bool(a.idle, `${ap}.idle`);
    if (c.num(a.distanceCovered, `${ap}.distanceCovered`) && a.distanceCovered < 0) c.err(`${ap}.distanceCovered`, 'must be >= 0');
  });
  c.enumOf(s.animationMode, `${p}.animationMode`, ANIMATION_MODES);
  c.strArray(s.animationFlags, `${p}.animationFlags`);
  const sr = s.speedRange;
  if (c.array(sr, `${p}.speedRange`)) {
    if (sr.length !== 2) c.err(`${p}.speedRange`, 'expected [min, max]');
    else if (c.num(sr[0], `${p}.speedRange[0]`) && c.num(sr[1], `${p}.speedRange[1]`)) {
      if (sr[0] < 0 || sr[0] > sr[1]) c.err(`${p}.speedRange`, 'expected 0 <= min <= max');
    }
  }
  if (c.strArray(s.hiddenNodes, `${p}.hiddenNodes`)) checkSortedUnique(c, s.hiddenNodes, `${p}.hiddenNodes`);
  c.each(s.turrets, `${p}.turrets`, (t, tp) => {
    if (!c.object(t, tp, 'turret')) return;
    c.enumOf(t.slot, `${tp}.slot`, TURRET_SLOTS);
    c.nullableStr(t.yawNode, `${tp}.yawNode`);
    c.nullableStr(t.pitchNode, `${tp}.pitchNode`);
    c.num(t.artYawDeg, `${tp}.artYawDeg`);
    c.num(t.artPitchDeg, `${tp}.artPitchDeg`);
  });
}

export function validateVisualStates(v: unknown): ValidationResult<VisualStatesV0> {
  const c = new Ctx();
  if (c.object(v, '$', 'visualStates')) {
    c.literal(v.schema, '$.schema', 'gen.visual-states/0');
    c.str(v.id, '$.id', true);
    c.strArray(v.warnings, '$.warnings');
    const keys: string[] = [];
    if (Array.isArray(v.parts)) {
      for (const part of v.parts) {
        const k = (part as { key?: unknown } | null)?.key;
        if (typeof k === 'string') keys.push(k);
      }
    }
    c.each(v.parts, '$.parts', (part, p) => {
      if (!c.object(part, p, 'part')) return;
      c.str(part.key, `${p}.key`, true);
      c.enumOf(part.renderer, `${p}.renderer`, RENDERERS);
      if (part.note !== undefined) c.str(part.note, `${p}.note`);
      if (part.attachTo !== null && c.object(part.attachTo, `${p}.attachTo`, 'attachTo')) {
        c.str(part.attachTo.bone, `${p}.attachTo.bone`, true);
        if (c.str(part.attachTo.part, `${p}.attachTo.part`, true)) {
          if (part.attachTo.part === part.key) c.err(`${p}.attachTo.part`, 'a part cannot attach to itself');
          else if (!keys.includes(part.attachTo.part)) c.err(`${p}.attachTo.part`, `no part with key "${part.attachTo.part}"`);
        }
      }
      c.bool(part.teamColor, `${p}.teamColor`);
      c.strArray(part.ignoreConditions, `${p}.ignoreConditions`);
      const states = Array.isArray(part.states) ? part.states : null;
      c.each(part.states, `${p}.states`, (s, sp) => {
        if (!c.object(s, sp, 'state')) return;
        if (c.array(s.conditions, `${sp}.conditions`)) {
          if (s.conditions.length === 0) c.err(`${sp}.conditions`, 'needs at least one condition set ([[]] for default)');
          s.conditions.forEach((set, i) => {
            if (!c.strArray(set, `${sp}.conditions[${i}]`)) return;
            set.forEach((name, j) => { if (name.length === 0) c.err(`${sp}.conditions[${i}][${j}]`, 'empty condition name'); });
          });
        }
        c.nullableStr(s.transitionKey, `${sp}.transitionKey`);
        c.nullableStr(s.finishKey, `${sp}.finishKey`);
        checkAnimatedBody(c, s, sp);
      });
      c.each(part.transitions, `${p}.transitions`, (t, tp) => {
        if (!c.object(t, tp, 'transition')) return;
        c.str(t.fromKey, `${tp}.fromKey`, true);
        c.str(t.toKey, `${tp}.toKey`, true);
        checkAnimatedBody(c, t, tp);
      });
      if (states) {
        if (Number.isInteger(part.defaultState)) {
          const d = part.defaultState as number;
          if (states.length === 0 ? d !== 0 : d < 0 || d >= states.length) {
            c.err(`${p}.defaultState`, `out of range for ${states.length} states`);
          }
        } else c.err(`${p}.defaultState`, 'expected an integer');
        if (states.length === 0 && (part.renderer === 'model' || part.renderer === 'tree')) {
          c.err(`${p}.states`, `renderer "${String(part.renderer)}" needs at least one state`);
        }
      }
    });
    c.unique(keys, '$.parts', 'part key');
  }
  return result(c, v);
}

// ── import report ─────────────────────────────────────────────────────────────

export function validateImportReport(v: unknown): ValidationResult<ImportReportV0> {
  const c = new Ctx();
  const diagnostics = (d: unknown, p: string): void => {
    c.each(d, p, (x, xp) => {
      if (!c.object(x, xp, 'reportDiagnostic')) return;
      c.str(x.severity, `${xp}.severity`, true);
      c.str(x.code, `${xp}.code`, true);
      c.str(x.message, `${xp}.message`);
    });
  };
  if (c.object(v, '$', 'importReport')) {
    c.literal(v.schema, '$.schema', 'gen.import-report/0');
    if (c.object(v.generator, '$.generator', 'generator')) {
      c.str(v.generator.name, '$.generator.name', true);
      c.str(v.generator.version, '$.generator.version', true);
    }
    c.str(v.profile, '$.profile', true);
    c.each(v.archives, '$.archives', (a, p) => {
      if (!c.object(a, p, 'reportArchive')) return;
      c.str(a.file, `${p}.file`, true); c.str(a.dir, `${p}.dir`, true); c.num(a.entries, `${p}.entries`);
    });
    c.each(v.excluded, '$.excluded', (a, p) => {
      if (!c.object(a, p, 'reportExcluded')) return;
      c.str(a.file, `${p}.file`, true); c.str(a.reason, `${p}.reason`);
    });
    if (typeof v.totals !== 'object' || v.totals === null || Array.isArray(v.totals)) c.err('$.totals', 'expected an object');
    else for (const [k, n] of Object.entries(v.totals)) c.num(n, `$.totals[${JSON.stringify(k)}]`);
    c.each(v.files, '$.files', (f, p) => {
      if (!c.object(f, p, 'reportFile')) return;
      c.str(f.path, `${p}.path`, true); c.str(f.archive, `${p}.archive`);
      c.enumOf(f.kind, `${p}.kind`, REPORT_FILE_KINDS);
      c.enumOf(f.status, `${p}.status`, REPORT_FILE_STATUSES);
      c.strArray(f.outputs, `${p}.outputs`);
      diagnostics(f.diagnostics, `${p}.diagnostics`);
    });
    c.each(v.objects, '$.objects', (o, p) => {
      if (!c.object(o, p, 'reportObject')) return;
      c.str(o.id, `${p}.id`, true);
      c.enumOf(o.status, `${p}.status`, REPORT_OBJECT_STATUSES);
      diagnostics(o.diagnostics, `${p}.diagnostics`);
    });
  }
  return result(c, v);
}
