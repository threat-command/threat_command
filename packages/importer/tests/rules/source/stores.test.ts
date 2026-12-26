// Store semantics of plan section 3.3: default templates, redefinition, built-in upgrades, merge rules.
import { describe, expect, it } from 'vitest';
import { codes, entryOf, fieldValues, isSuperseded, lineOf, load } from './helpers';

const DEFAULT_UPGRADE = `
Upgrade DefaultUpgrade
  Type = PLAYER
  BuildTime = 5.0
  BuildCost = 500
  ButtonImage = DefaultImage
End
`;

describe('M2A upgrades', () => {
  it('M2A-S01 an upgrade copies DefaultUpgrade: Type comes from it when the upgrade omits Type', async () => {
    const src = await load({ 'default/upgrade.ini': DEFAULT_UPGRADE, 'upgrade.ini': 'Upgrade Laser\n  BuildCost = 100\nEnd\n' });
    const e = entryOf(src, 'upgrade', 'Laser');
    expect(fieldValues(e, 'Type')).toEqual([['PLAYER']]);
    expect(fieldValues(e, 'BuildCost')).toEqual([['100']]);
    expect(fieldValues(e, 'BuildTime')).toEqual([['5.0']]);
    expect(e.copiedFrom).toBe('DefaultUpgrade');
    expect(src.entries.some((x) => x.name === 'DefaultUpgrade')).toBe(false);
  });

  it('M2A-S02 the three veterancy upgrades exist as built-ins even with no Upgrade.ini', async () => {
    const src = await load({});
    const up = src.entries.filter((e) => e.kind === 'upgrade');
    expect(up.map((e) => e.name)).toEqual(['Upgrade_Veterancy_ELITE', 'Upgrade_Veterancy_HEROIC', 'Upgrade_Veterancy_VETERAN']);
    expect(up.every((e) => e.builtin && e.fields.length === 0 && e.copiedFrom === 'builtin')).toBe(true);
  });

  it('M2A-S03 a redefined upgrade is overlaid onto the first definition, not replaced', async () => {
    const text = [
      'Upgrade Twice',
      '  BuildCost = 100',
      '  ButtonImage = ImgA',
      'End',
      'Upgrade Twice',
      '  BuildCost = 200',
      '  BuildTime = 9.0',
      'End',
      '',
    ].join('\n');
    const src = await load({ 'default/upgrade.ini': DEFAULT_UPGRADE, 'upgrade.ini': text });
    const e = entryOf(src, 'upgrade', 'Twice');
    expect(Object.fromEntries(e.fields.map((f) => [f.node.key, f.node.values.join(' ')]))).toEqual({
      Type: 'PLAYER', ButtonImage: 'ImgA', BuildCost: '200', BuildTime: '9.0', // ButtonImage from the first definition survives
    });
    expect(e.redefinedAt).toHaveLength(1);
    expect(e.source.line).toBe(1);
    expect(isSuperseded(src, 'upgrade.ini', lineOf(text, 'BuildCost = 100'))).toBe(true);
    expect(codes(src)).toEqual([]);
  });
});

describe('M2A other stores', () => {
  it('M2A-S04 a redefined ObjectCreationList is cleared and parsed again: only the second definition is effective', async () => {
    const text = [
      'ObjectCreationList Boom',
      '  CreateObject',
      '    ObjectNames = A',
      '  End',
      'End',
      'ObjectCreationList Boom',
      '  CreateDebris',
      '    ModelNames = B',
      '  End',
      'End',
      '',
    ].join('\n');
    const src = await load({ 'objectcreationlist.ini': text });
    const e = entryOf(src, 'objectCreationList', 'Boom');
    expect(e.blocks.map((b) => b.node.type)).toEqual(['CreateDebris']);
    expect(isSuperseded(src, 'objectcreationlist.ini', lineOf(text, 'ObjectNames = A'))).toBe(true);
    expect(isSuperseded(src, 'objectcreationlist.ini', lineOf(text, 'ModelNames = B'))).toBe(false);
    expect(src.diagnostics.map((d) => `${d.severity}:${d.code}`)).toEqual(['info:redefined']);
  });

  it('M2A-S05 a redefined Armor is cleared and parsed again', async () => {
    const text = 'Armor Plate\n  Armor = DEFAULT 50%\nEnd\nArmor Plate\n  Armor = DEFAULT 80%\n  Armor = FLAME 10%\nEnd\n';
    const src = await load({ 'armor.ini': text });
    expect(fieldValues(entryOf(src, 'armor', 'Plate'), 'Armor')).toEqual([['DEFAULT', '80%'], ['FLAME', '10%']]);
    expect(isSuperseded(src, 'armor.ini', lineOf(text, 'DEFAULT 50%'))).toBe(true);
  });

  it('M2A-S06 a redefined Weapon is replaced with a warning', async () => {
    const src = await load({ 'weapon.ini': 'Weapon Gun\n  AttackRange = 1\n  ClipSize = 3\nEnd\nWeapon Gun\n  AttackRange = 2\nEnd\n' });
    const e = entryOf(src, 'weapon', 'Gun');
    expect(e.fields.map((f) => f.node.key)).toEqual(['AttackRange']);
    expect(codes(src)).toEqual(['duplicate-definition']);
  });

  it('M2A-S07 a SpecialPower copies DefaultSpecialPower', async () => {
    const src = await load({
      'default/specialpower.ini': 'SpecialPower DefaultSpecialPower\n  ReloadTime = 1000\nEnd\n',
      'specialpower.ini': 'SpecialPower Nuke\n  Enum = A\nEnd\nSpecialPower Fast\n  ReloadTime = 5\nEnd\n',
    });
    expect(fieldValues(entryOf(src, 'specialPower', 'Nuke'), 'ReloadTime')).toEqual([['1000']]);
    expect(fieldValues(entryOf(src, 'specialPower', 'Fast'), 'ReloadTime')).toEqual([['5']]);
    expect(src.entries.some((e) => e.name === 'DefaultSpecialPower')).toBe(false);
  });

  it('M2A-S08 Armor keeps every line in order; WeaponBonus is keyed by (condition, field); ScatterTarget accumulates', async () => {
    const src = await load({
      'armor.ini': 'Armor A\n  Armor = SMALL_ARMS 50%\n  Armor = DEFAULT 100%\nEnd\n',
      'weapon.ini': [
        'Weapon W',
        '  WeaponBonus = PLAYER_UPGRADE DAMAGE 125%',
        '  WeaponBonus = PLAYER_UPGRADE RATE_OF_FIRE 110%',
        '  WeaponBonus = PLAYER_UPGRADE DAMAGE 150%',
        '  ScatterTarget = X:1 Y:2',
        '  ScatterTarget = X:3 Y:4',
        '  AntiGround = Yes',
        '  AntiGround = No',
        'End',
        '',
      ].join('\n'),
    });
    expect(fieldValues(entryOf(src, 'armor', 'A'), 'Armor')).toEqual([['SMALL_ARMS', '50%'], ['DEFAULT', '100%']]);
    const w = entryOf(src, 'weapon', 'W');
    expect(fieldValues(w, 'WeaponBonus')).toEqual([['PLAYER_UPGRADE', 'RATE_OF_FIRE', '110%'], ['PLAYER_UPGRADE', 'DAMAGE', '150%']]);
    expect(fieldValues(w, 'ScatterTarget')).toEqual([['X:1', 'Y:2'], ['X:3', 'Y:4']]);
    expect(fieldValues(w, 'AntiGround')).toEqual([['No']]);
  });

  it('M2A-S09 per-veterancy FX lines: the all-levels key resets the family, a per-level key replaces only its level', async () => {
    const src = await load({
      'weapon.ini': [
        'Weapon F',
        '  VeterancyFireFX = VETERAN FxVet1',
        '  FireFX = FxAll',
        '  VeterancyFireFX = ELITE FxElite',
        '  VeterancyFireFX = ELITE FxElite2',
        '  ProjectileDetonationFX = D1',
        '  ProjectileDetonationFX = D2',
        'End',
        '',
      ].join('\n'),
    });
    const w = entryOf(src, 'weapon', 'F');
    expect(fieldValues(w, 'FireFX')).toEqual([['FxAll']]);
    expect(fieldValues(w, 'VeterancyFireFX')).toEqual([['ELITE', 'FxElite2']]);
    expect(fieldValues(w, 'ProjectileDetonationFX')).toEqual([['D2']]);
  });

  it('M2A-S10 a repeated last-wins key in a weapon keeps the last and supersedes the rest', async () => {
    const text = 'Weapon R\n  AttackRange = 10\n  AttackRange = 20\nEnd\n';
    const src = await load({ 'weapon.ini': text });
    expect(fieldValues(entryOf(src, 'weapon', 'R'), 'AttackRange')).toEqual([['20']]);
    expect(isSuperseded(src, 'weapon.ini', 1 + 1)).toBe(true);
  });

  it('M2A-S11 every store kind loads from its own block type; PlayerTemplate becomes a faction', async () => {
    const src = await load({
      'science.ini': 'Science S1\n  IsGrantable = Yes\nEnd\n',
      'playertemplate.ini': 'PlayerTemplate FactionX\n  Side = X\nEnd\n',
      'locomotor.ini': 'Locomotor L\n  Speed = 30\nEnd\n',
      'commandset.ini': 'CommandSet CS\n  1 = Btn\nEnd\n',
      'commandbutton.ini': 'CommandButton Btn\n  Command = STOP\nEnd\n',
    });
    const kinds = src.entries.filter((e) => !e.builtin).map((e) => `${e.kind}:${e.name}`);
    expect(kinds).toEqual(['locomotor:L', 'science:S1', 'commandSet:CS', 'command:Btn', 'faction:FactionX'].sort((a, b) => order(a) - order(b)));
    expect(src.properties.map((p) => `${p.store}:${p.key}`).sort()).toEqual(['command:Command', 'commandSet:1', 'faction:Side', 'locomotor:Speed', 'science:IsGrantable']);
  });
});

const KIND_ORDER = ['object', 'weapon', 'armor', 'locomotor', 'upgrade', 'science', 'specialPower', 'commandSet', 'command', 'objectCreationList', 'faction'];
const order = (s: string): number => KIND_ORDER.indexOf(s.split(':')[0]!);
