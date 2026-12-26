// Enum-heavy synthetic INI text, one block per kind, shared by the hygiene and cursor-only tests.
import type { EntryKind } from '../../../src/rules/contracts';
import type { CtxOptions } from './helpers';

export const OPTS: CtxOptions = {
  ids: {
    object: ['Dozer', 'Shell'], weapon: ['Gun'], armor: ['Plate'], locomotor: ['Loco'], commandSet: ['CS'], science: ['Sci'], upgrade: ['Up'],
    specialPower: ['Power'], command: ['Cmd'],
  },
  text: { 'OBJECT:Thing': 'Thing_With_Underscores', 'FACTION:X': 'GLA' },
  sides: { america: { id: 'zh.FactionAmerica', baseSide: 'usa' } },
};

export const FIXTURES: ReadonlyArray<readonly [EntryKind, string]> = [
  ['object', `Object Thing_One
    DisplayName = OBJECT:Thing
    Side = America
    EditorSorting = FOR_REVIEW
    Buildable = Only_By_AI
    KindOf = COMMANDCENTER FS_BASE_DEFENSE CAN_ATTACK STEALTH_GARRISON MP_COUNT_FOR_VICTORY AUTO_RALLYPOINT
    Geometry = CYLINDER
    CommandSet = CS
    Prerequisites
      Object = Dozer
      Science = Sci
    End
    ArmorSet
      Conditions = CRATE_UPGRADE_ONE WEAK_VERSUS_BASEDEFENSES SECOND_LIFE
      Armor = Plate
    End
    WeaponSet
      Conditions = CRATEUPGRADE_TWO MINE_CLEARING_DETAIL WEAPON_RIDER2 VEHICLE_HIJACK
      Weapon = SECONDARY Gun
    End
    Locomotor = SET_NORMAL_UPGRADED Loco
    Locomotor = SET_FREEFALL Loco
    Body = ActiveBody ModuleTag_Active_Body
      MaxHealth = 10
    End
    Behavior = SlowDeathBehavior ModuleTag_Slow_Death
    End
  End`],
  ['weapon', `Weapon Gun_One
    DamageType = HAZARD_CLEANUP
    DeathType = POISONED_GAMMA
    AutoReloadsClip = RETURN_TO_BASE
    PreAttackType = PER_ATTACK
    RadiusDamageAffects = NOT_SIMILAR NOT_AIRBORNE SUICIDE
    AntiAirborneVehicle = Yes
    AntiSmallMissile = Yes
    AntiBallisticMissile = Yes
    WeaponBonus = CONTINUOUS_FIRE_MEAN RATE_OF_FIRE 150%
    WeaponBonus = BATTLEPLAN_SEARCHANDDESTROY PRE_ATTACK 90%
    ProjectileObject = Shell
  End`],
  ['armor', 'Armor Plate_One\nArmor = DEFAULT 90%\nArmor = KILL_GARRISONED 0%\nArmor = STEALTHJET_MISSILES 5%\nEnd'],
  ['locomotor', `Locomotor Loco_One
    Surfaces = GROUND WATER CLIFF AIR RUBBLE
    Appearance = FOUR_WHEELS
    ZAxisBehavior = FIXED_RELATIVE_TO_GROUND_AND_BUILDINGS
  End`],
  ['upgrade', 'Upgrade Up_One\nType = PLAYER\nEnd'],
  ['science', 'Science Sci_One\nPrerequisiteSciences = Sci\nEnd'],
  ['specialPower', 'SpecialPower Power_One\nEnum = AIRF_SPECIAL_A10_THUNDERBOLT_STRIKE\nRequiredScience = Sci\nEnd'],
  ['commandSet', 'CommandSet CS_One\n1 = Cmd\nEnd'],
  ['command', `CommandButton Cmd_One
    Command = SPECIAL_POWER_CONSTRUCT_FROM_SHORTCUT
    Options = NEED_TARGET_ENEMY_OBJECT OK_FOR_MULTI_SELECT USES_MINE_CLEARING_WEAPONSET CAN_USE_WAYPOINTS
    WeaponSlot = TERTIARY
    SpecialPower = Power
    Science = Sci
  End`],
  ['objectCreationList', 'ObjectCreationList OCL_One\nCreateObject\nObjectNames = X_Y\nEnd\nEnd'],
  ['faction', 'PlayerTemplate Faction_One\nSide = GLAToxinGeneral\nBaseSide = GLA\nDisplayName = FACTION:X\nStartingUnit0 = Dozer\nIntrinsicSciences = Sci\nEnd'],
];
