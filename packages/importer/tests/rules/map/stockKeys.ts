// Field keys that occur in the stock Zero Hour rules stores, from docs/plans/milestone-2-inventory-probe.md sections 2 and 4
// (names only, no values). Every one must have a row in DOMAINS, so a real run reports unknownKeys = 0.

import type { EntryKind } from '../../../src/rules/contracts';

export const STOCK_KEYS: Readonly<Partial<Record<EntryKind, readonly string[]>>> = {
  object: [
    'KindOf', 'EditorSorting', 'Geometry', 'GeometryMajorRadius', 'GeometryIsSmall', 'Shadow', 'GeometryHeight',
    'DisplayName', 'GeometryMinorRadius', 'Locomotor', 'VisionRange', 'RadarPriority', 'Side', 'ShroudClearingRange',
    'SelectPortrait', 'ButtonImage', 'CommandSet', 'TransportSlotCount', 'VoiceSelect', 'ExperienceValue',
    'BuildCost', 'BuildTime', 'CrushableLevel', 'ShadowSizeX', 'VoiceMove', 'SoundOnDamaged', 'SoundOnReallyDamaged',
    'VoiceAttack', 'UpgradeCameo1', 'BuildCompletion', 'IsTrainable', 'SoundAmbient', 'CrusherLevel', 'VoiceGuard',
    'ExperienceRequired', 'SoundMoveStart', 'PlacementViewAngle', 'UpgradeCameo2', 'EnergyProduction', 'ShadowSizeY',
    'ShadowTexture', 'SoundMoveStartDamaged', 'VoiceFear', 'UpgradeCameo3', 'SoundAmbientRubble', 'SoundEnter',
    'FactoryExitWidth', 'SoundExit', 'UpgradeCameo4', 'VoiceTaskComplete', 'MaxSimultaneousOfType', 'VoiceAttackAir',
    'UpgradeCameo5', 'SoundStealthOn', 'SoundStealthOff', 'FenceWidth', 'FenceXOffset', 'MaxSimultaneousLinkKey',
    'RefundValue', 'Scale', 'ShroudRevealToAllRange', 'VoiceGroupSelect', 'EnergyBonus', 'FactoryExtraBibWidth',
    'SoundFallingFromPlane', 'IsBridge', 'Buildable', 'VoiceEnter', 'SoundMoveLoop', 'BuildVariations',
    'VoiceGarrison', 'InstanceScaleFuzziness', 'EnterGuard', 'HijackGuard', 'SoundAmbientDamaged',
    'SoundAmbientReallyDamaged', 'IsForbidden', 'IsPrerequisite', 'VoiceSelectElite', 'VoiceCreated',
    'VoiceTaskUnable', 'VoiceMeetEnemy', 'SoundCreated', 'DisplayColor',
  ],
  weapon: [
    'PrimaryDamage', 'DamageType', 'PrimaryDamageRadius', 'DeathType', 'DelayBetweenShots', 'AttackRange',
    'RadiusDamageAffects', 'ClipSize', 'WeaponSpeed', 'ClipReloadTime', 'FireFX', 'ProjectileObject', 'FireSound',
    'ProjectileDetonationFX', 'AutoReloadsClip', 'ProjectileCollidesWith', 'ScatterRadiusVsInfantry', 'WeaponBonus',
    'MinimumAttackRange', 'SecondaryDamage', 'SecondaryDamageRadius', 'AntiAirborneVehicle', 'ProjectileExhaust',
    'AntiAirborneInfantry', 'VeterancyProjectileExhaust', 'AntiGround', 'VeterancyFireFX', 'WeaponRecoil',
    'ScatterTarget', 'AcceptableAimDelta', 'DamageDealtAtSelfPosition', 'FireOCL', 'FireSoundLoopTime',
    'ScatterRadius', 'PreAttackDelay', 'PreAttackType', 'MaxTargetPitch', 'MinTargetPitch', 'ProjectileDetonationOCL',
    'ProjectileStreamName', 'LaserName', 'LaserBoneName', 'ContinuousFireCoast', 'AllowAttackGarrisonedBldgs',
    'AntiBallisticMissile', 'ShowsAmmoPips', 'AntiSmallMissile', 'LeechRangeWeapon', 'ShockWaveAmount',
    'ShockWaveRadius', 'ShockWaveTaperOff', 'AntiProjectile', 'ContinuousFireOne', 'ContinuousFireTwo',
    'ShotsPerBarrel', 'RequestAssistRange', 'MissileCallsOnDie', 'ScatterTargetScalar', 'AutoReloadWhenIdle',
    'ScaleWeaponSpeed', 'HistoricBonusTime', 'HistoricBonusCount', 'HistoricBonusRadius', 'HistoricBonusWeapon',
    'PlayFXWhenStealthed', 'MinWeaponSpeed', 'AntiMine', 'ContinueAttackRange', 'DamageStatusType',
    'CapableOfFollowingWaypoints', 'SuspendFXDelay',
  ],
  armor: [
    'Armor',
  ],
  locomotor: [
    'Surfaces', 'Speed', 'TurnRate', 'Acceleration', 'Braking', 'Appearance', 'SpeedDamaged', 'MinTurnSpeed',
    'ZAxisBehavior', 'TurnRateDamaged', 'AccelerationDamaged', 'PitchStiffness', 'RollStiffness', 'PitchDamping',
    'RollDamping', 'AccelerationPitchLimit', 'DecelerationPitchLimit', 'ForwardAccelerationPitchFactor',
    'LateralAccelerationRollFactor', 'AllowAirborneMotiveForce', 'TurnPivotOffset', 'MinSpeed', 'PreferredHeight',
    'BounceAmount', 'Lift', 'Apply2DFrictionWhenAirborne', 'AirborneTargetingHeight', 'LiftDamaged', 'StickToGround',
    'HasSuspension', 'MaximumWheelExtension', 'MaximumWheelCompression', 'FrontWheelTurnAngle',
    'ForwardVelocityPitchFactor', 'LateralVelocityRollFactor', 'LocomotorWorksWhenDead', 'GroupMovementPriority',
    'MaxThrustAngle', 'CanMoveBackwards', 'CirclingRadius', 'PitchInDirectionOfZVelFactor', 'CloseEnoughDist3D',
    'UniformAxialDamping', 'CloseEnoughDist', 'SpeedLimitZ', 'PreferredHeightDamping', 'Extra2DFriction',
    'SlideIntoPlaceTime', 'WanderWidthFactor', 'WanderLengthFactor', 'WanderAboutPointRadius', 'ThrustRoll',
    'ThrustWobbleRate', 'ThrustMinWobble', 'ThrustMaxWobble', 'DownhillOnly', 'RudderCorrectionDegree',
    'RudderCorrectionRate', 'ElevatorCorrectionDegree', 'ElevatorCorrectionRate',
  ],
  upgrade: [
    'BuildTime', 'BuildCost', 'ButtonImage', 'DisplayName', 'ResearchSound', 'Type', 'UnitSpecificSound',
    'AcademyClassify',
  ],
  science: [
    'PrerequisiteSciences', 'SciencePurchasePointCost', 'IsGrantable', 'DisplayName', 'Description',
  ],
  specialPower: [
    'Enum', 'ReloadTime', 'PublicTimer', 'RadiusCursorRadius', 'AcademyClassify', 'ShortcutPower', 'RequiredScience',
    'ViewObjectRange', 'SharedSyncedTimer', 'ViewObjectDuration', 'InitiateAtLocationSound', 'InitiateSound',
  ],
  commandSet: [
    '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15',
  ],
  command: [
    'Command', 'ButtonImage', 'ButtonBorderType', 'DescriptLabel', 'TextLabel', 'Object', 'Options',
    'InvalidCursorName', 'SpecialPower', 'Science', 'Upgrade', 'RadiusCursorType', 'CursorName', 'UnitSpecificSound',
    'WeaponSlot', 'ConflictingLabel', 'MaxShotsToFire',
  ],
  faction: [
    'Side', 'PlayableSide', 'StartMoney', 'PreferredColor', 'IntrinsicSciences', 'DisplayName', 'ScoreScreenMusic',
    'ScoreScreenImage', 'OldFaction', 'LoadScreenImage', 'LoadScreenMusic', 'BeaconName', 'SideIconImage', 'BaseSide',
    'PurchaseScienceCommandSetRank1', 'PurchaseScienceCommandSetRank3', 'PurchaseScienceCommandSetRank8',
    'SpecialPowerShortcutCommandSet', 'SpecialPowerShortcutWinName', 'SpecialPowerShortcutButtonCount',
    'StartingBuilding', 'StartingUnit0', 'FlagWaterMark', 'EnabledImage', 'ArmyTooltip', 'Features', 'GeneralImage',
    'MedallionRegular', 'MedallionHilite', 'MedallionSelect', 'IsObserver',
  ],
};

/** Top-level block types of the object store in stock data (probe section 2). */
export const STOCK_OBJECT_BLOCKS: readonly string[] = ['Behavior', 'Draw', 'Body', 'ArmorSet', 'WeaponSet', 'UnitSpecificSounds', 'Prerequisites', 'ClientUpdate', 'UnitSpecificFX', 'InheritableModule', 'OverrideableByLikeKind'];

/** Nugget block types of the object creation list store (probe section 1). */
export const STOCK_OCL_BLOCKS: readonly string[] = ['CreateDebris', 'CreateObject', 'DeliverPayload', 'ApplyRandomForce', 'FireWeapon', 'Attack'];
