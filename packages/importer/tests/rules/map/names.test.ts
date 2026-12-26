import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DISABLED_NAMES } from '@threat-command/packs/sim';
import * as N from '../../../src/rules/map/names';

const TABLES: ReadonlyArray<readonly [string, N.NameTable, number]> = [
  ['KIND_OF', N.KIND_OF, 116], ['EDITOR_SORTING', N.EDITOR_SORTING, 14], ['BUILDABLE', N.BUILDABLE, 4], ['GEOMETRY', N.GEOMETRY, 3],
  ['WEAPON_SET_CONDITIONS', N.WEAPON_SET_CONDITIONS, 17], ['ARMOR_SET_CONDITIONS', N.ARMOR_SET_CONDITIONS, 8],
  ['LOCOMOTOR_SETS', N.LOCOMOTOR_SETS, 8], ['WEAPON_SLOTS', N.WEAPON_SLOTS, 3], ['DAMAGE_TYPES', N.DAMAGE_TYPES, 38],
  ['DEATH_TYPES', N.DEATH_TYPES, 21], ['WEAPON_AFFECTS', N.WEAPON_AFFECTS, 7], ['WEAPON_RELOAD', N.WEAPON_RELOAD, 3],
  ['WEAPON_PREFIRE', N.WEAPON_PREFIRE, 3], ['WEAPON_ANTI', N.WEAPON_ANTI, 8], ['WEAPON_BONUS_CONDITIONS', N.WEAPON_BONUS_CONDITIONS, 27],
  ['WEAPON_BONUS_FIELDS', N.WEAPON_BONUS_FIELDS, 5], ['LOCOMOTOR_SURFACES', N.LOCOMOTOR_SURFACES, 5],
  ['LOCOMOTOR_APPEARANCES', N.LOCOMOTOR_APPEARANCES, 9], ['LOCOMOTOR_Z_BEHAVIORS', N.LOCOMOTOR_Z_BEHAVIORS, 8],
  ['UPGRADE_TYPES', N.UPGRADE_TYPES, 2], ['SPECIAL_POWERS', N.SPECIAL_POWERS, 67], ['GUI_COMMANDS', N.GUI_COMMANDS, 35],
  ['COMMAND_OPTIONS', N.COMMAND_OPTIONS, 22], ['OBJECT_STATUS', N.OBJECT_STATUS, 45], ['VETERANCY_LEVELS', N.VETERANCY_LEVELS, 4],
  ['AUTO_ACQUIRE', N.AUTO_ACQUIRE, 5], ['WEAPON_COLLIDE', N.WEAPON_COLLIDE, 9], ['LOCOMOTOR_PRIORITIES', N.LOCOMOTOR_PRIORITIES, 3],
  ['SLOW_DEATH_PHASES', N.SLOW_DEATH_PHASES, 3], ['BODY_DAMAGE_STATES', N.BODY_DAMAGE_STATES, 4],
  // Milestone 5
  ['DISABLED_TYPES', N.DISABLED_TYPES, 14], ['MAX_HEALTH_CHANGE_TYPES', N.MAX_HEALTH_CHANGE_TYPES, 3], ['BUILD_COMPLETIONS', N.BUILD_COMPLETIONS, 2],
  ['OCL_DISPOSITIONS', N.OCL_DISPOSITIONS, 9],
  // Milestone 6b
  ['OCL_CREATE_LOCS', N.OCL_CREATE_LOCS, 6], ['GUNSHIP_CREATE_LOCS', N.GUNSHIP_CREATE_LOCS, 4], ['RELATIONSHIPS', N.RELATIONSHIPS, 3],
];

describe('name tables: shape rules', () => {
  it('ALL_NAME_TABLES lists every table, once', () => {
    expect(N.ALL_NAME_TABLES.length).toBe(TABLES.length);
    expect(new Set(N.ALL_NAME_TABLES).size).toBe(TABLES.length);
    for (const [name, table] of TABLES) expect(N.ALL_NAME_TABLES, name).toContain(table);
  });

  for (const [name, table, count] of TABLES) {
    describe(name, () => {
      it(`lists ${count} names`, () => {
        expect(table.pairs.length).toBe(count);
      });
      it('engine names are unique and lower camel case', () => {
        expect(new Set(table.engineNames).size).toBe(table.engineNames.length);
        for (const e of table.engineNames) expect(e, e).toMatch(/^[a-z][a-zA-Z0-9]*$/);
      });
      it('Zero Hour names are unique ignoring case, as EA looks them up', () => {
        expect(new Set(table.eaNames.map((n) => n.toUpperCase())).size).toBe(table.eaNames.length);
      });
      it('maps every listed name to its engine name, ignoring case', () => {
        table.pairs.forEach(([ea, engine], i) => {
          expect(table.engine(ea), ea).toBe(engine);
          expect(table.engine(ea.toLowerCase()), ea).toBe(engine);
          expect(table.indexOf(ea), ea).toBe(i);
        });
        expect(table.engine('NOT_A_NAME')).toBeUndefined();
        expect(table.indexOf('NOT_A_NAME')).toBe(-1);
      });
    });
  }
});

describe('name tables: Milestone 5 tables', () => {
  it('DISABLED_TYPES maps EA spellings to the engine names of @threat-command/packs, in bit order', () => {
    expect(N.DISABLED_TYPES.engineNames).toEqual([...DISABLED_NAMES]);
    expect(N.DISABLED_TYPES.engine('DISABLED_UNDERPOWERED')).toBe('underpowered');
    expect(N.DISABLED_TYPES.engine('DEFAULT')).toBe('default');
  });
  it('the dispositions of OCL nuggets, the change types of MaxHealthUpgrade and the build completions use the game spellings', () => {
    expect(N.OCL_DISPOSITIONS.engine('SEND_IT_FLYING')).toBe('sendItFlying');
    expect(N.OCL_DISPOSITIONS.engine('ON_GROUND_ALIGNED')).toBe('onGroundAligned');
    expect(N.MAX_HEALTH_CHANGE_TYPES.engine('ADD_CURRENT_HEALTH_TOO')).toBe('addCurrent');
    expect(N.BUILD_COMPLETIONS.engine('PLACED_BY_PLAYER')).toBe('placedByPlayer');
  });
});

describe('name tables: explicit values (typed by hand, never derived from a case rule)', () => {
  it('weapon and armour condition flags are separate spellings that meet at one engine name', () => {
    expect(N.WEAPON_SET_CONDITIONS.engine('CRATEUPGRADE_ONE')).toBe('crateUpgradeOne');
    expect(N.WEAPON_SET_CONDITIONS.engine('CRATEUPGRADE_TWO')).toBe('crateUpgradeTwo');
    expect(N.ARMOR_SET_CONDITIONS.engine('CRATE_UPGRADE_ONE')).toBe('crateUpgradeOne');
    expect(N.ARMOR_SET_CONDITIONS.engine('CRATE_UPGRADE_TWO')).toBe('crateUpgradeTwo');
    expect(N.WEAPON_SET_CONDITIONS.engine('CRATE_UPGRADE_ONE')).toBeUndefined();
    expect(N.ARMOR_SET_CONDITIONS.engine('CRATEUPGRADE_ONE')).toBeUndefined();
  });
  it('other weapon set conditions', () => {
    expect(N.WEAPON_SET_CONDITIONS.engine('CARBOMB')).toBe('carBomb');
    expect(N.WEAPON_SET_CONDITIONS.engine('PLAYER_UPGRADE')).toBe('playerUpgrade');
    expect(N.WEAPON_SET_CONDITIONS.engine('MINE_CLEARING_DETAIL')).toBe('mineClearingDetail');
    expect(N.WEAPON_SET_CONDITIONS.engine('WEAPON_RIDER2')).toBe('weaponRider2');
    expect(N.ARMOR_SET_CONDITIONS.engine('WEAK_VERSUS_BASEDEFENSES')).toBe('weakVersusBaseDefenses');
    expect(N.ARMOR_SET_CONDITIONS.engine('SECOND_LIFE')).toBe('secondLife');
  });
  it('locomotor sets lose the SET_ prefix', () => {
    expect(N.LOCOMOTOR_SETS.engine('SET_NORMAL')).toBe('normal');
    expect(N.LOCOMOTOR_SETS.engine('SET_NORMAL_UPGRADED')).toBe('normalUpgraded');
    expect(N.LOCOMOTOR_SETS.engine('SET_SLUGGISH')).toBe('sluggish');
    expect(N.LOCOMOTOR_SETS.engineNames).toEqual(['normal', 'normalUpgraded', 'freefall', 'wander', 'panic', 'taxiing', 'supersonic', 'sluggish']);
  });
  it('damage types, including the glued STEALTHJET_MISSILES', () => {
    expect(N.DAMAGE_TYPES.engine('ARMOR_PIERCING')).toBe('armorPiercing');
    expect(N.DAMAGE_TYPES.engine('SMALL_ARMS')).toBe('smallArms');
    expect(N.DAMAGE_TYPES.engine('STEALTHJET_MISSILES')).toBe('stealthJetMissiles');
    expect(N.DAMAGE_TYPES.engine('small_arms')).toBe('smallArms');
    expect(N.DAMAGE_TYPES.eaNames[0]).toBe('EXPLOSION');
    expect(N.DAMAGE_TYPES.eaNames[37]).toBe('STATUS');
  });
  it('kinds, with the names the INI writes as one word', () => {
    expect(N.KIND_OF.engine('COMMANDCENTER')).toBe('commandCenter');
    expect(N.KIND_OF.engine('CAN_ATTACK')).toBe('canAttack');
    expect(N.KIND_OF.engine('FS_WARFACTORY')).toBe('fsWarFactory');
    expect(N.KIND_OF.engine('AUTO_RALLYPOINT')).toBe('autoRallyPoint');
  });
  it('weapon bonus conditions', () => {
    expect(N.WEAPON_BONUS_CONDITIONS.engine('PLAYER_UPGRADE')).toBe('playerUpgrade');
    expect(N.WEAPON_BONUS_CONDITIONS.engine('CONTINUOUS_FIRE_MEAN')).toBe('continuousFireMean');
    expect(N.WEAPON_BONUS_CONDITIONS.engine('BATTLEPLAN_HOLDTHELINE')).toBe('battlePlanHoldTheLine');
    expect(N.WEAPON_BONUS_FIELDS.engineNames).toEqual(['damage', 'radius', 'range', 'rateOfFire', 'preAttack']);
  });
  it('anti-mask keys name their bit', () => {
    expect(N.WEAPON_ANTI.pairs[0]).toEqual(['AntiAirborneVehicle', 'airborneVehicle']);
    expect(N.WEAPON_ANTI.engineNames).toEqual(['airborneVehicle', 'ground', 'projectile', 'smallMissile', 'mine', 'airborneInfantry', 'ballisticMissile', 'parachute']);
  });
  it('special powers drop the SPECIAL word and keep general prefixes', () => {
    expect(N.SPECIAL_POWERS.engine('SPECIAL_INVALID')).toBe('invalid');
    expect(N.SPECIAL_POWERS.engine('SPECIAL_DAISY_CUTTER')).toBe('daisyCutter');
    expect(N.SPECIAL_POWERS.engine('AIRF_SPECIAL_DAISY_CUTTER')).toBe('airfDaisyCutter');
    expect(N.SPECIAL_POWERS.engine('SPECIAL_BLACKLOTUS_STEAL_CASH_HACK')).toBe('blackLotusStealCashHack');
    expect(N.SPECIAL_POWERS.engine('EARLY_SPECIAL_CHINA_CARPET_BOMB')).toBe('earlyChinaCarpetBomb');
  });
  it('commands and options', () => {
    expect(N.GUI_COMMANDS.engine('UNIT_BUILD')).toBe('unitBuild');
    expect(N.GUI_COMMANDS.engine('SPECIAL_POWER_FROM_SHORTCUT')).toBe('specialPowerFromShortcut');
    expect(N.GUI_COMMANDS.engine('COMBATDROP')).toBe('combatDrop');
    expect(N.COMMAND_OPTIONS.engine('OK_FOR_MULTI_SELECT')).toBe('okForMultiSelect');
    expect(N.COMMAND_OPTIONS.engine('USES_MINE_CLEARING_WEAPONSET')).toBe('usesMineClearingWeaponSet');
    expect(N.COMMAND_OPTIONS.engine('---DO-NOT-USE---')).toBeUndefined();
  });
  it('small enums', () => {
    expect(N.BUILDABLE.engine('Only_By_AI')).toBe('aiOnly');
    expect(N.BUILDABLE.engine('Ignore_Prerequisites')).toBe('ignorePrerequisites');
    expect(N.WEAPON_RELOAD.engine('RETURN_TO_BASE')).toBe('returnToBase');
    expect(N.WEAPON_PREFIRE.engine('PER_CLIP')).toBe('perClip');
    expect(N.LOCOMOTOR_Z_BEHAVIORS.engine('FIXED_RELATIVE_TO_GROUND_AND_BUILDINGS')).toBe('fixedRelativeToGroundAndBuildings');
    expect(N.EDITOR_SORTING.engine('MISC_MAN_MADE')).toBe('miscManMade');
    expect(N.DEATH_TYPES.engine('POISONED_GAMMA')).toBe('poisonedGamma');
  });
});

// ── against EA's own source, when it is available ─────────────────────────────

function eaRoot(): string | undefined {
  const fromEnv = process.env.GEN_EA_SOURCE;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  for (let dir = resolve(import.meta.dirname); dir !== resolve(dir, '..'); dir = resolve(dir, '..')) {
    const p = join(dir, '.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code/GameEngine');
    if (existsSync(p)) return p;
  }
  return undefined;
}

/** The quoted names of the first array declared after `start`, honouring the two #ifdefs the shipped game leaves undefined. */
function eaList(file: string, start: RegExp): string[] {
  const lines = readFileSync(join(eaRoot()!, file), 'utf8').split('\n');
  const from = lines.findIndex((l) => start.test(l));
  if (from < 0) throw new Error(`${file}: ${start} not found`);
  const undefinedMacros = ['ALLOW_SURRENDER', 'ALLOW_DEMORALIZE'];
  const stack: boolean[] = [];
  const out: string[] = [];
  for (const line of lines.slice(from + 1)) {
    const t = line.trim();
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^#ifdef\s+(\w+)/))) { stack.push(!undefinedMacros.includes(m[1]!)); continue; }
    if ((m = t.match(/^#ifndef\s+(\w+)/))) { stack.push(undefinedMacros.includes(m[1]!)); continue; }
    if (/^#if\b/.test(t)) { stack.push(true); continue; }
    if (/^#else/.test(t)) { stack[stack.length - 1] = !stack[stack.length - 1]; continue; }
    if (/^#endif/.test(t)) { stack.pop(); continue; }
    if (!stack.every(Boolean)) continue;
    if (/^NULL/.test(t) || /^};/.test(t)) break;
    const q = t.replace(/\/\/.*$/, '').match(/"([^"]+)"/);
    if (q) out.push(q[1]!);
  }
  return out;
}

const root = eaRoot();
describe.skipIf(!root)('name tables cover EA\'s name lists (needs .ref or GEN_EA_SOURCE)', () => {
  const lists: ReadonlyArray<readonly [string, N.NameTable, string, RegExp]> = [
    ['KIND_OF', N.KIND_OF, 'Source/Common/System/KindOf.cpp', /s_bitNameList\[\]/],
    ['DAMAGE_TYPES', N.DAMAGE_TYPES, 'Source/GameLogic/System/Damage.cpp', /s_bitNameList\[\]/],
    ['DEATH_TYPES', N.DEATH_TYPES, 'Include/GameLogic/Damage.h', /static const char \*TheDeathNames/],
    ['WEAPON_SET_CONDITIONS', N.WEAPON_SET_CONDITIONS, 'Source/GameLogic/Object/WeaponSet.cpp', /WeaponSetFlags::s_bitNameList\[\]/],
    ['ARMOR_SET_CONDITIONS', N.ARMOR_SET_CONDITIONS, 'Source/Common/BitFlags.cpp', /ArmorSetFlags::s_bitNameList\[\]/],
    ['LOCOMOTOR_SETS', N.LOCOMOTOR_SETS, 'Include/GameLogic/Module/AIUpdate.h', /TheLocomotorSetNames\[\]/],
    ['WEAPON_AFFECTS', N.WEAPON_AFFECTS, 'Include/GameLogic/Weapon.h', /TheWeaponAffectsMaskNames\[\]/],
    ['WEAPON_RELOAD', N.WEAPON_RELOAD, 'Include/GameLogic/Weapon.h', /TheWeaponReloadNames\[\]/],
    ['WEAPON_PREFIRE', N.WEAPON_PREFIRE, 'Include/GameLogic/Weapon.h', /TheWeaponPrefireNames\[\]/],
    ['WEAPON_BONUS_CONDITIONS', N.WEAPON_BONUS_CONDITIONS, 'Include/GameLogic/Weapon.h', /TheWeaponBonusNames\[\]/],
    ['WEAPON_BONUS_FIELDS', N.WEAPON_BONUS_FIELDS, 'Include/GameLogic/Weapon.h', /TheWeaponBonusFieldNames\[\]/],
    ['LOCOMOTOR_SURFACES', N.LOCOMOTOR_SURFACES, 'Include/GameLogic/LocomotorSet.h', /TheLocomotorSurfaceTypeNames\[\]/],
    ['LOCOMOTOR_APPEARANCES', N.LOCOMOTOR_APPEARANCES, 'Include/GameLogic/Locomotor.h', /TheLocomotorAppearanceNames\[\]/],
    ['LOCOMOTOR_Z_BEHAVIORS', N.LOCOMOTOR_Z_BEHAVIORS, 'Include/GameLogic/Locomotor.h', /TheLocomotorBehaviorZNames\[\]/],
    ['SPECIAL_POWERS', N.SPECIAL_POWERS, 'Source/Common/RTS/SpecialPower.cpp', /s_bitNameList\[\]/],
    ['GUI_COMMANDS', N.GUI_COMMANDS, 'Include/GameClient/ControlBar.h', /static const char \*TheGuiCommandNames/],
    ['EDITOR_SORTING', N.EDITOR_SORTING, 'Include/Common/ThingSort.h', /EditorSortingNames\[\]/],
    ['BUILDABLE', N.BUILDABLE, 'Include/Common/ThingTemplate.h', /BuildableStatusNames\[\]/],
    ['GEOMETRY', N.GEOMETRY, 'Include/Common/Geometry.h', /static const char \*GeometryNames/],
    ['WEAPON_SLOTS', N.WEAPON_SLOTS, 'Include/GameLogic/WeaponSet.h', /TheWeaponSlotTypeNames\[\]/],
  ];
  for (const [name, table, file, start] of lists) {
    it(`${name} lists exactly the names in ${file}`, () => {
      const ea = eaList(file, start);
      expect(ea.length).toBeGreaterThan(0);
      expect(table.eaNames).toEqual(ea);
    });
  }
  it('COMMAND_OPTIONS lists the names in ControlBar.h except the two reserved placeholders', () => {
    const ea = eaList('Include/GameClient/ControlBar.h', /static const char \*TheCommandOptionNames/).filter((n) => !/unused|DO-NOT/.test(n));
    expect(N.COMMAND_OPTIONS.eaNames).toEqual(ea);
  });
});
