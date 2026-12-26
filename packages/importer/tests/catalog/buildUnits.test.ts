import { ByteWriter, buildVfs, parseCsf } from '@threat-command/formats';
import { bigSource } from '@threat-command/formats/testing';
import { describe, expect, it } from 'vitest';
import { buildUnits, categoryOf, loadObjectCatalog } from '../../src/catalog/buildUnits';
import { buildObjectIndex } from '../../src/ini/objects';
import { parsePlayerTemplates, templateForSide } from '../../src/ini/playerTemplates';
import { ini } from '../helpers/ini';

const PLAYER_TEMPLATES = `
PlayerTemplate FactionCivilian
  Side = Civilian
  PlayableSide = No
  DisplayName = INI:FactionCivilian
End
PlayerTemplate FactionAmerica
  Side = America
  BaseSide = USA
  PlayableSide = Yes
  DisplayName = INI:FactionAmerica
End
PlayerTemplate FactionAmericaLaserGeneral
  Side = AmericaLaserGeneral
  BaseSide = USA
  PlayableSide = Yes
  DisplayName = INI:FactionAmericaLaserGeneral
End
PlayerTemplate FactionBoss
  Side = Boss
  BaseSide = China
  PlayableSide = No
End
`;

const OBJECTS = `
Object DefaultThingTemplate
  Side = Civilian
  EditorSorting = NONE
End
Object AmericaTankCrusader
  Side = America
  DisplayName = OBJECT:Crusader
  EditorSorting = VEHICLE
  KindOf = PRELOAD SELECTABLE VEHICLE CAN_ATTACK
  Draw = W3DTankDraw ModuleTag_01
    DefaultConditionState
      Model = AVLeopard
    End
  End
End
Object Lazr_AmericaTankCrusader
  Side = AmericaLaserGeneral
  DisplayName = OBJECT:Crusader
  EditorSorting = VEHICLE
  KindOf = VEHICLE
  Draw = W3DTankDraw ModuleTag_01
    DefaultConditionState
      Model = AVLeopard
    End
  End
End
ObjectReskin Lazr_Skin AmericaTankCrusader
  Side = AmericaLaserGeneral
End
Object AmericaVehicleComanche
  Side = America
  DisplayName = OBJECT:Comanche
  EditorSorting = VEHICLE
  KindOf = VEHICLE AIRCRAFT
  Draw = W3DModelDraw ModuleTag_01
    DefaultConditionState
      Model = AVComanche
    End
  End
End
Object GLAVehicleTechnical
  Side = America
  EditorSorting = VEHICLE
  BuildVariations = GLAVehicleTechnicalChassisOne GLAVehicleTechnicalChassisTwo
  Draw = W3DTruckDraw ModuleTag_01
    DefaultConditionState
      Model = UVTechTrck
    End
  End
End
Object NoDrawThing
  Side = America
  EditorSorting = STRUCTURE
End
Object Tree1
  Side = Civilian
  EditorSorting = SHRUBBERY
  DisplayName = OBJECT:Unlabelled
  Draw = W3DTreeDraw ModuleTag_01
    ModelName = PTDogwood01
  End
End
Object Weird
  Side = NoSuchSide
  EditorSorting = MISC_NATURAL
  Draw = W3DDefaultDraw ModuleTag_01
  End
End
`;

function csf(labels: Record<string, string>): Uint8Array {
  const w = new ByteWriter();
  w.u32le(0x43534620).u32le(3).u32le(0).u32le(0).u32le(0).u32le(0);
  for (const [label, text] of Object.entries(labels)) {
    w.u32le(0x4c424c20).u32le(1).u32le(label.length).ascii(label).u32le(0x53545220).u32le(text.length);
    for (let i = 0; i < text.length; i++) w.u16le(~text.charCodeAt(i) & 0xffff);
  }
  return w.toUint8Array();
}

const TEXT = parseCsf(
  csf({
    'OBJECT:Crusader': 'Crusader',
    'OBJECT:Comanche': 'Comanche',
    'INI:FactionAmerica': 'USA',
    'INI:FactionAmericaLaserGeneral': 'USA Laser General',
  }),
);

describe('player templates', () => {
  const { templates, diagnostics } = parsePlayerTemplates([ini(PLAYER_TEMPLATES, 'PlayerTemplate.ini')]);

  it('parses side, base side, playable and display label', () => {
    expect(diagnostics).toEqual([]);
    expect(templates).toEqual([
      { id: 'FactionCivilian', side: 'Civilian', baseSide: 'civilian', playable: false, displayNameLabel: 'INI:FactionCivilian' },
      { id: 'FactionAmerica', side: 'America', baseSide: 'usa', playable: true, displayNameLabel: 'INI:FactionAmerica' },
      { id: 'FactionAmericaLaserGeneral', side: 'AmericaLaserGeneral', baseSide: 'usa', playable: true, displayNameLabel: 'INI:FactionAmericaLaserGeneral' },
      { id: 'FactionBoss', side: 'Boss', baseSide: 'china', playable: false, displayNameLabel: null },
    ]);
  });
  it('templateForSide is case-insensitive and returns the first match', () => {
    expect(templateForSide(templates, 'americalasergeneral')?.id).toBe('FactionAmericaLaserGeneral');
    expect(templateForSide(templates, 'Nope')).toBeUndefined();
  });
  it('a template without a Side is an error', () => {
    const r = parsePlayerTemplates([ini('PlayerTemplate Broken\n StartMoney = 1\nEnd\n', 'p.ini')]);
    expect(r.templates).toEqual([]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['bad-player-template']);
  });
});

describe('categoryOf', () => {
  it('maps EditorSorting and lets AIRCRAFT override it', () => {
    expect(categoryOf('VEHICLE', [])).toBe('vehicle');
    expect(categoryOf('INFANTRY', ['SELECTABLE'])).toBe('infantry');
    expect(categoryOf('STRUCTURE', [])).toBe('structure');
    expect(categoryOf('SYSTEM', [])).toBe('system');
    expect(categoryOf('SHRUBBERY', [])).toBe('shrubbery');
    expect(categoryOf('MISC_MAN_MADE', [])).toBe('misc');
    expect(categoryOf('MISC_NATURAL', [])).toBe('misc');
    expect(categoryOf('DEBRIS', [])).toBe('debris');
    expect(categoryOf('NONE', [])).toBe('other');
    expect(categoryOf(undefined, [])).toBe('other');
    expect(categoryOf('SOMETHING_NEW', [])).toBe('other');
    expect(categoryOf('VEHICLE', ['VEHICLE', 'AIRCRAFT'])).toBe('aircraft');
    expect(categoryOf('whatever', ['aircraft'])).toBe('aircraft');
  });
});

describe('buildUnits', () => {
  const objects = buildObjectIndex([ini(OBJECTS, 'Object/Test.ini')]);
  const { templates } = parsePlayerTemplates([ini(PLAYER_TEMPLATES)]);
  const { file, diagnostics } = buildUnits({ objects, playerTemplates: templates, text: TEXT });
  const unit = (id: string) => file.units.find((u) => u.id === id)!;

  it('GEN-A4: faction and general come from Side through the PlayerTemplate, labels through the CSF', () => {
    expect(file.schema).toBe('gen.units/0');
    expect(unit('zh.AmericaTankCrusader')).toEqual({
      id: 'zh.AmericaTankCrusader',
      label: 'Crusader',
      faction: 'usa',
      general: 'zh.FactionAmerica',
      category: 'vehicle',
      kinds: ['preload', 'selectable', 'vehicle', 'canAttack'],
      variations: [],
    });
    const laser = unit('zh.Lazr_AmericaTankCrusader');
    expect([laser.faction, laser.general, laser.label]).toEqual(['usa', 'zh.FactionAmericaLaserGeneral', 'Crusader']);
  });

  it('a reskin inherits its parent draw modules, so it is a unit with the parent label', () => {
    const skin = unit('zh.Lazr_Skin');
    expect(skin).toBeDefined();
    expect(skin.general).toBe('zh.FactionAmericaLaserGeneral');
    expect(skin.label).toBe('Crusader'); // DisplayName is inherited from the parent
  });

  it('the AIRCRAFT KindOf overrides the EditorSorting category', () => {
    expect(unit('zh.AmericaVehicleComanche').category).toBe('aircraft');
    expect(unit('zh.AmericaVehicleComanche').kinds).toEqual(['vehicle', 'aircraft']);
  });

  it('BuildVariations become unit ids', () => {
    expect(unit('zh.GLAVehicleTechnical').variations).toEqual(['zh.GLAVehicleTechnicalChassisOne', 'zh.GLAVehicleTechnicalChassisTwo']);
  });

  it('objects without a draw module and the default template are not units; tree and default draws are', () => {
    const ids = file.units.map((u) => u.id);
    expect(ids).not.toContain('zh.NoDrawThing');
    expect(ids).not.toContain('zh.DefaultThingTemplate');
    expect(ids).toEqual(expect.arrayContaining(['zh.Tree1', 'zh.Weird']));
    expect(ids).toHaveLength(7); // Crusader, Lazr_Crusader, Lazr_Skin, Comanche, Technical, Tree1, Weird
  });

  it('a missing label is null with a warning; an unknown Side warns and groups under unknown', () => {
    expect(unit('zh.GLAVehicleTechnical').label).toBeNull(); // no DisplayName at all: no warning, just null
    expect(unit('zh.Tree1').label).toBeNull();
    expect(diagnostics.map((d) => [d.code, d.message])).toEqual(
      expect.arrayContaining([
        ['missing-label', 'no string for OBJECT:Unlabelled'],
        ['unknown-side', 'Weird: Side NoSuchSide matches no PlayerTemplate'],
      ]),
    );
    expect([unit('zh.Weird').faction, unit('zh.Weird').general]).toEqual(['unknown', 'unknown']);
    expect(unit('zh.Weird').category).toBe('misc');
  });

  it('factions list every PlayerTemplate with label, playable and isBase', () => {
    expect(file.factions).toEqual([
      { id: 'zh.FactionCivilian', label: null, faction: 'civilian', isBase: true, playable: false },
      { id: 'zh.FactionAmerica', label: 'USA', faction: 'usa', isBase: true, playable: true },
      { id: 'zh.FactionAmericaLaserGeneral', label: 'USA Laser General', faction: 'usa', isBase: false, playable: true },
      { id: 'zh.FactionBoss', label: null, faction: 'china', isBase: false, playable: false },
    ]);
  });

  it('with no string table every label is null and no label warnings are produced', () => {
    const r = buildUnits({ objects, playerTemplates: templates, text: null });
    expect(r.file.units.every((u) => u.label === null)).toBe(true);
    expect(r.diagnostics.some((d) => d.code === 'missing-label')).toBe(false);
  });
});

describe('loadObjectCatalog', () => {
  it('reads objects, player templates and the language CSF from the VFS', async () => {
    const vfs = await buildVfs([
      {
        name: 'INIZH.big',
        source: bigSource({
          'Data\\INI\\Default\\Object.ini': 'Object DefaultThingTemplate\n Side = Civilian\nEnd\n',
          'Data\\INI\\Object\\Units.ini': OBJECTS.replace(/Object DefaultThingTemplate[\s\S]*?End\n/, ''),
          'Data\\INI\\PlayerTemplate.ini': PLAYER_TEMPLATES,
        }),
      },
      { name: 'EnglishZH.big', source: bigSource({ 'Data\\English\\generals.csf': csf({ 'OBJECT:Crusader': 'Crusader' }) }) },
    ]);
    const cat = await loadObjectCatalog(vfs);
    expect(cat.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(cat.playerTemplates).toHaveLength(4);
    expect(cat.text?.get('object:crusader')).toBe('Crusader');
    const { file } = buildUnits(cat);
    expect(file.units.find((u) => u.id === 'zh.AmericaTankCrusader')?.label).toBe('Crusader');
  });

  it('warns and goes label-less when the CSF is missing', async () => {
    const vfs = await buildVfs([{ name: 'a.big', source: bigSource({ 'Data\\INI\\Default\\Object.ini': 'Object DefaultThingTemplate\nEnd\n' }) }]);
    const cat = await loadObjectCatalog(vfs, 'German');
    expect(cat.text).toBeNull();
    expect(cat.diagnostics.map((d) => d.code)).toEqual(['missing-csf']);
    expect(cat.diagnostics[0]!.message).toContain('data/german/generals.csf');
  });
});
