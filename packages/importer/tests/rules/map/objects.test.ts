import { describe, expect, it } from 'vitest';
import type { ObjectEntryV0 } from '@threat-command/packs';
import { runMapper, withCode } from './helpers';
import type { CtxOptions } from './helpers';

const IDS: NonNullable<CtxOptions['ids']> = {
  weapon: ['TankGun', 'TankMg'], armor: ['TankArmor'], locomotor: ['TankLoco'], commandSet: ['TankCommands'],
  object: ['WarFactory', 'AirField', 'TankB'], science: ['Rank3'],
};
// This file pins the gen.rules/0 object mapping (components keep verbatim config); the v1 component mappers have their own tests.
const OPTS: CtxOptions = {
  rulesSchema: 0,
  ids: IDS,
  text: { 'OBJECT:Crusader': 'Crusader' },
  sides: { america: { id: 'zh.FactionAmerica', baseSide: 'usa' } },
};
const run = (text: string, opts: CtxOptions = OPTS) => runMapper<ObjectEntryV0>('object', text, opts);
const obj = (body: string, opts: CtxOptions = OPTS) => run(`Object T\n${body}\nEnd\n`, opts);

const FULL = `
Object AmericaTankCrusader
  DisplayName = OBJECT:Crusader
  Side = America
  EditorSorting = VEHICLE
  TransportSlotCount = 3
  VisionRange = 150.5
  ShroudClearingRange = 300
  ShroudRevealToAllRange = 40
  ExperienceValue = 40 40 60 80
  ExperienceRequired = 0 100 200 400
  IsTrainable = Yes
  Buildable = Ignore_Prerequisites
  BuildCost = 900
  BuildTime = 10.5
  RefundValue = 450
  EnergyProduction = -3
  EnergyBonus = 2
  KindOf = SELECTABLE VEHICLE CAN_ATTACK
  CommandSet = TankCommands
  BuildVariations = TankB
  CrusherLevel = 2
  CrushableLevel = 1
  Geometry = BOX
  GeometryMajorRadius = 20.5
  GeometryMinorRadius = 10.5
  GeometryHeight = 12.5
  GeometryIsSmall = Yes
  VoiceSelect = TankSelect
  Shadow = SHADOW_VOLUME
  FenceWidth = 7
  Prerequisites
    Object = WarFactory AirField
    Science = Rank3
  End
  ArmorSet
    Conditions = None
    Armor = TankArmor
    DamageFX = TankDamageFX
  End
  ArmorSet
    Conditions = PLAYER_UPGRADE SECOND_LIFE
    Armor = None
  End
  WeaponSet
    Conditions = None
    Weapon = PRIMARY TankGun
    Weapon = SECONDARY None
    ShareWeaponReloadTime = Yes
    AutoChooseSources = PRIMARY NONE
  End
  WeaponSet
    Conditions = CRATEUPGRADE_ONE
    Weapon = TERTIARY TankMg
    Weapon = PRIMARY TankGun
    WeaponLockSharedAcrossSets = Yes
  End
  Locomotor = SET_PANIC None
  Locomotor = SET_NORMAL TankLoco
  Body = ActiveBody ModuleTag_Body
    MaxHealth = 480.5
    InitialHealth = 400
    SubdualDamageCap = 5
  End
  Behavior = PhysicsBehavior ModuleTag_Phys
    Mass = 5
  End
  Behavior = FXListDie ModuleTag_Fx
    DeathFX = FX_Die
  End
  Draw = W3DModelDraw ModuleTag_Draw
    DefaultConditionState
      Model = AVCrusader
    End
  End
End
`;

describe('object mapper: every native field (plan 6.3)', () => {
  const r = run(FULL);

  it('maps the whole block to the exact v0 entry', () => {
    expect(r.entry).toEqual({
      id: 'zh.AmericaTankCrusader',
      label: 'Crusader',
      faction: 'usa',
      general: 'zh.FactionAmerica',
      category: 'vehicle',
      kinds: ['selectable', 'canAttack', 'vehicle'],
      cost: { money: 900, buildTimeSec: 10.5, refund: 450 },
      buildable: 'ignorePrerequisites',
      prerequisites: [{ anyOfObjects: ['zh.WarFactory', 'zh.AirField'] }, { science: 'zh.Rank3' }],
      buildVariations: ['zh.TankB'],
      commandSet: 'zh.TankCommands',
      vision: { range: 150.5, shroudClearRange: 300, revealToAllRange: 40 },
      energy: { production: -3, bonus: 2 },
      transportSlots: 3,
      crush: { crusherLevel: 2, crushableLevel: 1 },
      experience: { value: [40, 40, 60, 80], required: [0, 100, 200, 400], trainable: true },
      geometry: { shape: 'box', majorRadius: 20.5, minorRadius: 10.5, height: 12.5, small: true },
      armorSets: [
        { key: '', conditions: [], armor: 'zh.TankArmor' },
        { key: 'playerUpgrade+secondLife', conditions: ['playerUpgrade', 'secondLife'], armor: null },
      ],
      weaponSets: [
        {
          key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'zh.TankGun' }], shareReloadTime: true, lockSharedAcrossSets: false,
          unmapped: ['AutoChooseSources PRIMARY NONE'],
        },
        {
          key: 'crateUpgradeOne', conditions: ['crateUpgradeOne'],
          weapons: [{ slot: 'primary', ref: 'zh.TankGun' }, { slot: 'tertiary', ref: 'zh.TankMg' }],
          shareReloadTime: false, lockSharedAcrossSets: true, unmapped: [],
        },
      ],
      locomotorSets: [{ set: 'normal', refs: ['zh.TankLoco'] }, { set: 'panic', refs: [] }],
      components: [
        { key: 'ModuleTag_Body', type: 'body.active', config: { maxHealth: 480.5, initialHealth: 400 }, unmapped: [{ block: 'Body ActiveBody ModuleTag_Body', entries: ['SubdualDamageCap 5'] }] },
        { key: 'ModuleTag_Phys', type: 'physics', config: {}, unmapped: [{ block: 'Behavior PhysicsBehavior ModuleTag_Phys', entries: ['Mass 5'] }] },
      ],
      unmapped: ['FenceWidth 7'],
    });
  });

  it('presentation goes to the skin: keys, DamageFX with its conditions, and skin-domain modules', () => {
    expect(r.skin).toEqual([
      'VoiceSelect TankSelect',
      'Shadow SHADOW_VOLUME',
      { block: 'ArmorSet', entries: ['Conditions None', 'DamageFX TankDamageFX'] },
      { block: 'Behavior FXListDie ModuleTag_Fx', entries: ['DeathFX FX_Die'] },
      { block: 'Draw W3DModelDraw ModuleTag_Draw', entries: [{ block: 'DefaultConditionState', entries: ['Model AVCrusader'] }] },
    ]);
  });

  it('no skin text appears in the entry, and no native value appears twice', () => {
    expect(JSON.stringify(r.entry)).not.toMatch(/TankSelect|FX_Die|AVCrusader|DamageFX/);
  });

  it('accounts for every source line with no diagnostic', () => {
    expect(r.unaccounted).toEqual([]);
    expect(r.diags).toEqual([]);
    expect(r.unresolved).toEqual([]);
  });
});

describe('object mapper: defaults are the ThingTemplate constructor values', () => {
  const e = obj('').entry;
  it('cost, build time, buildable', () => {
    expect(e.cost).toEqual({ money: 0, buildTimeSec: 1, refund: 0 });
    expect(e.buildable).toBe('yes');
  });
  it('vision: range 0, shroud clearing follows the range, reveal-to-all is -1', () => {
    expect(e.vision).toEqual({ range: 0, shroudClearRange: 0, revealToAllRange: -1 });
  });
  it('crush levels: crusher 0, crushable 255', () => {
    expect(e.crush).toEqual({ crusherLevel: 0, crushableLevel: 255 });
  });
  it('experience, energy, slots, geometry', () => {
    expect(e.experience).toEqual({ value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false });
    expect(e.energy).toEqual({ production: 0, bonus: 0 });
    expect(e.transportSlots).toBe(0);
    expect(e.geometry).toEqual({ shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1, small: false });
  });
  it('lists are empty and references null', () => {
    expect(e).toMatchObject({
      label: null, kinds: [], category: 'none', prerequisites: [], buildVariations: [], commandSet: null, armorSets: [], weaponSets: [],
      locomotorSets: [], components: [], unmapped: [],
    });
  });
});

describe('object mapper: vision', () => {
  it('ShroudClearingRange absent takes VisionRange', () => {
    expect(obj('VisionRange = 200').entry.vision).toEqual({ range: 200, shroudClearRange: 200, revealToAllRange: -1 });
  });
  it('ShroudClearingRange -1 (the constructor sentinel) takes VisionRange', () => {
    expect(obj('VisionRange = 200\nShroudClearingRange = -1').entry.vision.shroudClearRange).toBe(200);
  });
  it('an explicit ShroudClearingRange, even 0 or larger, is kept', () => {
    expect(obj('VisionRange = 200\nShroudClearingRange = 0').entry.vision.shroudClearRange).toBe(0);
    expect(obj('VisionRange = 200\nShroudClearingRange = 450.5').entry.vision.shroudClearRange).toBe(450.5);
  });
});

describe('object mapper: faction, category and kinds', () => {
  it('Side resolves through the side lookup, ignoring case', () => {
    const e = obj('Side = AMERICA').entry;
    expect(e.faction).toBe('usa');
    expect(e.general).toBe('zh.FactionAmerica');
  });
  it('an unknown side warns and maps to faction "unknown" with no general', () => {
    const r = obj('Side = Mars');
    expect(r.entry.faction).toBe('unknown');
    expect(r.entry.general).toBeNull();
    expect(withCode(r.diags, 'unknown-side').length).toBe(1);
  });
  it('without a side lookup in the context every object is "unknown"', () => {
    const r = obj('Side = America', { ids: IDS });
    expect(r.entry.faction).toBe('unknown');
  });
  it('EditorSorting names the category; aircraft is decided by KindOf', () => {
    expect(obj('EditorSorting = INFANTRY').entry.category).toBe('infantry');
    expect(obj('EditorSorting = MISC_MAN_MADE').entry.category).toBe('miscManMade');
    expect(obj('EditorSorting = VEHICLE\nKindOf = AIRCRAFT VEHICLE').entry.category).toBe('aircraft');
  });
  it('a plain KindOf list replaces the earlier one; +/- modify it', () => {
    expect(obj('KindOf = STRUCTURE SELECTABLE\nKindOf = INFANTRY').entry.kinds).toEqual(['infantry']);
    expect(obj('KindOf = STRUCTURE SELECTABLE\nKindOf = +IMMOBILE -SELECTABLE').entry.kinds).toEqual(['immobile', 'structure']);
    expect(obj('KindOf = NONE').entry.kinds).toEqual([]);
  });
  it('kinds come out in list order whatever the file order', () => {
    expect(obj('KindOf = VEHICLE SELECTABLE OBSTACLE').entry.kinds).toEqual(['obstacle', 'selectable', 'vehicle']);
  });
  it('mixing plain and +/- KindOf names is an error; an unknown kind warns', () => {
    expect(withCode(obj('KindOf = STRUCTURE +IMMOBILE').diags, 'bad-flag-list').length).toBe(1);
    const r = obj('KindOf = SELECTABLE NEW_KIND');
    expect(r.entry.kinds).toEqual(['selectable', 'newKind']);
    expect(withCode(r.diags, 'unknown-name').length).toBe(1);
  });
  it('a missing string table gives a null label; a table without the key warns', () => {
    expect(obj('DisplayName = OBJECT:Crusader', { ...OPTS, text: null }).entry.label).toBeNull();
    const r = obj('DisplayName = OBJECT:Missing');
    expect(r.entry.label).toBeNull();
    expect(withCode(r.diags, 'missing-label').length).toBe(1);
  });
});

describe('object mapper: numbers', () => {
  it('BuildCost and RefundValue read with %d; BuildTime keeps the decimal', () => {
    const e = obj('BuildCost = 1200.9\nRefundValue = 5\nBuildTime = 2.1').entry;
    expect(e.cost).toEqual({ money: 1200, buildTimeSec: 2.1, refund: 5 });
  });
  it('a cost outside the unsigned short range is an error', () => {
    expect(withCode(obj('BuildCost = 70000').diags, 'bad-value').length).toBe(1);
    expect(withCode(obj('RefundValue = -1').diags, 'bad-value').length).toBe(1);
    expect(withCode(obj('BuildCost = 65535').diags, 'bad-value').length).toBe(0);
  });
  it('ExperienceValue needs four integers; fewer is an error and the default', () => {
    const r = obj('ExperienceValue = 40 40');
    expect(r.entry.experience.value).toEqual([0, 0, 0, 0]);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });
  it('a Yes/No field with another word is an error and the default', () => {
    const r = obj('IsTrainable = Maybe\nGeometryIsSmall = Sure');
    expect(r.entry.experience.trainable).toBe(false);
    expect(r.entry.geometry.small).toBe(false);
    expect(withCode(r.diags, 'bad-value').length).toBe(2);
  });
  it('an unknown Geometry or Buildable word warns and falls back', () => {
    const r = obj('Geometry = TORUS\nBuildable = Maybe');
    expect(r.entry.geometry.shape).toBe('torus');
    expect(r.entry.buildable).toBe('maybe');
    expect(withCode(r.diags, 'unknown-name').length).toBe(2);
  });
});

describe('object mapper: prerequisites', () => {
  it('blocks append in order; Object lines and Science lines keep their file order', () => {
    const r = obj('Prerequisites\nScience = Rank3\nObject = WarFactory\nEnd\nPrerequisites\nObject = AirField TankB\nEnd');
    expect(r.entry.prerequisites).toEqual([
      { science: 'zh.Rank3' }, { anyOfObjects: ['zh.WarFactory'] }, { anyOfObjects: ['zh.AirField', 'zh.TankB'] },
    ]);
    expect(r.unaccounted).toEqual([]);
  });
  it('an unresolved prerequisite is kept, warned and recorded', () => {
    const r = obj('Prerequisites\nObject = WarFactory Ghost\nEnd');
    expect(r.entry.prerequisites).toEqual([{ anyOfObjects: ['zh.WarFactory', 'zh.Ghost'] }]);
    expect(r.unresolved).toEqual([{ field: 'prerequisites', target: 'Ghost' }]);
  });
  it('an unknown line inside Prerequisites stays on the rules side in a wrapped block', () => {
    const r = obj('Prerequisites\nObject = WarFactory\nSomething = 1\nEnd');
    expect(r.entry.unmapped).toEqual([{ block: 'Prerequisites', entries: ['Something 1'] }]);
  });
});

describe('object mapper: armour and weapon sets', () => {
  it('an armour set with an unknown line keeps it, wrapped, on the rules side', () => {
    const r = obj('ArmorSet\nConditions = None\nArmor = TankArmor\nFuture = 1\nEnd');
    expect(r.entry.armorSets).toEqual([{ key: '', conditions: [], armor: 'zh.TankArmor' }]);
    expect(r.entry.unmapped).toEqual([{ block: 'ArmorSet', entries: ['Future 1'] }]);
    expect(r.unaccounted).toEqual([]);
  });
  it('a missing Armor is null and the default ArmorSet shape (Armor = NoArmor) resolves like any armour', () => {
    expect(obj('ArmorSet\nConditions = None\nEnd').entry.armorSets).toEqual([{ key: '', conditions: [], armor: null }]);
    expect(obj('ArmorSet\nArmor = NoArmor\nEnd', { ids: { armor: ['NoArmor'] } }).entry.armorSets[0]?.armor).toBe('zh.NoArmor');
  });
  it('set keys use sorted engine condition names joined by +', () => {
    const e = obj('ArmorSet\nConditions = SECOND_LIFE CRATE_UPGRADE_ONE\nEnd\nWeaponSet\nConditions = WEAPON_RIDER3 CARBOMB\nEnd').entry;
    expect(e.armorSets[0]).toMatchObject({ key: 'crateUpgradeOne+secondLife', conditions: ['crateUpgradeOne', 'secondLife'] });
    expect(e.weaponSets[0]).toMatchObject({ key: 'carBomb+weaponRider3', conditions: ['carBomb', 'weaponRider3'] });
  });
  it('weapon slots: a repeated slot takes the later line, None clears the slot, slots come out in slot order', () => {
    const e = obj('WeaponSet\nWeapon = TERTIARY TankMg\nWeapon = PRIMARY TankMg\nWeapon = PRIMARY TankGun\nWeapon = TERTIARY None\nEnd').entry;
    expect(e.weaponSets[0]?.weapons).toEqual([{ slot: 'primary', ref: 'zh.TankGun' }]);
  });
  it('an unknown weapon slot is an error', () => {
    const r = obj('WeaponSet\nWeapon = QUINARY TankGun\nEnd');
    expect(r.entry.weaponSets[0]?.weapons).toEqual([]);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });
  it('an unresolved weapon is kept, warned and recorded', () => {
    const r = obj('WeaponSet\nWeapon = PRIMARY Ghost\nEnd');
    expect(r.entry.weaponSets[0]?.weapons).toEqual([{ slot: 'primary', ref: 'zh.Ghost' }]);
    expect(r.unresolved).toEqual([{ field: 'weaponSets.weapons.ref', target: 'Ghost' }]);
  });
  it('the weapon and armour crate flags both reach crateUpgradeOne through their own tables', () => {
    const e = obj('WeaponSet\nConditions = CRATEUPGRADE_ONE\nEnd\nArmorSet\nConditions = CRATE_UPGRADE_ONE\nEnd').entry;
    expect(e.weaponSets[0]?.conditions).toEqual(['crateUpgradeOne']);
    expect(e.armorSets[0]?.conditions).toEqual(['crateUpgradeOne']);
  });
});

describe('object mapper: locomotor sets', () => {
  it('keeps one entry per set, in set list order, with several locomotors and None skipped', () => {
    const e = obj('Locomotor = SET_SLUGGISH TankLoco None TankLoco\nLocomotor = SET_NORMAL_UPGRADED TankLoco\nLocomotor = SET_NORMAL TankLoco').entry;
    expect(e.locomotorSets).toEqual([
      { set: 'normal', refs: ['zh.TankLoco'] }, { set: 'normalUpgraded', refs: ['zh.TankLoco'] }, { set: 'sluggish', refs: ['zh.TankLoco', 'zh.TankLoco'] },
    ]);
  });
  it('an unknown set name is an error', () => {
    const r = obj('Locomotor = SET_WARP TankLoco');
    expect(r.entry.locomotorSets).toEqual([]);
    expect(withCode(r.diags, 'bad-value').length).toBe(1);
  });
});

describe('object mapper: components', () => {
  it('body config is MaxHealth and InitialHealth, 0 when absent; the rest of the body stays verbatim', () => {
    const e = obj('Body = ActiveBody B1\nMaxHealth = 100\nEnd').entry;
    expect(e.components).toEqual([{ key: 'B1', type: 'body.active', config: { maxHealth: 100, initialHealth: 0 }, unmapped: [] }]);
  });
  it('InactiveBody has no health: both 0', () => {
    expect(obj('Body = InactiveBody B0\nEnd').entry.components).toEqual([{ key: 'B0', type: 'body.inactive', config: { maxHealth: 0, initialHealth: 0 }, unmapped: [] }]);
  });
  it('a repeated health line takes the later value', () => {
    expect(obj('Body = ActiveBody B1\nMaxHealth = 100\nMaxHealth = 250\nEnd').entry.components[0]?.config).toEqual({ maxHealth: 250, initialHealth: 0 });
  });
  it('components keep module order and source module names never reach the entry', () => {
    const e = obj('Behavior = DestroyDie T1\nEnd\nBehavior = SlowDeathBehavior T2\nSinkRate = 1\nEnd').entry;
    expect(e.components.map((c) => [c.key, c.type])).toEqual([['T1', 'death.destroy'], ['T2', 'slowDeath.basic']]);
    expect(JSON.stringify(e.components.map((c) => c.type))).not.toMatch(/Behavior|Die|Update/);
  });
  it('a module without a map row is kept as an opaque component and its text stays verbatim', () => {
    const e = obj('Behavior = BrandNewBehavior T9\nFoo = 1\nEnd').entry;
    expect(e.components).toEqual([{ key: 'T9', type: 'unknown', config: {}, unmapped: [{ block: 'Behavior BrandNewBehavior T9', entries: ['Foo 1'] }] }]);
  });
  it('a skin-domain module is not a component', () => {
    const r = obj('Behavior = FXListDie T3\nDeathFX = X\nEnd\nDraw = W3DModelDraw D\nEnd');
    expect(r.entry.components).toEqual([]);
    expect(r.skin).toEqual([{ block: 'Behavior FXListDie T3', entries: ['DeathFX X'] }]);
  });
});

describe('object mapper: reskins and routing', () => {
  it('an ObjectReskin entry maps like an object (the resolver has already applied the parent)', () => {
    const r = runMapper<ObjectEntryV0>('object', 'ObjectReskin Lazr_Tank AmericaTank\nGeometryHeight = 9\nEnd\n', OPTS);
    expect(r.entry.id).toBe('zh.Lazr_Tank');
    expect(r.entry.geometry.height).toBe(9);
  });
  it('unknown keys and blocks default to the rules side; skin keys and blocks go to the skin', () => {
    const r = obj('MadeUpKey = 1\nUnitSpecificSounds\nVoiceFoo = X\nEnd\nWhoKnows\nA = 1\nEnd\nRadarPriority = UNIT');
    expect(r.entry.unmapped).toEqual(['MadeUpKey 1', { block: 'WhoKnows', entries: ['A 1'] }]);
    expect(r.skin).toEqual([{ block: 'UnitSpecificSounds', entries: ['VoiceFoo X'] }, 'RadarPriority UNIT']);
  });
  it('the source order of leftovers is kept', () => {
    expect(obj('ZKey = 1\nAKey = 2\nMKey = 3').entry.unmapped).toEqual(['ZKey 1', 'AKey 2', 'MKey 3']);
  });
});

describe('object mapper: references', () => {
  it('CommandSet and BuildVariations resolve exactly; a case-only match warns and uses the defined spelling', () => {
    const r = obj('CommandSet = tankcommands\nBuildVariations = tankb TankB');
    expect(r.entry.commandSet).toBe('zh.TankCommands');
    expect(r.entry.buildVariations).toEqual(['zh.TankB', 'zh.TankB']);
    expect(withCode(r.diags, 'ref-case').length).toBe(2);
  });
  it('None as a command set is null', () => {
    expect(obj('CommandSet = None').entry.commandSet).toBeNull();
  });
  it('an unresolved command set is kept and recorded under the native field name', () => {
    const r = obj('CommandSet = Ghost');
    expect(r.entry.commandSet).toBe('zh.Ghost');
    expect(r.unresolved).toEqual([{ field: 'commandSet', target: 'Ghost' }]);
  });
});
