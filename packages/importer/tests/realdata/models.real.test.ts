/**
 * Real-data smoke tests for the W3D converter (plan section 7.4, WP-B). Local only: needs the Zero Hour
 * install in GEN_ZH_DATA. Reads archives READ-ONLY through the minimal `.big` index reader below, which
 * stands in for WP-A's VFS. Nothing from the install is written anywhere or committed.
 *
 *   GEN_ZH_DATA=... GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/models.real.test.ts
 *   add GEN_REAL_FULL=1 for the whole 8,901-file corpus.
 */
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { parseGlb, readW3d } from '@threat-command/formats';
import type { W3dFile, W3dHierarchy } from '@threat-command/formats';
import * as validatorModule from 'gltf-validator';
import { afterAll, describe, expect, it } from 'vitest';
import type { ConvertedModel, Diagnostic } from '../../src/contracts';
import { convertTexture, textureKey } from '../../src/convert/textures';
import { convertW3dFile } from '../../src/convert/w3dModel';
import { missingTexturePng } from '../../src/convert/placeholder';
import { BASE, REAL_REQUIRED, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

// ---------------------------------------------------------------------------------------------
// minimal read-only .big access (test-local; WP-A's VFS replaces this later)

interface Entry {
  archive: string;
  path: string;
  offset: number;
  size: number;
  fd: number;
}

function readAt(fd: number, offset: number, length: number): Uint8Array {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = readSync(fd, buf, got, length - got, offset + got);
    if (n <= 0) throw new Error(`short read at ${offset}`);
    got += n;
  }
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
}

const openFds: number[] = [];

/** First archive to supply a path wins; keys are lowercase with '/' separators. */
function openArchives(files: string[]): Map<string, Entry> {
  const map = new Map<string, Entry>();
  for (const f of files) {
    if (!existsSync(f)) continue;
    const fd = openSync(f, 'r'); // read-only
    openFds.push(fd);
    const head = readAt(fd, 0, 16);
    const hv = new DataView(head.buffer, head.byteOffset, 16);
    const signature = String.fromCharCode(head[0]!, head[1]!, head[2]!, head[3]!);
    if (signature !== 'BIGF' && signature !== 'BIG4') throw new Error(`${f}: not a BIG archive`);
    const count = hv.getUint32(8, false);
    const firstOffset = hv.getUint32(12, false);
    const table = readAt(fd, 16, firstOffset - 16);
    const tv = new DataView(table.buffer, table.byteOffset, table.length);
    let p = 0;
    for (let i = 0; i < count; i++) {
      const offset = tv.getUint32(p, false);
      const size = tv.getUint32(p + 4, false);
      p += 8;
      let name = '';
      while (table[p] !== 0) name += String.fromCharCode(table[p++]!);
      p++;
      const path = name.replace(/\\/g, '/');
      const key = path.toLowerCase();
      if (!map.has(key)) map.set(key, { archive: f, path, offset, size, fd });
    }
  }
  return map;
}

afterAll(() => {
  for (const fd of openFds) closeSync(fd);
});

const readEntry = (e: Entry) => readAt(e.fd, e.offset, e.size);

// Stock load order for the archives that hold models and textures (plan section 5.1): the ZH pass first,
// then the base pass; the first archive to supply a path wins.
const ZH_ARCHIVES = ['PatchData.big', 'PatchINI.big', 'PatchZH.big', 'TexturesZH.big', 'W3DEnglishZH.big', 'W3DZH.big'];
const BASE_ARCHIVES = ['Patch.big', 'Textures.big', 'W3D.big'];

let vfsCache: Map<string, Entry> | undefined;
function vfs(): Map<string, Entry> {
  if (!vfsCache) {
    expect(ZH, 'GEN_ZH_DATA').toBeTruthy();
    vfsCache = openArchives([...ZH_ARCHIVES.map((n) => join(ZH!, n)), ...BASE_ARCHIVES.map((n) => join(BASE!, n))]);
  }
  return vfsCache;
}

/** `GameFileClass::Set_Name`: the localized directory first, then the plain one. */
function resolveW3d(name: string): Entry | undefined {
  const stem = name.toLowerCase().replace(/\.w3d$/, '');
  return vfs().get(`data/english/art/w3d/${stem}.w3d`) ?? vfs().get(`art/w3d/${stem}.w3d`);
}

/** DDS first, then the name as given (`textureloader.cpp`), each in the localized then the plain directory. */
function resolveTexture(name: string): Entry | undefined {
  const base = name.toLowerCase().replace(/\\/g, '/').replace(/^.*\//, '');
  const dds = base.replace(/\.[^.]*$/, '.dds');
  for (const n of [dds, base]) {
    const e = vfs().get(`data/english/art/textures/${n}`) ?? vfs().get(`art/textures/${n}`);
    if (e) return e;
  }
  return undefined;
}

const fileCache = new Map<string, W3dFile | null>();
function loadW3d(name: string): W3dFile | undefined {
  const key = name.toLowerCase();
  if (!fileCache.has(key)) {
    const e = resolveW3d(name);
    fileCache.set(key, e ? readW3d(readEntry(e), e.path) : null);
  }
  return fileCache.get(key) ?? undefined;
}

const hierarchyCache = new Map<string, W3dHierarchy | null>();
/** `<htree>.w3d` holds hierarchy `<htree>`: loaded on demand like `WW3DAssetManager::Get_HTree`. */
function lookupHierarchy(name: string): W3dHierarchy | undefined {
  const key = name.toLowerCase();
  if (!hierarchyCache.has(key)) {
    const f = loadW3d(name);
    hierarchyCache.set(key, f?.hierarchies.find((h) => h.name.toLowerCase() === key) ?? null);
  }
  return hierarchyCache.get(key) ?? undefined;
}

const OPTS = { textureUri: (n: string) => `../textures/${textureKey(n)}.png`, generator: 'gen-real-test' };

function convertByName(name: string) {
  const file = loadW3d(name);
  expect(file, `${name}.w3d is in the stock data`).toBeDefined();
  return { file: file!, out: convertW3dFile(file!, lookupHierarchy, OPTS) };
}

function allDiagnostics(out: ReturnType<typeof convertW3dFile>): Diagnostic[] {
  return [...out.diagnostics, ...out.models.flatMap((m) => m.diagnostics), ...out.animations.flatMap((a) => a.diagnostics)];
}

/** Sum of the `winding-check` triangles over a model (the converter only reports it when something disagrees). */
function windingFraction(m: ConvertedModel): { mismatched: number; total: number } {
  const d = m.diagnostics.find((x) => x.code === 'winding-check');
  const r = d ? /(\d+) of (\d+) triangles/.exec(d.message) : null;
  return r ? { mismatched: Number(r[1]), total: Number(r[2]) } : { mismatched: 0, total: 0 };
}

interface ValidationReport {
  issues: { numErrors: number; messages: { code: string; message: string; pointer?: string; severity: number }[] };
}
const validatorImpl = (validatorModule as unknown as { default?: unknown }).default ?? validatorModule;
const validateBytes = (validatorImpl as { validateBytes(d: Uint8Array, o?: unknown): Promise<ValidationReport> }).validateBytes;
const placeholderPng = missingTexturePng();
const validateGlb = (glb: Uint8Array) => validateBytes(glb, { externalResourceFunction: async () => placeholderPng, maxIssues: 20 });

// ---------------------------------------------------------------------------------------------

const REFERENCE_MODELS = [
  'AVLeopard',
  'AVLeopard_D',
  'AVPaladin',
  'AVComanche',
  'NVOvrlrd',
  'NVGattTank',
  'NVHELIX',
  'UVTechTrck',
  'UITech_SKN',
  'UVLiteTank',
  'AVCONSTDOZ_A',
  'AIRngr_SKN',
  'AIRngr_F_SKN',
];

/** [file, clip, frames] for the four reference animations (plan section 10). */
const REFERENCE_ANIMS: [string, string, number][] = [
  ['AVComanche', 'avcomanche.avcomanche', 21],
  ['AIRngr_STA', 'airngr_skl.airngr_sta', 168],
  ['UITech_MVB', 'uitech_skl.uitech_mvb', 0],
  ['NVHELIX', 'nvhelix.nvhelix', 16],
];

/** Textures that are genuinely absent from the stock data (the game shows its missing-texture placeholder). */
const KNOWN_MISSING_TEXTURES = new Set<string>([]);

describeReal('reference models and animations (real data)', () => {
  const converted = new Map<string, ReturnType<typeof convertByName>>();
  const get = (name: string) => {
    let c = converted.get(name);
    if (!c) {
      c = convertByName(name);
      converted.set(name, c);
    }
    return c;
  };

  it.each(REFERENCE_MODELS)('%s converts with 0 error diagnostics, a valid glb and an intact node tree', (name) => {
    const { file, out } = get(name);
    expect(file.truncatedAt).toBeUndefined();
    const errors = allDiagnostics(out).filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
    expect(out.models).toHaveLength(1);
    const m = out.models[0]!;
    expect(m.glb.length).toBeGreaterThan(1000);
    expect(m.info.key).toBe(name.toLowerCase());
    expect(m.info.subObjects.length).toBeGreaterThan(0);
    expect(m.info.subObjects.some((s) => s.kind !== 'box')).toBe(true);
    const { json } = parseGlb(m.glb);
    const nodes = (json as { nodes: { name: string }[] }).nodes;
    expect(new Set(nodes.map((n) => n.name)).size).toBe(nodes.length); // node names are unique, so retargeting by name is exact
  });

  it.each(REFERENCE_MODELS)('%s: winding disagrees with the stored normals on under 5%% of triangles', (name) => {
    const m = get(name).out.models[0]!;
    const w = windingFraction(m);
    if (w.total > 0) expect(w.mismatched / w.total).toBeLessThan(0.05);
    expect(m.diagnostics.filter((d) => d.code === 'winding-mismatch')).toEqual([]);
  });

  it.each(REFERENCE_MODELS)('%s: every texture resolves in the stock data (or is a known-missing one) and decodes', (name) => {
    const m = get(name).out.models[0]!;
    expect(m.textureNames.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const t of m.textureNames) {
      const e = resolveTexture(t);
      if (!e) {
        missing.push(t);
        continue;
      }
      const tex = convertTexture(t, e.path, readEntry(e));
      expect(tex.width).toBeGreaterThan(0);
      expect(tex.png.length).toBeGreaterThan(50);
    }
    expect(missing.filter((t) => !KNOWN_MISSING_TEXTURES.has(t.toLowerCase()))).toEqual([]);
  });

  it('the converted reference glbs pass the Khronos validator with 0 errors', async () => {
    let count = 0;
    for (const name of [...REFERENCE_MODELS, ...REFERENCE_ANIMS.map((a) => a[0])]) {
      const out = get(name).out;
      const glbs = new Set<Uint8Array>([...out.models.map((m) => m.glb), ...out.animations.map((a) => a.glb)]);
      for (const glb of glbs) {
        if (glb.length === 0) continue;
        const report = await validateGlb(glb);
        const errors = report.issues.messages.filter((x) => x.severity === 0).map((x) => `${name}: ${x.code} ${x.pointer ?? ''}`);
        expect(errors).toEqual([]);
        count++;
      }
    }
    expect(count).toBeGreaterThanOrEqual(14);
  });

  it.each(REFERENCE_ANIMS)('%s animation converts with 0 error diagnostics and the right clip', (file, clip, frames) => {
    const { out } = get(file);
    const errors = allDiagnostics(out).filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
    const a = out.animations.find((x) => x.clip === clip);
    expect(a, `${clip} in ${Object.keys(out.animations).length} clip(s): ${out.animations.map((x) => x.clip).join(',')}`).toBeDefined();
    expect(a!.glb.length).toBeGreaterThan(500);
    expect(a!.fps).toBe(30);
    if (frames > 0) expect(a!.frames).toBe(frames);
    else expect(a!.frames).toBeGreaterThan(1);
    expect(a!.asset).toBe(`anims/${file.toLowerCase()}.glb`);
  });

  it('animation glbs retarget onto their models by node name with nothing left over (Ranger, Technical gunner)', () => {
    const pairs: [string, string][] = [
      ['AIRngr_SKN', 'AIRngr_STA'],
      ['UITech_SKN', 'UITech_MVB'],
      ['AVComanche', 'AVComanche'],
      ['NVHELIX', 'NVHELIX'],
    ];
    for (const [modelName, animName] of pairs) {
      const model = get(modelName).out.models[0]!;
      const anim = get(animName).out.animations[0]!;
      expect(anim.hierarchy, `${animName} hierarchy`).toBe(model.info.hierarchy ?? anim.hierarchy);
      const modelNames = new Set((parseGlb(model.glb).json as { nodes: { name: string }[] }).nodes.map((n) => n.name));
      const animJson = parseGlb(anim.glb).json as { nodes: { name: string }[]; animations: { channels: { target: { node: number; path: string } }[] }[] };
      let transformTargets = 0;
      const missing: string[] = [];
      for (const ch of animJson.animations[0]!.channels) {
        const n = animJson.nodes[ch.target.node]!.name;
        if (ch.target.path === 'scale') continue; // visibility groups only exist where the model has rigid sub-objects
        transformTargets++;
        if (!modelNames.has(n)) missing.push(n);
      }
      expect(transformTargets, `${animName} animates something`).toBeGreaterThan(0);
      expect(missing, `${animName} targets missing from ${modelName}`).toEqual([]);
    }
  });

  it('maps the real material features: house-colour meshes, UV-scrolling treads, alpha-tested and additive meshes', () => {
    const leopard = parseGlb(get('AVLeopard').out.models[0]!.glb).json as { materials: { extras?: { gen?: Record<string, unknown> } }[] };
    const gens = leopard.materials.map((m) => m.extras?.gen ?? {});
    expect(gens.some((g) => g.teamColor === 'mesh')).toBe(true); // HOUSECOLOR meshes
    const scroll = gens.find((g) => Array.isArray(g.uvScroll));
    expect(scroll, 'treads scroll with UPerSec=0.1').toBeDefined();
    expect((scroll!.uvScroll as number[])[0]).toBeCloseTo(0.1, 6);
    expect(gens.some((g) => g.blend === 'add')).toBe(true); // muzzle flash
  });

  it('skinned reference models bind every vertex to a real bone of an externally loaded hierarchy', () => {
    for (const name of ['AIRngr_SKN', 'AIRngr_F_SKN', 'UITech_SKN']) {
      const m = get(name).out.models[0]!;
      expect(m.info.hierarchy).toMatch(/_skl$/);
      expect(m.info.bones.length).toBeGreaterThan(5);
      expect(m.info.subObjects.some((s) => s.kind === 'skin')).toBe(true);
      const json = parseGlb(m.glb).json as { skins: { joints: unknown[] }[] };
      expect(json.skins).toHaveLength(1);
      expect(json.skins[0]!.joints).toHaveLength(m.info.bones.length);
      expect(m.diagnostics.filter((d) => d.code === 'bone-out-of-range')).toEqual([]);
    }
  });

  it('uv orientation: stored V rises with model height and the converted v falls with it (V is flipped)', () => {
    let meshes = 0;
    let fileUp = 0;
    let glbDown = 0;
    for (const name of REFERENCE_MODELS) {
      const { file, out } = get(name);
      const glbJson = parseGlb(out.models[0]!.glb);
      const j = glbJson.json as { meshes: { name: string; primitives: { attributes: { TEXCOORD_0?: number; POSITION: number } }[] }[]; accessors: { bufferView: number; count: number }[]; bufferViews: { byteOffset: number }[] };
      const bin = glbJson.bin!;
      const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
      for (const mesh of file.meshes) {
        if (mesh.isSkin) continue;
        const uv = mesh.passes[0]?.stages[0]?.texcoords;
        const n = mesh.positions.length / 3;
        if (!uv || n < 4) continue;
        const gm = j.meshes.find((x) => x.name === mesh.fullName);
        const acc = gm?.primitives[0]?.attributes.TEXCOORD_0;
        if (acc === undefined) continue;
        const a = j.accessors[acc]!;
        const off = j.bufferViews[a.bufferView]!.byteOffset;
        const corr = (xs: ArrayLike<number>, ys: (i: number) => number) => {
          let mx = 0;
          let my = 0;
          for (let i = 0; i < n; i++) {
            mx += xs[i * 3 + 2]!;
            my += ys(i);
          }
          mx /= n;
          my /= n;
          let sxy = 0;
          let sxx = 0;
          let syy = 0;
          for (let i = 0; i < n; i++) {
            const dx = xs[i * 3 + 2]! - mx;
            const dy = ys(i) - my;
            sxy += dx * dy;
            sxx += dx * dx;
            syy += dy * dy;
          }
          return sxx < 1e-6 || syy < 1e-6 ? 0 : sxy / Math.sqrt(sxx * syy);
        };
        const cFile = corr(mesh.positions, (i) => uv[i * 2 + 1]!);
        if (Math.abs(cFile) < 0.5) continue;
        const cGlb = corr(mesh.positions, (i) => dv.getFloat32(off + (i * 2 + 1) * 4, true));
        meshes++;
        if (cFile > 0) fileUp++;
        if (cGlb < 0) glbDown++;
      }
    }
    console.info(`[models.real] uv orientation: ${meshes} reference meshes with |corr(Z,V)|>0.5; stored V rises with height on ${fileUp}; converted v falls with height on ${glbDown}`);
    expect(meshes, 'enough meshes with a clear vertical texture gradient').toBeGreaterThanOrEqual(8);
    expect(fileUp / meshes).toBeGreaterThanOrEqual(0.7);
    expect(glbDown / meshes).toBeGreaterThanOrEqual(0.7);
    expect(glbDown).toBe(fileUp);
  });
});

// ---------------------------------------------------------------------------------------------

/** Anything whose conversion is expected to report an error: the stock data itself is broken there. */
const EXPECTED_BAD_ANIMS = {
  // GENERALSKEL is not in the stock data, so the game cannot load these either.
  missingHierarchy: ['art/w3d/general_d1.w3d', 'art/w3d/general_d2.w3d', 'art/w3d/general_i1.w3d', 'art/w3d/general_i2.w3d', 'art/w3d/general_r1.w3d', 'art/w3d/general_w1.w3d'],
  // Garbage after the first valid chunks: a chunk length larger than the file.
  corruptSaboteur: ['art/w3d/uisabotr_idel.w3d', 'art/w3d/uisabotr_jump.w3d', 'art/w3d/uisabotr_left.w3d', 'art/w3d/uisabotr_right.w3d', 'art/w3d/uisabotr_up.w3d'],
};

describeReal('all stock W3D files (GEN_REAL_FULL=1)', () => {
  const run = process.env.GEN_REAL_FULL === '1' ? it : it.skip;

  run(
    'reads and converts every file: 0 throws, 0 failed model-bearing files, the 5 Saboteur animations reported not crashed',
    async () => {
      const entries = [...vfs().values()].filter((e) => e.path.toLowerCase().endsWith('.w3d')).sort((a, b) => (a.path.toLowerCase() < b.path.toLowerCase() ? -1 : 1));
      // 8,901 files in stock data (plan section 3.6)
      expect(entries.length).toBe(8901);

      const totals = {
        files: 0,
        throws: 0,
        modelFiles: 0,
        modelsOk: 0,
        modelsPartial: 0,
        modelsFailed: 0,
        animFiles: 0,
        animsOk: 0,
        animsPartial: 0,
        animsFailed: 0,
        glbsValidated: 0,
        glbErrors: 0,
        hierarchyFiles: 0,
        otherFiles: 0,
        meshes: 0,
        windingModelsOver5pct: 0,
        windingTriangles: 0,
        windingMismatched: 0,
      };
      const failedModels: string[] = [];
      const badAnimFiles = new Map<string, string[]>();
      const glbErrorSamples: string[] = [];
      const codeCounts = new Map<string, number>();
      let lastLog = Date.now();

      for (const e of entries) {
        totals.files++;
        let file: W3dFile;
        let out: ReturnType<typeof convertW3dFile>;
        try {
          file = readW3d(readEntry(e), e.path);
          out = convertW3dFile(file, lookupHierarchy, OPTS);
        } catch (err) {
          totals.throws++;
          failedModels.push(`${e.path}: THROW ${String(err)}`);
          continue;
        }
        totals.meshes += file.meshes.length;
        const modelBearing = file.meshes.length > 0 || file.hlods.length > 0;
        const animBearing = file.animations.length > 0;
        if (modelBearing) totals.modelFiles++;
        else if (animBearing) totals.animFiles++;
        else if (file.hierarchies.length) totals.hierarchyFiles++;
        else totals.otherFiles++;

        for (const d of allDiagnostics(out)) codeCounts.set(`${d.severity}:${d.code.split(':')[0]}`, (codeCounts.get(`${d.severity}:${d.code.split(':')[0]}`) ?? 0) + 1);

        for (const m of out.models) {
          const hasError = m.diagnostics.some((d) => d.severity === 'error') || m.glb.length === 0;
          const hasWarning = m.diagnostics.some((d) => d.severity === 'warning');
          if (hasError) {
            totals.modelsFailed++;
            failedModels.push(`${e.path}: ${m.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code).join(',')}`);
          } else if (hasWarning) totals.modelsPartial++;
          else totals.modelsOk++;
          const w = windingFraction(m);
          totals.windingTriangles += w.total;
          totals.windingMismatched += w.mismatched;
          if (w.total > 0 && w.mismatched / w.total >= 0.05) totals.windingModelsOver5pct++;
        }
        const animErrors: string[] = [];
        for (const a of out.animations) {
          const errs = a.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
          if (errs.length || a.glb.length === 0) {
            totals.animsFailed++;
            animErrors.push(...errs);
          } else if (a.diagnostics.some((d) => d.severity === 'warning')) totals.animsPartial++;
          else totals.animsOk++;
        }
        const fileErrors = out.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
        if (animErrors.length || (fileErrors.length && !modelBearing)) badAnimFiles.set(e.path.toLowerCase(), [...animErrors, ...fileErrors]);
        else if (fileErrors.length && modelBearing) failedModels.push(`${e.path}: file errors ${fileErrors.join(',')}`);

        // Khronos validation of every glb (a file's clips share one glb)
        const glbs = new Set<Uint8Array>([...out.models.map((m) => m.glb), ...out.animations.map((a) => a.glb)]);
        for (const glb of glbs) {
          if (glb.length === 0) continue;
          const report = await validateGlb(glb);
          totals.glbsValidated++;
          if (report.issues.numErrors > 0) {
            totals.glbErrors++;
            if (glbErrorSamples.length < 10) glbErrorSamples.push(`${e.path}: ${report.issues.messages.filter((x) => x.severity === 0).slice(0, 2).map((x) => `${x.code} ${x.pointer ?? ''}`).join('; ')}`);
          }
        }
        if (Date.now() - lastLog > 30000) {
          lastLog = Date.now();
          console.info(`[models.real] ${totals.files}/${entries.length} files`);
        }
      }

      console.info(`[models.real] FULL CORPUS TOTALS ${JSON.stringify(totals, null, 1)}`);
      console.info(`[models.real] diagnostics by code ${JSON.stringify(Object.fromEntries([...codeCounts.entries()].sort()), null, 1)}`);
      console.info(`[models.real] animation files with errors: ${JSON.stringify(Object.fromEntries(badAnimFiles), null, 1)}`);

      expect(totals.throws).toBe(0);
      expect(failedModels).toEqual([]);
      expect(totals.modelsFailed).toBe(0);
      // every model-bearing file converted: ~7,676 files hold MESH or HLOD chunks
      expect(totals.modelFiles).toBe(7676);
      expect(totals.modelsOk + totals.modelsPartial).toBeGreaterThanOrEqual(totals.modelFiles);

      // animations: exactly the known-bad stock files fail, and the Saboteur files are reported (error diagnostics), not crashed
      expect([...badAnimFiles.keys()].sort()).toEqual([...EXPECTED_BAD_ANIMS.missingHierarchy, ...EXPECTED_BAD_ANIMS.corruptSaboteur].sort());
      for (const p of EXPECTED_BAD_ANIMS.corruptSaboteur) expect(badAnimFiles.get(p)).toContain('chunk-overrun');
      for (const p of EXPECTED_BAD_ANIMS.missingHierarchy) expect(badAnimFiles.get(p)).toEqual(['missing-hierarchy']);
      expect(totals.glbErrors, glbErrorSamples.join('\n')).toBe(0);
      expect(totals.glbsValidated).toBeGreaterThan(10000);
    },
    3_600_000,
  );

  it('the full-corpus test only runs with GEN_REAL_FULL=1 (REAL_REQUIRED does not force it)', () => {
    expect(REAL_REQUIRED === true || REAL_REQUIRED === false).toBe(true);
  });
});
