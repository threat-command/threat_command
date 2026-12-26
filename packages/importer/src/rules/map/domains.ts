// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from EA's GeneralsMD INI parse tables (ThingTemplate.cpp, Weapon.cpp, Armor.cpp, Locomotor.cpp and others) (Command & Conquer Generals Zero Hour source, Copyright 2025 Electronic Arts Inc., GPL-3.0-or-later with additional terms).
// Modified: ported to TypeScript. See LICENSE and NOTICE.
// Per-store domain tables (plan section 6.5): every key and block type EA's parse table accepts for a store, and where
// it goes. `native` = a mapper consumes it into a native field; `rules` = verbatim in the entry's `unmapped`;
// `skin` = verbatim in zh-skin/unmapped.json. A key or block type the table does not list defaults to `rules` (the
// resolver reports it as an unknown key). Key spelling is EA's; lookups ignore case, as the INI parser does.
//
// Sources (GeneralsMD/Code/GameEngine): ThingTemplate.cpp (object), Weapon.cpp, Armor.cpp, Locomotor.cpp,
// Upgrade.cpp, Science.cpp, SpecialPower.cpp, ControlBar.cpp (CommandButton, CommandSet), ObjectCreationList.cpp,
// PlayerTemplate.cpp. The stock key lists in docs/plans/milestone-2-inventory-probe.md sections 2 and 4 are a subset.
import type { DomainTable, EntryKind, KeyDomain } from '../contracts';
import { GAME_DATA_KEYS, GAME_DATA_NATIVE_KEYS } from './gameDataKeys';

type Spec = { native?: string; rules?: string; skin?: string };
type Table = { keys: Record<string, KeyDomain>; blocks: Record<string, KeyDomain> };

function fill(into: Record<string, KeyDomain>, names: string | undefined, domain: KeyDomain): void {
  for (const n of (names ?? '').split(/\s+/).filter((s) => s.length > 0)) {
    if (n in into) throw new Error(`domain table: "${n}" listed twice`);
    into[n] = domain;
  }
}

function table(keys: Spec, blocks: Spec = {}): Table {
  const t: Table = { keys: {}, blocks: {} };
  for (const d of ['native', 'rules', 'skin'] as const) { fill(t.keys, keys[d], d); fill(t.blocks, blocks[d], d); }
  return t;
}

const VOICES = 'VoiceSelect VoiceGroupSelect VoiceMove VoiceAttack VoiceEnter VoiceFear VoiceSelectElite VoiceCreated '
  + 'VoiceTaskUnable VoiceTaskComplete VoiceMeetEnemy VoiceGarrison VoiceDefect VoiceAttackSpecial VoiceAttackAir VoiceGuard';
const SOUNDS = 'SoundMoveStart SoundMoveStartDamaged SoundMoveLoop SoundMoveLoopDamaged SoundAmbient SoundAmbientDamaged '
  + 'SoundAmbientReallyDamaged SoundAmbientRubble SoundStealthOn SoundStealthOff SoundCreated SoundOnDamaged '
  + 'SoundOnReallyDamaged SoundEnter SoundExit SoundPromotedVeteran SoundPromotedElite SoundPromotedHero SoundFallingFromPlane';

const object = table({
  native: 'DisplayName TransportSlotCount VisionRange ShroudClearingRange ShroudRevealToAllRange ExperienceValue '
    + 'ExperienceRequired IsTrainable Side Buildable BuildCost BuildTime RefundValue EnergyProduction EnergyBonus '
    + 'EditorSorting KindOf CommandSet BuildVariations Geometry GeometryMajorRadius GeometryMinorRadius GeometryHeight '
    + 'GeometryIsSmall CrusherLevel CrushableLevel Locomotor '
    // gen.rules/2 object natives (plan 7 item 2)
    + 'FenceWidth FenceXOffset IsBridge FactoryExitWidth FactoryExtraBibWidth SkillPointValue EnterGuard HijackGuard '
    + 'BuildCompletion IsForbidden IsPrerequisite MaxSimultaneousOfType MaxSimultaneousLinkKey',
  rules: 'StructureRubbleHeight ThreatValue',
  skin: `RadarPriority PlacementViewAngle DisplayColor SelectPortrait ButtonImage UpgradeCameo1 UpgradeCameo2 UpgradeCameo3 `
    + `UpgradeCameo4 UpgradeCameo5 ${VOICES} ${SOUNDS} Scale Shadow ShadowSizeX ShadowSizeY ShadowOffsetX ShadowOffsetY `
    + 'ShadowTexture OcclusionDelay InstanceScaleFuzziness',
}, {
  native: 'ArmorSet WeaponSet Prerequisites',
  rules: 'Behavior Body AddModule RemoveModule ReplaceModule InheritableModule OverrideableByLikeKind',
  skin: 'Draw ClientUpdate UnitSpecificSounds UnitSpecificFX',
});

const weapon = table({
  native: 'PrimaryDamage PrimaryDamageRadius SecondaryDamage SecondaryDamageRadius AttackRange MinimumAttackRange '
    + 'DamageType DeathType WeaponSpeed ProjectileObject ClipSize ClipReloadTime DelayBetweenShots RadiusDamageAffects '
    + 'AntiAirborneVehicle AntiGround AntiProjectile AntiSmallMissile AntiMine AntiParachute AntiAirborneInfantry '
    + 'AntiBallisticMissile AutoReloadsClip WeaponBonus PreAttackDelay PreAttackType '
    // gen.rules/1 natives
    + 'ScatterRadius ScatterRadiusVsInfantry ScatterTargetScalar ScatterTarget MinTargetPitch MaxTargetPitch '
    + 'ProjectileCollidesWith ShotsPerBarrel AutoReloadWhenIdle AcceptableAimDelta DamageDealtAtSelfPosition RadiusDamageAngle '
    + 'LeechRangeWeapon ContinuousFireOne ContinuousFireTwo ContinuousFireCoast MinWeaponSpeed ScaleWeaponSpeed '
    + 'ShockWaveAmount ShockWaveRadius ShockWaveTaperOff RequestAssistRange '
    // gen.rules/4 (WP-C keys): the stream, the status, the historic bonus, the weapon OCLs and the flags the runtime reads
    + 'DamageStatusType FireOCL ProjectileDetonationOCL ProjectileStreamName HistoricBonusTime HistoricBonusRadius HistoricBonusCount '
    + 'HistoricBonusWeapon CapableOfFollowingWaypoints ContinueAttackRange MissileCallsOnDie',
  rules: 'VeterancyFireOCL VeterancyProjectileDetonationOCL LaserName AllowAttackGarrisonedBldgs',
  skin: 'FireSound FireSoundLoopTime FireFX ProjectileDetonationFX ProjectileExhaust VeterancyFireFX '
    + 'VeterancyProjectileDetonationFX VeterancyProjectileExhaust WeaponRecoil LaserBoneName ShowsAmmoPips '
    + 'PlayFXWhenStealthed SuspendFXDelay',
});

const armor = table({ native: 'Armor' });

const locomotor = table({
  native: 'Surfaces Speed SpeedDamaged TurnRate TurnRateDamaged Acceleration AccelerationDamaged Lift LiftDamaged Braking '
    + 'MinSpeed MinTurnSpeed PreferredHeight ZAxisBehavior Appearance '
    // gen.rules/1 natives (the tilt, bounce and suspension factors land in `presentation`)
    + 'PreferredHeightDamping CirclingRadius Extra2DFriction SpeedLimitZ MaxThrustAngle GroupMovementPriority '
    + 'AccelerationPitchLimit DecelerationPitchLimit BounceAmount PitchStiffness RollStiffness PitchDamping RollDamping '
    + 'ThrustRoll ThrustWobbleRate ThrustMinWobble ThrustMaxWobble PitchInDirectionOfZVelFactor ForwardVelocityPitchFactor '
    + 'LateralVelocityRollFactor ForwardAccelerationPitchFactor LateralAccelerationRollFactor UniformAxialDamping '
    + 'TurnPivotOffset Apply2DFrictionWhenAirborne DownhillOnly AllowAirborneMotiveForce LocomotorWorksWhenDead '
    + 'AirborneTargetingHeight StickToGround CanMoveBackwards HasSuspension FrontWheelTurnAngle MaximumWheelExtension '
    + 'MaximumWheelCompression CloseEnoughDist CloseEnoughDist3D SlideIntoPlaceTime WanderWidthFactor WanderLengthFactor '
    + 'WanderAboutPointRadius RudderCorrectionDegree RudderCorrectionRate ElevatorCorrectionDegree ElevatorCorrectionRate',
});

const upgrade = table({
  native: 'DisplayName Type BuildTime BuildCost',
  skin: 'ButtonImage ResearchSound UnitSpecificSound AcademyClassify',
});

const science = table({
  native: 'PrerequisiteSciences SciencePurchasePointCost IsGrantable DisplayName',
  skin: 'Description',
});

// gen.rules/4 (M6b-D3): the view and detection keys, the shortcut flag and the AI's targeting radius are native; before schema 4 they were `rules`
// (RadiusCursorRadius `skin`), which `mapSpecialPower` still reproduces for older schemas
const specialPower = table({
  native: 'Enum ReloadTime RequiredScience PublicTimer SharedSyncedTimer DetectionTime ViewObjectDuration ViewObjectRange ShortcutPower RadiusCursorRadius',
  skin: 'InitiateSound InitiateAtLocationSound AcademyClassify',
});

const commandSet = table({ native: Array.from({ length: 18 }, (_, i) => String(i + 1)).join(' ') });

const command = table({
  native: 'Command Options Object Upgrade WeaponSlot Science SpecialPower',
  rules: 'MaxShotsToFire',
  skin: 'TextLabel DescriptLabel PurchasedLabel ConflictingLabel ButtonImage CursorName InvalidCursorName ButtonBorderType '
    + 'RadiusCursorType UnitSpecificSound',
});

// gen.rules/2: CreateObject, ApplyRandomForce, FireWeapon and Attack become steps; CreateDebris is presentation (M5-D3)
const objectCreationList = table({}, { native: 'CreateObject ApplyRandomForce FireWeapon Attack DeliverPayload', skin: 'CreateDebris' });

const crateData = table({ native: 'CreationChance VeterancyLevel KilledByType KillerScience OwnedByMaker CrateObject' });

const faction = table({
  native: 'Side BaseSide PlayableSide DisplayName StartMoney StartingBuilding StartingUnit0 StartingUnit1 StartingUnit2 '
    + 'StartingUnit3 StartingUnit4 StartingUnit5 StartingUnit6 StartingUnit7 StartingUnit8 StartingUnit9 IntrinsicSciences '
    + 'PurchaseScienceCommandSetRank1 PurchaseScienceCommandSetRank3 PurchaseScienceCommandSetRank8 SpecialPowerShortcutCommandSet',
  rules: 'ProductionCostChange ProductionTimeChange ProductionVeterancyLevel '
    + 'SpecialPowerShortcutWinName SpecialPowerShortcutButtonCount IsObserver OldFaction IntrinsicSciencePurchasePoints BeaconName',
  skin: 'PreferredColor ScoreScreenImage LoadScreenImage LoadScreenMusic ScoreScreenMusic HeadWaterMark FlagWaterMark '
    + 'EnabledImage SideIconImage GeneralImage ArmyTooltip Features MedallionRegular MedallionHilite MedallionSelect',
});

// GameData and AIData share one entry (`zh.GameData`). Every GlobalData key EA's parse table accepts (and every key
// the stock GameData.ini uses) is listed, so the report's unknown-key count stays honest; keys below that no mapper
// takes stay verbatim in `unmapped`. AIData is a nested block of the entry (its own keys are read by the mapper).
const gameData = table({
  native: GAME_DATA_NATIVE_KEYS,
  rules: GAME_DATA_KEYS.split(/\s+/).filter((k) => k !== '' && !GAME_DATA_NATIVE_KEYS.split(/\s+/).includes(k)).join(' '),
}, { native: 'AIData Rank' });

export const DOMAINS: DomainTable = {
  object, weapon, armor, locomotor, upgrade, science, specialPower, commandSet, command, objectCreationList, faction, gameData, crateData,
};

/** Lower-cased lookup maps, built once per kind. */
const LOWER = new Map<EntryKind, { keys: Map<string, KeyDomain>; blocks: Map<string, KeyDomain> }>();
function lowered(kind: EntryKind): { keys: Map<string, KeyDomain>; blocks: Map<string, KeyDomain> } {
  let l = LOWER.get(kind);
  if (!l) {
    const t = DOMAINS[kind];
    l = {
      keys: new Map(Object.entries(t.keys).map(([k, d]) => [k.toLowerCase(), d])),
      blocks: new Map(Object.entries(t.blocks).map(([k, d]) => [k.toLowerCase(), d])),
    };
    LOWER.set(kind, l);
  }
  return l;
}

/** Domain of a key or block type of `kind`'s store; `rules` when the table does not list it. */
export function domainOf(kind: EntryKind, keyOrBlockType: string, isBlock: boolean): KeyDomain {
  const l = lowered(kind);
  return (isBlock ? l.blocks : l.keys).get(keyOrBlockType.toLowerCase()) ?? 'rules';
}

/** The function `BlockCursor.rest` takes: skin keys go to the skin, everything else stays on the rules side. */
export function restDomain(kind: EntryKind): (keyOrBlockType: string, isBlock: boolean) => 'rules' | 'skin' {
  return (k, isBlock) => (domainOf(kind, k, isBlock) === 'skin' ? 'skin' : 'rules');
}
