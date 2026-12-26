import { validateBindings, validateImportReport, validatePackManifest, validateUnits, validateVisualStatesV1 } from '@threat-command/packs';
import type { ImportReportV0, UnitsFileV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import type { GameData, ImportProfile } from '../../src/contracts';
import { ConversionSession, IMPORTER_VERSION } from '../../src/pipeline/session';
import { convertUnit } from '../../src/pipeline/convertUnit';
import { importPacks } from '../../src/pipeline/importPacks';
import { MemoryPackWriter } from '../../src/pipeline/packWriter';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { treeHashOf } from '../../src/node/fsPackWriter';
import { memoryDirectory } from '../helpers/memoryDirectory';
import { installTree } from './syntheticInstall';
import pkg from '../../package.json';

async function open(profile: ImportProfile): Promise<GameData> {
  const zh = memoryDirectory(installTree(), 'Zero Hour');
  return openGameData(zh, await findBaseDirectory(zh), { profile });
}

async function runImport(profile: ImportProfile): Promise<{ files: Map<string, Uint8Array>; report: ImportReportV0; data: GameData }> {
  const data = await open(profile);
  const writer = new MemoryPackWriter();
  const { report } = await importPacks(data, { writer, profile });
  return { files: writer.files, report, data };
}

const dec = new TextDecoder();
const json = (files: Map<string, Uint8Array>, path: string): unknown => JSON.parse(dec.decode(files.get(path)));
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
async function sha(b: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b)));
}

describe('importPacks on a synthetic install (stock profile)', () => {
  it('GEN-A-P2-1: two runs give an identical tree hash, and every file has the same sha256', async () => {
    const a = await runImport('stock');
    const b = await runImport('stock');
    expect([...a.files.keys()].sort()).toEqual([...b.files.keys()].sort());
    for (const [path, bytes] of a.files) expect(await sha(bytes), path).toBe(await sha(b.files.get(path) as Uint8Array));
    expect(treeHashOf(a.files)).toBe(treeHashOf(b.files));
    expect(a.files.size).toBe(18); // 4 models + 1 anim + 3 textures + missing + 4 visual states + 2 pack.json + units + bindings + report
  });

  it('writes exactly the expected tree', async () => {
    const { files } = await runImport('stock');
    expect([...files.keys()].sort()).toEqual([
      'import-report.json',
      'zh-rules/pack.json',
      'zh-rules/units.json',
      'zh-skin/anims/uvtank.glb',
      'zh-skin/bindings.json',
      'zh-skin/models/shared.glb',
      'zh-skin/models/uvbare.glb',
      'zh-skin/models/uvjeep.glb',
      'zh-skin/models/uvtank.glb',
      'zh-skin/pack.json',
      'zh-skin/textures/__missing.png',
      'zh-skin/textures/jeeploc.png',
      'zh-skin/textures/shzh.png',
      'zh-skin/textures/zhtex.png',
      'zh-skin/visual-states/zh.UvBare.json',
      'zh-skin/visual-states/zh.UvJeep.json',
      'zh-skin/visual-states/zh.UvShared.json',
      'zh-skin/visual-states/zh.UvTank.json',
    ]);
  });

  it('GEN-A-P2-2: the report totals are exact and the report validates', async () => {
    const { report, files } = await runImport('stock');
    expect(validateImportReport(json(files, 'import-report.json')).errors).toEqual([]);
    expect(report.totals).toEqual({
      animFailed: 0, animFiles: 0, animOk: 0, animPartial: 0, animsWritten: 1,
      archives: 6, archivesExcluded: 1, boxFiles: 0, catalogErrors: 0, catalogWarnings: 1,
      emitterFiles: 0, factions: 2, hierarchyFiles: 0,
      modelFailed: 0, modelFiles: 4, modelOk: 3, modelPartial: 1, modelsWritten: 4,
      otherFiles: 0, outputCollisions: 0,
      texturesFailed: 0, texturesMissing: 1, texturesWritten: 3,
      units: 4, unitsFailed: 0, unitsOk: 4, unitsPartial: 0,
      w3dFiles: 4, w3dShadowed: 1,
    });
    // every model file is listed with where it came from
    const models = report.files.filter((f) => f.kind === 'model').map((f) => [f.path, f.archive, f.status]);
    expect(models).toEqual([
      ['art/w3d/shared.w3d', 'W3DZH.big', 'ok'],
      ['art/w3d/uvbare.w3d', 'W3DZH.big', 'partial'],
      ['art/w3d/uvtank.w3d', 'W3DZH.big', 'ok'],
      ['data/english/art/w3d/uvjeep.w3d', 'W3DEnglishZH.big', 'ok'],
    ]);
    expect(report.excluded).toEqual([{ file: '!mod.big', reason: expect.stringContaining('mod-prefix') }]);
    expect(report.profile).toBe('stock');
    expect(report.generator).toEqual({ name: 'gen-importer', version: IMPORTER_VERSION });
  });

  it('GEN-A-P2-3: the stock profile ignores the mod; the installed profile loads it', async () => {
    const stock = await runImport('stock');
    const stockUnits = json(stock.files, 'zh-rules/units.json') as UnitsFileV0;
    expect(stockUnits.units.map((u) => u.id)).toEqual(['zh.UvTank', 'zh.UvBare', 'zh.UvShared', 'zh.UvJeep']);
    expect(stock.files.has('zh-skin/models/modmodel.glb')).toBe(false);
    expect(stock.files.has('zh-skin/visual-states/zh.ModUnit.json')).toBe(false);

    const installed = await runImport('installed');
    const installedUnits = json(installed.files, 'zh-rules/units.json') as UnitsFileV0;
    expect(installedUnits.units.map((u) => u.id)).toContain('zh.ModUnit');
    expect(installed.files.has('zh-skin/models/modmodel.glb')).toBe(true);
    expect(installed.report.totals.archivesExcluded).toBe(0);
    expect(installed.report.profile).toBe('installed');
  });

  it('GEN-A-P2-4: the Zero Hour archive shadows the base one, and the localized file shadows the plain one', async () => {
    const { files, report } = await runImport('stock');
    // shared.w3d exists in W3DZH.big and in the base W3D.big; the ZH copy references shzh, the base copy shbase.
    expect(files.has('zh-skin/textures/shzh.png')).toBe(true);
    expect(files.has('zh-skin/textures/shbase.png')).toBe(false);
    expect(report.files.find((f) => f.path === 'art/w3d/shared.w3d')?.archive).toBe('W3DZH.big');
    // the localized uvjeep wins the output name: its texture is written, the plain copy's is not
    expect(files.has('zh-skin/textures/jeeploc.png')).toBe(true);
    expect(files.has('zh-skin/textures/plainjeep.png')).toBe(false);
    const skipped = report.files.find((f) => f.path === 'art/w3d/uvjeep.w3d');
    expect([skipped?.status, skipped?.diagnostics[0]?.code]).toEqual(['skipped', 'shadowed-by-localized']);
  });

  it('records a missing texture as a placeholder and a warning, not a failure', async () => {
    const { files, report } = await runImport('stock');
    expect(files.has('zh-skin/textures/__missing.png')).toBe(true);
    const bare = report.files.find((f) => f.path === 'art/w3d/uvbare.w3d');
    expect(bare?.status).toBe('partial');
    expect(bare?.diagnostics.map((d) => d.code)).toContain('missing-texture');
    expect(report.files.find((f) => f.kind === 'texture' && f.status === 'skipped')?.path).toBe('art/textures/nope.tga');
  });

  it('writes valid packs: manifests, units, bindings, and visual states with resolved assets', async () => {
    const { files } = await runImport('stock');
    expect(validatePackManifest(json(files, 'zh-rules/pack.json')).errors).toEqual([]);
    expect(json(files, 'zh-skin/pack.json')).toEqual({
      schema: 'gen.pack/0', id: 'zh-skin', kind: 'skin', version: IMPORTER_VERSION,
      dependencies: [{ id: 'zh-rules', version: IMPORTER_VERSION }], generator: { name: 'gen-importer', version: IMPORTER_VERSION },
    });
    expect(validateUnits(json(files, 'zh-rules/units.json')).errors).toEqual([]);
    const bindings = json(files, 'zh-skin/bindings.json');
    expect(validateBindings(bindings).errors).toEqual([]);
    expect(bindings).toEqual({
      schema: 'gen.skin-bindings/0',
      bindings: Object.fromEntries(['zh.UvBare', 'zh.UvJeep', 'zh.UvShared', 'zh.UvTank'].map((id) => [id, { visualStates: `visual-states/${id}.json` }])),
    });
    const tank = json(files, 'zh-skin/visual-states/zh.UvTank.json');
    expect(validateVisualStatesV1(tank).errors).toEqual([]);
    const state = (tank as { parts: { states: { model: string; animations: { asset: string; clip: string }[] }[] }[] }).parts[0]!.states[0]!;
    expect(state.model).toBe('models/uvtank.glb');
    expect(state.animations).toMatchObject([{ asset: 'anims/uvtank.glb', clip: 'uvtank_skl.uvtank' }]);
    const jeep = json(files, 'zh-skin/visual-states/zh.UvJeep.json') as { warnings: string[] };
    expect(jeep.warnings).toEqual([]);
  });

  it('is serialized with stableJson: sorted bindings, trailing newline, two-space indent', async () => {
    const { files } = await runImport('stock');
    const text = dec.decode(files.get('zh-skin/bindings.json'));
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.split('\n')[1]).toMatch(/^ {2}"schema"/);
    expect(text.indexOf('zh.UvBare')).toBeLessThan(text.indexOf('zh.UvTank'));
    const reportText = dec.decode(files.get('import-report.json'));
    expect(reportText).not.toMatch(/\d{4}-\d{2}-\d{2}T/); // no timestamp
    const totalKeys = Object.keys((JSON.parse(reportText) as { totals: Record<string, number> }).totals);
    expect(totalKeys.length).toBeGreaterThan(20);
    expect(totalKeys).toEqual([...totalKeys].sort()); // record keys are written sorted
  });

  it('importer version equals package.json', () => {
    expect(IMPORTER_VERSION).toBe(pkg.version);
  });
});

describe('convertUnit', () => {
  it('GEN-A-P2-5: returns, byte for byte, the files the batch writes for that unit', async () => {
    const { files: batch, data } = await runImport('stock');
    for (const id of ['zh.UvTank', 'zh.UvBare', 'zh.UvShared', 'zh.UvJeep']) {
      const unit = await convertUnit(data, id);
      expect(unit.files.size, id).toBeGreaterThanOrEqual(3);
      for (const [path, bytes] of unit.files) {
        const written = batch.get(`zh-skin/${path}`);
        expect(written, `${id}: ${path} is in the batch`).toBeDefined();
        expect(hex(bytes), `${id}: ${path}`).toBe(hex(written as Uint8Array));
      }
    }
    const tank = await convertUnit(data, 'zh.UvTank');
    expect([...tank.files.keys()].sort()).toEqual(['anims/uvtank.glb', 'models/uvtank.glb', 'textures/zhtex.png', 'visual-states/zh.UvTank.json']);
    const bare = await convertUnit(data, 'zh.UvBare');
    expect([...bare.files.keys()].sort()).toEqual(['models/uvbare.glb', 'textures/__missing.png', 'visual-states/zh.UvBare.json']);
    expect(bare.diagnostics.map((d) => d.code)).toContain('missing-texture');
  });

  it('the union of every unit equals the batch skin pack (nothing the batch writes is unreachable here)', async () => {
    const { files: batch, data } = await runImport('stock');
    const session = new ConversionSession(data);
    const union = new Map<string, Uint8Array>();
    for (const id of ['zh.UvTank', 'zh.UvBare', 'zh.UvShared', 'zh.UvJeep']) for (const [p, b] of (await convertUnit(data, id, { session })).files) union.set(`zh-skin/${p}`, b);
    const skinFiles = [...batch.keys()].filter((p) => p.startsWith('zh-skin/') && p !== 'zh-skin/pack.json' && p !== 'zh-skin/bindings.json');
    expect([...union.keys()].sort()).toEqual(skinFiles.sort());
  });

  it('a session without retained bytes, and a skip set, return only what the caller does not have', async () => {
    const { data } = await runImport('stock');
    const session = new ConversionSession(data, { retainBytes: false });
    const first = await convertUnit(data, 'zh.UvTank', { session });
    const again = await convertUnit(data, 'zh.UvTank', { session, skip: new Set(first.files.keys()) });
    expect([...again.files.keys()]).toEqual(['visual-states/zh.UvTank.json']); // models, anims and textures were already sent
    expect(hex(again.files.get('visual-states/zh.UvTank.json') as Uint8Array)).toBe(hex(first.files.get('visual-states/zh.UvTank.json') as Uint8Array));
    const reconverted = await convertUnit(data, 'zh.UvTank', { session });
    expect(hex(reconverted.files.get('models/uvtank.glb') as Uint8Array)).toBe(hex(first.files.get('models/uvtank.glb') as Uint8Array));
  });

  it('reports progress and rejects an unknown unit or a non-Zero-Hour id', async () => {
    const { data } = await runImport('stock');
    const phases = new Set<string>();
    await convertUnit(data, 'zh.UvTank', { progress: (p) => void phases.add(p) });
    expect([...phases].sort()).toEqual(['catalog', 'models', 'textures']);
    await expect(convertUnit(data, 'zh.NoSuchUnit')).rejects.toThrow('unknown unit zh.NoSuchUnit');
    await expect(convertUnit(data, 'other.Thing')).rejects.toThrow('not a Zero Hour unit id');
  });
});
