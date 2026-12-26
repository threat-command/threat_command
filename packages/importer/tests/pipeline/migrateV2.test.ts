// `threat-command migrate-rules --to 2` (Milestone 5 plan section 7 item 6, acceptance WP-C 2): a gen.rules/1 pack converts to exactly
// the files a fresh gen.rules/2 import writes, dock and container geometry, ranks and crates needing the install; without
// the install they are null / empty with a warning. Synthetic data with hand-typed numbers; the real-data twin is
// tests/realdata/econ.real.test.ts.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stableJson } from '@threat-command/packs';
import type { CrateEntryV2, GameDataEntryV2, ObjectCreationListEntryV2, ObjectEntryV2, RulesFileV0, RulesFileV2 } from '@threat-command/packs';
import { afterAll, describe, expect, it } from 'vitest';
import { UsageError, main, parseMigrateArgs, runMigrate } from '../../src/cli';
import { buildRuleset } from '../../src/rules/buildRuleset';
import type { BoneLookup } from '../../src/rules/contracts';
import { V1_KINDS, migrateRulesV1ToV2 } from '../../src/rules/migrateV2';
import { boneModelsByObject } from '../../src/rules/bones';
import { moduleRow } from '../../src/rules/moduleMap';
import { byKindThenId } from '../../src/rules/provenance';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { DEFAULT_OBJECT, iniVfs } from '../rules/source/helpers';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (name: string): string => {
  const d = mkdtempSync(join(tmpdir(), name));
  dirs.push(d);
  return d;
};

const WORLD: Readonly<Record<string, string>> = {
  'default/object.ini': DEFAULT_OBJECT,
  'gamedata.ini': 'GameData\n  Gravity = -64\n  BuildSpeed = 2.0\n  SellPercentage = 40%\n  ValuePerSupplyBox = 75\nEnd\n',
  'rank.ini': 'Rank 1\n  RankName = INI:RankLevel1\n  SkillPointsNeeded = 0\n  SciencesGranted = SCIENCE_Rank1\n  SciencePurchasePointsGranted = 1\nEnd\nRank 2\n  SkillPointsNeeded = 800\n  SciencePurchasePointsGranted = 2\nEnd\n',
  'science.ini': 'Science SCIENCE_Rank1\n  IsGrantable = No\nEnd\n',
  'crate.ini': 'CrateData TankCrate\n  CreationChance = 0.75\n  VeterancyLevel = ELITE\n  KilledByType = VEHICLE\n  CrateObject = Tank 0.75\n  CrateObject = Depot 0.25\n  OwnedByMaker = Yes\nEnd\n',
  'objectcreationlist.ini': [
    'ObjectCreationList OCL_Boom',
    '  CreateObject',
    '    ObjectNames = Tank',
    '    Count = 2',
    '    Disposition = SEND_IT_FLYING LIKE_EXISTING',
    '    DispositionIntensity = 3',
    '    Offset = X:1 Y:2 Z:3',
    '    ParticleSystem = Smoke',
    '  End',
    '  CreateDebris',
    '    ModelNames = Chunk',
    '    Mass = 5',
    '  End',
    '  FireWeapon',
    '    Weapon = Gun',
    '  End',
    'End',
  ].join('\n') + '\n',
  'weapon.ini': 'Weapon Gun\n  AttackRange = 100\nEnd\n',
  'object/units.ini': [
    'Object Depot',
    '  KindOf = STRUCTURE',
    '  FactoryExitWidth = 20',
    '  MaxSimultaneousOfType = 2',
    '  Draw = W3DModelDraw ModuleTag_Draw',
    '    DefaultConditionState',
    '      Model = TestDock',
    '    End',
    '  End',
    '  Behavior = ProductionUpdate ModuleTag_P',
    '    NumDoorAnimations = 1',
    '    DoorOpeningTime = 2000',
    '    QuantityModifier = Tank 2',
    '  End',
    '  Behavior = SupplyCenterDockUpdate ModuleTag_D',
    '    NumberApproachPositions = 2',
    '  End',
    'End',
    'Object Tank',
    '  KindOf = VEHICLE',
    '  Behavior = TransportContain ModuleTag_T',
    '    Slots = 4',
    '    ExitDelay = 100',
    '    ExitBone = Hatch',
    '    ScatterNearbyOnExit = No',
    '  End',
    'End',
  ].join('\n') + '\n',
};

/** A model with the dock bones the depot reads and the hatch the tank's exit uses. */
const BONES: BoneLookup = (model) =>
  model === 'testdock'
    ? new Map([
      ['dockstart', { x: 1, y: 2, z: 3 }], ['dockaction', { x: 4, y: 5, z: 6 }], ['dockend', { x: 7, y: 8, z: 9 }],
      ['dockwaiting01', { x: 10, y: 11, z: 12 }], ['dockwaiting02', { x: 13, y: 14, z: 15 }], ['dockwaiting03', { x: 99, y: 99, z: 99 }],
    ])
    : undefined;

const GEN = { name: 'gen-importer', version: '0' };

async function sources() {
  const src = await loadRulesSource(iniVfs(WORLD), moduleRow);
  return src;
}

/** Writes a gen.rules/1 pack of the world to `dir` (the way an M4-era `threat-command import` did). */
async function writeV1(dir: string): Promise<void> {
  // a v1 importer never loaded Rank.ini, and left CrateData blocks out of scope
  const { 'rank.ini': _rank, 'crate.ini': _crate, ...v1World } = WORLD;
  const src = await loadRulesSource(iniVfs(v1World), moduleRow);
  const v1 = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 1 });
  mkdirSync(join(dir, 'zh-rules', 'rules'), { recursive: true });
  mkdirSync(join(dir, 'zh-skin'), { recursive: true });
  for (const [kind, file] of v1.files) writeFileSync(join(dir, 'zh-rules', 'rules', `${kind}.json`), stableJson(file));
  writeFileSync(join(dir, 'zh-rules', 'provenance.json'), stableJson(v1.provenance));
  writeFileSync(join(dir, 'zh-skin', 'unmapped.json'), stableJson(v1.skinUnmapped));
}

function readRules(dir: string): Map<string, RulesFileV0> {
  return new Map(V1_KINDS.map((k) => [k, JSON.parse(readFileSync(join(dir, 'zh-rules', 'rules', `${k}.json`), 'utf8')) as RulesFileV0]));
}

describe('migrateRulesV1ToV2 with the install (geometry, ranks, crates)', () => {
  it('GEN-C-M1: every file equals the fresh gen.rules/2 import, byte for byte', async () => {
    const src = await sources();
    const fresh = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, bones: BONES, schema: 2 });
    const dir = tmp('gen-mig-eq-');
    await writeV1(dir);
    const models = boneModelsByObject(src, moduleRow);
    const gd = (fresh.files.get('gameData') as RulesFileV2).entries[0] as GameDataEntryV2;
    const out = migrateRulesV1ToV2({
      rules: readRules(dir),
      withGeometry: true,
      geometry: { bones: BONES, modelsOf: (id) => models.get(id.replace(/^zh\./, '')) ?? [] },
      fromInstall: { crates: (fresh.files.get('crates') as RulesFileV2).entries as CrateEntryV2[], ranks: gd.ranks },
    });
    expect([...out.files.keys()].sort()).toEqual([...fresh.files.keys()].sort());
    for (const [kind, file] of fresh.files) expect(stableJson(out.files.get(kind)), kind).toBe(stableJson(file));
    // the debris the mappers moved to the skin: the same lines as the fresh skin leftovers of the creation list
    const freshSkin = fresh.skinUnmapped.entries.filter((e) => e.kind === 'objectCreationLists');
    expect(out.skin).toEqual(freshSkin);
    expect(freshSkin.length).toBe(1);
  });

  it('GEN-C-M2: the hand-typed values: depot geometry, economy keys, ranks, crate, creation list steps, container', async () => {
    const src = await sources();
    const fresh = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, bones: BONES, schema: 2 });
    const objects = (fresh.files.get('objects') as RulesFileV2).entries as unknown as ObjectEntryV2[];
    const depot = objects.find((o) => o.id === 'zh.Depot') as ObjectEntryV2;
    expect([depot.factoryExitWidth, depot.maxSimultaneousOfType, depot.maxSimultaneousBySuperweaponRule, depot.fence]).toEqual([20, 2, false, null]);
    const prod = depot.components.find((c) => c.type === 'production')!.config;
    expect(prod).toMatchObject({ maxQueueEntries: 9, numDoorAnimations: 1, doorOpeningTimeMs: 2000, quantityModifiers: [{ object: 'zh.Tank', quantity: 2 }], disabledTypesToProcess: ['held'] });
    const dock = depot.components.find((c) => c.type === 'dock.supplyCenter')!.config as { geometry: unknown; numberApproachPositions: number };
    expect(dock.numberApproachPositions).toBe(2);
    // NumberApproachPositions 2 reads DockWaiting01 and 02, never 03
    expect(dock.geometry).toEqual({
      start: { x: 1, y: 2, z: 3 }, action: { x: 4, y: 5, z: 6 }, end: { x: 7, y: 8, z: 9 },
      waiting: [{ x: 10, y: 11, z: 12 }, { x: 13, y: 14, z: 15 }],
    });
    const tank = objects.find((o) => o.id === 'zh.Tank') as ObjectEntryV2;
    const contain = tank.components.find((c) => c.type === 'container.transport')!;
    expect(contain.config).toMatchObject({ containMax: 4, exitDelayMs: 100, allowInsideKindOf: ['infantry'], exitBone: null });
    expect(contain.unmapped).toEqual([{ block: 'Behavior TransportContain ModuleTag_T', entries: ['ScatterNearbyOnExit No'] }]);

    const gd = (fresh.files.get('gameData') as RulesFileV2).entries[0] as GameDataEntryV2;
    expect([gd.buildSpeed, gd.sellPercentage, gd.valuePerSupplyBox, gd.minDistFromEdgeOfMapForBuild, gd.refundPercent]).toEqual([2, 40, 75, 0, 0]);
    expect(gd.ranks).toEqual([
      { level: 1, skillPointsNeeded: 0, sciencesGranted: ['zh.SCIENCE_Rank1'], sciencePurchasePointsGranted: 1 },
      { level: 2, skillPointsNeeded: 800, sciencesGranted: [], sciencePurchasePointsGranted: 2 },
    ]);
    const crate = (fresh.files.get('crates') as RulesFileV2).entries[0] as CrateEntryV2;
    expect(crate).toEqual({
      id: 'zh.TankCrate', creationChance: 0.75, veterancyLevel: 'elite', killedByType: ['vehicle'], killerScience: null, ownedByMaker: true,
      crates: [{ object: 'zh.Tank', weight: 0.75 }, { object: 'zh.Depot', weight: 0.25 }], unmapped: [],
    });
    const ocl = (fresh.files.get('objectCreationLists') as RulesFileV2).entries[0] as unknown as ObjectCreationListEntryV2;
    expect(ocl.steps.map((s) => s.kind)).toEqual(['createObject', 'fireWeapon']);
    expect(ocl.steps[0]).toMatchObject({ objects: ['zh.Tank'], count: 2, disposition: ['likeExisting', 'sendItFlying'], dispositionIntensity: 3, offset: { x: 1, y: 2, z: 3 } });
    expect(ocl.unmapped).toEqual([]);
    expect(fresh.skinUnmapped.entries.find((e) => e.kind === 'objectCreationLists')?.entries).toEqual([
      { block: 'CreateObject', entries: ['ParticleSystem Smoke'] },
      { block: 'CreateDebris', entries: ['ModelNames Chunk', 'Mass 5'] },
    ]);
  });
});

describe('threat-command migrate-rules --to 2 on disk', () => {
  it('parses --to as 1 (the default), 2, 3, 4 or 5 and rejects anything else', () => {
    expect(parseMigrateArgs(['--in', 'a', '--out', 'b']).to).toBe(1);
    expect(parseMigrateArgs(['--in', 'a', '--out', 'b', '--to', '2']).to).toBe(2);
    expect(() => parseMigrateArgs(['--in', 'a', '--out', 'b', '--to', '7'])).toThrow(/--to must be 1, 2, 3, 4, 5 or 6, not "7"/);
    expect(() => parseMigrateArgs(['--in', 'a', '--out', 'b', '--to'])).toThrow(UsageError);
  });

  it('GEN-C-M3: without --data the v2 files differ from a fresh import only where the install is needed, and the log says so', async () => {
    const inDir = tmp('gen-mig-in-');
    const outDir = tmp('gen-mig-out-');
    await writeV1(inDir);
    const log: string[] = [];
    expect(await runMigrate({ in: inDir, out: outDir, data: null, base: null, profile: 'stock', language: null, to: 2 }, (l) => log.push(l))).toBe(0);
    expect(log.join('\n')).toMatch(/no --data given: every dock and container geometry is null/);
    expect(log.join('\n')).toMatch(/no --data given: rules\/crates\.json is empty and gameData\.ranks is \[\]/);

    const src = await sources();
    const fresh = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 2 }); // no bones: geometry null
    const read = (kind: string): RulesFileV2 => JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', `${kind}.json`), 'utf8')) as RulesFileV2;
    for (const kind of ['objects', 'weapons', 'objectCreationLists', 'commands']) expect(stableJson(read(kind)), kind).toBe(stableJson(fresh.files.get(kind as never)));
    expect(read('crates')).toEqual({ schema: 'gen.rules/2', kind: 'crates', entries: [] });
    expect((read('gameData').entries[0] as unknown as GameDataEntryV2).ranks).toEqual([]);
    const depot = (read('objects').entries as unknown as ObjectEntryV2[]).find((o) => o.id === 'zh.Depot') as ObjectEntryV2;
    expect((depot.components.find((c) => c.type === 'dock.supplyCenter')!.config as { geometry: unknown }).geometry).toBeNull();
    // the skin leftovers gained the creation list's debris and nothing else
    const skin = JSON.parse(readFileSync(join(outDir, 'zh-skin', 'unmapped.json'), 'utf8')) as { entries: { kind: string }[] };
    expect(skin.entries.some((e) => e.kind === 'objectCreationLists')).toBe(true);
    const sorted = [...skin.entries].sort(byKindThenId);
    expect(skin.entries).toEqual(sorted);
  });

  it('refuses a pack that is not gen.rules/1, and an --out equal to --in', async () => {
    const v0 = tmp('gen-mig-v0-');
    mkdirSync(join(v0, 'zh-rules', 'rules'), { recursive: true });
    for (const kind of V1_KINDS) writeFileSync(join(v0, 'zh-rules', 'rules', `${kind}.json`), JSON.stringify({ schema: 'gen.rules/0', kind, entries: [] }));
    await expect(runMigrate({ in: v0, out: join(v0, 'x'), data: null, base: null, profile: 'stock', language: null, to: 2 }, () => {})).rejects.toThrow(/is gen.rules\/0, not gen.rules\/1/);
    await expect(runMigrate({ in: v0, out: v0, data: null, base: null, profile: 'stock', language: null, to: 2 }, () => {})).rejects.toThrow(/--out must differ from --in/);
  });

  it('through main() a migration exits 0', async () => {
    const inDir = tmp('gen-mig-main-in-');
    const outDir = tmp('gen-mig-main-out-');
    await writeV1(inDir);
    const stderr = process.stderr.write.bind(process.stderr);
    process.stderr.write = (() => true) as typeof process.stderr.write;
    try {
      expect(await main(['migrate-rules', '--to', '2', '--in', inDir, '--out', outDir])).toBe(0);
    } finally {
      process.stderr.write = stderr;
    }
    expect(JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', 'crates.json'), 'utf8')).schema).toBe('gen.rules/2');
  });

  it('the v1 kinds are the eleven of M2 plus gameData', () => {
    expect(V1_KINDS).toHaveLength(12);
    expect(V1_KINDS).toContain('gameData');
    expect(V1_KINDS).not.toContain('crates');
  });
});
