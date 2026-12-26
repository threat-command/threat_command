// Load order (GameEngine::init) and which blocks are loaded at all (plan section 6.2).
import { describe, expect, it } from 'vitest';
import { rulesLoadOrder } from '../../../src/rules/source/iniOrder';
import { entryOf, fieldValues, iniVfs, load } from './helpers';

describe('M2A load order and scope', () => {
  it('M2A-L01 the INI files are read in the order the stores initialise, objects directory last-but-crate', () => {
    const files: Record<string, string> = {};
    for (const f of [
      'science', 'default/science', 'playertemplate', 'default/playertemplate', 'weapon', 'objectcreationlist', 'default/objectcreationlist',
      'locomotor', 'specialpower', 'default/specialpower', 'armor', 'default/object', 'upgrade', 'default/upgrade', 'crate', 'default/crate',
      'commandset', 'commandbutton', 'object/b', 'object/a', 'object/sub/c', 'rank', 'gamedata',
    ]) files[`${f}.ini`] = '';
    expect(rulesLoadOrder(iniVfs(files))).toEqual([
      'data/ini/default/science.ini', 'data/ini/science.ini', 'data/ini/default/playertemplate.ini', 'data/ini/playertemplate.ini',
      'data/ini/weapon.ini', 'data/ini/default/objectcreationlist.ini', 'data/ini/objectcreationlist.ini', 'data/ini/locomotor.ini',
      'data/ini/default/specialpower.ini', 'data/ini/specialpower.ini', 'data/ini/armor.ini', 'data/ini/default/object.ini',
      'data/ini/object/a.ini', 'data/ini/object/b.ini', 'data/ini/object/sub/c.ini',
      'data/ini/default/upgrade.ini', 'data/ini/upgrade.ini', 'data/ini/default/crate.ini', 'data/ini/crate.ini',
      'data/ini/commandset.ini', 'data/ini/commandbutton.ini',
    ]);
  });

  it('M2A-L02 Crate.ini Object blocks are loaded as objects, after Object/*; its CrateData blocks become crateData entries (Milestone 5)', async () => {
    const src = await load({
      'object/units.ini': 'Object Truck\n  BuildCost = 5\nEnd\n',
      'crate.ini': 'CrateData SalvageCrateData\n  CreationChance = 0.5\nEnd\nObject SalvageCrate\n  KindOf = CRATE\nEnd\nObjectReskin RedCrate Truck\nEnd\n',
    });
    expect(entryOf(src, 'object', 'SalvageCrate').source.file.toLowerCase()).toContain('crate.ini');
    expect(fieldValues(entryOf(src, 'object', 'RedCrate'), 'BuildCost')).toEqual([['5']]); // Object/* was read first
    expect(src.diagnostics.filter((d) => d.code === 'out-of-scope-blocks')).toEqual([]);
    const crate = entryOf(src, 'crateData', 'SalvageCrateData');
    expect(fieldValues(crate, 'CreationChance')).toEqual([['0.5']]);
    expect(src.properties.filter((p) => p.key === 'CreationChance')).toEqual([{ file: 'Data\\INI\\crate.ini', line: 2, key: 'CreationChance', store: 'crateData' }]);
  });

  it('M2A-L06 Rank.ini blocks are nested blocks of the one GameData entry, their lines properties of the gameData store (Milestone 5)', async () => {
    const src = await load({
      'gamedata.ini': 'GameData\n  Gravity = -64\nEnd\n',
      'rank.ini': 'Rank 1\n  SkillPointsNeeded = 0\n  SciencesGranted = SCIENCE_Rank1\nEnd\nRank 2\n  SkillPointsNeeded = 800\nEnd\n',
    });
    const gd = entryOf(src, 'gameData', 'GameData');
    expect(gd.blocks.filter((b) => b.node.type === 'Rank').map((b) => b.node.args)).toEqual([['1'], ['2']]);
    expect(src.properties.filter((p) => p.store === 'gameData' && p.key === 'SkillPointsNeeded').map((p) => p.line)).toEqual([2, 6]);
  });

  it('M2A-L03 a block of a store type is loaded wherever it is found, as the game dispatches by first token', async () => {
    const src = await load({ 'weapon.ini': 'Weapon W\n  AttackRange = 1\nEnd\nArmor FromWeaponFile\n  Armor = DEFAULT 100%\nEnd\n' });
    expect(src.entries.filter((e) => !e.builtin).map((e) => `${e.kind}:${e.name}`)).toEqual(['weapon:W', 'armor:FromWeaponFile']);
  });

  it('M2A-L04 INI parse diagnostics of the rules files are passed through', async () => {
    const src = await load({ 'weapon.ini': 'Weapon Broken\n  AttackRange = 1\n' });
    expect(src.diagnostics.map((d) => d.code)).toContain('unterminated-block');
  });

  it('M2A-L05 a nameless block is an error and is not loaded', async () => {
    const src = await load({ 'weapon.ini': 'Weapon\n  AttackRange = 1\nEnd\n' });
    expect(src.diagnostics.map((d) => d.code)).toContain('entry-without-name');
    expect(src.entries.some((e) => e.kind === 'weapon')).toBe(false);
  });
});
