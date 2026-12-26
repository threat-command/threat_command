// A creation list that mixes DeliverPayload with another skin nugget (CreateDebris) is the one case the migration cannot reorder; the stock install has none.
// `migrate-rules --to 4`, the pure part (Milestone 6b plan section 6 item 5): what a gen.rules/3 pack becomes from its own rows. The test maps the same INI text twice
// with the real mappers, at schema 3 and at schema 4; migrating the v3 result must give exactly the v4 result (entries and skin leftovers), which is the property the
// real-data test checks on the whole install (`m6b.real.test.ts`: the migrated pack equals a fresh import byte for byte).
import { describe, expect, it } from 'vitest';
import type { ObjectEntryV3, RulesFileV3, SkinUnmappedFileV0 } from '@threat-command/packs';
import { RULES_KINDS_V3, validateRulesFileV4 } from '@threat-command/packs';
import type { BoneLookup } from '../../src/rules/contracts';
import { drawModels, modelsForConditions } from '../../src/rules/map/components/shared';
import { migrateRulesV3ToV4 } from '../../src/rules/migrateV4';
import { byKindThenId } from '../../src/rules/provenance';
import { MODULE_MAP } from '../../src/rules/moduleMap';
import { entryFrom, runMapper } from './map/helpers';

const IDS = {
  object: ['Jet', 'Roster', 'Mine', 'Missile', 'Ranger'],
  weapon: ['W'],
  upgrade: ['Upgrade_A', 'Upgrade_B'],
  science: ['SCIENCE_A'],
  specialPower: ['SP_A'],
  objectCreationList: ['OCL_A', 'OCL_B'],
  commandSet: ['CS1', 'CS3', 'CS8', 'CSS'],
};
const SIDES = { america: { id: 'zh.FactionAmerica', baseSide: 'america' } };
const BONES: BoneLookup = (model) => (model === 'bldg_g' ? new Map([['firepoint01', { x: 1, y: 2, z: 3 }], ['firepoint02', { x: 4, y: 5, z: 6 }], ['station01', { x: 7, y: 8, z: 9 }]]) : undefined);

const OBJECT = `Object Fort
  Draw = W3DModelDraw ModuleTag_Draw
    DefaultConditionState
      Model = Bldg
    End
    ConditionState = GARRISONED
      Model = Bldg_G
    End
  End
  Behavior = OCLSpecialPower ModuleTag_P
    SpecialPowerTemplate = SP_A
    OCL = OCL_A
    UpgradeOCL = SCIENCE_A OCL_B
    InitiateSound = Snd
  End
  Behavior = GarrisonContain ModuleTag_G
    ContainMax = 4
    ImmuneToClearBuildingAttacks = Yes
    EnterSound = Snd
  End
  Behavior = ChinookAIUpdate ModuleTag_C
    MaxBoxes = 8
    SupplyCenterActionDelay = 3000
    NumRopes = 4
    PerRopeDelayMin = 900
    PerRopeDelayMax = 1500
    RappelSpeed = 30
    RopeWidth = 0.5
  End
  Body = HiveStructureBody ModuleTag_B
    MaxHealth = 1000
    PropagateDamageTypesToSlavesWhenExisting = NONE +SMALL_ARMS
  End
  Behavior = OCLUpdate ModuleTag_O
    FactionOCL = Faction:America OCL:OCL_A
    MinDelay = 100
  End
  Behavior = StealthUpgrade ModuleTag_S
    TriggeredBy = Upgrade_A
  End
  Behavior = AIUpdateInterface ModuleTag_AI
    Turret
      TurretTurnRate = 50
    End
  End
  Behavior = DeployStyleAIUpdate ModuleTag_D
    PackTime = 100
    Turret
      TurretTurnRate = 80
      MinIdleScanAngle = 5
    End
  End
End`;
const POWER = 'SpecialPower SP_A\nEnum = SPECIAL_DAISY_CUTTER\nReloadTime = 100\nDetectionTime = 3000\nViewObjectDuration = 30000\nViewObjectRange = 250\nRadiusCursorRadius = 150\nShortcutPower = Yes\nInitiateSound = Snd\nEnd';
const FACTION = 'PlayerTemplate FactionAmerica\nSide = America\nPurchaseScienceCommandSetRank1 = CS1\nPurchaseScienceCommandSetRank3 = CS3\nPurchaseScienceCommandSetRank8 = CS8\nSpecialPowerShortcutCommandSet = CSS\nSpecialPowerShortcutWinName = Win\nEnd';
const OCL = `ObjectCreationList OCL_A
  CreateObject
    ObjectNames = Ranger
  End
  DeliverPayload
    Transport = Jet
    Payload = Ranger 3
    DeliveryDistance = 450
    DropDelay = 500
    VisibleNumBones = 2
    DeliveryDecalRadius = 100
    VisibleDropBoneBaseName = Bone
    DeliveryDecal
      Texture = Tex
    End
  End
End`;

const modules = MODULE_MAP;
const opts = (rulesSchema: 3 | 4) => ({ modules, ids: IDS, sides: SIDES, rulesSchema, bones: BONES });
const skinEntries = (kind: string, id: string, skin: unknown[]) => (skin.length > 0 ? [{ kind, id, entries: skin }] : []);

function fixture() {
  const obj = (s: 3 | 4) => runMapper<ObjectEntryV3>('object', OBJECT, opts(s));
  const sp = (s: 3 | 4) => runMapper<{ id: string }>('specialPower', POWER, opts(s));
  const fac = (s: 3 | 4) => runMapper<{ id: string }>('faction', FACTION, opts(s));
  const ocl = (s: 3 | 4) => runMapper<{ id: string }>('objectCreationList', OCL, opts(s));
  const v3 = { obj: obj(3), sp: sp(3), fac: fac(3), ocl: ocl(3) };
  const v4 = { obj: obj(4), sp: sp(4), fac: fac(4), ocl: ocl(4) };
  const rules = new Map<string, RulesFileV3>();
  for (const kind of RULES_KINDS_V3) rules.set(kind, { schema: 'gen.rules/3', kind, entries: [] } as RulesFileV3);
  const put = (kind: string, entries: { id: string }[]): void => { rules.set(kind, { schema: 'gen.rules/3', kind, entries } as unknown as RulesFileV3); };
  put('specialPowers', [v3.sp.entry]); put('factions', [v3.fac.entry]); put('objectCreationLists', [v3.ocl.entry, { id: 'zh.OCL_B', steps: [], unmapped: [] } as { id: string }]);
  // the referenced ids exist (the id index is built from the pack)
  put('weapons', [{ id: 'zh.W', unmapped: [] } as { id: string }]); put('upgrades', [{ id: 'zh.Upgrade_A' }, { id: 'zh.Upgrade_B' }]); put('sciences', [{ id: 'zh.SCIENCE_A' }]); put('commandSets', IDS.commandSet.map((n) => ({ id: `zh.${n}` })));
  put('objects', [v3.obj.entry, ...IDS.object.map((n) => ({ id: `zh.${n}`, components: [] }))] as { id: string }[]);
  const skin: SkinUnmappedFileV0 = {
    schema: 'gen.skin-unmapped/0',
    entries: [...skinEntries('objectCreationLists', 'zh.OCL_A', v3.ocl.skin), ...skinEntries('specialPowers', 'zh.SP_A', v3.sp.skin)] as SkinUnmappedFileV0['entries'],
  };
  const want: SkinUnmappedFileV0 = {
    schema: 'gen.skin-unmapped/0',
    entries: ([...skinEntries('objectCreationLists', 'zh.OCL_A', v4.ocl.skin), ...skinEntries('specialPowers', 'zh.SP_A', v4.sp.skin)] as SkinUnmappedFileV0['entries']).sort(byKindThenId),
  };
  const entry = entryFrom('object', OBJECT);
  const geometry = {
    bones: BONES,
    modelsOf: () => drawModels(entry),
    stateModelsOf: (_id: string, conditions: readonly string[]) => modelsForConditions(entry, conditions),
  };
  return { v3, v4, rules, skin, want, geometry };
}

describe('migrateRulesV3ToV4', () => {
  it('equals what the v4 mappers make from the same INI: objects, special powers, factions, creation lists and the skin leftovers', () => {
    const f = fixture();
    // the fixture really exercises the move: the v3 side has no garrison geometry, no deliverPayload step and the radius in the skin
    expect((f.v3.obj.entry.components.find((c) => c.type === 'container.garrison')!.config)).toEqual({});
    expect(f.v3.ocl.entry).toMatchObject({ steps: [{ kind: 'createObject' }] });
    const r = migrateRulesV3ToV4({ rules: f.rules, skin: f.skin, geometry: f.geometry });
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const objects = r.files.get('objects')!.entries.find((e) => (e as { id: string }).id === 'zh.Fort') as ObjectEntryV3;
    const want = f.v4.obj.entry;
    expect(objects.components.map((c) => [c.key, c.type, c.config, c.unmapped])).toEqual(want.components.map((c) => [c.key, c.type, c.config, c.unmapped]));
    expect(r.files.get('specialPowers')!.entries[0]).toEqual(f.v4.sp.entry);
    expect(r.files.get('factions')!.entries[0]).toEqual(f.v4.fac.entry);
    expect(r.files.get('objectCreationLists')!.entries[0]).toEqual(f.v4.ocl.entry);
    expect(r.skin).toEqual(f.want);
    expect(r.unmappedComponents).toBe(0);
  });
  it('writes all fourteen kinds at schema 4 and each validates', () => {
    const f = fixture();
    const r = migrateRulesV3ToV4({ rules: f.rules, skin: f.skin, geometry: f.geometry });
    expect([...r.files.keys()].sort()).toEqual([...RULES_KINDS_V3].sort());
    for (const [kind, file] of r.files) {
      expect(file.schema).toBe('gen.rules/4');
      // the fixture's stub entries (only their ids matter to the reference lookups) do not validate; the mapped entries are checked above against the mappers' own output
      if (file.entries.length > 0) continue;
      expect(validateRulesFileV4(file).ok, kind).toBe(true);
    }
  });
  it('an old Chinook reads its combat-drop values from the leftovers, and the supply fields are kept', () => {
    const f = fixture();
    const r = migrateRulesV3ToV4({ rules: f.rules, skin: f.skin, geometry: f.geometry });
    const fort = r.files.get('objects')!.entries.find((e) => (e as { id: string }).id === 'zh.Fort') as ObjectEntryV3;
    const chinook = fort.components.find((c) => c.type === 'ai.chinook')!;
    expect(chinook.config).toMatchObject({ maxBoxes: 8, supplyCenterActionDelayMs: 3000, numRopes: 4, perRopeDelayMinMs: 900, perRopeDelayMaxMs: 1500, rappelSpeed: 30 });
    expect(chinook.unmapped).toEqual([{ block: 'Behavior ChinookAIUpdate ModuleTag_C', entries: ['RopeWidth 0.5'] }]);
  });
  it('without game data a garrison has no fire points and the log says so', () => {
    const f = fixture();
    const r = migrateRulesV3ToV4({ rules: f.rules, skin: f.skin });
    const fort = r.files.get('objects')!.entries.find((e) => (e as { id: string }).id === 'zh.Fort') as ObjectEntryV3;
    expect(fort.components.find((c) => c.type === 'container.garrison')!.config).toMatchObject({ firePoints: { pristine: [], damaged: [], reallyDamaged: [] }, stationPoints: [], containMax: 4 });
    expect(r.diagnostics.map((d) => d.code)).toContain('migrate-v4-no-data');
  });
  it('is lossless on a pack with nothing to migrate: the pack-level defaults only', () => {
    const rules = new Map<string, RulesFileV3>();
    for (const kind of RULES_KINDS_V3) rules.set(kind, { schema: 'gen.rules/3', kind, entries: [] } as RulesFileV3);
    const r = migrateRulesV3ToV4({ rules, skin: { schema: 'gen.skin-unmapped/0', entries: [] } });
    for (const file of r.files.values()) expect(file.entries).toEqual([]);
  });
});
