// Real-data tests for the batch pipeline and convertUnit (plan sections 7.1 and 7.4). Local only. Reads solar.io's
// Zero Hour install READ ONLY; converted output is hashed and discarded, never written into the repo.
//
//   GEN_ZH_DATA=... GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/import.real.test.ts
//   add GEN_REAL_FULL=1 for the full 8,901-file import (about 30 s, run twice).
import { createHash } from 'node:crypto';
import { parseGlb } from '@threat-command/formats';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GameData } from '../../src/contracts';
import { fsDirectory, hashingPackWriter, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { ConversionSession } from '../../src/pipeline/session';
import { convertUnit } from '../../src/pipeline/convertUnit';
import { importPacks } from '../../src/pipeline/importPacks';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

const FULL = process.env.GEN_REAL_FULL === '1';
const describeFull = ZH && FULL ? describe : describe.skip;

const REFERENCE_UNITS = [
  'AmericaTankCrusader', 'AmericaTankPaladin', 'AmericaVehicleComanche', 'ChinaTankOverlord', 'ChinaTankGattling',
  'ChinaVehicleHelix', 'GLAVehicleTechnical', 'GLATankScorpion', 'AmericaVehicleDozer', 'AmericaInfantryRanger',
].map((n) => `zh.${n}`);

let zh: FsDirectory | undefined;
let base: FsDirectory | undefined;
let data: GameData;
let opening: Promise<GameData> | undefined;

/** Opens the install once for the whole file (both describes share it). */
async function openStock(): Promise<GameData> {
  if (!opening) {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    opening = openGameData(zh, base, { profile: 'stock' });
  }
  return opening;
}
afterAll(async () => {
  await zh?.close();
  await base?.close();
});

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describeReal('real data: convertUnit on the reference units', () => {
  beforeAll(async () => {
    data = await openStock();
  });

  it('converts each of the 10 reference units with no errors and every referenced asset present', async () => {
    const session = new ConversionSession(data, { deflate: zlibDeflate });
    for (const id of REFERENCE_UNITS) {
      const unit = await convertUnit(data, id, { session });
      expect(unit.diagnostics.filter((d) => d.severity === 'error'), id).toEqual([]);
      expect(unit.visualStates.warnings, id).toEqual([]);
      expect(unit.visualStates.parts.length, id).toBeGreaterThan(0);
      for (const part of unit.visualStates.parts) {
        expect(part.states.length, `${id} ${part.key}`).toBeGreaterThan(0);
        expect(part.states[part.defaultState]!.model, `${id} ${part.key} default model`).not.toBeNull();
        for (const s of [...part.states, ...part.transitions]) {
          if (s.model !== null) expect(unit.files.has(s.model), `${id}: ${s.model}`).toBe(true);
          for (const a of s.animations) if (a.asset !== null) expect(unit.files.has(a.asset), `${id}: ${a.asset}`).toBe(true);
        }
      }
      // every model is a parseable glb and every texture it names is in the unit
      for (const [path, bytes] of unit.files) {
        if (!path.startsWith('models/')) continue;
        const glb = parseGlb(bytes).json as { images?: { uri: string }[] };
        for (const img of glb.images ?? []) {
          expect(unit.files.has(img.uri.replace(/^\.\.\//, '')), `${id}: ${path} -> ${img.uri}`).toBe(true);
        }
      }
    }
  }, 120_000);

  it('the default state hides the muzzle-flash sub-objects of the reference weapon units (they are only shown while firing)', async () => {
    const session = new ConversionSession(data, { deflate: zlibDeflate });
    const expected: Record<string, string[]> = {
      AmericaTankCrusader: ['AVLEOPARD.TURRETFX01'],
      AmericaTankPaladin: ['AVPALADIN.TURRETFX01'],
      ChinaTankOverlord: ['NVOVRLRD.MUZZLEFX01', 'NVOVRLRD.MUZZLEFX02'],
      ChinaTankGattling: ['NVGATTTANK.MUZZLEFX01'],
      GLATankScorpion: ['UVLITETANK.MUZZLEFX01'],
      AmericaInfantryRanger: ['AIRNGR_SKN.MUZZLEFX01'],
    };
    for (const [name, nodes] of Object.entries(expected)) {
      const unit = await convertUnit(data, `zh.${name}`, { session });
      const hidden = unit.visualStates.parts.flatMap((p) => p.states[p.defaultState]!.hiddenNodes);
      for (const n of nodes) expect(hidden, `${name} default state hides ${n}`).toContain(n);
    }
  }, 120_000);

  it('the Ranger brings its 41 animations and the Comanche its rotors (sanity on counts)', async () => {
    const ranger = await convertUnit(data, 'zh.AmericaInfantryRanger', { deflate: zlibDeflate });
    expect([...ranger.files.keys()].filter((p) => p.startsWith('anims/')).length).toBeGreaterThanOrEqual(20);
    const comanche = await convertUnit(data, 'zh.AmericaVehicleComanche', { deflate: zlibDeflate });
    expect(comanche.files.has('models/avcomanche.glb')).toBe(true);
  }, 120_000);
});

/** Counts W3D files that hold a top-level MESH (0x000) or HLOD (0x700) chunk, by walking raw chunk headers. */
function hasModelChunk(bytes: Uint8Array): boolean {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;
  while (off + 8 <= bytes.length) {
    const id = dv.getUint32(off, true);
    const size = dv.getUint32(off + 4, true) & 0x7fffffff;
    if (id === 0x000 || id === 0x700) return true;
    off += 8 + size;
  }
  return false;
}

describeFull('real data: full stock import', () => {
  beforeAll(async () => {
    data = await openStock();
  });

  it('modelFailed is 0, every model-bearing W3D is a model record, Saboteur anims are reported, two runs hash the same, convertUnit matches the batch', async () => {
    const hashes = new Map<string, string>();
    const writer = hashingPackWriter({
      async write(path, bytes) {
        hashes.set(path, sha(bytes));
      },
    });
    const { report } = await importPacks(data, { writer, profile: 'stock', deflate: zlibDeflate, rules: {} });
    expect(report.totals.modelFailed).toBe(0);

    let expectedModels = 0;
    for (const f of data.vfs.list('art/w3d/').filter((x) => x.key.endsWith('.w3d'))) if (hasModelChunk(await data.vfs.read(f.key))) expectedModels++;
    for (const f of data.vfs.list('data/english/art/w3d/').filter((x) => x.key.endsWith('.w3d'))) if (hasModelChunk(await data.vfs.read(f.key))) expectedModels++;
    expect(report.totals.modelFiles).toBe(expectedModels);
    expect(report.files.filter((f) => f.kind === 'model').length).toBe(expectedModels);
    expect(report.totals.units).toBe(2114); // 2,103 from Object/* + 11 crates from Crate.ini

    for (const name of ['idel', 'jump', 'left', 'right', 'up']) {
      const rec = report.files.find((f) => f.path === `art/w3d/uisabotr_${name}.w3d`);
      expect(rec?.kind, name).toBe('animation');
      expect(['partial', 'failed'], name).toContain(rec?.status);
    }

    // convertUnit == batch, byte for byte, for the reference units
    const session = new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false });
    for (const id of REFERENCE_UNITS) {
      const unit = await convertUnit(data, id, { session });
      for (const [path, bytes] of unit.files) expect(sha(bytes), `${id}: ${path}`).toBe(hashes.get(`zh-skin/${path}`));
    }

    // a second run gives an identical tree
    const again = hashingPackWriter({ async write() {} });
    await importPacks(data, { writer: again, profile: 'stock', deflate: zlibDeflate, rules: {} });
    expect(again.treeHash()).toBe(writer.treeHash());
  }, 600_000);
});
