// One named test per object-resolution rule of plan sections 3.2 and 8.1. Every fixture is a few lines of
// hand-written INI over a synthetic module map; nothing here comes from the game.
import { describe, expect, it } from 'vitest';
import { DEFAULT_OBJECT, codes, entryOf, errorCodes, fieldValues, isSuperseded, lineOf, loadObjects, moduleTags, moduleTypes } from './helpers';

const DEFAULTS = ['InactiveBody', 'DestroyDie', 'AutoHealBehavior', 'StealthUpdate', 'W3DDefaultDraw'];

describe('M2A object resolution: default template copy and module clearing', () => {
  it('M2A-R01 an object that declares no modules keeps every module of DefaultThingTemplate, flagged as inherited', async () => {
    const src = await loadObjects('Object Plain\nEnd\n');
    const e = entryOf(src, 'object', 'Plain');
    expect(moduleTypes(e)).toEqual(DEFAULTS);
    expect(e.modules.every((m) => m.inherited)).toBe(true);
    expect(e.copiedFrom).toBe('DefaultThingTemplate');
    expect(src.entries.map((x) => x.name)).not.toContain('DefaultThingTemplate');
  });

  it('M2A-R02 an own Body removes the copied InactiveBody and nothing else', async () => {
    const src = await loadObjects('Object Tank\n  Body = ActiveBody ModuleTag_Body\n    MaxHealth = 100\n  End\nEnd\n');
    const e = entryOf(src, 'object', 'Tank');
    expect(moduleTypes(e)).toEqual(['DestroyDie', 'AutoHealBehavior', 'StealthUpdate', 'ActiveBody', 'W3DDefaultDraw']);
    expect(e.modules.find((m) => m.zh === 'ActiveBody')?.inherited).toBe(false);
    expect(errorCodes(src)).toEqual([]);
  });

  it('M2A-R03 a die-interface module removes DestroyDie; an update-only module does not', async () => {
    const keep = 'KindOf = VEHICLE\n  IsTrainable = Yes\n';
    const update = await loadObjects(`Object A\n  ${keep}  Behavior = FlammableUpdate T1\n  End\nEnd\n`);
    expect(moduleTypes(entryOf(update, 'object', 'A'))).toEqual([...DEFAULTS.slice(0, 4), 'FlammableUpdate', 'W3DDefaultDraw']);
    const die = await loadObjects(`Object B\n  ${keep}  Behavior = SlowDeathBehavior T1\n  End\nEnd\n`);
    expect(moduleTypes(entryOf(die, 'object', 'B'))).toEqual(['InactiveBody', 'AutoHealBehavior', 'StealthUpdate', 'SlowDeathBehavior', 'W3DDefaultDraw']);
  });

  it('M2A-R04 the inheritable AutoHeal survives on a trainable object and goes on a non-trainable one when a mask overlaps', async () => {
    const trainable = await loadObjects('Object T\n  IsTrainable = Yes\n  Behavior = FlammableUpdate T1\n  End\nEnd\n');
    expect(moduleTypes(entryOf(trainable, 'object', 'T'))).toContain('AutoHealBehavior');
    const plain = await loadObjects('Object P\n  Behavior = FlammableUpdate T1\n  End\nEnd\n');
    expect(moduleTypes(entryOf(plain, 'object', 'P'))).not.toContain('AutoHealBehavior');
    const noOverlap = await loadObjects('Object N\n  Behavior = CreateAtBirth T1\n  End\nEnd\n');
    expect(moduleTypes(entryOf(noOverlap, 'object', 'N'))).toContain('AutoHealBehavior');
  });

  it('M2A-R05 IsTrainable counts only when it comes before the module (the replay reads the template as parsed so far)', async () => {
    const before = await loadObjects('Object B\n  IsTrainable = Yes\n  Behavior = FlammableUpdate T1\n  End\nEnd\n');
    const after = await loadObjects('Object A\n  Behavior = FlammableUpdate T1\n  End\n  IsTrainable = Yes\nEnd\n');
    expect(moduleTypes(entryOf(before, 'object', 'B'))).toContain('AutoHealBehavior');
    expect(moduleTypes(entryOf(after, 'object', 'A'))).not.toContain('AutoHealBehavior');
  });

  it('M2A-R06 the overrideable Stealth is replaced by the same type', async () => {
    const src = await loadObjects('Object S\n  KindOf = VEHICLE\n  Behavior = StealthUpdate OwnStealth\n    StealthDelay = 500\n  End\nEnd\n');
    const e = entryOf(src, 'object', 'S');
    expect(e.modules.filter((m) => m.zh === 'StealthUpdate').map((m) => m.tag)).toEqual(['OwnStealth']);
  });

  it.each(['STRUCTURE', 'AIRCRAFT VEHICLE', 'BRIDGE', 'BOAT INFANTRY'])('M2A-R07 the overrideable Stealth is dropped for immune KindOf %s', async (kinds) => {
    const src = await loadObjects(`Object I\n  KindOf = ${kinds}\n  Behavior = FlammableUpdate T1\n  End\nEnd\n`);
    expect(moduleTypes(entryOf(src, 'object', 'I'))).not.toContain('StealthUpdate');
  });

  it('M2A-R08 the overrideable Stealth is dropped for an object that is none of VEHICLE, INFANTRY, PORTABLE_STRUCTURE, SCORE', async () => {
    const src = await loadObjects('Object X\n  KindOf = SELECTABLE\n  Behavior = FlammableUpdate T1\n  End\nEnd\n');
    expect(moduleTypes(entryOf(src, 'object', 'X'))).not.toContain('StealthUpdate');
  });

  it.each(['VEHICLE', 'INFANTRY', 'PORTABLE_STRUCTURE', 'SCORE'])('M2A-R09 the overrideable Stealth is kept for candidate KindOf %s when a different update module overlaps', async (kind) => {
    const src = await loadObjects(`Object K\n  KindOf = ${kind}\n  Behavior = FlammableUpdate T1\n  End\nEnd\n`);
    expect(moduleTypes(entryOf(src, 'object', 'K'))).toContain('StealthUpdate');
  });

  it('M2A-R10 a second AI module replaces the first, copied or not, and takes its Locomotor lines with it', async () => {
    const text = [
      'Object Plane',
      '  Behavior = AIUpdateInterface AI_1',
      '  End',
      '  Locomotor = SET_NORMAL LocoA',
      '  Behavior = JetAIUpdate AI_2',
      '  End',
      '  Locomotor = SET_NORMAL LocoB',
      'End',
      '',
    ].join('\n');
    const src = await loadObjects(text);
    const e = entryOf(src, 'object', 'Plane');
    expect(e.modules.filter((m) => m.slot === 'behavior').map((m) => m.tag)).toContain('AI_2');
    expect(moduleTags(e)).not.toContain('AI_1');
    expect(fieldValues(e, 'Locomotor')).toEqual([['SET_NORMAL', 'LocoB']]);
    expect(errorCodes(src)).toEqual([]);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'LocoA'))).toBe(true);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'AIUpdateInterface'))).toBe(false); // the block line holds no property
  });

  it('M2A-R11 Locomotor is keyed by its set: different sets coexist, a repeated set is an error, no AI module is an error', async () => {
    const ok = await loadObjects('Object V\n  Behavior = AIUpdateInterface AI\n  End\n  Locomotor = SET_NORMAL A\n  Locomotor = SET_WANDER B\nEnd\n');
    expect(fieldValues(entryOf(ok, 'object', 'V'), 'Locomotor')).toEqual([['SET_NORMAL', 'A'], ['SET_WANDER', 'B']]);
    const again = await loadObjects('Object V\n  Behavior = AIUpdateInterface AI\n  End\n  Locomotor = SET_NORMAL A\n  Locomotor = SET_NORMAL B\nEnd\n');
    expect(errorCodes(again)).toEqual(['locomotor-set-redefined']);
    const none = await loadObjects('Object V\n  Locomotor = SET_NORMAL A\nEnd\n');
    expect(errorCodes(none)).toEqual(['locomotor-without-ai']);
  });

  it('M2A-R12 the first own WeaponSet / ArmorSet clears the copied one; later own sets append', async () => {
    const none = await loadObjects('Object N\nEnd\n');
    const nb = entryOf(none, 'object', 'N').blocks.map((b) => b.node.type);
    expect(nb).toEqual(['WeaponSet', 'ArmorSet', 'UnitSpecificSounds']);

    const text = [
      'Object Gun',
      '  WeaponSet',
      '    Conditions = None',
      '    Weapon = PRIMARY Cannon',
      '  End',
      '  WeaponSet',
      '    Conditions = PLAYER_UPGRADE',
      '    Weapon = PRIMARY BigCannon',
      '  End',
      '  ArmorSet',
      '    Conditions = None',
      '    Armor = TankArmor',
      '  End',
      'End',
      '',
    ].join('\n');
    const src = await loadObjects(text);
    const e = entryOf(src, 'object', 'Gun');
    expect(e.blocks.filter((b) => b.node.type === 'WeaponSet')).toHaveLength(2);
    expect(e.blocks.filter((b) => b.node.type === 'ArmorSet')).toHaveLength(1);
    expect(e.blocks.filter((b) => b.node.type === 'WeaponSet').map((b) => b.node.entries.length)).toEqual([2, 2]);
    // the default template's own lines are superseded for this object
    expect(isSuperseded(src, 'default/object.ini', lineOf(DEFAULT_OBJECT, 'Weapon = PRIMARY None'))).toBe(true);
    expect(isSuperseded(src, 'default/object.ini', lineOf(DEFAULT_OBJECT, 'Armor = NoArmor'))).toBe(true);
  });

  it('M2A-R13 UnitSpecificSounds is replaced as a whole by the next one', async () => {
    const src = await loadObjects('Object U\n  UnitSpecificSounds\n    VoiceA = SoundA\n  End\nEnd\n');
    const e = entryOf(src, 'object', 'U');
    const sounds = e.blocks.filter((b) => b.node.type === 'UnitSpecificSounds');
    expect(sounds).toHaveLength(1);
    expect(sounds[0]!.node.entries.map((x) => (x.kind === 'field' ? x.key : x.type))).toEqual(['VoiceA']);
  });

  it('M2A-R14 Prerequisites blocks append across two blocks', async () => {
    const src = await loadObjects('Object P\n  Prerequisites\n    Object = A\n  End\n  Prerequisites\n    Science = B\n  End\nEnd\n');
    const pre = entryOf(src, 'object', 'P').blocks.filter((b) => b.node.type === 'Prerequisites');
    expect(pre.map((b) => (b.node.entries[0] as { key: string }).key)).toEqual(['Object', 'Science']);
  });
});

describe('M2A object resolution: reskins', () => {
  const base = [
    'Object Tank',
    '  BuildCost = 500',
    '  KindOf = VEHICLE',
    '  Body = ActiveBody B',
    '  End',
    '  Draw = W3DModelDraw D1',
    '  End',
    '  WeaponSet',
    '    Conditions = None',
    '    Weapon = PRIMARY Cannon',
    '  End',
    'End',
  ].join('\n');

  it('M2A-R15 a reskin resolves from its parent, not from DefaultThingTemplate', async () => {
    const src = await loadObjects(`${base}\nObjectReskin TankRed Tank\nEnd\n`);
    const red = entryOf(src, 'object', 'TankRed');
    expect(fieldValues(red, 'BuildCost')).toEqual([['500']]);
    expect(red.copiedFrom).toBe('Tank');
    expect(moduleTypes(red)).toEqual(moduleTypes(entryOf(src, 'object', 'Tank')));
    expect(red.blocks.filter((b) => b.node.type === 'WeaponSet')).toHaveLength(1);
    expect(red.modules.every((m) => m.inherited)).toBe(true);
  });

  it('M2A-R16 a reskin replaces the parent draws only when it declares a Draw', async () => {
    const src = await loadObjects(`${base}\nObjectReskin TankRed Tank\n  Draw = W3DModelDraw RedDraw\n  End\nEnd\nObjectReskin TankBlue Tank\n  Draw = W3DModelDraw B1\n  End\n  Draw = W3DModelDraw B2\n  End\nEnd\n`);
    const draws = (name: string): string[] => entryOf(src, 'object', name).modules.filter((m) => m.slot === 'draw').map((m) => m.tag);
    expect(draws('Tank')).toEqual(['D1']);
    expect(draws('TankRed')).toEqual(['RedDraw']);
    expect(draws('TankBlue')).toEqual(['B1', 'B2']);
    expect(moduleTypes(entryOf(src, 'object', 'TankRed')).filter((t) => t !== 'W3DModelDraw')).toEqual(['DestroyDie', 'AutoHealBehavior', 'StealthUpdate', 'ActiveBody'].filter((t) => moduleTypes(entryOf(src, 'object', 'Tank')).includes(t)));
  });

  it('M2A-R17 a reskin of a reskin copies the first reskin as it stands', async () => {
    const src = await loadObjects(`${base}\nObjectReskin Red Tank\n  Draw = W3DModelDraw RedDraw\n  End\nEnd\nObjectReskin DarkRed Red\nEnd\n`);
    const dark = entryOf(src, 'object', 'DarkRed');
    expect(dark.modules.filter((m) => m.slot === 'draw').map((m) => m.tag)).toEqual(['RedDraw']);
    expect(dark.copiedFrom).toBe('Red');
  });

  it('M2A-R18 a reskin defined before its parent is an error (the game needs the parent to exist)', async () => {
    const src = await loadObjects(`ObjectReskin Early Tank\nEnd\n${base}\n`);
    expect(errorCodes(src)).toEqual(['reskin-order']);
  });

  it('M2A-R19 fields outside the reskin table are ignored with a warning and listed as superseded', async () => {
    const text = `${base}\nObjectReskin R Tank\n  BuildCost = 1\n  Geometry = BOX\nEnd\n`;
    const src = await loadObjects(text);
    const r = entryOf(src, 'object', 'R');
    expect(fieldValues(r, 'BuildCost')).toEqual([['500']]);
    expect(fieldValues(r, 'Geometry')).toEqual([['BOX']]);
    expect(codes(src)).toEqual(['reskin-field-ignored']);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'BuildCost = 1'))).toBe(true);
  });
});

describe('M2A object resolution: fields', () => {
  it('M2A-R20 for a repeated key the last occurrence wins and every loser is superseded', async () => {
    const text = 'Object C\n  BuildCost = 100\n  BuildCost = 250\nEnd\n';
    const src = await loadObjects(text);
    const e = entryOf(src, 'object', 'C');
    expect(fieldValues(e, 'BuildCost')).toEqual([['250']]);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'BuildCost = 100'))).toBe(true);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'BuildCost = 250'))).toBe(false);
    // the default template's BuildCost is overridden too
    expect(isSuperseded(src, 'default/object.ini', lineOf(DEFAULT_OBJECT, 'BuildCost'))).toBe(true);
  });

  it('M2A-R21 a field the object does not set comes from the default template', async () => {
    const src = await loadObjects('Object D\nEnd\n');
    expect(fieldValues(entryOf(src, 'object', 'D'), 'BuildTime')).toEqual([['1']]);
    expect(fieldValues(entryOf(src, 'object', 'D'), 'Side')).toEqual([['Civilian']]);
  });

  it('M2A-R22 KindOf: a plain list replaces, +X/-X modify, and replaced lines are superseded', async () => {
    const text = 'Object K\n  KindOf = A B\n  KindOf = C D\n  KindOf = +E -C\nEnd\n';
    const src = await loadObjects(text);
    const e = entryOf(src, 'object', 'K');
    expect(fieldValues(e, 'KindOf')).toEqual([['C', 'D'], ['+E', '-C']]);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'KindOf = A B'))).toBe(true);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'KindOf = C D'))).toBe(false);
    expect(isSuperseded(src, 'default/object.ini', lineOf(DEFAULT_OBJECT, 'KindOf = NONE'))).toBe(true);
    // a modifier line keeps the line it modifies
    const mod = await loadObjects('Object M\n  KindOf = A\n  KindOf = +B\nEnd\n');
    expect(fieldValues(entryOf(mod, 'object', 'M'), 'KindOf')).toEqual([['A'], ['+B']]);
  });

  it('M2A-R23 every field line of every loaded block is listed once as a property, default template included', async () => {
    const text = 'Object P\n  BuildCost = 1\n  Body = ActiveBody B\n    MaxHealth = 5\n  End\nEnd\n';
    const src = await loadObjects(text);
    const keys = src.properties.map((p) => `${p.store}:${p.key}`);
    expect(keys.filter((k) => k === 'object:BuildCost')).toHaveLength(2); // default's and P's
    expect(keys).toContain('object:MaxHealth');
    expect(keys).toContain('object:HealingAmount'); // inside the default's InheritableModule
    const ids = src.properties.map((p) => `${p.file}:${p.line}`);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('M2A object resolution: AddModule, RemoveModule, ReplaceModule, errors', () => {
  const withTwo = [
    'Object M',
    '  KindOf = VEHICLE',
    '  Behavior = FlammableUpdate OldTag',
    '    Delay = 1',
    '  End',
    '  Behavior = CreateAtBirth BirthTag',
    '  End',
  ];
  const obj = (...extra: string[]): string => [...withTwo, ...extra, 'End', ''].join('\n');

  it('M2A-R24 RemoveModule removes a module by tag and supersedes its lines', async () => {
    const text = obj('  RemoveModule BirthTag');
    const src = await loadObjects(text);
    expect(moduleTags(entryOf(src, 'object', 'M'))).not.toContain('BirthTag');
    expect(moduleTags(entryOf(src, 'object', 'M'))).toContain('OldTag');
    expect(errorCodes(src)).toEqual([]);
    const missing = await loadObjects(obj('  RemoveModule NoSuchTag'));
    expect(errorCodes(missing)).toEqual(['remove-module-missing']);
  });

  it('M2A-R25 AddModule adds modules through the same clearing as a plain declaration', async () => {
    const src = await loadObjects(obj('  AddModule', '    Behavior = SlowDeathBehavior Added', '    End', '  End'));
    const e = entryOf(src, 'object', 'M');
    expect(moduleTags(e)).toContain('Added');
    expect(moduleTypes(e)).not.toContain('DestroyDie'); // SlowDeath has the die interface
  });

  it('M2A-R26 ReplaceModule swaps the module of that tag for one of the same type under a new tag', async () => {
    const text = obj('  ReplaceModule OldTag', '    Behavior = FlammableUpdate NewTag', '      Delay = 2', '    End', '  End');
    const src = await loadObjects(text);
    const e = entryOf(src, 'object', 'M');
    expect(moduleTags(e)).toContain('NewTag');
    expect(moduleTags(e)).not.toContain('OldTag');
    expect(errorCodes(src)).toEqual([]);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'Delay = 1'))).toBe(true);
  });

  it('M2A-R27 ReplaceModule errors: unknown tag, a different type, the same tag', async () => {
    const missing = await loadObjects(obj('  ReplaceModule Nope', '    Behavior = FlammableUpdate X', '    End', '  End'));
    expect(errorCodes(missing)).toEqual(['replace-module-missing']);
    const otherType = await loadObjects(obj('  ReplaceModule OldTag', '    Behavior = CreateAtBirth X', '    End', '  End'));
    expect(errorCodes(otherType)).toEqual(['replace-module-type']);
    const sameTag = await loadObjects(obj('  ReplaceModule OldTag', '    Behavior = FlammableUpdate OldTag', '    End', '  End'));
    expect(errorCodes(sameTag)).toEqual(['replace-module-tag']);
  });

  it('M2A-R28 a module type without a row in the module map is an error, and the module is kept', async () => {
    const src = await loadObjects('Object W\n  Behavior = MysteryBehavior Tag1\n    Foo = 1\n  End\nEnd\n');
    expect(errorCodes(src)).toEqual(['module-without-row']);
    expect(moduleTypes(entryOf(src, 'object', 'W'))).toContain('MysteryBehavior');
  });

  it('M2A-R29 a Body must be a body module and a Behavior must not be', async () => {
    const asBehavior = await loadObjects('Object W\n  Behavior = ActiveBody Tag1\n  End\nEnd\n');
    expect(errorCodes(asBehavior)).toEqual(['module-slot-mismatch']);
    const asBody = await loadObjects('Object W\n  Body = FlammableUpdate Tag1\n  End\nEnd\n');
    expect(errorCodes(asBody)).toEqual(['module-slot-mismatch']);
  });

  it('M2A-R30 a module tag used twice in one object is an error', async () => {
    const src = await loadObjects('Object W\n  Behavior = FlammableUpdate Same\n  End\n  Behavior = CreateAtBirth Same\n  End\nEnd\n');
    expect(errorCodes(src)).toEqual(['duplicate-module-tag']);
  });

  it('M2A-R31 a second Object with the same name replaces the first with a warning and supersedes its lines', async () => {
    const text = 'Object Twin\n  BuildCost = 1\nEnd\nObject Twin\n  BuildCost = 2\nEnd\n';
    const src = await loadObjects(text);
    expect(src.entries.filter((e) => e.name === 'Twin')).toHaveLength(1);
    expect(fieldValues(entryOf(src, 'object', 'Twin'), 'BuildCost')).toEqual([['2']]);
    expect(entryOf(src, 'object', 'Twin').redefinedAt).toHaveLength(1);
    expect(codes(src)).toEqual(['duplicate-object']);
    expect(isSuperseded(src, 'object/test.ini', lineOf(text, 'BuildCost = 1'))).toBe(true);
  });

  it('M2A-R32 the entries come out sorted by kind then name, with the default template left out', async () => {
    const src = await loadObjects('Object Zed\nEnd\nObject Alpha\nEnd\nObject alpha2\nEnd\n');
    expect(src.entries.filter((e) => e.kind === 'object').map((e) => e.name)).toEqual(['Alpha', 'Zed', 'alpha2']); // UTF-16 order: capitals first
    expect(src.entries.map((e) => e.kind)).toEqual(['object', 'object', 'object', 'upgrade', 'upgrade', 'upgrade']); // objects before the built-in upgrades
  });
});
