// buildRuleset with stand-in mappers: file assembly, accounting, provenance, report, gate (plan sections 6.6, 6.7).
import { stableJson, validateProvenance, validateSkinUnmapped } from '@threat-command/packs';
import type { RulesKindV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { buildRuleset } from '../../src/rules/buildRuleset';
import type { RulesSource } from '../../src/rules/contracts';
import { rulesGateFailed } from '../../src/rules/report';
import { KINDS, completeMapper, domainTable, domainsOfSource, lazyMapper, mapperTable } from './fakeMappers';
import { DEFAULT_OBJECT, lineOf, load, loadObjects, lookup } from './source/helpers';

const generator = { name: 'gen-importer', version: '0.0.0-test' };

const TANK = [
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
  '    SubdualDamageCap = 5',
  '  End',
  '  Draw = W3DModelDraw Draw1',
  '    DefaultConditionState',
  '      Model = TankModel',
  '    End',
  '  End',
  'End',
  'ObjectReskin TankRed Tank',
  '  Draw = W3DModelDraw RedDraw',
  '    DefaultConditionState',
  '      Model = RedModel',
  '    End',
  '  End',
  'End',
  '',
].join('\n');

const WEAPON = 'Weapon Gun\n  AttackRange = 100\n  FireSound = Boom\n  ClipSize = 3\nEnd\nWeapon Gun2\n  AttackRange = 5\nEnd\n';

async function world(): Promise<RulesSource> {
  return loadObjects(TANK, { 'weapon.ini': WEAPON, 'upgrade.ini': 'Upgrade Laser\n  BuildCost = 100\nEnd\n', 'armor.ini': 'Armor TankArmor\n  Armor = DEFAULT 100%\nEnd\n' });
}

const domainsOf = domainsOfSource;

const build = (src: RulesSource, over: Partial<Parameters<typeof buildRuleset>[1]> = {}) =>
  // these tests pin the assembly at schema 1 (twelve files); the schema-2 assembly is covered in v2.test.ts
  buildRuleset(src, { text: null, modules: lookup, generator, domains: domainsOf(src), mappers: mapperTable(() => completeMapper(['BuildCost', 'KindOf'])), schema: 1, ...over });

describe('M2A buildRuleset', () => {
  it('M2A-B01 a complete mapper leaves no property unaccounted, and the gate passes', async () => {
    const r = build(await world());
    expect(r.report.totals.propertiesUnaccounted).toBe(0);
    expect(r.report.unaccounted).toEqual([]);
    expect(rulesGateFailed(r.report)).toBe(false);
  });

  it('M2A-B02 all twelve files are built, each with its schema and kind, entries sorted by id (UTF-16)', async () => {
    const r = build(await world());
    const kinds: RulesKindV0[] = ['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData'];
    expect([...r.files.keys()]).toEqual(kinds);
    for (const k of kinds) expect([r.files.get(k)!.schema, r.files.get(k)!.kind]).toEqual(['gen.rules/1', k]);
    expect(r.files.get('objects')!.entries.map((e) => e.id)).toEqual(['zh.Tank', 'zh.TankRed']);
    expect(r.files.get('weapons')!.entries.map((e) => e.id)).toEqual(['zh.Gun', 'zh.Gun2']);
    expect(r.files.get('upgrades')!.entries.map((e) => e.id)).toEqual(['zh.Laser', 'zh.Upgrade_Veterancy_ELITE', 'zh.Upgrade_Veterancy_HEROIC', 'zh.Upgrade_Veterancy_VETERAN']);
    expect(r.files.get('locomotors')!.entries).toEqual([]);
    const sorted = (ids: string[]): boolean => ids.every((id, i) => i === 0 || ids[i - 1]! < id);
    for (const f of r.files.values()) expect(sorted(f.entries.map((e) => e.id))).toBe(true);
  });

  it('M2A-B03 report totals: entries per file, dispositions summing to the property total, per-store breakdown', async () => {
    const src = await world();
    const r = build(src);
    const t = r.report.totals;
    expect([t.objects, t.weapons, t.armors, t.upgrades, t.sciences]).toEqual([2, 2, 1, 4, 0]);
    expect(t.propertiesTotal).toBe(src.properties.length);
    expect(t.propertiesNative + t.propertiesUnmapped + t.propertiesSkin + t.propertiesSuperseded).toBe(t.propertiesTotal);
    expect(t.propertiesNative).toBeGreaterThan(0);
    expect(t.propertiesSuperseded).toBeGreaterThan(0);
    expect(t.propertiesSkin).toBeGreaterThan(0);
    expect(r.report.byStore.map((s) => s.store)).toEqual(['armor', 'object', 'upgrade', 'weapon']);
    for (const s of r.report.byStore) expect(s.native + s.unmapped + s.skin + s.superseded).toBe(s.total);
    expect(r.report.byStore.reduce((n, s) => n + s.total, 0)).toBe(t.propertiesTotal);
    expect(r.report.generator).toEqual(generator);
    expect(r.report.schema).toBe('gen.rules-report/0');
  });

  it('M2A-B04 a mapper that never calls rest on a nested block leaves exactly those lines unaccounted, listed by file:line, and fails the gate', async () => {
    const src = await world();
    const r = build(src, { mappers: mapperTable(() => lazyMapper(['BuildCost', 'KindOf'])) });
    const file = 'Data\\INI\\object\\test.ini';
    const def = 'Data\\INI\\default\\object.ini';
    // Tank's ArmorSet (Conditions, DamageFX) and the default WeaponSet the weapon-less objects copy are looked at
    // but never handed to rest.
    expect(r.report.unaccounted).toEqual([
      { file: def, line: lineOf(DEFAULT_OBJECT, 'Conditions = None', 0), key: 'Conditions' },
      { file: def, line: lineOf(DEFAULT_OBJECT, 'Weapon = PRIMARY None'), key: 'Weapon' },
      { file, line: lineOf(TANK, 'Conditions = None'), key: 'Conditions' },
      { file, line: lineOf(TANK, 'DamageFX = TankDamageFX'), key: 'DamageFX' },
    ]);
    expect(r.report.totals.propertiesUnaccounted).toBe(4);
    expect(rulesGateFailed(r.report)).toBe(true);
  });

  it('M2A-B05 leftovers go to the skin file keyed by kind and id; the ruleset entry keeps only the rules side', async () => {
    const r = build(await world());
    expect(r.skinUnmapped.schema).toBe('gen.skin-unmapped/0');
    const tank = r.skinUnmapped.entries.find((e) => e.id === 'zh.Tank')!;
    expect(tank.kind).toBe('objects');
    expect(tank.entries).toContain('VoiceSelect TankSelect');
    expect(tank.entries).toContainEqual({ block: 'Draw W3DModelDraw Draw1', entries: [{ block: 'DefaultConditionState', entries: ['Model TankModel'] }] });
    expect(tank.entries).toContain('DamageFX TankDamageFX'); // from the ArmorSet cursor
    const red = r.skinUnmapped.entries.find((e) => e.id === 'zh.TankRed')!;
    expect(JSON.stringify(red.entries)).toContain('RedModel');
    const kindsThenIds = r.skinUnmapped.entries.map((e) => `${e.kind}/${e.id}`);
    expect(kindsThenIds).toEqual(['objects/zh.Tank', 'objects/zh.TankRed']);
    expect(validateSkinUnmapped(r.skinUnmapped).ok).toBe(true);
    expect(JSON.stringify(r.files.get('objects')!.entries)).not.toContain('TankModel');
  });

  it('M2A-B06 provenance: file, line span, copiedFrom, redefinitions and the components the mapper kept', async () => {
    const src = await world();
    const r = build(src);
    expect(r.provenance.schema).toBe('gen.provenance/0');
    const tank = r.provenance.entries.find((e) => e.id === 'zh.Tank')!;
    expect(tank).toMatchObject({ kind: 'objects', file: 'Data\\INI\\object\\test.ini', line: 1, endLine: lineOf(TANK, 'End', 4), copiedFrom: 'DefaultThingTemplate', redefinedAt: [] });
    // skin-domain draws are not components
    expect(tank.components.map((c) => `${c.key}:${c.sourceType}`)).toEqual([
      'ModuleTag_DefaultDestroyDie:DestroyDie', 'ModuleTag_DefaultAutoHealBehavior:AutoHealBehavior', 'ModuleTag_DefaultStealthUpdate:StealthUpdate', 'Body1:ActiveBody',
    ]);
    expect(tank.components.find((c) => c.key === 'Body1')).toMatchObject({ file: 'Data\\INI\\object\\test.ini', line: lineOf(TANK, 'Body = ActiveBody') });
    expect(r.provenance.entries.find((e) => e.id === 'zh.TankRed')!.copiedFrom).toBe('Tank');
    expect(r.provenance.entries.find((e) => e.id === 'zh.Gun')).toMatchObject({ kind: 'weapons', components: [], copiedFrom: null });
    const order = r.provenance.entries.map((e) => `${e.kind}/${e.id}`);
    // file-list order of the kinds (not alphabetical: weapons come before armors, armors before upgrades), then id
    expect(order).toEqual([
      'objects/zh.Tank', 'objects/zh.TankRed', 'weapons/zh.Gun', 'weapons/zh.Gun2', 'armors/zh.TankArmor',
      'upgrades/zh.Laser', 'upgrades/zh.Upgrade_Veterancy_ELITE', 'upgrades/zh.Upgrade_Veterancy_HEROIC', 'upgrades/zh.Upgrade_Veterancy_VETERAN',
    ]);
    expect(validateProvenance(r.provenance).ok).toBe(true);
    expect(r.provenance.entries).toHaveLength(src.entries.length);
  });

  it('M2A-B07 a reference the mapper could not resolve is recorded with the entry it came from', async () => {
    const mappers = mapperTable(() => (cur, ctx) => {
      if (cur.entry.name === 'Tank') ctx.unresolved('armorSets[0].armor', 'Missing');
      return completeMapper()(cur, ctx);
    });
    const r = build(await world(), { mappers });
    expect(r.report.unresolvedRefs).toEqual([{ kind: 'objects', id: 'zh.Tank', field: 'armorSets[0].armor', target: 'Missing' }]);
    expect(r.report.totals.refsUnresolved).toBe(1);
  });

  it('M2A-B08 the id index handed to mappers answers exact and case-insensitive questions', async () => {
    const seen: string[] = [];
    const mappers = mapperTable(() => (cur, ctx) => {
      if (cur.entry.name === 'Tank') {
        seen.push(String(ctx.ids.has('weapon', 'Gun')), String(ctx.ids.has('weapon', 'gun')), String(ctx.ids.caseInsensitive('weapon', 'GUN')), String(ctx.ids.has('armor', 'Gun')));
      }
      return completeMapper()(cur, ctx);
    });
    build(await world(), { mappers });
    expect(seen).toEqual(['true', 'false', 'Gun', 'false']);
  });

  it('M2A-B09 keys and block types missing from the domain table are counted once each and warned about', async () => {
    const src = await world();
    const full = domainsOf(src);
    const missing = domainTable(
      { ...Object.fromEntries(Object.entries(full).map(([k, v]) => [k, Object.keys(v.keys).filter((x) => x !== 'Geometry')])) },
      { ...Object.fromEntries(Object.entries(full).map(([k, v]) => [k, Object.keys(v.blocks).filter((x) => x !== 'UnitSpecificSounds')])) },
    );
    const r = build(src, { domains: missing });
    expect(r.report.totals.unknownKeys).toBe(2); // Geometry and UnitSpecificSounds, however many entries carry them
    expect(r.report.diagnostics.filter((d) => d.code === 'unknown-key').map((d) => d.message)).toEqual([
      expect.stringContaining('object key Geometry'),
      expect.stringContaining('object block UnitSpecificSounds'),
    ]);
    expect(build(src).report.totals.unknownKeys).toBe(0);
  });

  it('M2A-B10 module types the module map does not know are counted, and fail the gate', async () => {
    const src = await world();
    const limited = (zh: string) => (zh === 'StealthUpdate' ? undefined : lookup(zh));
    const r = build(src, { modules: limited });
    expect(r.report.totals.moduleTypesWithoutRow).toBe(1);
    expect(rulesGateFailed(r.report)).toBe(true);
    expect(build(src).report.totals.moduleTypesWithoutRow).toBe(0);
  });

  it('M2A-B11 resolver diagnostics and mapper diagnostics reach the report, with file and line appended', async () => {
    const src = await load({ 'weapon.ini': 'Weapon Gun\n  AttackRange = 1\nEnd\nWeapon Gun\n  AttackRange = 2\nEnd\n' });
    const mappers = mapperTable(() => (cur, ctx) => {
      ctx.diag({ severity: 'warning', code: 'mapper-says', message: `hello ${cur.entry.name}`, file: 'x.ini', line: 3 });
      return completeMapper()(cur, ctx);
    });
    const r = build(src, { mappers });
    const messages = r.report.diagnostics.map((d) => `${d.severity}:${d.code}:${d.message}`);
    expect(messages).toContain('warning:duplicate-definition:weapon Gun is defined again (first at Data\\INI\\weapon.ini:1); the later definition replaces it [Data\\INI\\weapon.ini:4]');
    expect(messages).toContain('warning:mapper-says:hello Gun [x.ini:3]');
    expect(r.report.totals.diagnosticsWarnings).toBeGreaterThanOrEqual(2);
  });

  it('M2A-B12 two builds of the same source are byte-identical once serialised', async () => {
    const src = await world();
    const a = build(src);
    const b = build(src);
    const text = (r: ReturnType<typeof build>): string => stableJson([...r.files.values(), r.skinUnmapped, r.provenance, r.report]);
    expect(text(a)).toBe(text(b));
    expect(text(a).length).toBeGreaterThan(1000);
  });

  it('M2A-B13 an empty source builds twelve empty files and a clean report', () => {
    const empty: RulesSource = { entries: [], properties: [], superseded: [], diagnostics: [] };
    const r = buildRuleset(empty, { text: null, modules: lookup, generator, domains: domainTable({}), mappers: mapperTable(() => completeMapper()), schema: 1 });
    expect(r.files.size).toBe(12);
    expect([...r.files.values()].every((f) => f.entries.length === 0)).toBe(true);
    expect(r.report.totals.propertiesTotal).toBe(0);
    expect(rulesGateFailed(r.report)).toBe(false);
  });

  it('M5C-B15 at schema 2 an empty source builds thirteen files: the twelve of schema 1 and `crates`, each tagged gen.rules/2', () => {
    const empty: RulesSource = { entries: [], properties: [], superseded: [], diagnostics: [] };
    const r = buildRuleset(empty, { text: null, modules: lookup, generator, domains: domainTable({}), mappers: mapperTable(() => completeMapper()), schema: 2 });
    expect(r.files.size).toBe(KINDS.length);
    expect([...r.files.keys()]).toEqual(['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData', 'crates']);
    expect([...r.files.values()].map((f) => f.schema)).toEqual(Array(13).fill('gen.rules/2'));
  });

  it('M5C-B16 a CrateData entry is built only at schema 2: schema 1 leaves it out of the files', async () => {
    const src = await load({ 'crate.ini': 'CrateData C\n  CreationChance = 1.0\nEnd\n' });
    expect(src.entries.map((e) => `${e.kind}:${e.name}`)).toContain('crateData:C');
    expect(build(src, { schema: 1 }).files.has('crates' as never)).toBe(false);
    expect(build(src, { schema: 2 }).files.get('crates')!.entries.map((e) => e.id)).toEqual(['zh.C']);
  });

  it('M2A-B14 lines the resolver superseded are accounted by the build, so the default template can be overridden freely', async () => {
    const src = await loadObjects('Object Plain\n  BuildCost = 1\n  BuildTime = 2\n  Side = X\n  KindOf = A\n  Geometry = BOX\nEnd\n');
    expect(src.superseded.length).toBeGreaterThan(4);
    const r = build(src, { mappers: mapperTable(() => completeMapper(['BuildCost', 'BuildTime', 'Side', 'KindOf', 'Geometry'])) });
    expect(r.report.totals.propertiesUnaccounted).toBe(0);
    expect(r.report.totals.propertiesSuperseded).toBeGreaterThanOrEqual(5);
  });
});
