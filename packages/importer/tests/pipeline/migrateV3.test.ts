// `threat-command migrate-rules --to 3` (Milestone 6 plan section 7.3 item 1, acceptance WP-C 3): a gen.rules/2 pack converts to exactly the files a fresh gen.rules/3
// import writes, the airfields' parking geometry and the skirmish AI needing the install; without it they are empty / absent with a warning.
// Synthetic data with hand-typed numbers; the real-data twin is tests/realdata/m6.real.test.ts.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseScb } from '@threat-command/formats';
import { buildScb, scbParam } from '@threat-command/formats/testing';
import { stableJson, validateRulesFile } from '@threat-command/packs';
import type { ObjectEntryV3, RulesFileV2 } from '@threat-command/packs';
import { afterAll, describe, expect, it } from 'vitest';
import { main, runMigrateV3 } from '../../src/cli';
import { buildRuleset } from '../../src/rules/buildRuleset';
import type { BoneLookup } from '../../src/rules/contracts';
import { boneModelsByObject } from '../../src/rules/bones';
import { migrateRulesV2ToV3 } from '../../src/rules/migrateV3';
import { moduleRow } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { DEFAULT_OBJECT, iniVfs } from '../rules/source/helpers';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (name: string): string => {
  const d = mkdtempSync(join(tmpdir(), name));
  dirs.push(d);
  return d;
};

const AIDATA = `AIData
  TeamSeconds = 12
  Wealthy = 7000
  RebuildDelayTimeSeconds = 45
  AICrushesInfantry = No
  SkirmishGroupFudgeDistance = 5.0
  SideInfo Test
    ResourceGatherersEasy = 1
    ResourceGatherersNormal = 2
    ResourceGatherersHard = 3
    BaseDefenseStructure1 = Depot
  End
  SkirmishBuildList Test
    Structure Hq
      Location = X:100.0 Y:200.0
      Angle = -135.0
    End
    Structure Depot
      Location = X:130.5 Y:260.0
      Rebuilds = 1
      AutomaticallyBuild = No
    End
  End
End
`;

const WORLD: Readonly<Record<string, string>> = {
  'default/object.ini': DEFAULT_OBJECT,
  'default/aidata.ini': AIDATA,
  'gamedata.ini': 'GameData\n  Gravity = -64\n  UnlookPersistDuration = 4000\n  FogAlpha = 100\n  ShroudColor = R:10 G:20 B:30\nEnd\n',
  'playertemplate.ini': 'PlayerTemplate FactionTest\n  Side = Test\n  PlayableSide = Yes\n  BaseSide = USA\nEnd\n',
  'object/m6.ini': [
    'Object Hq',
    '  Side = Test',
    '  KindOf = STRUCTURE COMMANDCENTER',
    'End',
    'Object Depot',
    '  Side = Test',
    '  KindOf = STRUCTURE',
    '  Draw = W3DModelDraw ModuleTag_Draw',
    '    DefaultConditionState',
    '      Model = TestField',
    '    End',
    '  End',
    '  Behavior = ParkingPlaceBehavior ModuleTag_P',
    '    NumRows = 1',
    '    NumCols = 2',
    '    HasRunways = Yes',
    '    ApproachHeight = 50',
    '    HealAmountPerSecond = 10',
    '  End',
    '  Behavior = FlammableUpdate ModuleTag_F',
    '    AflameDuration = 5000',
    '    AflameDamageAmount = 3',
    '    AflameDamageDelay = 500',
    '  End',
    '  Behavior = HordeUpdate ModuleTag_H',
    '    KindOf = INFANTRY',
    '    Count = 5',
    '    Radius = 30',
    '  End',
    '  Behavior = SquishCollide ModuleTag_S',
    '  End',
    'End',
  ].join('\n') + '\n',
};

const BONES: BoneLookup = (model) =>
  model === 'testfield'
    ? new Map([
      ['runway1park1han', { x: 1, y: 2, z: 3 }], ['runway1parking1', { x: 4, y: 5, z: 6 }], ['runway1prep1', { x: 7, y: 8, z: 9 }],
      ['runway2park1han', { x: 11, y: 12, z: 13 }], ['runway2parking1', { x: 14, y: 15, z: 16 }], ['runway2prep1', { x: 17, y: 18, z: 19 }],
      ['runwaystart1', { x: -1, y: 0, z: 0 }], ['runwayend1', { x: 1, y: 0, z: 0 }], ['runwaystart2', { x: -1, y: 5, z: 0 }], ['runwayend2', { x: 1, y: 5, z: 0 }],
      ['helipark01', { x: 21, y: 22, z: 23 }],
    ])
    : undefined;

const SCB = buildScb({
  playerNames: ['', 'SkirmishTest'],
  lists: [
    { scripts: [], groups: [] },
    {
      scripts: [],
      groups: [{
        name: 'G', active: true, subroutine: false,
        scripts: [{
          name: 'Power', comment: '', conditionComment: '', actionComment: '', active: true, oneShot: true, easy: true, normal: true, hard: false, subroutine: false, delaySeconds: 5,
          conditions: [[{ typeId: 1, kind: 'COUNTER', params: [scbParam.str(4, '_ESCALATION'), scbParam.int(6, 3), scbParam.int(0, 15)] }]],
          actions: [{ typeId: 2, kind: 'SKIRMISH_BUILD_BUILDING', params: [scbParam.str(15, 'Depot')] }], actionsFalse: [],
        }],
      }],
    },
  ],
  teams: [[['teamName', { type: 'ascii', value: 'T1' }], ['teamOwner', { type: 'ascii', value: 'SkirmishTest' }], ['teamUnitType1', { type: 'ascii', value: 'Depot' }], ['teamUnitMaxCount1', { type: 'int', value: 2 }]]],
});

const GEN = { name: 'gen-importer', version: '0' };

async function fixtures() {
  const src = await loadRulesSource(iniVfs(WORLD), moduleRow);
  const scripts = await parseScb(SCB);
  const models = boneModelsByObject(src, moduleRow);
  return { src, scripts, models };
}

function writeV2(dir: string, v2: ReturnType<typeof buildRuleset>): void {
  mkdirSync(join(dir, 'zh-rules', 'rules'), { recursive: true });
  mkdirSync(join(dir, 'zh-skin'), { recursive: true });
  for (const [kind, file] of v2.files) writeFileSync(join(dir, 'zh-rules', 'rules', `${kind}.json`), stableJson(file));
  writeFileSync(join(dir, 'zh-rules', 'provenance.json'), stableJson(v2.provenance));
  writeFileSync(join(dir, 'zh-skin', 'unmapped.json'), stableJson(v2.skinUnmapped));
}

describe('migrateRulesV2ToV3 against a fresh gen.rules/3 build', () => {
  it('GEN-C3-M1: with the install every file equals the fresh import byte for byte (parking geometry, aiData, vision, skirmishAi)', async () => {
    const { src, scripts, models } = await fixtures();
    const v2 = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 2, bones: BONES });
    const fresh = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 3, bones: BONES, scripts });
    const rules = new Map(([...v2.files] as [string, RulesFileV2][]).filter(([k]) => k !== 'skirmishAi'));
    const out = migrateRulesV2ToV3({
      rules,
      geometry: { bones: BONES, modelsOf: (id) => models.get(id.replace(/^zh\./, '')) ?? [] },
      fromInstall: { skirmishAi: (fresh.files.get('skirmishAi')?.entries ?? []) as never },
    });
    expect([...out.files.keys()].sort()).toEqual([...fresh.files.keys()].sort());
    for (const [kind, file] of fresh.files) expect(stableJson(out.files.get(kind)), kind).toBe(stableJson(file));
    expect(out.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    expect(out.unmappedComponents).toBe(0);
    // and the numbers are the ones typed in the world above
    const depot = (out.files.get('objects')?.entries as unknown as ObjectEntryV3[]).find((o) => o.id === 'zh.Depot')!;
    const park = depot.components.find((c) => c.type === 'parkingPlace')!.config as { slots: { hangar: unknown; runway: number }[]; heliPad: unknown; runways: unknown[] };
    expect(park.slots).toHaveLength(2);
    expect(park.slots[1]).toMatchObject({ hangar: { x: 11, y: 12, z: 13 }, runway: 1 });
    expect(park.heliPad).toEqual({ x: 21, y: 22, z: 23 });
    const gd = out.files.get('gameData')!.entries[0] as unknown as { aiData: Record<string, unknown>; vision: Record<string, unknown> };
    expect(gd.aiData).toMatchObject({ teamSeconds: 12, rebuildDelaySeconds: 45, crushesInfantry: false, wealthy: 7000 });
    expect(gd.vision).toEqual({ unlookPersistDurationMs: 4000, fogAlpha: 100, shroudAlpha: 0, shroudColor: [10, 20, 30] });
  });

  it('GEN-C3-M2: without the install the skirmishAi file is empty, the AI rows stay in gameData\'s leftovers, the geometry is empty, and the log says so', async () => {
    const { src } = await fixtures();
    const v2 = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 2, bones: BONES });
    const out = migrateRulesV2ToV3({ rules: new Map(v2.files as unknown as Map<string, RulesFileV2>) });
    expect(out.diagnostics.map((d) => d.code)).toEqual(['migrate-v3-no-data']);
    expect(out.files.get('skirmishAi')?.entries).toEqual([]);
    const gd = out.files.get('gameData')!.entries[0] as unknown as { unmapped: { block?: string; entries?: unknown[] }[]; aiData: { teamSeconds: number } };
    expect(gd.aiData.teamSeconds).toBe(12);
    const ai = gd.unmapped.find((u) => typeof u === 'object' && u.block === 'AIData')!;
    expect((ai.entries as unknown[]).some((e) => typeof e === 'object' && (e as { block: string }).block === 'SideInfo Test')).toBe(true);
    const depot = (out.files.get('objects')?.entries as unknown as ObjectEntryV3[]).find((o) => o.id === 'zh.Depot')!;
    expect(depot.components.find((c) => c.type === 'parkingPlace')!.config).toMatchObject({ numRows: 1, numCols: 2, hasRunways: true, heliPad: null, runways: [], slots: [] });
    for (const [kind, file] of out.files) {
      const r = validateRulesFile(file);
      expect(r.ok, `${kind}: ${JSON.stringify(r.errors.slice(0, 3))}`).toBe(true);
    }
  });

  it('refuses a pack with a kind missing', async () => {
    const { src } = await fixtures();
    const v2 = buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 2 });
    const rules = new Map(v2.files as unknown as Map<string, RulesFileV2>);
    rules.delete('crates');
    expect(() => migrateRulesV2ToV3({ rules })).toThrow(/no crates.json/);
  });
});

describe('threat-command migrate-rules --to 3 on disk', () => {
  it('GEN-C3-M3: writes the fourteen kinds, provenance and the skin leftovers, and the log names what --data would add', async () => {
    const { src } = await fixtures();
    const v2dir = tmp('v2-');
    writeV2(v2dir, buildRuleset(src, { text: null, modules: moduleRow, generator: GEN, schema: 2 }));
    const outDir = tmp('v3-');
    const lines: string[] = [];
    expect(await runMigrateV3({ in: v2dir, out: outDir, data: null, base: null, profile: 'stock', language: null, to: 3 }, (l) => lines.push(l))).toBe(0);
    expect(lines.some((l) => l.includes('no --data'))).toBe(true);
    const file = JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', 'skirmishAi.json'), 'utf8')) as { schema: string; entries: unknown[] };
    expect(file).toEqual({ schema: 'gen.rules/3', kind: 'skirmishAi', entries: [] });
    expect(JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', 'objects.json'), 'utf8')).schema).toBe('gen.rules/3');
    expect(readFileSync(join(outDir, 'zh-skin', 'unmapped.json'), 'utf8')).toBe(readFileSync(join(v2dir, 'zh-skin', 'unmapped.json'), 'utf8'));
  });

  it('the CLI accepts --to 3 and refuses an input that is not gen.rules/2', async () => {
    const empty = tmp('none-');
    const code = await main(['migrate-rules', '--to', '3', '--in', empty, '--out', join(empty, 'out')]);
    expect(code).toBe(2);
  });
});
