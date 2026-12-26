// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from EA's GeneralsMD name lists (KindOf.cpp, Damage.cpp, BitFlags.cpp, WeaponSet.cpp and others) (Command & Conquer Generals Zero Hour source, Copyright 2025 Electronic Arts Inc., GPL-3.0-or-later with additional terms).
// Modified: ported to TypeScript. See LICENSE and NOTICE.
// Engine name tables (plan section 6.3, "Engine names"). Every enum or flag value a mapper writes into a native
// field comes from one of these explicit tables: [Zero Hour spelling, engine name], in the order EA's own name list
// defines (that order is the bit or index order). The weapon and armour condition flags that differ only in an
// underscore (CRATEUPGRADE_ONE, CRATE_UPGRADE_ONE) are separate tables on purpose. Engine names are lower camel
// case and unique within a table. Lookup is case-insensitive, as EA's INI::scanIndexList is.
// Sources (GeneralsMD/Code/GameEngine): KindOf.cpp, Damage.cpp and .h, BitFlags.cpp, WeaponSet.cpp, Weapon.h,
// Locomotor.h, LocomotorSet.h, AIUpdate.h, SpecialPower.cpp, ControlBar.h, ThingSort.h, ThingTemplate.h, Geometry.h.
// Names inside #ifdef ALLOW_SURRENDER / ALLOW_DEMORALIZE are left out: the shipped game does not define them.

export interface NameTable {
  readonly label: string;
  /** [Zero Hour spelling, engine name] in EA list order */
  readonly pairs: readonly (readonly [string, string])[];
  /** Zero Hour spellings in list order */
  readonly eaNames: readonly string[];
  /** engine names in list order */
  readonly engineNames: readonly string[];
  /** engine name for a Zero Hour spelling, case-insensitive; undefined when the table does not list it */
  engine(ea: string): string | undefined;
  /** index in the list of a Zero Hour spelling (case-insensitive), -1 when absent */
  indexOf(ea: string): number;
}

export function nameTable(label: string, pairs: readonly (readonly [string, string])[]): NameTable {
  const byUpper = new Map<string, number>();
  pairs.forEach(([ea], i) => byUpper.set(ea.toUpperCase(), i));
  return {
    label,
    pairs,
    eaNames: pairs.map(([ea]) => ea),
    engineNames: pairs.map(([, engine]) => engine),
    engine: (ea) => { const i = byUpper.get(ea.toUpperCase()); return i === undefined ? undefined : pairs[i]![1]; },
    indexOf: (ea) => byUpper.get(ea.toUpperCase()) ?? -1,
  };
}

/** KindOfMaskType::s_bitNameList (KindOf.cpp) */
export const KIND_OF = nameTable('KindOf', [
  ['OBSTACLE', 'obstacle'], ['SELECTABLE', 'selectable'], ['IMMOBILE', 'immobile'], ['CAN_ATTACK', 'canAttack'],
  ['STICK_TO_TERRAIN_SLOPE', 'stickToTerrainSlope'], ['CAN_CAST_REFLECTIONS', 'canCastReflections'],
  ['SHRUBBERY', 'shrubbery'], ['STRUCTURE', 'structure'], ['INFANTRY', 'infantry'], ['VEHICLE', 'vehicle'],
  ['AIRCRAFT', 'aircraft'], ['HUGE_VEHICLE', 'hugeVehicle'], ['DOZER', 'dozer'], ['HARVESTER', 'harvester'],
  ['COMMANDCENTER', 'commandCenter'], ['LINEBUILD', 'lineBuild'], ['SALVAGER', 'salvager'],
  ['WEAPON_SALVAGER', 'weaponSalvager'], ['TRANSPORT', 'transport'], ['BRIDGE', 'bridge'],
  ['LANDMARK_BRIDGE', 'landmarkBridge'], ['BRIDGE_TOWER', 'bridgeTower'], ['PROJECTILE', 'projectile'],
  ['PRELOAD', 'preload'], ['NO_GARRISON', 'noGarrison'], ['WAVEGUIDE', 'waveGuide'],
  ['WAVE_EFFECT', 'waveEffect'], ['NO_COLLIDE', 'noCollide'], ['REPAIR_PAD', 'repairPad'],
  ['HEAL_PAD', 'healPad'], ['STEALTH_GARRISON', 'stealthGarrison'], ['CASH_GENERATOR', 'cashGenerator'],
  ['DRAWABLE_ONLY', 'drawableOnly'], ['MP_COUNT_FOR_VICTORY', 'mpCountForVictory'],
  ['REBUILD_HOLE', 'rebuildHole'], ['SCORE', 'score'], ['SCORE_CREATE', 'scoreCreate'],
  ['SCORE_DESTROY', 'scoreDestroy'], ['NO_HEAL_ICON', 'noHealIcon'], ['CAN_RAPPEL', 'canRappel'],
  ['PARACHUTABLE', 'parachutable'], ['CAN_BE_REPULSED', 'canBeRepulsed'], ['MOB_NEXUS', 'mobNexus'],
  ['IGNORED_IN_GUI', 'ignoredInGui'], ['CRATE', 'crate'], ['CAPTURABLE', 'capturable'],
  ['CLEARED_BY_BUILD', 'clearedByBuild'], ['SMALL_MISSILE', 'smallMissile'], ['ALWAYS_VISIBLE', 'alwaysVisible'],
  ['UNATTACKABLE', 'unattackable'], ['MINE', 'mine'], ['CLEANUP_HAZARD', 'cleanupHazard'],
  ['PORTABLE_STRUCTURE', 'portableStructure'], ['ALWAYS_SELECTABLE', 'alwaysSelectable'],
  ['ATTACK_NEEDS_LINE_OF_SIGHT', 'attackNeedsLineOfSight'], ['WALK_ON_TOP_OF_WALL', 'walkOnTopOfWall'],
  ['DEFENSIVE_WALL', 'defensiveWall'], ['FS_POWER', 'fsPower'], ['FS_FACTORY', 'fsFactory'],
  ['FS_BASE_DEFENSE', 'fsBaseDefense'], ['FS_TECHNOLOGY', 'fsTechnology'],
  ['AIRCRAFT_PATH_AROUND', 'aircraftPathAround'], ['LOW_OVERLAPPABLE', 'lowOverlappable'],
  ['FORCEATTACKABLE', 'forceAttackable'], ['AUTO_RALLYPOINT', 'autoRallyPoint'],
  ['TECH_BUILDING', 'techBuilding'], ['POWERED', 'powered'], ['PRODUCED_AT_HELIPAD', 'producedAtHelipad'],
  ['DRONE', 'drone'], ['CAN_SEE_THROUGH_STRUCTURE', 'canSeeThroughStructure'],
  ['BALLISTIC_MISSILE', 'ballisticMissile'], ['CLICK_THROUGH', 'clickThrough'],
  ['SUPPLY_SOURCE_ON_PREVIEW', 'supplySourceOnPreview'], ['PARACHUTE', 'parachute'],
  ['GARRISONABLE_UNTIL_DESTROYED', 'garrisonableUntilDestroyed'], ['BOAT', 'boat'],
  ['IMMUNE_TO_CAPTURE', 'immuneToCapture'], ['HULK', 'hulk'],
  ['SHOW_PORTRAIT_WHEN_CONTROLLED', 'showPortraitWhenControlled'],
  ['SPAWNS_ARE_THE_WEAPONS', 'spawnsAreTheWeapons'], ['CANNOT_BUILD_NEAR_SUPPLIES', 'cannotBuildNearSupplies'],
  ['SUPPLY_SOURCE', 'supplySource'], ['REVEAL_TO_ALL', 'revealToAll'], ['DISGUISER', 'disguiser'],
  ['INERT', 'inert'], ['HERO', 'hero'], ['IGNORES_SELECT_ALL', 'ignoresSelectAll'],
  ['DONT_AUTO_CRUSH_INFANTRY', 'dontAutoCrushInfantry'], ['CLIFF_JUMPER', 'cliffJumper'],
  ['FS_SUPPLY_DROPZONE', 'fsSupplyDropzone'], ['FS_SUPERWEAPON', 'fsSuperweapon'],
  ['FS_BLACK_MARKET', 'fsBlackMarket'], ['FS_SUPPLY_CENTER', 'fsSupplyCenter'],
  ['FS_STRATEGY_CENTER', 'fsStrategyCenter'], ['MONEY_HACKER', 'moneyHacker'],
  ['ARMOR_SALVAGER', 'armorSalvager'], ['REVEALS_ENEMY_PATHS', 'revealsEnemyPaths'], ['BOOBY_TRAP', 'boobyTrap'],
  ['FS_FAKE', 'fsFake'], ['FS_INTERNET_CENTER', 'fsInternetCenter'], ['BLAST_CRATER', 'blastCrater'],
  ['PROP', 'prop'], ['OPTIMIZED_TREE', 'optimizedTree'], ['FS_ADVANCED_TECH', 'fsAdvancedTech'],
  ['FS_BARRACKS', 'fsBarracks'], ['FS_WARFACTORY', 'fsWarFactory'], ['FS_AIRFIELD', 'fsAirfield'],
  ['AIRCRAFT_CARRIER', 'aircraftCarrier'], ['NO_SELECT', 'noSelect'], ['REJECT_UNMANNED', 'rejectUnmanned'],
  ['CANNOT_RETALIATE', 'cannotRetaliate'], ['TECH_BASE_DEFENSE', 'techBaseDefense'],
  ['EMP_HARDENED', 'empHardened'], ['DEMOTRAP', 'demoTrap'], ['CONSERVATIVE_BUILDING', 'conservativeBuilding'],
  ['IGNORE_DOCKING_BONES', 'ignoreDockingBones'],
]);

/** EditorSortingNames (ThingSort.h) */
export const EDITOR_SORTING = nameTable('EditorSorting', [
  ['NONE', 'none'], ['STRUCTURE', 'structure'], ['INFANTRY', 'infantry'], ['VEHICLE', 'vehicle'],
  ['SHRUBBERY', 'shrubbery'], ['MISC_MAN_MADE', 'miscManMade'], ['MISC_NATURAL', 'miscNatural'],
  ['DEBRIS', 'debris'], ['SYSTEM', 'system'], ['AUDIO', 'audio'], ['TEST', 'test'], ['FOR_REVIEW', 'forReview'],
  ['ROAD', 'road'], ['WAYPOINT', 'waypoint'],
]);

/** BuildableStatusNames (ThingTemplate.h) */
export const BUILDABLE = nameTable('Buildable', [
  ['Yes', 'yes'], ['Ignore_Prerequisites', 'ignorePrerequisites'], ['No', 'no'], ['Only_By_AI', 'aiOnly'],
]);

/** GeometryNames (Geometry.h) */
export const GEOMETRY = nameTable('Geometry', [
  ['SPHERE', 'sphere'], ['CYLINDER', 'cylinder'], ['BOX', 'box'],
]);

/** WeaponSetFlags::s_bitNameList (WeaponSet.cpp) */
export const WEAPON_SET_CONDITIONS = nameTable('WeaponSet conditions', [
  ['VETERAN', 'veteran'], ['ELITE', 'elite'], ['HERO', 'hero'], ['PLAYER_UPGRADE', 'playerUpgrade'],
  ['CRATEUPGRADE_ONE', 'crateUpgradeOne'], ['CRATEUPGRADE_TWO', 'crateUpgradeTwo'],
  ['VEHICLE_HIJACK', 'vehicleHijack'], ['CARBOMB', 'carBomb'], ['MINE_CLEARING_DETAIL', 'mineClearingDetail'],
  ['WEAPON_RIDER1', 'weaponRider1'], ['WEAPON_RIDER2', 'weaponRider2'], ['WEAPON_RIDER3', 'weaponRider3'],
  ['WEAPON_RIDER4', 'weaponRider4'], ['WEAPON_RIDER5', 'weaponRider5'], ['WEAPON_RIDER6', 'weaponRider6'],
  ['WEAPON_RIDER7', 'weaponRider7'], ['WEAPON_RIDER8', 'weaponRider8'],
]);

/** ArmorSetFlags::s_bitNameList (BitFlags.cpp) */
export const ARMOR_SET_CONDITIONS = nameTable('ArmorSet conditions', [
  ['VETERAN', 'veteran'], ['ELITE', 'elite'], ['HERO', 'hero'], ['PLAYER_UPGRADE', 'playerUpgrade'],
  ['WEAK_VERSUS_BASEDEFENSES', 'weakVersusBaseDefenses'], ['SECOND_LIFE', 'secondLife'],
  ['CRATE_UPGRADE_ONE', 'crateUpgradeOne'], ['CRATE_UPGRADE_TWO', 'crateUpgradeTwo'],
]);

/** TheLocomotorSetNames (AIUpdate.h); the SET_ prefix is dropped */
export const LOCOMOTOR_SETS = nameTable('Locomotor set', [
  ['SET_NORMAL', 'normal'], ['SET_NORMAL_UPGRADED', 'normalUpgraded'], ['SET_FREEFALL', 'freefall'],
  ['SET_WANDER', 'wander'], ['SET_PANIC', 'panic'], ['SET_TAXIING', 'taxiing'], ['SET_SUPERSONIC', 'supersonic'],
  ['SET_SLUGGISH', 'sluggish'],
]);

/** TheWeaponSlotTypeNames (WeaponSet.h) */
export const WEAPON_SLOTS = nameTable('Weapon slot', [
  ['PRIMARY', 'primary'], ['SECONDARY', 'secondary'], ['TERTIARY', 'tertiary'],
]);

/** DamageTypeFlags::s_bitNameList (Damage.cpp) */
export const DAMAGE_TYPES = nameTable('Damage type', [
  ['EXPLOSION', 'explosion'], ['CRUSH', 'crush'], ['ARMOR_PIERCING', 'armorPiercing'],
  ['SMALL_ARMS', 'smallArms'], ['GATTLING', 'gattling'], ['RADIATION', 'radiation'], ['FLAME', 'flame'],
  ['LASER', 'laser'], ['SNIPER', 'sniper'], ['POISON', 'poison'], ['HEALING', 'healing'],
  ['UNRESISTABLE', 'unresistable'], ['WATER', 'water'], ['DEPLOY', 'deploy'], ['SURRENDER', 'surrender'],
  ['HACK', 'hack'], ['KILL_PILOT', 'killPilot'], ['PENALTY', 'penalty'], ['FALLING', 'falling'],
  ['MELEE', 'melee'], ['DISARM', 'disarm'], ['HAZARD_CLEANUP', 'hazardCleanup'],
  ['PARTICLE_BEAM', 'particleBeam'], ['TOPPLING', 'toppling'], ['INFANTRY_MISSILE', 'infantryMissile'],
  ['AURORA_BOMB', 'auroraBomb'], ['LAND_MINE', 'landMine'], ['JET_MISSILES', 'jetMissiles'],
  ['STEALTHJET_MISSILES', 'stealthJetMissiles'], ['MOLOTOV_COCKTAIL', 'molotovCocktail'],
  ['COMANCHE_VULCAN', 'comancheVulcan'], ['SUBDUAL_MISSILE', 'subdualMissile'],
  ['SUBDUAL_VEHICLE', 'subdualVehicle'], ['SUBDUAL_BUILDING', 'subdualBuilding'],
  ['SUBDUAL_UNRESISTABLE', 'subdualUnresistable'], ['MICROWAVE', 'microwave'],
  ['KILL_GARRISONED', 'killGarrisoned'], ['STATUS', 'status'],
]);

/** TheDeathNames (Damage.h) */
export const DEATH_TYPES = nameTable('Death type', [
  ['NORMAL', 'normal'], ['NONE', 'none'], ['CRUSHED', 'crushed'], ['BURNED', 'burned'], ['EXPLODED', 'exploded'],
  ['POISONED', 'poisoned'], ['TOPPLED', 'toppled'], ['FLOODED', 'flooded'], ['SUICIDED', 'suicided'],
  ['LASERED', 'lasered'], ['DETONATED', 'detonated'], ['SPLATTED', 'splatted'],
  ['POISONED_BETA', 'poisonedBeta'], ['EXTRA_2', 'extra2'], ['EXTRA_3', 'extra3'], ['EXTRA_4', 'extra4'],
  ['EXTRA_5', 'extra5'], ['EXTRA_6', 'extra6'], ['EXTRA_7', 'extra7'], ['EXTRA_8', 'extra8'],
  ['POISONED_GAMMA', 'poisonedGamma'],
]);

/** TheWeaponAffectsMaskNames (Weapon.h) */
export const WEAPON_AFFECTS = nameTable('RadiusDamageAffects', [
  ['SELF', 'self'], ['ALLIES', 'allies'], ['ENEMIES', 'enemies'], ['NEUTRALS', 'neutrals'],
  ['SUICIDE', 'suicide'], ['NOT_SIMILAR', 'notSimilar'], ['NOT_AIRBORNE', 'notAirborne'],
]);

/** TheWeaponReloadNames (Weapon.h) */
export const WEAPON_RELOAD = nameTable('AutoReloadsClip', [
  ['YES', 'yes'], ['NO', 'no'], ['RETURN_TO_BASE', 'returnToBase'],
]);

/** TheWeaponPrefireNames (Weapon.h) */
export const WEAPON_PREFIRE = nameTable('PreAttackType', [
  ['PER_SHOT', 'perShot'], ['PER_ATTACK', 'perAttack'], ['PER_CLIP', 'perClip'],
]);

/** WeaponAntiMaskType in bit order (Weapon.h); the first column is the INI field, Yes sets the bit and No clears it */
export const WEAPON_ANTI = nameTable('Weapon Anti* keys', [
  ['AntiAirborneVehicle', 'airborneVehicle'], ['AntiGround', 'ground'], ['AntiProjectile', 'projectile'],
  ['AntiSmallMissile', 'smallMissile'], ['AntiMine', 'mine'], ['AntiAirborneInfantry', 'airborneInfantry'],
  ['AntiBallisticMissile', 'ballisticMissile'], ['AntiParachute', 'parachute'],
]);

/** TheWeaponBonusNames (Weapon.h) */
export const WEAPON_BONUS_CONDITIONS = nameTable('WeaponBonus condition', [
  ['GARRISONED', 'garrisoned'], ['HORDE', 'horde'], ['CONTINUOUS_FIRE_MEAN', 'continuousFireMean'],
  ['CONTINUOUS_FIRE_FAST', 'continuousFireFast'], ['NATIONALISM', 'nationalism'],
  ['PLAYER_UPGRADE', 'playerUpgrade'], ['DRONE_SPOTTING', 'droneSpotting'],
  ['DEMORALIZED_OBSOLETE', 'demoralizedObsolete'], ['ENTHUSIASTIC', 'enthusiastic'], ['VETERAN', 'veteran'],
  ['ELITE', 'elite'], ['HERO', 'hero'], ['BATTLEPLAN_BOMBARDMENT', 'battlePlanBombardment'],
  ['BATTLEPLAN_HOLDTHELINE', 'battlePlanHoldTheLine'],
  ['BATTLEPLAN_SEARCHANDDESTROY', 'battlePlanSearchAndDestroy'], ['SUBLIMINAL', 'subliminal'],
  ['SOLO_HUMAN_EASY', 'soloHumanEasy'], ['SOLO_HUMAN_NORMAL', 'soloHumanNormal'],
  ['SOLO_HUMAN_HARD', 'soloHumanHard'], ['SOLO_AI_EASY', 'soloAiEasy'], ['SOLO_AI_NORMAL', 'soloAiNormal'],
  ['SOLO_AI_HARD', 'soloAiHard'], ['TARGET_FAERIE_FIRE', 'targetFaerieFire'], ['FANATICISM', 'fanaticism'],
  ['FRENZY_ONE', 'frenzyOne'], ['FRENZY_TWO', 'frenzyTwo'], ['FRENZY_THREE', 'frenzyThree'],
]);

/** TheWeaponBonusFieldNames (Weapon.h) */
export const WEAPON_BONUS_FIELDS = nameTable('WeaponBonus field', [
  ['DAMAGE', 'damage'], ['RADIUS', 'radius'], ['RANGE', 'range'], ['RATE_OF_FIRE', 'rateOfFire'],
  ['PRE_ATTACK', 'preAttack'],
]);

/** TheLocomotorSurfaceTypeNames (LocomotorSet.h) */
export const LOCOMOTOR_SURFACES = nameTable('Locomotor surface', [
  ['GROUND', 'ground'], ['WATER', 'water'], ['CLIFF', 'cliff'], ['AIR', 'air'], ['RUBBLE', 'rubble'],
]);

/** TheLocomotorAppearanceNames (Locomotor.h) */
export const LOCOMOTOR_APPEARANCES = nameTable('Locomotor appearance', [
  ['TWO_LEGS', 'twoLegs'], ['FOUR_WHEELS', 'fourWheels'], ['TREADS', 'treads'], ['HOVER', 'hover'],
  ['THRUST', 'thrust'], ['WINGS', 'wings'], ['CLIMBER', 'climber'], ['OTHER', 'other'],
  ['MOTORCYCLE', 'motorcycle'],
]);

/** TheLocomotorBehaviorZNames (Locomotor.h) */
export const LOCOMOTOR_Z_BEHAVIORS = nameTable('ZAxisBehavior', [
  ['NO_Z_MOTIVE_FORCE', 'noZMotiveForce'], ['SEA_LEVEL', 'seaLevel'],
  ['SURFACE_RELATIVE_HEIGHT', 'surfaceRelativeHeight'], ['ABSOLUTE_HEIGHT', 'absoluteHeight'],
  ['FIXED_SURFACE_RELATIVE_HEIGHT', 'fixedSurfaceRelativeHeight'],
  ['FIXED_ABSOLUTE_HEIGHT', 'fixedAbsoluteHeight'],
  ['FIXED_RELATIVE_TO_GROUND_AND_BUILDINGS', 'fixedRelativeToGroundAndBuildings'],
  ['RELATIVE_TO_HIGHEST_LAYER', 'relativeToHighestLayer'],
]);

/** TheUpgradeTypeNames (Upgrade.h) */
export const UPGRADE_TYPES = nameTable('Upgrade type', [
  ['PLAYER', 'player'], ['OBJECT', 'object'],
]);

/** SpecialPowerMaskType::s_bitNameList (SpecialPower.cpp); the SPECIAL word is dropped from the engine name */
export const SPECIAL_POWERS = nameTable('SpecialPower Enum', [
  ['SPECIAL_INVALID', 'invalid'], ['SPECIAL_DAISY_CUTTER', 'daisyCutter'],
  ['SPECIAL_PARADROP_AMERICA', 'paradropAmerica'], ['SPECIAL_CARPET_BOMB', 'carpetBomb'],
  ['SPECIAL_CLUSTER_MINES', 'clusterMines'], ['SPECIAL_EMP_PULSE', 'empPulse'],
  ['SPECIAL_NAPALM_STRIKE', 'napalmStrike'], ['SPECIAL_CASH_HACK', 'cashHack'],
  ['SPECIAL_NEUTRON_MISSILE', 'neutronMissile'], ['SPECIAL_SPY_SATELLITE', 'spySatellite'],
  ['SPECIAL_DEFECTOR', 'defector'], ['SPECIAL_TERROR_CELL', 'terrorCell'], ['SPECIAL_AMBUSH', 'ambush'],
  ['SPECIAL_BLACK_MARKET_NUKE', 'blackMarketNuke'], ['SPECIAL_ANTHRAX_BOMB', 'anthraxBomb'],
  ['SPECIAL_SCUD_STORM', 'scudStorm'], ['SPECIAL_DEMORALIZE_OBSOLETE', 'demoralizeObsolete'],
  ['SPECIAL_CRATE_DROP', 'crateDrop'], ['SPECIAL_A10_THUNDERBOLT_STRIKE', 'a10ThunderboltStrike'],
  ['SPECIAL_DETONATE_DIRTY_NUKE', 'detonateDirtyNuke'], ['SPECIAL_ARTILLERY_BARRAGE', 'artilleryBarrage'],
  ['SPECIAL_MISSILE_DEFENDER_LASER_GUIDED_MISSILES', 'missileDefenderLaserGuidedMissiles'],
  ['SPECIAL_REMOTE_CHARGES', 'remoteCharges'], ['SPECIAL_TIMED_CHARGES', 'timedCharges'],
  ['SPECIAL_HELIX_NAPALM_BOMB', 'helixNapalmBomb'], ['SPECIAL_HACKER_DISABLE_BUILDING', 'hackerDisableBuilding'],
  ['SPECIAL_TANKHUNTER_TNT_ATTACK', 'tankHunterTntAttack'],
  ['SPECIAL_BLACKLOTUS_CAPTURE_BUILDING', 'blackLotusCaptureBuilding'],
  ['SPECIAL_BLACKLOTUS_DISABLE_VEHICLE_HACK', 'blackLotusDisableVehicleHack'],
  ['SPECIAL_BLACKLOTUS_STEAL_CASH_HACK', 'blackLotusStealCashHack'],
  ['SPECIAL_INFANTRY_CAPTURE_BUILDING', 'infantryCaptureBuilding'], ['SPECIAL_RADAR_VAN_SCAN', 'radarVanScan'],
  ['SPECIAL_SPY_DRONE', 'spyDrone'], ['SPECIAL_DISGUISE_AS_VEHICLE', 'disguiseAsVehicle'],
  ['SPECIAL_BOOBY_TRAP', 'boobyTrap'], ['SPECIAL_REPAIR_VEHICLES', 'repairVehicles'],
  ['SPECIAL_PARTICLE_UPLINK_CANNON', 'particleUplinkCannon'], ['SPECIAL_CASH_BOUNTY', 'cashBounty'],
  ['SPECIAL_CHANGE_BATTLE_PLANS', 'changeBattlePlans'], ['SPECIAL_CIA_INTELLIGENCE', 'ciaIntelligence'],
  ['SPECIAL_CLEANUP_AREA', 'cleanupArea'], ['SPECIAL_LAUNCH_BAIKONUR_ROCKET', 'launchBaikonurRocket'],
  ['SPECIAL_SPECTRE_GUNSHIP', 'spectreGunship'], ['SPECIAL_GPS_SCRAMBLER', 'gpsScrambler'],
  ['SPECIAL_FRENZY', 'frenzy'], ['SPECIAL_SNEAK_ATTACK', 'sneakAttack'],
  ['SPECIAL_CHINA_CARPET_BOMB', 'chinaCarpetBomb'], ['EARLY_SPECIAL_CHINA_CARPET_BOMB', 'earlyChinaCarpetBomb'],
  ['SPECIAL_LEAFLET_DROP', 'leafletDrop'], ['EARLY_SPECIAL_LEAFLET_DROP', 'earlyLeafletDrop'],
  ['EARLY_SPECIAL_FRENZY', 'earlyFrenzy'], ['SPECIAL_COMMUNICATIONS_DOWNLOAD', 'communicationsDownload'],
  ['EARLY_SPECIAL_REPAIR_VEHICLES', 'earlyRepairVehicles'], ['SPECIAL_TANK_PARADROP', 'tankParadrop'],
  ['SUPW_SPECIAL_PARTICLE_UPLINK_CANNON', 'supwParticleUplinkCannon'],
  ['AIRF_SPECIAL_DAISY_CUTTER', 'airfDaisyCutter'], ['NUKE_SPECIAL_CLUSTER_MINES', 'nukeClusterMines'],
  ['NUKE_SPECIAL_NEUTRON_MISSILE', 'nukeNeutronMissile'],
  ['AIRF_SPECIAL_A10_THUNDERBOLT_STRIKE', 'airfA10ThunderboltStrike'],
  ['AIRF_SPECIAL_SPECTRE_GUNSHIP', 'airfSpectreGunship'],
  ['INFA_SPECIAL_PARADROP_AMERICA', 'infaParadropAmerica'], ['SLTH_SPECIAL_GPS_SCRAMBLER', 'slthGpsScrambler'],
  ['AIRF_SPECIAL_CARPET_BOMB', 'airfCarpetBomb'], ['SUPR_SPECIAL_CRUISE_MISSILE', 'suprCruiseMissile'],
  ['LAZR_SPECIAL_PARTICLE_UPLINK_CANNON', 'lazrParticleUplinkCannon'],
  ['SUPW_SPECIAL_NEUTRON_MISSILE', 'supwNeutronMissile'],
  ['SPECIAL_BATTLESHIP_BOMBARDMENT', 'battleshipBombardment'],
]);

/** TheGuiCommandNames (ControlBar.h) */
export const GUI_COMMANDS = nameTable('CommandButton Command', [
  ['NONE', 'none'], ['DOZER_CONSTRUCT', 'dozerConstruct'], ['DOZER_CONSTRUCT_CANCEL', 'dozerConstructCancel'],
  ['UNIT_BUILD', 'unitBuild'], ['CANCEL_UNIT_BUILD', 'cancelUnitBuild'], ['PLAYER_UPGRADE', 'playerUpgrade'],
  ['OBJECT_UPGRADE', 'objectUpgrade'], ['CANCEL_UPGRADE', 'cancelUpgrade'], ['ATTACK_MOVE', 'attackMove'],
  ['GUARD', 'guard'], ['GUARD_WITHOUT_PURSUIT', 'guardWithoutPursuit'],
  ['GUARD_FLYING_UNITS_ONLY', 'guardFlyingUnitsOnly'], ['STOP', 'stop'], ['WAYPOINTS', 'waypoints'],
  ['EXIT_CONTAINER', 'exitContainer'], ['EVACUATE', 'evacuate'],
  ['EXECUTE_RAILED_TRANSPORT', 'executeRailedTransport'], ['BEACON_DELETE', 'beaconDelete'],
  ['SET_RALLY_POINT', 'setRallyPoint'], ['SELL', 'sell'], ['FIRE_WEAPON', 'fireWeapon'],
  ['SPECIAL_POWER', 'specialPower'], ['PURCHASE_SCIENCE', 'purchaseScience'], ['HACK_INTERNET', 'hackInternet'],
  ['TOGGLE_OVERCHARGE', 'toggleOvercharge'], ['COMBATDROP', 'combatDrop'], ['SWITCH_WEAPON', 'switchWeapon'],
  ['HIJACK_VEHICLE', 'hijackVehicle'], ['CONVERT_TO_CARBOMB', 'convertToCarBomb'],
  ['SABOTAGE_BUILDING', 'sabotageBuilding'], ['PLACE_BEACON', 'placeBeacon'],
  ['SPECIAL_POWER_FROM_SHORTCUT', 'specialPowerFromShortcut'],
  ['SPECIAL_POWER_CONSTRUCT', 'specialPowerConstruct'],
  ['SPECIAL_POWER_CONSTRUCT_FROM_SHORTCUT', 'specialPowerConstructFromShortcut'],
  ['SELECT_ALL_UNITS_OF_TYPE', 'selectAllUnitsOfType'],
]);

/** TheCommandOptionNames (ControlBar.h) without its two reserved placeholder slots */
export const COMMAND_OPTIONS = nameTable('CommandButton Options', [
  ['NEED_TARGET_ENEMY_OBJECT', 'needTargetEnemyObject'],
  ['NEED_TARGET_NEUTRAL_OBJECT', 'needTargetNeutralObject'], ['NEED_TARGET_ALLY_OBJECT', 'needTargetAllyObject'],
  ['ALLOW_SHRUBBERY_TARGET', 'allowShrubberyTarget'], ['NEED_TARGET_POS', 'needTargetPos'],
  ['NEED_UPGRADE', 'needUpgrade'], ['NEED_SPECIAL_POWER_SCIENCE', 'needSpecialPowerScience'],
  ['OK_FOR_MULTI_SELECT', 'okForMultiSelect'], ['CONTEXTMODE_COMMAND', 'contextModeCommand'],
  ['CHECK_LIKE', 'checkLike'], ['ALLOW_MINE_TARGET', 'allowMineTarget'],
  ['ATTACK_OBJECTS_POSITION', 'attackObjectsPosition'], ['OPTION_ONE', 'optionOne'], ['OPTION_TWO', 'optionTwo'],
  ['OPTION_THREE', 'optionThree'], ['NOT_QUEUEABLE', 'notQueueable'], ['SINGLE_USE_COMMAND', 'singleUseCommand'],
  ['SCRIPT_ONLY', 'scriptOnly'], ['IGNORES_UNDERPOWERED', 'ignoresUnderpowered'],
  ['USES_MINE_CLEARING_WEAPONSET', 'usesMineClearingWeaponSet'], ['CAN_USE_WAYPOINTS', 'canUseWaypoints'],
  ['MUST_BE_STOPPED', 'mustBeStopped'],
]);

/** ObjectStatusMaskType::s_bitNameList (ObjectStatusTypes.cpp); engine names follow STATUS_NAMES of @threat-command/packs/sim where one exists */
export const OBJECT_STATUS = nameTable('ObjectStatus', [
  ['NONE', 'none'], ['DESTROYED', 'destroyed'], ['CAN_ATTACK', 'canAttack'], ['UNDER_CONSTRUCTION', 'underConstruction'],
  ['UNSELECTABLE', 'unselectable'], ['NO_COLLISIONS', 'noCollisions'], ['NO_ATTACK', 'noAttack'],
  ['AIRBORNE_TARGET', 'airborneTarget'], ['PARACHUTING', 'parachuting'], ['REPULSOR', 'repulsor'], ['HIJACKED', 'hijacked'],
  ['AFLAME', 'aflame'], ['BURNED', 'burned'], ['WET', 'wet'], ['IS_FIRING_WEAPON', 'isFiring'], ['IS_BRAKING', 'braking'],
  ['STEALTHED', 'stealthed'], ['DETECTED', 'detected'], ['CAN_STEALTH', 'canStealth'], ['SOLD', 'sold'],
  ['UNDERGOING_REPAIR', 'undergoingRepair'], ['RECONSTRUCTING', 'reconstructing'], ['MASKED', 'masked'],
  ['IS_ATTACKING', 'isAttacking'], ['USING_ABILITY', 'usingAbility'], ['IS_AIMING_WEAPON', 'isAiming'],
  ['NO_ATTACK_FROM_AI', 'noAttackFromAi'], ['IGNORING_STEALTH', 'ignoringStealth'], ['IS_CARBOMB', 'isCarBomb'],
  ['DECK_HEIGHT_OFFSET', 'deckHeightOffset'], ['STATUS_RIDER1', 'rider1'], ['STATUS_RIDER2', 'rider2'],
  ['STATUS_RIDER3', 'rider3'], ['STATUS_RIDER4', 'rider4'], ['STATUS_RIDER5', 'rider5'], ['STATUS_RIDER6', 'rider6'],
  ['STATUS_RIDER7', 'rider7'], ['STATUS_RIDER8', 'rider8'], ['FAERIE_FIRE', 'faerieFire'], ['KILLING_SELF', 'killingSelf'],
  ['REASSIGN_PARKING', 'reassignParking'], ['BOOBY_TRAPPED', 'boobyTrapped'], ['IMMOBILE', 'immobile'],
  ['DISGUISED', 'disguised'], ['DEPLOYED', 'deployed'],
]);

/** TheVeterancyNames (GameCommon.cpp) */
export const VETERANCY_LEVELS = nameTable('Veterancy level', [
  ['REGULAR', 'regular'], ['VETERAN', 'veteran'], ['ELITE', 'elite'], ['HEROIC', 'heroic'],
]);

/** TheAutoAcquireEnemiesNames (AIUpdate.h): the bits of `AutoAcquireEnemiesWhenIdle` */
export const AUTO_ACQUIRE = nameTable('AutoAcquireEnemiesWhenIdle', [
  ['YES', 'whenIdle'], ['STEALTHED', 'stealthed'], ['NO', 'no'], ['NOTWHILEATTACKING', 'notWhileAttacking'],
  ['ATTACK_BUILDINGS', 'attackBuildings'],
]);

/** TheWeaponCollideMaskNames (Weapon.h) */
export const WEAPON_COLLIDE = nameTable('ProjectileCollidesWith', [
  ['ALLIES', 'allies'], ['ENEMIES', 'enemies'], ['STRUCTURES', 'structures'], ['SHRUBBERY', 'shrubbery'],
  ['PROJECTILES', 'projectiles'], ['WALLS', 'walls'], ['SMALL_MISSILES', 'smallMissiles'],
  ['BALLISTIC_MISSILES', 'ballisticMissiles'], ['CONTROLLED_STRUCTURES', 'controlledStructures'],
]);

/** TheLocomotorPriorityNames (Locomotor.cpp) */
export const LOCOMOTOR_PRIORITIES = nameTable('GroupMovementPriority', [
  ['MOVES_BACK', 'back'], ['MOVES_MIDDLE', 'middle'], ['MOVES_FRONT', 'front'],
]);

/** TheSlowDeathPhaseNames (SlowDeathBehavior.h) */
export const SLOW_DEATH_PHASES = nameTable('Slow death phase', [
  ['INITIAL', 'initial'], ['MIDPOINT', 'midpoint'], ['FINAL', 'final'],
]);

/** TheBodyDamageTypeNames (BodyModule.h) */
export const BODY_DAMAGE_STATES = nameTable('Body damage state', [
  ['PRISTINE', 'pristine'], ['DAMAGED', 'damaged'], ['REALLYDAMAGED', 'reallyDamaged'], ['RUBBLE', 'rubble'],
]);

/** DisabledMaskType::s_bitNameList (DisabledTypes.cpp), in bit order; the engine names are `DISABLED_NAMES` in @threat-command/packs */
export const DISABLED_TYPES = nameTable('Disabled type', [
  ['DEFAULT', 'default'], ['DISABLED_HACKED', 'hacked'], ['DISABLED_EMP', 'emp'], ['DISABLED_HELD', 'held'],
  ['DISABLED_PARALYZED', 'paralyzed'], ['DISABLED_UNMANNED', 'unmanned'], ['DISABLED_UNDERPOWERED', 'underpowered'],
  ['DISABLED_FREEFALL', 'freefall'], ['DISABLED_AWESTRUCK', 'awestruck'], ['DISABLED_BRAINWASHED', 'brainwashed'],
  ['DISABLED_SUBDUED', 'subdued'], ['DISABLED_SCRIPT_DISABLED', 'scriptDisabled'], ['DISABLED_SCRIPT_UNDERPOWERED', 'scriptUnderpowered'],
  ['DISABLED_SABOTAGED', 'sabotaged'], // engine-only (EA's power sabotage is a timer on the player); last, so the EA bits keep their order
]);

/** TheMaxHealthChangeTypeNames (BodyModule.h) */
export const MAX_HEALTH_CHANGE_TYPES = nameTable('MaxHealthUpgrade ChangeType', [
  ['SAME_CURRENTHEALTH', 'sameCurrent'], ['PRESERVE_RATIO', 'preserveRatio'], ['ADD_CURRENT_HEALTH_TOO', 'addCurrent'],
]);

/** BuildCompletion values of `ThingTemplate` (BuildCompletionNames) */
export const BUILD_COMPLETIONS = nameTable('BuildCompletion', [
  ['APPEARS_AT_RALLY_POINT', 'appearsAtRallyPoint'], ['PLACED_BY_PLAYER', 'placedByPlayer'],
]);

/** TheDebrisDispositionNames of ObjectCreationList.cpp (DebrisDispositionNames), in bit order */
export const OCL_DISPOSITIONS = nameTable('OCL Disposition', [
  ['LIKE_EXISTING', 'likeExisting'], ['ON_GROUND_ALIGNED', 'onGroundAligned'], ['SEND_IT_FLYING', 'sendItFlying'],
  ['SEND_IT_UP', 'sendItUp'], ['SEND_IT_OUT', 'sendItOut'], ['RANDOM_FORCE', 'randomForce'], ['FLOATING', 'floating'],
  ['INHERIT_VELOCITY', 'inheritVelocity'], ['WHIRLING', 'whirling'],
]);

/** `TheOCLCreateLocTypeNames` (OCLSpecialPower.cpp:59): where a power's creation list is run; the first value is the constructor default. */
export const OCL_CREATE_LOCS = nameTable('OCL create location', [
  ['CREATE_AT_EDGE_NEAR_SOURCE', 'createAtEdgeNearSource'], ['CREATE_AT_EDGE_NEAR_TARGET', 'createAtEdgeNearTarget'],
  ['CREATE_AT_LOCATION', 'createAtLocation'], ['USE_OWNER_OBJECT', 'useOwnerObject'], ['CREATE_ABOVE_LOCATION', 'createAboveLocation'],
  ['CREATE_AT_EDGE_FARTHEST_FROM_TARGET', 'createAtEdgeFarthestFromTarget'],
]);

/** `TheGunshipCreateLocTypeNames` (SpectreGunshipDeploymentUpdate.cpp:85). */
export const GUNSHIP_CREATE_LOCS = nameTable('Gunship create location', [
  ['CREATE_AT_EDGE_NEAR_SOURCE', 'createAtEdgeNearSource'], ['CREATE_AT_EDGE_FARTHEST_FROM_SOURCE', 'createAtEdgeFarthestFromSource'],
  ['CREATE_AT_EDGE_NEAR_TARGET', 'createAtEdgeNearTarget'], ['CREATE_AT_EDGE_FARTHEST_FROM_TARGET', 'createAtEdgeFarthestFromTarget'],
]);

/** `TheRelationshipNames` (GameCommon.cpp:42): `DetonatedBy` of a minefield. */
export const RELATIONSHIPS = nameTable('Relationship', [['ENEMIES', 'enemies'], ['NEUTRAL', 'neutral'], ['ALLIES', 'allies']]);

/** Every table above, for tests that check the naming rules across all of them. */
export const ALL_NAME_TABLES: readonly NameTable[] = [
  KIND_OF,
  EDITOR_SORTING,
  BUILDABLE,
  GEOMETRY,
  WEAPON_SET_CONDITIONS,
  ARMOR_SET_CONDITIONS,
  LOCOMOTOR_SETS,
  WEAPON_SLOTS,
  DAMAGE_TYPES,
  DEATH_TYPES,
  WEAPON_AFFECTS,
  WEAPON_RELOAD,
  WEAPON_PREFIRE,
  WEAPON_ANTI,
  WEAPON_BONUS_CONDITIONS,
  WEAPON_BONUS_FIELDS,
  LOCOMOTOR_SURFACES,
  LOCOMOTOR_APPEARANCES,
  LOCOMOTOR_Z_BEHAVIORS,
  UPGRADE_TYPES,
  SPECIAL_POWERS,
  GUI_COMMANDS,
  COMMAND_OPTIONS,
  OBJECT_STATUS,
  VETERANCY_LEVELS,
  AUTO_ACQUIRE,
  WEAPON_COLLIDE,
  LOCOMOTOR_PRIORITIES,
  SLOW_DEATH_PHASES,
  BODY_DAMAGE_STATES,
  DISABLED_TYPES,
  MAX_HEALTH_CHANGE_TYPES,
  BUILD_COMPLETIONS,
  OCL_DISPOSITIONS,
  OCL_CREATE_LOCS,
  GUNSHIP_CREATE_LOCS,
  RELATIONSHIPS,
];
