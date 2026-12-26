// Cursors: what a mapper may read, and what each read does to the ledger.
import { describe, expect, it } from 'vitest';
import { createCursor } from '../../src/rules/cursor';
import { createLedger } from '../../src/rules/ledger';
import type { EntryCursor, ResolvedEntry, RulesSource } from '../../src/rules/contracts';
import { DEFAULT_OBJECT, entryOf, loadObjects, lookup } from './source/helpers';

const OBJECT = [
  'Object Tank',
  '  KindOf = VEHICLE',
  '  BuildCost = 500',
  '  VoiceSelect = TankSelect',
  '  ArmorSet',
  '    Conditions = None',
  '    Armor = TankArmor',
  '    DamageFX = TankDamageFX',
  '  End',
  '  Body = ActiveBody Body1',
  '    MaxHealth = 480.0',
  '    InitialHealth = 400.0',
  '    SubdualDamageCap = 5',
  '  End',
  '  Draw = W3DModelDraw Draw1',
  '    DefaultConditionState',
  '      Model = TankModel',
  '    End',
  '  End',
  'End',
  '',
].join('\n');

async function setup(): Promise<{ src: RulesSource; entry: ResolvedEntry; cur: EntryCursor; ledger: ReturnType<typeof createLedger> }> {
  const src = await loadObjects(OBJECT);
  const entry = entryOf(src, 'object', 'Tank');
  const ledger = createLedger();
  return { src, entry, cur: createCursor(entry, ledger, lookup), ledger };
}

const unaccountedKeys = (src: RulesSource, ledger: ReturnType<typeof createLedger>): string[] => {
  // only lines of this entry's own file; the default template's lines are other entries' business here
  return ledger.summary(src).unaccounted.filter((p) => p.file.endsWith('test.ini')).map((p) => p.key);
};
const domain = (k: string): 'rules' | 'skin' => (/^(voice|damagefx|unitspecificsounds|defaultconditionstate|model)/i.test(k) ? 'skin' : 'rules');

describe('M2A cursors', () => {
  it('M2A-C01 take returns the effective field case-insensitively and marks only that line native', async () => {
    const { src, cur, ledger } = await setup();
    expect(cur.take('buildcost')?.values).toEqual(['500']);
    expect(cur.take('NoSuchKey')).toBeUndefined();
    expect(ledger.summary(src).by.native).toBe(1);
  });

  it('M2A-C02 takeAll returns every effective occurrence in order and marks them all', async () => {
    const src = await loadObjects('Object A\n  Locomotor = SET_NORMAL A\n  Behavior = AIUpdateInterface AI\n  End\n  Locomotor = SET_NORMAL B\n  Locomotor = SET_WANDER C\nEnd\n');
    const ledger = createLedger();
    const cur = createCursor(entryOf(src, 'object', 'A'), ledger, lookup);
    // the first Locomotor came before any AI module: an error, and the keyed merge replaced it with the later SET_NORMAL
    expect(cur.takeAll('Locomotor').map((f) => f.values.join(' '))).toEqual(['SET_NORMAL B', 'SET_WANDER C']);
    expect(ledger.summary(src).by.native).toBe(2);
  });

  it('M2A-C03 rest returns every untaken field and block verbatim, routed by domain, and marks them unmapped or skin', async () => {
    const { src, cur, ledger } = await setup();
    cur.take('KindOf');
    cur.take('BuildCost');
    const rest = cur.rest(domain);
    // the entry is the default template plus the object's own lines, so default fields and blocks are here too
    expect(rest.rules).toEqual([
      'BuildTime 1', 'Side Civilian', 'Geometry SPHERE',
      { block: 'WeaponSet', entries: ['Conditions None', 'Weapon PRIMARY None'] },
      { block: 'ArmorSet', entries: ['Conditions None', 'Armor TankArmor', 'DamageFX TankDamageFX'] },
    ]);
    expect(rest.skin).toEqual(['VoiceSelect TankSelect', { block: 'UnitSpecificSounds', entries: ['WeaponUpgradeSound NoSound'] }]);
    const by = ledger.summary(src).by;
    expect(by.native).toBe(2);
    expect(by.unmapped).toBe(3 + 2 + 3); // BuildTime, Side, Geometry + 2 WeaponSet lines + 3 ArmorSet lines (DamageFX is skin in the set but the whole block is rules here)
    expect(by.skin).toBe(2); // VoiceSelect and the UnitSpecificSounds line
  });

  it('M2A-C04 blocks() claims the child blocks: rest of the parent leaves them out, and their own take/rest account for their lines', async () => {
    const { src, cur, ledger } = await setup();
    const sets = cur.blocks('ArmorSet');
    expect(sets).toHaveLength(1);
    expect(sets[0]!.header).toEqual(['ArmorSet']);
    cur.rest(domain); // does not include the claimed ArmorSet
    expect(unaccountedKeys(src, ledger)).toEqual(['Conditions', 'Armor', 'DamageFX', 'MaxHealth', 'InitialHealth', 'SubdualDamageCap', 'Model']);
    expect(sets[0]!.take('Armor')?.values).toEqual(['TankArmor']);
    const rest = sets[0]!.rest(domain);
    expect(rest.rules).toEqual(['Conditions None']);
    expect(rest.skin).toEqual(['DamageFX TankDamageFX']);
    expect(unaccountedKeys(src, ledger)).toEqual(['MaxHealth', 'InitialHealth', 'SubdualDamageCap', 'Model']); // modules are not part of rest
  });

  it('M2A-C05 asking for the same block type twice returns the same cursors', async () => {
    const { cur } = await setup();
    const a = cur.blocks('ArmorSet');
    const b = cur.blocks('armorset');
    expect(b).toEqual(a);
    expect(b[0]).toBe(a[0]);
  });

  it('M2A-C06 a nested block comes out of rest verbatim, header first, children in file order', async () => {
    const { cur } = await setup();
    const rest = cur.rest(() => 'rules');
    const armor = rest.rules.find((e) => typeof e !== 'string' && e.block === 'ArmorSet');
    expect(armor).toEqual({ block: 'ArmorSet', entries: ['Conditions None', 'Armor TankArmor', 'DamageFX TankDamageFX'] });
  });

  it('M2A-C07 module() returns the named fields natively and the rest as one verbatim block, marked unmapped for a rules module', async () => {
    const { src, entry, cur, ledger } = await setup();
    const body = entry.modules.find((m) => m.zh === 'ActiveBody')!;
    const { taken, unmapped } = cur.module(body, ['maxhealth', 'InitialHealth']);
    expect(taken.map((f) => `${f.key}=${f.values[0]}`)).toEqual(['MaxHealth=480.0', 'InitialHealth=400.0']);
    expect(unmapped).toEqual([{ block: 'Body ActiveBody Body1', entries: ['SubdualDamageCap 5'] }]);
    const s = ledger.summary(src);
    expect(s.by).toMatchObject({ native: 2, unmapped: 1 });
  });

  it('M2A-C08 a module with nothing left returns no block when it is a rules module', async () => {
    const { entry, cur } = await setup();
    const body = entry.modules.find((m) => m.zh === 'ActiveBody')!;
    expect(cur.module(body, ['MaxHealth', 'InitialHealth', 'SubdualDamageCap']).unmapped).toEqual([]);
  });

  it('M2A-C09 a skin-domain module comes back whole, header included, nested blocks verbatim, every line marked skin', async () => {
    const { src, entry, cur, ledger } = await setup();
    const draw = entry.modules.find((m) => m.zh === 'W3DModelDraw')!;
    const { taken, unmapped } = cur.module(draw, []);
    expect(taken).toEqual([]);
    expect(unmapped).toEqual([{ block: 'Draw W3DModelDraw Draw1', entries: [{ block: 'DefaultConditionState', entries: ['Model TankModel'] }] }]);
    expect(ledger.summary(src).by.skin).toBe(1);
  });

  it('M2A-C10 modules the object inherits from the default template are readable through module() too', async () => {
    const { entry, cur } = await setup();
    const heal = entry.modules.find((m) => m.zh === 'AutoHealBehavior')!;
    expect(heal.inherited).toBe(true);
    expect(cur.module(heal, []).unmapped).toEqual([{ block: 'Behavior AutoHealBehavior ModuleTag_DefaultAutoHealBehavior', entries: ['HealingAmount 10'] }]);
    expect(cur.module(entry.modules.find((m) => m.zh === 'DestroyDie')!, []).unmapped).toEqual([]); // an empty rules module has nothing to keep
    expect(DEFAULT_OBJECT).toContain('ModuleTag_DefaultAutoHealBehavior');
  });

  it('M2A-C11 header of an entry cursor is its kind and name', async () => {
    const { cur } = await setup();
    expect(cur.header).toEqual(['object', 'Tank']);
    expect(cur.entry.name).toBe('Tank');
  });
});
