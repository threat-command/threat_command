# Milestone 2 — behaviour inventory: raw probe numbers

Oct 18, 2026 · systems-architect-planner · measured on solar.io's install, profile `stock` (`INIZH.big.stock.bak` in place of `INIZH.big`)

These numbers were measured with throwaway scripts (scratchpad `probe/`, not committed) built on the Milestone 1 VFS and INI parser, plus greps of EA's GPL source in `.ref/CnC_Generals_Zero_Hour/GeneralsMD`. They size the project and seed the module map. **They are a snapshot, not the deliverable:** the committed inventory is regenerated from code by `threat-command inventory` (plan section 6), and where it disagrees with this page, the generator wins once its tests pass.

Counting rules: a *declaration* is one `Behavior`/`Body`/`Draw`/`ClientUpdate` block in the source (including the two inside `DefaultThingTemplate`'s `InheritableModule` and `OverrideableByLikeKind` wrappers). *Objects* counts distinct object blocks that declare the type themselves. *USA+China objects* counts objects reachable from the `FactionAmerica` and `FactionChina` player templates (closure below) that declare or, for reskins, inherit the type. *EA LOC* is the line count of the module's `.cpp` in the EA source (comments and blank lines included; 49% of those lines are behaviour code once comments, blank lines and `xfer`/`crc`/`loadPostProcess` are removed).

## 1. Files and blocks

- 136 INI files under `data/ini/` in the stock VFS. The M1 tree parser reads every rules file with **0 errors and 0 warnings**: `Object/*.ini`, `Default/Object.ini`, `Crate.ini`, `Weapon.ini`, `Armor.ini`, `Locomotor.ini`, `Upgrade.ini` (+ Default), `Science.ini`, `SpecialPower.ini` (+ Default), `CommandSet.ini`, `CommandButton.ini`, `ObjectCreationList.ini`, `PlayerTemplate.ini`, `Rank.ini`, `DamageFX.ini`. (Out-of-scope files with warnings or errors: `Campaign.ini`, `Credits.ini`, `Default/AIData.ini`, `Default/ButtonSets.ini`, `GameLODPresets.ini`.)
- No line in any INI file starts with `#`; EA's `INI.cpp` has no `#define`/`#include` handling. No `ChildObject` anywhere in the data or in the source.

| Store | Blocks | Unique names | Notes |
|---|--:|--:|---|
| Object | 1,880 | 1,880 | 1,868 in `Object/`, **11 in `Crate.ini`** (crates are loaded as objects by `TheCrateSystem`, after the thing factory), 1 `DefaultThingTemplate` |
| ObjectReskin | 235 | 235 | all in `Object/`; own entries only `Draw` (295), `Geometry*`, `FenceWidth/XOffset`, `MaxSimultaneousOfType/LinkKey` |
| Weapon | 363 | 363 | no default template |
| Armor | 53 | 53 | one field key (`Armor = <DamageType> <pct>%`, 913 lines); 18 armours have no `DEFAULT` line; `DEFAULT` is never after a specific type |
| Locomotor | 182 | 182 | 60 field keys |
| Upgrade | 83 | 82 | 1 `DefaultUpgrade` (Default/Upgrade.ini: Type PLAYER, BuildTime 5.0, BuildCost 500); `SupW_Upgrade_AmericaPointDefenseDrone` defined twice (Upgrade.ini:724 and :796; EA overlays the second onto the first) |
| Science | 96 | 96 | |
| SpecialPower | 80 | 80 | 1 `DefaultSpecialPower` (ReloadTime 1000) |
| CommandSet | 472 | 472 | slot keys `1`–`15` |
| CommandButton | 820 | 820 | 32 distinct `Command` values |
| ObjectCreationList | 295 | 294 | `Nuke_SuperweaponChinaCarpetBomb` defined twice (:5085, :8243; EA clears and re-parses, so the second replaces the first). Nuggets: CreateDebris 473, CreateObject 184, DeliverPayload 46, ApplyRandomForce 10, FireWeapon 3, Attack 1 |
| PlayerTemplate | 15 | 15 | 13 playable (`PlayableSide = Yes`, Boss included), Civilian, Observer |

Property lines (fields at any depth) in those stores: **235,707**. Objects 204,240 + reskins 5,495, of which `Draw` blocks hold 129,784 (62%), behaviours 35,786, top-level fields 30,271, `Body` 4,104, `ArmorSet` 3,943, `WeaponSet` 2,642, `UnitSpecificSounds` 2,518, `Prerequisites` 637. Weapon 6,247; CommandButton 5,245; OCL 5,024; Locomotor 3,548; CommandSet 3,108; Armor 913; SpecialPower 540; Science 456; Upgrade 433; PlayerTemplate 409.

Cross-kind name collisions (case-insensitive): 4 — `GLAVehicleQuadCannon`, `Demo_GLAVehicleQuadCannon`, `Slth_GLAVehicleQuadCannon` (Object and CommandSet), `NukeRadiationFieldWeapon` (Object and Weapon). No odd characters in names (all `[A-Za-z0-9_]`).

## 2. Objects: top-level fields and blocks

84 distinct top-level field keys (occurrences): KindOf 1,875, EditorSorting 1,833, Geometry 1,513, GeometryMajorRadius 1,513, GeometryIsSmall 1,513, Shadow 1,443, GeometryHeight 1,438, DisplayName 1,436, GeometryMinorRadius 1,194, Locomotor 945, VisionRange 842, RadarPriority 813, Side 769, ShroudClearingRange 695, SelectPortrait 680, ButtonImage 670, CommandSet 659, TransportSlotCount 650, VoiceSelect 621, ExperienceValue 586, BuildCost 577, BuildTime 577, CrushableLevel 504, ShadowSizeX 498, VoiceMove 387, SoundOnDamaged 387, SoundOnReallyDamaged 387, VoiceAttack 381, UpgradeCameo1 378, BuildCompletion 351, IsTrainable 348, SoundAmbient 313, CrusherLevel 303, VoiceGuard 295, ExperienceRequired 288, SoundMoveStart 277, PlacementViewAngle 243, UpgradeCameo2 220, EnergyProduction 215, ShadowSizeY 182, ShadowTexture 182, SoundMoveStartDamaged 176, VoiceFear 109, UpgradeCameo3 106, SoundAmbientRubble 76, SoundEnter 65, FactoryExitWidth 63, SoundExit 61, UpgradeCameo4 60, VoiceTaskComplete 54, MaxSimultaneousOfType 53, VoiceAttackAir 51, UpgradeCameo5 48, SoundStealthOn 47, SoundStealthOff 47, FenceWidth 45, FenceXOffset 45, MaxSimultaneousLinkKey 25, RefundValue 23, Scale 19, ShroudRevealToAllRange 18, VoiceGroupSelect 11, EnergyBonus 9, FactoryExtraBibWidth 8, SoundFallingFromPlane 8, IsBridge 7, Buildable 6, VoiceEnter 6, SoundMoveLoop 6, BuildVariations 6, VoiceGarrison 5, InstanceScaleFuzziness 5, EnterGuard 4, HijackGuard 4, SoundAmbientDamaged 3, SoundAmbientReallyDamaged 3, IsForbidden 1, IsPrerequisite 1, VoiceSelectElite 1, VoiceCreated 1, VoiceTaskUnable 1, VoiceMeetEnemy 1, SoundCreated 1, DisplayColor 1.

Top-level blocks (occurrences / objects): Behavior 11,558 / 1,567 · Draw 2,897 / 2,084 · Body 1,547 / 1,547 · ArmorSet 1,382 / 1,254 · WeaponSet 862 / 536 · UnitSpecificSounds 632 / 607 · Prerequisites 528 / 528 · ClientUpdate 61 / 61 · UnitSpecificFX 9 / 9 · InheritableModule 1 · OverrideableByLikeKind 1 (both in `DefaultThingTemplate`). **`AddModule`, `RemoveModule`, `ReplaceModule`: 0.**

Keys repeated inside one object block (objects affected): Locomotor 214, Shadow 13, ExperienceValue 10, CommandSet 10, PlacementViewAngle 9, VoiceFear 7, KindOf 7, UpgradeCameo1 6, SelectPortrait 5, ButtonImage 5, RadarPriority 5, SoundAmbient 4, CrusherLevel 1, CrushableLevel 1, EditorSorting 1, TransportSlotCount 1. `Locomotor` is keyed by its set name (EA rejects re-specifying a set); `KindOf` is a bit-flag list that may use `+X`/`-X`; the rest are last-wins.

`DefaultThingTemplate` (Default/Object.ini) supplies: `Body InactiveBody`, `Behavior DestroyDie`, `Draw W3DDefaultDraw`, `InheritableModule { Behavior AutoHealBehavior ModuleTag_DefaultAutoHealBehavior }`, `OverrideableByLikeKind { Behavior StealthUpdate ModuleTag_DefaultStealthUpdate }` (the GPS-scrambler stealth, `GrantedBySpecialPower = Yes`), an empty `WeaponSet`, an empty `ArmorSet`, an empty `UnitSpecificSounds`, and 38 fields (BuildCost 0, BuildTime 1, Side Civilian, VisionRange 0.0, Buildable Yes, KindOf NONE, Geometry SPHERE …). Objects (not reskins) without their own Body: 333; without their own Draw: 30; without any Behavior: 313.

WeaponSet: slots PRIMARY 859, SECONDARY 282, TERTIARY 97; 17 distinct condition lists (None 527, PLAYER_UPGRADE 105, CARBOMB 68, CRATEUPGRADE_ONE/TWO 32 each, MINE_CLEARING_DETAIL 17, WEAPON_RIDER2–5 11 each …); objects by set count: 0 sets 1,579, 1: 317, 2: 175, 3: 19, 4: 1, 5: 10, 6: 14. ArmorSet conditions: None 1,136, PLAYER_UPGRADE 98, SECOND_LIFE 6, CRATE_UPGRADE_ONE/TWO 6 each, plus the two combined with SECOND_LIFE (note the armour flag spelling `CRATE_UPGRADE_ONE` differs from the weapon flag `CRATEUPGRADE_ONE`; they are separate flag tables). Locomotor sets: SET_NORMAL 604, SET_PANIC 129, SET_WANDER 117, SET_TAXIING 44, SET_NORMAL_UPGRADED 18, SET_SLUGGISH 15, SET_FREEFALL 13, SET_SUPERSONIC 5. Every `Locomotor` line comes after the object's AI module. Prerequisites: `Object` 602 (4 with an OR list), `Science` 35.

## 3. Modules

| Slot | Types used | Declarations |
|---|--:|--:|
| Behavior | 176 | 11,560 |
| Body | 7 | 1,547 |
| Draw | 18 | 2,897 |
| ClientUpdate | 4 | 61 |
| **All** | **205** | **16,065** |

- EA registers 223 distinct module types: 204 in `ModuleFactory.cpp` and 19 draws in `W3DModuleFactory.cpp`. Every type used in stock data is registered. **18 registered types are unused in stock:** ActiveShroudUpgrade, CaveContain, DefectorSpecialPower, DemoralizeSpecialPower, DynamicGeometryInfoUpdate, HealCrateCollide, MobNexusContain, OpenContain, POWTruckAIUpdate, POWTruckBehavior, PrisonBehavior, PrisonDockUpdate, ProneUpdate, PropagandaCenterBehavior, SabotageSupplyDropzoneCrateCollide, ShroudCrateCollide, StatusBitsUpgrade, W3DPropDraw.
- Every module block has a tag; no tag repeats inside one object.
- Concentration (non-draw types, counting each object–type pair once, reskins inheriting their parent's modules): the top 10 types cover 60.6% of uses, top 20 74.1%, top 40 85.9%, top 60 91.8%, top 100 96.7%, top 150 99.4%.
- Heaviest by declarations: W3DModelDraw 2,327 · SlowDeathBehavior 1,493 · ActiveBody 1,160 · FXListDie 1,071 · FlammableUpdate 827 · DestroyDie 755 · PhysicsBehavior 708 · TransitionDamageFX 698 · CreateObjectDie 566 · AIUpdateInterface 510 · StructureBody 312 · ProductionUpdate 245 · FireWeaponWhenDeadBehavior 203 · GarrisonContain 200 · OCLSpecialPower 196.
- Interface masks: 46 module headers declare `getInterfaceMask()` explicitly; the rest inherit it from `UpdateModule`, `DieModule`, `BehaviorModule`, `UpgradeModule`, `OpenContain` and so on. Twelve interface bits (`Module.h`): UPDATE, DIE, DAMAGE, CREATE, COLLIDE, BODY, CONTAIN, UPGRADE, SPECIAL_POWER, DESTROY, DRAW, CLIENT_UPDATE.

### Reachability (sizing the skirmish)

Closure: start at a PlayerTemplate, follow every token in a reachable block that names an Object, ObjectReskin (and its parent), Weapon, OCL, Upgrade, SpecialPower, CommandSet, CommandButton, Science, Locomotor or Armor. It over-approximates slightly (any matching token counts) and is a heuristic, not a game rule.

| Roots | Objects | Reskins | Weapons | OCLs | Locomotors | Armours | Upgrades | Sciences | Special powers | Command sets / buttons | Module types (non-draw) |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|--:|
| All 13 playable factions | 632 | 23 | 284 | 206 | 103 | 46 | 77 | 81 | 63 | 403 / 695 | 165 (155) |
| FactionAmerica + FactionChina | 204 | 2 | 101 | 113 | 71 | 29 | 39 | 43 | 35 | 88 / 209 | 135 (126) |
| FactionAmerica | 112 | 2 | 54 | 67 | 50 | 24 | 23 | 26 | 20 | 35 / 114 | 112 (104) |

### References

- Every WeaponSet weapon, ArmorSet armour, Locomotor, CommandSet, BuildVariation, Prerequisites object/science, CommandSet button, CommandButton `Object`/`Upgrade` and Weapon `ProjectileObject` resolves, with **identical case** (EA name keys compare case-sensitively).
- Upgrade names referenced from modules (`TriggeredBy` 1,156, `ConflictsWith` 370, `UpgradedTriggeredBy` 62, `UpgradeToGrant` 23, `RemovesUpgrades` 18, `UpgradeRequired` 15, `UpgradeToRemove` 13, `TriggerAlt` 8; plus `UpgradeCameo1–5`): 5 names are not defined in Upgrade.ini. Two are built in (`Upgrade_Veterancy_ELITE`, `Upgrade_Veterancy_HEROIC`; `UpgradeCenter::init` creates VETERAN, ELITE and HEROIC in code). Three are dead references in stock data: `Upgrade_AmericaHallfireDrone`, `Upgrade_ChinaWGUraniumShells`, `Upgrade_ChinaFusionReactors`.
- OCL names from modules: `OCL` 1,041, `CreationList` 537, `UpgradeObject` 124, `OCLFinalBlowUp` 55, `OCLHitGround` 50, `GroundCreationList`/`AirCreationList` 48 each …

## 4. Other stores: field keys (occurrences)

**Weapon (71 keys):** PrimaryDamage 348, DamageType 347, PrimaryDamageRadius 346, DeathType 345, DelayBetweenShots 335, AttackRange 333, RadiusDamageAffects 326, ClipSize 314, WeaponSpeed 311, ClipReloadTime 309, FireFX 283, ProjectileObject 277, FireSound 231, ProjectileDetonationFX 154, AutoReloadsClip 149, ProjectileCollidesWith 146, ScatterRadiusVsInfantry 124, WeaponBonus 108, MinimumAttackRange 107, SecondaryDamage 95, SecondaryDamageRadius 95, AntiAirborneVehicle 93, ProjectileExhaust 85, AntiAirborneInfantry 85, VeterancyProjectileExhaust 71, AntiGround 69, VeterancyFireFX 58, WeaponRecoil 57, ScatterTarget 56, AcceptableAimDelta 44, DamageDealtAtSelfPosition 38, FireOCL 37, FireSoundLoopTime 36, ScatterRadius 33, PreAttackDelay 29, PreAttackType 29, MaxTargetPitch 28, MinTargetPitch 27, ProjectileDetonationOCL 24, ProjectileStreamName 23, LaserName 18, LaserBoneName 18, ContinuousFireCoast 17, AllowAttackGarrisonedBldgs 17, AntiBallisticMissile 16, ShowsAmmoPips 14, AntiSmallMissile 13, LeechRangeWeapon 11, ShockWaveAmount 11, ShockWaveRadius 11, ShockWaveTaperOff 11, AntiProjectile 8, ContinuousFireOne 8, ContinuousFireTwo 8, ShotsPerBarrel 6, RequestAssistRange 6, MissileCallsOnDie 6, ScatterTargetScalar 5, AutoReloadWhenIdle 4, ScaleWeaponSpeed 4, HistoricBonusTime 4, HistoricBonusCount 4, HistoricBonusRadius 4, HistoricBonusWeapon 4, PlayFXWhenStealthed 4, MinWeaponSpeed 3, AntiMine 2, ContinueAttackRange 2, DamageStatusType 1, CapableOfFollowingWaypoints 1, SuspendFXDelay 1. Repeated inside one weapon: WeaponBonus (10 weapons), AntiAirborneVehicle (8), ScatterTarget (5), ProjectileDetonationFX (4), DelayBetweenShots (1). `DelayBetweenShots` has 331 single values and 4 `Min:/Max:` ranges; `BattleShipGunReal` writes `250.0`, which EA's `%d` scan reads as 250. WeaponBonus: `PLAYER_UPGRADE DAMAGE` 86, `CONTINUOUS_FIRE_MEAN/FAST RATE_OF_FIRE` 8 each, `DRONE_SPOTTING RATE_OF_FIRE/RANGE/DAMAGE` 2 each.

**Locomotor (60 keys):** Surfaces 182, Speed 182, TurnRate 182, Acceleration 182, Braking 182, Appearance 181, SpeedDamaged 156, MinTurnSpeed 156, ZAxisBehavior 156, TurnRateDamaged 155, AccelerationDamaged 155, PitchStiffness 121, RollStiffness 121, PitchDamping 121, RollDamping 121, AccelerationPitchLimit 81, DecelerationPitchLimit 80, ForwardAccelerationPitchFactor 78, LateralAccelerationRollFactor 78, AllowAirborneMotiveForce 69, TurnPivotOffset 51, MinSpeed 51, PreferredHeight 47, BounceAmount 42, Lift 42, Apply2DFrictionWhenAirborne 42, AirborneTargetingHeight 42, LiftDamaged 41, StickToGround 40, HasSuspension 39, MaximumWheelExtension 39, MaximumWheelCompression 39, FrontWheelTurnAngle 39, ForwardVelocityPitchFactor 35, LateralVelocityRollFactor 35, LocomotorWorksWhenDead 29, GroupMovementPriority 27, MaxThrustAngle 27, CanMoveBackwards 25, CirclingRadius 12, PitchInDirectionOfZVelFactor 12, CloseEnoughDist3D 7, UniformAxialDamping 7, CloseEnoughDist 7, SpeedLimitZ 7, PreferredHeightDamping 4, Extra2DFriction 4, SlideIntoPlaceTime 3, WanderWidthFactor 2, WanderLengthFactor 2, WanderAboutPointRadius 1, ThrustRoll 1, ThrustWobbleRate 1, ThrustMinWobble 1, ThrustMaxWobble 1, DownhillOnly 1, RudderCorrectionDegree 1, RudderCorrectionRate 1, ElevatorCorrectionDegree 1, ElevatorCorrectionRate 1.

**Upgrade (8):** BuildTime 83, BuildCost 83, ButtonImage 81, DisplayName 79, ResearchSound 57, Type 36, UnitSpecificSound 11, AcademyClassify 3. Types: 47 omit `Type` (inherit PLAYER from DefaultUpgrade), 4 PLAYER, 32 OBJECT.

**Science (5):** PrerequisiteSciences 96, SciencePurchasePointCost 96, IsGrantable 96, DisplayName 84, Description 84.

**SpecialPower (12):** Enum 79, ReloadTime 77, PublicTimer 73, RadiusCursorRadius 47, AcademyClassify 47, ShortcutPower 46, RequiredScience 39, ViewObjectRange 37, SharedSyncedTimer 36, ViewObjectDuration 33, InitiateAtLocationSound 17, InitiateSound 9.

**CommandButton (17):** Command 813, ButtonImage 808, ButtonBorderType 774, DescriptLabel 735, TextLabel 734, Object 462, Options 216, InvalidCursorName 136, SpecialPower 133, Science 121, Upgrade 109, RadiusCursorType 89, CursorName 52, UnitSpecificSound 36, WeaponSlot 24, ConflictingLabel 2, MaxShotsToFire 1. Commands: UNIT_BUILD 259, DOZER_CONSTRUCT 192, SPECIAL_POWER 83, PURCHASE_SCIENCE 82, PLAYER_UPGRADE 58, SPECIAL_POWER_FROM_SHORTCUT 47, OBJECT_UPGRADE 37, FIRE_WEAPON 15, SWITCH_WEAPON 9, EVACUATE 5, EXIT_CONTAINER 4, STOP 2, and 20 used once.

**PlayerTemplate (31):** Side, PlayableSide, StartMoney, PreferredColor, IntrinsicSciences, DisplayName, ScoreScreenMusic/Image, OldFaction (15 each); LoadScreenImage/Music, BeaconName, SideIconImage (14); BaseSide, PurchaseScienceCommandSetRank1/3/8, SpecialPowerShortcutCommandSet/WinName/ButtonCount, StartingBuilding, StartingUnit0, FlagWaterMark, EnabledImage, ArmyTooltip, Features (13); GeneralImage, Medallion* (12); IsObserver (1).

## 5. How EA reads the values that fidelity layer 1 checks

All from `Common/INI/INI.cpp`, `GameCommon.h` and the stores' field tables. `Real` is a 32-bit float.

| Parser | Token | Stored as | Used by (examples) |
|---|---|---|---|
| `parseReal` | `sscanf %f` | float, same unit | BuildTime (s), VisionRange, ShroudClearingRange, AttackRange, MinimumAttackRange, PrimaryDamage(Radius), MaxHealth, InitialHealth, Upgrade BuildTime (s) |
| `parseInt` / `parseUnsignedShort` | `sscanf %d` (stops at `.`) | int | BuildCost (u16), RefundValue (u16), ClipSize, EnergyProduction, Upgrade BuildCost |
| `parseDurationUnsignedInt` | `%u` ms | `ceil(ms × 0.03f)` frames | ClipReloadTime, PreAttackDelay, SpecialPower ReloadTime, FireSoundLoopTime |
| `WeaponTemplate::parseShotDelay` | `%d` ms, or `Min:a Max:b` | `ceil(ms × 0.03f)` frames, min and max | DelayBetweenShots |
| `parseDurationReal` | `%f` ms | `ms × 0.03f` frames (no rounding) | Locomotor SlideIntoPlaceTime |
| `parseVelocityReal` | `%f` dist/s | `÷ 30` dist/frame | Locomotor Speed, SpeedDamaged, MinSpeed, MinTurnSpeed, SpeedLimitZ; WeaponSpeed, MinWeaponSpeed |
| `parseAccelerationReal` | `%f` dist/s² | `÷ 900` | Acceleration(Damaged), Braking, Lift(Damaged) |
| `parseAngularVelocityReal` | `%f` deg/s | `× π/180 ÷ 30` rad/frame | TurnRate(Damaged), BounceAmount |
| `parseAngleReal` | `%f` deg | `× π/180` rad | AcceptableAimDelta, WeaponRecoil, Min/MaxTargetPitch, MaxThrustAngle, FrontWheelTurnAngle, Accel/DecelerationPitchLimit |
| `parsePercentToReal` / `scanPercentToReal` | `%f` with `%` as a separator | `÷ 100` | Armor coefficients, WeaponBonus values |
| `parseBool` | `Yes`/`No`, case-insensitive; anything else throws | bool | |
| `BitFlags::parse` | names, `NONE`, or `+X`/`-X` (not mixed) | bit set; a plain list replaces, `+`/`-` modify | KindOf, WeaponSet/ArmorSet Conditions |

- Build time in frames is `Int(BuildTime × 30)` (`ThingTemplate::calcTimeToBuild`, float32, truncation), then handicap, faction and power modifiers. In float32 this differs from decimal arithmetic for some values: for BuildTime 2.1, EA gets 62 frames, exact decimal gives 63 (139 of the 6,001 values 0.0–600.0 in steps of 0.1 differ). Upgrade build time is `m_buildTime × 30` converted to Int on return.
- `ceil(ms × 0.03f)` in float32 equals the integer formula `ceil(ms × 3 / 100)` for every ms from 0 to 600,000 (checked exhaustively).
- Defaults when a field is absent come from each template's constructor (`ThingTemplate` 1000ff: VisionRange 0, ShroudClearingRange −1, BuildCost 0, BuildTime 1) or, for objects, the `DefaultThingTemplate` copy. `LocomotorTemplate::validate` replaces negative SpeedDamaged, TurnRateDamaged, AccelerationDamaged and LiftDamaged with their undamaged values, and forces MinSpeed/MinTurnSpeed to 0.01 for WINGS locomotors with non-positive values. `ArmorTemplate::clear` sets all 38 coefficients to 100%; `DEFAULT` sets every type at once, so a later `DEFAULT` would overwrite earlier specific lines (never happens in stock).
- Redefinition: Upgrade re-parses onto the existing template; OCL and Armor clear and re-parse; a second `Object` with the same name is a debug crash (none in stock).

## 6. Proposed module map

Engine type names are proposals for the importer's module map (plan section 6.1). Families merge only class hierarchies where Zero Hour itself allows one module of the kind per object, or where the variants are trivially one behaviour (bodies, AI updates, contains, slow deaths, production exits, docks, crate pickups, infiltration, upgrades, special powers, on-create hooks, die effects). Domain `skin` marks pure presentation (draws, client updates and the FX-only behaviours); the importer routes those to the skin pack.

Effort buckets from EA LOC: S ≤ 150, M ≤ 400, L ≤ 900, XL > 900. Agent-days per bucket, including the one-page component spec with test vectors that the architecture requires: S 0.5, M 1, L 2, XL 5.

| Component family | Domain | Types (used/all) | Decl. | USA+China types | EA LOC | Est. agent-days (all used / USA+China) |
|---|---|---|--:|--:|--:|---|
| `renderer` | skin | 18/19 | 2897 | 9 | 9384 | 25.5 / 16 |
| `death` | rules | 12/12 | 2047 | 8 | 2110 | 9.5 / 6.5 |
| `presentation` | skin | 6/6 | 1807 | 4 | 1692 | 6.5 / 5 |
| `slowDeath` | rules | 5/5 | 1580 | 4 | 2397 | 8 / 7 |
| `body` | rules | 7/7 | 1547 | 6 | 2532 | 9.5 / 8.5 |
| `upgrade` | rules | 18/20 | 929 | 15 | 2512 | 11 / 9 |
| `ai` | rules | 15/16 | 722 | 12 | 20657 | 51.5 / 39.5 |
| `power` | rules | 8/10 | 373 | 5 | 1568 | 7 / 4 |
| `container` | rules | 10/13 | 346 | 7 | 6238 | 19.5 / 14.5 |
| `onCreate` | rules | 7/7 | 146 | 6 | 911 | 4 / 3.5 |
| `productionExit` | rules | 4/4 | 75 | 3 | 1069 | 4 / 3 |
| `fireWeapon` | rules | 3/3 | 73 | 1 | 719 | 3 / 1 |
| `clientFx` | skin | 4/4 | 61 | 2 | 1062 | 4.5 / 3 |
| `dock` | rules | 4/5 | 38 | 2 | 1230 | 5 / 2 |
| `infiltrate` | rules | 9/10 | 31 | 0 | 1903 | 9 / 0 |
| `crate` | rules | 4/6 | 16 | 2 | 777 | 3 / 1.5 |
| 76 one-to-one components | rules | 71/76 | 3377 | 49 | 37234 | 137 / 97 |

Totals: rules domain 177 used types, about 281 agent-days; for the USA and China matchup 120 types, about 197 agent-days. Skin domain 28 used types, about 36 agent-days (the model renderer, 11 of them, exists since Milestone 1).

Engine core outside the module list, by EA LOC: `AIPathfind.cpp` 11,123, `AIStates.cpp` 7,484, `Weapon.cpp` 3,531 + `WeaponSet.cpp` 1,145, `Locomotor.cpp` 2,808, `ObjectCreationList.cpp` 1,635, `Armor.cpp` 153, `Upgrade.cpp` 498.

### All 223 registered module types

| ZH module | Slot | Proposed engine type | Domain | Decl. | Objects | USA+China objects | EA LOC | Effort | Design card |
|---|---|---|---|--:|--:|--:|--:|---|---|
| AIUpdateInterface | Behavior | `ai.basic` | rules | 510 | 510 | 44 | 5304 | XL | locomotion/targeting |
| MissileAIUpdate | Behavior | `ai.missile` | rules | 42 | 42 | 18 | 926 | XL |  |
| JetAIUpdate | Behavior | `ai.jet` | rules | 34 | 34 | 5 | 2629 | XL |  |
| DeliverPayloadAIUpdate | Behavior | `ai.deliverPayload` | rules | 28 | 28 | 8 | 1246 | XL |  |
| RailroadBehavior | Behavior | `ai.railroad` | rules | 25 | 25 | 0 | 1649 | XL |  |
| TransportAIUpdate | Behavior | `ai.transport` | rules | 24 | 24 | 4 | 237 | M |  |
| ChinookAIUpdate | Behavior | `ai.chinook` | rules | 11 | 11 | 2 | 1677 | XL |  |
| DozerAIUpdate | Behavior | `ai.dozer` | rules | 10 | 10 | 2 | 2505 | XL |  |
| DeployStyleAIUpdate | Behavior | `ai.deployStyle` | rules | 10 | 10 | 2 | 503 | L |  |
| WorkerAIUpdate | Behavior | `ai.worker` | rules | 8 | 8 | 0 | 1485 | XL |  |
| SupplyTruckAIUpdate | Behavior | `ai.supplyTruck` | rules | 6 | 6 | 1 | 838 | L |  |
| HackInternetAIUpdate | Behavior | `ai.hackInternet` | rules | 5 | 5 | 1 | 605 | L |  |
| AssaultTransportAIUpdate | Behavior | `ai.assaultTransport` | rules | 5 | 5 | 1 | 541 | L |  |
| WanderAIUpdate | Behavior | `ai.wander` | rules | 3 | 3 | 3 | 103 | S |  |
| RailedTransportAIUpdate | Behavior | `ai.railedTransport` | rules | 1 | 1 | 0 | 409 | L |  |
| POWTruckAIUpdate | Behavior | `ai.powTruck` | rules | 0 | 0 | 0 | ? | ? |  |
| AssistedTargetingUpdate | Behavior | `assistedTargeting` | rules | 5 | 5 | 1 | 201 | M |  |
| AutoDepositUpdate | Behavior | `autoDeposit` | rules | 11 | 11 | 0 | 291 | M |  |
| AutoFindHealingUpdate | Behavior | `autoFindHealing` | rules | 34 | 34 | 6 | 228 | M |  |
| AutoHealBehavior | Behavior | `autoHeal` | rules | 90 | 86 | 6 | 381 | M |  |
| BaseRegenerateUpdate | Behavior | `baseRegenerate` | rules | 55 | 55 | 11 | 186 | M |  |
| BattlePlanUpdate | Behavior | `battlePlan` | rules | 4 | 4 | 1 | 942 | XL |  |
| ActiveBody | Body | `body.active` | rules | 1160 | 1160 | 112 | 1654 | XL | body |
| StructureBody | Body | `body.structure` | rules | 312 | 312 | 29 | 108 | S |  |
| ImmortalBody | Body | `body.immortal` | rules | 36 | 36 | 10 | 106 | S |  |
| HighlanderBody | Body | `body.highlander` | rules | 15 | 15 | 4 | 101 | S |  |
| HiveStructureBody | Body | `body.hive` | rules | 11 | 11 | 1 | 171 | M |  |
| InactiveBody | Body | `body.inactive` | rules | 7 | 7 | 5 | 205 | M |  |
| UndeadBody | Body | `body.undead` | rules | 6 | 6 | 0 | 187 | M |  |
| BridgeBehavior | Behavior | `bridge` | rules | 7 | 7 | 0 | 1483 | XL |  |
| BridgeScaffoldBehavior | Behavior | `bridgeScaffold` | rules | 4 | 4 | 0 | 362 | M |  |
| BridgeTowerBehavior | Behavior | `bridgeTower` | rules | 1 | 1 | 0 | 335 | M |  |
| BunkerBusterBehavior | Behavior | `bunkerBuster` | rules | 1 | 1 | 1 | 297 | M |  |
| CheckpointUpdate | Behavior | `checkpoint` | rules | 1 | 1 | 0 | 223 | M |  |
| CleanupHazardUpdate | Behavior | `cleanupHazard` | rules | 6 | 6 | 2 | 376 | M |  |
| AnimatedParticleSysBoneClientUpdate | ClientUpdate | `clientFx.boneParticles` | skin | 32 | 32 | 0 | 133 | S |  |
| LaserUpdate | ClientUpdate | `clientFx.laserBeam` | skin | 24 | 24 | 12 | 494 | L |  |
| SwayClientUpdate | ClientUpdate | `clientFx.sway` | skin | 4 | 4 | 0 | 205 | M |  |
| BeaconClientUpdate | ClientUpdate | `clientFx.beacon` | skin | 1 | 1 | 1 | 230 | M |  |
| CommandButtonHuntUpdate | Behavior | `commandButtonHunt` | rules | 85 | 79 | 7 | 477 | L |  |
| GarrisonContain | Behavior | `container.garrison` | rules | 200 | 200 | 2 | 2061 | XL |  |
| TransportContain | Behavior | `container.transport` | rules | 73 | 73 | 12 | 709 | L |  |
| HealContain | Behavior | `container.heal` | rules | 15 | 15 | 2 | 222 | M |  |
| HelixContain | Behavior | `container.helix` | rules | 13 | 13 | 2 | 481 | L |  |
| TunnelContain | Behavior | `container.tunnel` | rules | 12 | 12 | 0 | 552 | L |  |
| RiderChangeContain | Behavior | `container.riderChange` | rules | 11 | 11 | 0 | 495 | L |  |
| OverlordContain | Behavior | `container.overlord` | rules | 10 | 10 | 2 | 638 | L |  |
| ParachuteContain | Behavior | `container.parachute` | rules | 7 | 7 | 2 | 791 | L |  |
| InternetHackContain | Behavior | `container.internetHack` | rules | 4 | 4 | 1 | 131 | S |  |
| RailedTransportContain | Behavior | `container.railedTransport` | rules | 1 | 1 | 0 | 158 | M |  |
| CaveContain | Behavior | `container.cave` | rules | 0 | 0 | 0 | ? | ? |  |
| MobNexusContain | Behavior | `container.mobNexus` | rules | 0 | 0 | 0 | ? | ? |  |
| OpenContain | Behavior | `container.open` | rules | 0 | 0 | 0 | ? | ? |  |
| CountermeasuresBehavior | Behavior | `countermeasures` | rules | 40 | 40 | 9 | 418 | L |  |
| MoneyCrateCollide | Behavior | `crate.money` | rules | 7 | 7 | 2 | 135 | S |  |
| VeterancyCrateCollide | Behavior | `crate.veterancy` | rules | 7 | 7 | 1 | 210 | M |  |
| SalvageCrateCollide | Behavior | `crate.salvage` | rules | 1 | 1 | 0 | 300 | M |  |
| UnitCrateCollide | Behavior | `crate.unit` | rules | 1 | 1 | 0 | 132 | S |  |
| HealCrateCollide | Behavior | `crate.heal` | rules | 0 | 0 | 0 | ? | ? |  |
| ShroudCrateCollide | Behavior | `crate.shroud` | rules | 0 | 0 | 0 | ? | ? |  |
| DestroyDie | Behavior | `death.destroy` | rules | 755 | 755 | 82 | 105 | S |  |
| CreateObjectDie | Behavior | `death.spawn` | rules | 566 | 473 | 38 | 189 | M |  |
| FireWeaponWhenDeadBehavior | Behavior | `death.fireWeapon` | rules | 203 | 122 | 10 | 168 | M |  |
| CreateCrateDie | Behavior | `death.dropCrate` | rules | 172 | 172 | 20 | 293 | M |  |
| InstantDeathBehavior | Behavior | `death.instant` | rules | 108 | 54 | 16 | 215 | M |  |
| KeepObjectDie | Behavior | `death.keep` | rules | 61 | 61 | 0 | 102 | S |  |
| RebuildHoleExposeDie | Behavior | `death.rebuildHole` | rules | 57 | 57 | 0 | 231 | M |  |
| EjectPilotDie | Behavior | `death.ejectPilot` | rules | 48 | 48 | 9 | 152 | M |  |
| CrushDie | Behavior | `death.crushed` | rules | 42 | 42 | 0 | 248 | M |  |
| SpecialPowerCompletionDie | Behavior | `death.powerCompletion` | rules | 21 | 21 | 9 | 131 | S |  |
| UpgradeDie | Behavior | `death.removeUpgrade` | rules | 13 | 13 | 3 | 127 | S |  |
| DamDie | Behavior | `death.dam` | rules | 1 | 1 | 0 | 149 | S |  |
| DeletionUpdate | Behavior | `deletion` | rules | 19 | 19 | 14 | 150 | S |  |
| DemoTrapUpdate | Behavior | `demoTrap` | rules | 6 | 6 | 0 | 321 | M |  |
| RepairDockUpdate | Behavior | `dock.repair` | rules | 17 | 17 | 2 | 200 | M |  |
| SupplyCenterDockUpdate | Behavior | `dock.supplyCenter` | rules | 15 | 15 | 2 | 221 | M |  |
| SupplyWarehouseDockUpdate | Behavior | `dock.supplyWarehouse` | rules | 5 | 5 | 0 | 234 | M |  |
| RailedTransportDockUpdate | Behavior | `dock.railedTransport` | rules | 1 | 1 | 0 | 575 | L |  |
| PrisonDockUpdate | Behavior | `dock.prison` | rules | 0 | 0 | 0 | ? | ? |  |
| DumbProjectileBehavior | Behavior | `dumbProjectile` | rules | 16 | 16 | 9 | 799 | L |  |
| DynamicGeometryInfoUpdate | Behavior | `dynamicGeometryInfo` | rules | 0 | 0 | 0 | ? | ? |  |
| DynamicShroudClearingRangeUpdate | Behavior | `dynamicShroudClearingRange` | rules | 6 | 6 | 2 | 397 | M |  |
| EMPUpdate | Behavior | `emp` | rules | 5 | 5 | 1 | 585 | L |  |
| EnemyNearUpdate | Behavior | `enemyNear` | rules | 1 | 1 | 0 | 153 | M |  |
| FireSpreadUpdate | Behavior | `fireSpread` | rules | 4 | 4 | 0 | 220 | M |  |
| FirestormDynamicGeometryInfoUpdate | Behavior | `firestormDynamicGeometryInfo` | rules | 2 | 2 | 2 | 322 | M |  |
| FireWeaponUpdate | Behavior | `fireWeapon.periodic` | rules | 63 | 36 | 10 | 179 | M |  |
| FireWeaponWhenDamagedBehavior | Behavior | `fireWeapon.whenDamaged` | rules | 6 | 6 | 0 | 365 | M |  |
| FireWeaponCollide | Behavior | `fireWeapon.onCollide` | rules | 4 | 4 | 0 | 175 | M |  |
| FlammableUpdate | Behavior | `flammable` | rules | 827 | 827 | 57 | 326 | M |  |
| FlightDeckBehavior | Behavior | `flightDeck` | rules | 1 | 1 | 0 | 1727 | XL |  |
| FloatUpdate | Behavior | `float` | rules | 5 | 5 | 0 | 185 | M |  |
| GenerateMinefieldBehavior | Behavior | `generateMinefield` | rules | 63 | 63 | 13 | 589 | L |  |
| GrantStealthBehavior | Behavior | `grantStealth` | rules | 1 | 1 | 0 | 255 | M |  |
| HeightDieUpdate | Behavior | `heightDie` | rules | 31 | 31 | 14 | 326 | M |  |
| HijackerUpdate | Behavior | `hijacker` | rules | 6 | 6 | 0 | 261 | M |  |
| HordeUpdate | Behavior | `horde` | rules | 13 | 13 | 3 | 441 | L |  |
| ConvertToCarBombCrateCollide | Behavior | `infiltrate.carBomb` | rules | 8 | 8 | 0 | 200 | M |  |
| ConvertToHijackedVehicleCrateCollide | Behavior | `infiltrate.hijack` | rules | 6 | 6 | 0 | 299 | M |  |
| SabotagePowerPlantCrateCollide | Behavior | `infiltrate.powerPlant` | rules | 3 | 3 | 0 | 190 | M |  |
| SabotageSuperweaponCrateCollide | Behavior | `infiltrate.superweapon` | rules | 3 | 3 | 0 | 193 | M |  |
| SabotageCommandCenterCrateCollide | Behavior | `infiltrate.commandCenter` | rules | 3 | 3 | 0 | 193 | M |  |
| SabotageSupplyCenterCrateCollide | Behavior | `infiltrate.supplyCenter` | rules | 3 | 3 | 0 | 221 | M |  |
| SabotageMilitaryFactoryCrateCollide | Behavior | `infiltrate.militaryFactory` | rules | 3 | 3 | 0 | 188 | M |  |
| SabotageFakeBuildingCrateCollide | Behavior | `infiltrate.fakeBuilding` | rules | 1 | 1 | 0 | 188 | M |  |
| SabotageInternetCenterCrateCollide | Behavior | `infiltrate.internetCenter` | rules | 1 | 1 | 0 | 231 | M |  |
| SabotageSupplyDropzoneCrateCollide | Behavior | `infiltrate.supplyDropzone` | rules | 0 | 0 | 0 | ? | ? |  |
| LeafletDropBehavior | Behavior | `leafletDrop` | rules | 1 | 1 | 1 | 585 | L |  |
| LifetimeUpdate | Behavior | `lifetime` | rules | 131 | 131 | 52 | 141 | S |  |
| MinefieldBehavior | Behavior | `minefield` | rules | 3 | 3 | 3 | 707 | L |  |
| MissileLauncherBuildingUpdate | Behavior | `missileLauncherBuilding` | rules | 7 | 7 | 1 | 329 | M |  |
| MobMemberSlavedUpdate | Behavior | `mobMemberSlaved` | rules | 15 | 15 | 0 | 471 | L | slaved (mob precedent) |
| NeutronBlastBehavior | Behavior | `neutronBlast` | rules | 2 | 2 | 2 | 204 | M |  |
| NeutronMissileUpdate | Behavior | `neutronMissile` | rules | 3 | 3 | 1 | 642 | L |  |
| VeterancyGainCreate | Behavior | `onCreate.veterancy` | rules | 51 | 49 | 5 | 139 | S |  |
| GrantUpgradeCreate | Behavior | `onCreate.grantUpgrade` | rules | 23 | 22 | 1 | 182 | M |  |
| SpecialPowerCreate | Behavior | `onCreate.specialPower` | rules | 22 | 22 | 2 | 113 | S |  |
| PreorderCreate | Behavior | `onCreate.preorder` | rules | 19 | 19 | 2 | 114 | S |  |
| SupplyCenterCreate | Behavior | `onCreate.supplyCenter` | rules | 15 | 15 | 2 | 119 | S |  |
| LockWeaponCreate | Behavior | `onCreate.lockWeapon` | rules | 11 | 11 | 1 | 134 | S |  |
| SupplyWarehouseCreate | Behavior | `onCreate.supplyWarehouse` | rules | 5 | 5 | 0 | 110 | S |  |
| OverchargeBehavior | Behavior | `overcharge` | rules | 4 | 4 | 1 | 328 | M |  |
| ParkingPlaceBehavior | Behavior | `parkingPlace` | rules | 9 | 9 | 2 | 1101 | XL |  |
| ParticleUplinkCannonUpdate | Behavior | `particleUplinkCannon` | rules | 8 | 8 | 1 | 1474 | XL |  |
| OCLUpdate | Behavior | `periodicSpawn` | rules | 5 | 5 | 1 | 320 | M |  |
| PhysicsBehavior | Behavior | `physics` | rules | 708 | 708 | 132 | 1920 | XL |  |
| PilotFindVehicleUpdate | Behavior | `pilotFindVehicle` | rules | 5 | 5 | 1 | 225 | M |  |
| PointDefenseLaserUpdate | Behavior | `pointDefenseLaser` | rules | 23 | 17 | 2 | 421 | L |  |
| PoisonedBehavior | Behavior | `poisoned` | rules | 156 | 156 | 9 | 249 | M |  |
| OCLSpecialPower | Behavior | `power.spawn` | rules | 196 | 60 | 9 | 294 | M |  |
| SpecialAbility | Behavior | `power.ability` | rules | 115 | 88 | 12 | 142 | S |  |
| BaikonurLaunchPower | Behavior | `power.launch` | rules | 23 | 23 | 0 | 162 | M |  |
| CashBountyPower | Behavior | `power.cashBounty` | rules | 21 | 7 | 0 | 220 | M |  |
| CleanupAreaPower | Behavior | `power.cleanupArea` | rules | 6 | 6 | 2 | 143 | S |  |
| CashHackSpecialPower | Behavior | `power.cashHack` | rules | 5 | 5 | 1 | 219 | M |  |
| SpyVisionSpecialPower | Behavior | `power.spyVision` | rules | 4 | 4 | 1 | 167 | M |  |
| FireWeaponPower | Behavior | `power.fireWeapon` | rules | 3 | 3 | 0 | 221 | M |  |
| DefectorSpecialPower | Behavior | `power.defector` | rules | 0 | 0 | 0 | ? | ? |  |
| DemoralizeSpecialPower | Behavior | `power.demoralize` | rules | 0 | 0 | 0 | ? | ? |  |
| PowerPlantUpdate | Behavior | `powerPlant` | rules | 9 | 9 | 2 | 166 | M |  |
| POWTruckBehavior | Behavior | `powTruck` | rules | 0 | 0 | 0 | ? | ? |  |
| FXListDie | Behavior | `presentation.deathFx` | skin | 1071 | 940 | 58 | 137 | S |  |
| TransitionDamageFX | Behavior | `presentation.damageFx` | skin | 698 | 696 | 63 | 469 | L |  |
| AnimationSteeringUpdate | Behavior | `presentation.steeringAnimation` | skin | 11 | 11 | 0 | 177 | M |  |
| BoneFXUpdate | Behavior | `presentation.boneFx` | skin | 10 | 10 | 4 | 664 | L |  |
| BoneFXDamage | Behavior | `presentation.boneFxDamage` | skin | 10 | 10 | 4 | 118 | S |  |
| RadiusDecalUpdate | Behavior | `presentation.radiusDecal` | skin | 7 | 7 | 0 | 127 | S |  |
| PrisonBehavior | Behavior | `prison` | rules | 0 | 0 | 0 | ? | ? |  |
| ProductionUpdate | Behavior | `production` | rules | 245 | 238 | 32 | 1407 | XL | built at Barracks |
| DefaultProductionExitUpdate | Behavior | `productionExit.default` | rules | 42 | 42 | 5 | 224 | M | built at Barracks |
| SupplyCenterProductionExitUpdate | Behavior | `productionExit.supplyCenter` | rules | 15 | 15 | 2 | 253 | M |  |
| QueueProductionExitUpdate | Behavior | `productionExit.queue` | rules | 11 | 11 | 1 | 353 | M |  |
| SpawnPointProductionExitUpdate | Behavior | `productionExit.spawnPoint` | rules | 7 | 7 | 0 | 239 | M |  |
| ProjectileStreamUpdate | Behavior | `projectileStream` | rules | 7 | 7 | 3 | 273 | M |  |
| ProneUpdate | Behavior | `prone` | rules | 0 | 0 | 0 | ? | ? |  |
| PropagandaCenterBehavior | Behavior | `propagandaCenter` | rules | 0 | 0 | 0 | ? | ? |  |
| PropagandaTowerBehavior | Behavior | `propagandaTower` | rules | 14 | 14 | 3 | 649 | L |  |
| RadarUpdate | Behavior | `radar` | rules | 9 | 9 | 2 | 173 | M |  |
| RebuildHoleBehavior | Behavior | `rebuildHole` | rules | 4 | 4 | 0 | 491 | L |  |
| W3DModelDraw | Draw | `renderer.model` | skin | 2327 | 1552 | 153 | 4326 | XL |  |
| W3DDefaultDraw | Draw | `renderer.none` | skin | 150 | 150 | 0 | 202 | M |  |
| W3DTreeDraw | Draw | `renderer.tree` | skin | 128 | 128 | 0 | 205 | M |  |
| W3DTruckDraw | Draw | `renderer.model` | skin | 118 | 118 | 6 | 685 | L |  |
| W3DTankDraw | Draw | `renderer.model` | skin | 75 | 75 | 12 | 452 | L |  |
| W3DDependencyModelDraw | Draw | `renderer.model` | skin | 26 | 26 | 8 | 202 | M |  |
| W3DLaserDraw | Draw | `renderer.laser` | skin | 25 | 25 | 12 | 469 | L |  |
| W3DOverlordAircraftDraw | Draw | `renderer.model` | skin | 12 | 12 | 2 | 172 | M |  |
| W3DTankTruckDraw | Draw | `renderer.model` | skin | 7 | 7 | 0 | 787 | L |  |
| W3DProjectileStreamDraw | Draw | `renderer.stream` | skin | 7 | 7 | 3 | 264 | M |  |
| W3DOverlordTruckDraw | Draw | `renderer.model` | skin | 5 | 5 | 1 | 151 | M |  |
| W3DOverlordTankDraw | Draw | `renderer.model` | skin | 5 | 5 | 1 | 151 | M |  |
| W3DSupplyDraw | Draw | `renderer.model` | skin | 5 | 5 | 0 | 155 | M |  |
| W3DPoliceCarDraw | Draw | `renderer.model` | skin | 3 | 3 | 0 | 199 | M |  |
| W3DScienceModelDraw | Draw | `renderer.model` | skin | 1 | 1 | 0 | 137 | S |  |
| W3DTracerDraw | Draw | `renderer.tracer` | skin | 1 | 1 | 0 | 199 | M |  |
| W3DRopeDraw | Draw | `renderer.rope` | skin | 1 | 1 | 0 | 296 | M |  |
| W3DDebrisDraw | Draw | `renderer.debris` | skin | 1 | 1 | 0 | 332 | M |  |
| W3DPropDraw | Draw | `renderer.prop` | skin | 0 | 0 | 0 | ? | ? |  |
| SlavedUpdate | Behavior | `slaved` | rules | 20 | 20 | 3 | 807 | L | slaved |
| SlowDeathBehavior | Behavior | `slowDeath.basic` | rules | 1493 | 559 | 74 | 584 | L |  |
| JetSlowDeathBehavior | Behavior | `slowDeath.jet` | rules | 59 | 59 | 12 | 393 | M |  |
| HelicopterSlowDeathBehavior | Behavior | `slowDeath.helicopter` | rules | 18 | 18 | 3 | 566 | L |  |
| BattleBusSlowDeathBehavior | Behavior | `slowDeath.battleBus` | rules | 6 | 6 | 0 | 326 | M |  |
| NeutronMissileSlowDeathBehavior | Behavior | `slowDeath.neutronMissile` | rules | 4 | 4 | 1 | 528 | L |  |
| SmartBombTargetHomingUpdate | Behavior | `smartBombTargetHoming` | rules | 1 | 1 | 1 | 152 | M |  |
| SpawnBehavior | Behavior | `spawn` | rules | 35 | 35 | 2 | 1162 | XL | spawn |
| FireOCLAfterWeaponCooldownUpdate | Behavior | `spawnAfterCooldown` | rules | 12 | 6 | 0 | 266 | M |  |
| SpecialAbilityUpdate | Behavior | `specialAbility` | rules | 91 | 64 | 8 | 2078 | XL |  |
| SpectreGunshipUpdate | Behavior | `spectreGunship` | rules | 7 | 7 | 1 | 918 | XL |  |
| SpectreGunshipDeploymentUpdate | Behavior | `spectreGunshipDeployment` | rules | 9 | 5 | 1 | 334 | M |  |
| SpyVisionUpdate | Behavior | `spyVision` | rules | 12 | 8 | 2 | 281 | M |  |
| SquishCollide | Behavior | `squish` | rules | 153 | 153 | 14 | 175 | M |  |
| StealthUpdate | Behavior | `stealth` | rules | 133 | 131 | 12 | 1229 | XL |  |
| StealthDetectorUpdate | Behavior | `stealthDetector` | rules | 103 | 103 | 15 | 469 | L |  |
| StickyBombUpdate | Behavior | `stickyBomb` | rules | 4 | 4 | 3 | 335 | M |  |
| StructureCollapseUpdate | Behavior | `structureCollapse` | rules | 10 | 10 | 0 | 408 | L |  |
| StructureToppleUpdate | Behavior | `structureTopple` | rules | 6 | 6 | 0 | 634 | L |  |
| SupplyWarehouseCripplingBehavior | Behavior | `supplyWarehouseCrippling` | rules | 1 | 1 | 0 | 184 | M |  |
| TechBuildingBehavior | Behavior | `techBuilding` | rules | 7 | 7 | 0 | 181 | M |  |
| TensileFormationUpdate | Behavior | `tensileFormation` | rules | 2 | 2 | 0 | 481 | L |  |
| ToppleUpdate | Behavior | `topple` | rules | 48 | 48 | 0 | 465 | L |  |
| ArmorUpgrade | Behavior | `upgrade.armorSet` | rules | 154 | 154 | 25 | 145 | S |  |
| ObjectCreationUpgrade | Behavior | `upgrade.spawn` | rules | 132 | 46 | 9 | 139 | S |  |
| CommandSetUpgrade | Behavior | `upgrade.commandSet` | rules | 120 | 94 | 14 | 143 | S |  |
| WeaponSetUpgrade | Behavior | `upgrade.weaponSet` | rules | 119 | 115 | 10 | 97 | S |  |
| ExperienceScalarUpgrade | Behavior | `upgrade.experienceScalar` | rules | 87 | 87 | 16 | 127 | S |  |
| WeaponBonusUpgrade | Behavior | `upgrade.weaponBonus` | rules | 62 | 62 | 8 | 133 | S |  |
| ModelConditionUpgrade | Behavior | `upgrade.modelCondition` | rules | 55 | 51 | 1 | 119 | S |  |
| MaxHealthUpgrade | Behavior | `upgrade.maxHealth` | rules | 52 | 49 | 9 | 132 | S | Drone Plating |
| UnpauseSpecialPowerUpgrade | Behavior | `upgrade.unpausePower` | rules | 38 | 32 | 3 | 134 | S |  |
| StealthUpgrade | Behavior | `upgrade.stealth` | rules | 25 | 25 | 0 | 106 | S |  |
| ReplaceObjectUpgrade | Behavior | `upgrade.replaceObject` | rules | 20 | 20 | 0 | 149 | S |  |
| LocomotorSetUpgrade | Behavior | `upgrade.locomotorSet` | rules | 18 | 18 | 3 | 97 | S |  |
| SubObjectsUpgrade | Behavior | `upgrade.subObjects` | rules | 17 | 11 | 1 | 166 | M |  |
| RadarUpgrade | Behavior | `upgrade.radar` | rules | 15 | 15 | 2 | 183 | M |  |
| PowerPlantUpgrade | Behavior | `upgrade.powerPlant` | rules | 5 | 5 | 1 | 179 | M |  |
| PassengersFireUpgrade | Behavior | `upgrade.passengersFire` | rules | 5 | 5 | 1 | 106 | S |  |
| GrantScienceUpgrade | Behavior | `upgrade.grantScience` | rules | 4 | 4 | 1 | 144 | S |  |
| CostModifierUpgrade | Behavior | `upgrade.costModifier` | rules | 1 | 1 | 0 | 213 | M |  |
| ActiveShroudUpgrade | Behavior | `upgrade.activeShroud` | rules | 0 | 0 | 0 | ? | ? |  |
| StatusBitsUpgrade | Behavior | `upgrade.statusBits` | rules | 0 | 0 | 0 | ? | ? |  |
| WaveGuideUpdate | Behavior | `waveGuide` | rules | 2 | 2 | 0 | 936 | XL |  |
| WeaponBonusUpdate | Behavior | `weaponBonus` | rules | 3 | 3 | 3 | 206 | M |  |

