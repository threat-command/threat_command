// A tiny synthetic unit pack for the ship tests, built in the test: no real content is read or committed. One unit "Tank" with a LOD0, a LOD1 and a damaged model that embed the same
// images (so the shared-texture path is exercised), a wreck unit, a team mask and an animation file.
import { crc32, deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeGlb } from '../glb';
import type { Gltf } from '../glb';

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** A w x h RGBA PNG of deterministic noise (so every texture of a different `seed` differs, and an encoder has something to chew on). */
export function noisePng(w: number, h: number, seed: number): Uint8Array {
  const raw = new Uint8Array(h * (1 + w * 4));
  let s = seed * 2654435761 >>> 0;
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    for (let x = 0; x < w * 4; x++) { s = (s * 1664525 + 1013904223) >>> 0; raw[y * (1 + w * 4) + 1 + x] = (s >>> 24) & 0xff; }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** A glb: BODY -> TURRET (with a mesh), one material with colour, normal and metallic-roughness maps embedded as PNG, and a team mask named in extras. */
export function tankGlb(opts: { images: Uint8Array[]; mask: string; name: string }): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uvs = new Float32Array([0, 0, 1, 0, 0, 1]);
  const indices = new Uint16Array([0, 1, 2, 0]); // padded to 4-byte alignment; count 3
  const blobs: Uint8Array[] = [new Uint8Array(positions.buffer), new Uint8Array(normals.buffer), new Uint8Array(uvs.buffer), new Uint8Array(indices.buffer), ...opts.images];
  const views: NonNullable<Gltf['bufferViews']> = [];
  let off = 0;
  const pad = (n: number): number => (n + 3) & ~3;
  for (const b of blobs) { views.push({ buffer: 0, byteOffset: off, byteLength: b.length }); off += pad(b.length); }
  const bin = new Uint8Array(off);
  let o = 0;
  for (const b of blobs) { bin.set(b, o); o += pad(b.length); }
  const json: Gltf = {
    asset: { version: '2.0' },
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: opts.name, children: [1] }, { name: 'TURRET', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{
      name: `${opts.name}_mat`,
      pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } },
      normalTexture: { index: 1 },
      extras: { gen: { teamColor: 'texture', teamMask: opts.mask } },
    }],
    textures: opts.images.map((_, i) => ({ source: i })),
    images: opts.images.map((_, i) => ({ name: `img${i}`, mimeType: 'image/png', bufferView: 4 + i })),
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: views, buffers: [{ byteLength: bin.length }],
  } as Gltf;
  return writeGlb(json, bin);
}

export interface SynthPack { dir: string; unitId: string; shared: Uint8Array[] }

/** Writes `<root>/u2050-test/` and returns it. Images: three 16x16 textures shared by LOD0, LOD1 and damaged (different 'detail' would differ; sharing is the point). */
export function writeSyntheticPack(root: string): SynthPack {
  const dir = join(root, 'u2050-test');
  for (const d of ['models', 'visual-states', 'textures', 'anims']) mkdirSync(join(dir, d), { recursive: true });
  const shared = [noisePng(16, 16, 1), noisePng(16, 16, 2), noisePng(16, 16, 3)];
  const lod0 = [noisePng(32, 32, 11), noisePng(32, 32, 12), noisePng(32, 32, 13)];
  writeFileSync(join(dir, 'models/tank.glb'), tankGlb({ images: lod0, mask: 'textures/tank_team.png', name: 'TANK' }));
  writeFileSync(join(dir, 'models/tank_lod1.glb'), tankGlb({ images: shared, mask: 'textures/tank_lod1_team.png', name: 'TANK' }));
  writeFileSync(join(dir, 'models/tank_damaged.glb'), tankGlb({ images: shared, mask: 'textures/tank_lod1_team.png', name: 'TANK' }));
  writeFileSync(join(dir, 'models/tank_wreck.glb'), tankGlb({ images: shared, mask: 'textures/tank_lod1_team.png', name: 'TANK' }));
  writeFileSync(join(dir, 'textures/tank_team.png'), noisePng(32, 32, 21));
  writeFileSync(join(dir, 'textures/tank_lod1_team.png'), noisePng(16, 16, 22));
  writeFileSync(join(dir, 'anims/tank.glb'), tankGlb({ images: [], mask: 'textures/tank_lod1_team.png', name: 'ANIM' }).subarray(0));
  const state = (model: string, conditions: string[][]): unknown => ({ conditions, model, animations: [{ asset: 'anims/tank.glb', clip: 'idle', idle: false, distanceCovered: 0 }], animationMode: 'loop', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [] });
  const vs = (id: string, states: unknown[]): unknown => ({ schema: 'gen.visual-states/0', id, parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0, states, transitions: [] }], warnings: [] });
  writeFileSync(join(dir, 'visual-states/u2050.Tank.json'), JSON.stringify(vs('u2050.Tank', [state('models/tank.glb', [[]]), state('models/tank_damaged.glb', [['reallyDamaged']])])));
  writeFileSync(join(dir, 'visual-states/u2050.TankWreck.json'), JSON.stringify(vs('u2050.TankWreck', [state('models/tank_wreck.glb', [[]])])));
  writeFileSync(join(dir, 'bindings.json'), JSON.stringify({ schema: 'gen.skin-bindings/0', bindings: { 'u2050.Tank': { visualStates: 'visual-states/u2050.Tank.json' }, 'u2050.TankWreck': { visualStates: 'visual-states/u2050.TankWreck.json' } } }));
  const u = (id: string, kinds: string[]): unknown => ({ id, label: id, faction: 'test', general: 'u2050.FactionTest', category: 'vehicle', kinds, variations: [] });
  writeFileSync(join(dir, 'units.json'), JSON.stringify({ schema: 'gen.units/0', factions: [{ id: 'u2050.FactionTest', label: 'Test', faction: 'test', isBase: true, playable: true }], units: [u('u2050.Tank', ['vehicle']), u('u2050.TankWreck', ['wreck'])] }));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({ schema: 'gen.pack/0', id: 'u2050.test', kind: 'unit', version: '0.0.1', dependencies: [], generator: { name: 'test', version: '0' } }));
  return { dir, unitId: 'u2050.Tank', shared };
}

export interface SynthUnit { id: string; seed: number; label: string }

/** Writes `<root>/<pack>/` with one vehicle per entry: its own glb, team mask and visual states (`seed` changes the texture bytes, `label` the units.json entry). Returns the dir. */
export function writeSyntheticUnits(root: string, pack: string, units: SynthUnit[]): string {
  const dir = join(root, pack);
  for (const d of ['models', 'visual-states', 'textures']) mkdirSync(join(dir, d), { recursive: true });
  const bindings: Record<string, { visualStates: string }> = {};
  for (const u of units) {
    const slug = u.id.replace(/^u2050\./, '').toLowerCase();
    const model = `models/${slug}.glb`;
    const mask = `textures/${slug}_team.png`;
    // colour, normal and metallic-roughness maps (tankGlb's material points at all three)
    const images = [noisePng(16, 16, u.seed), noisePng(16, 16, u.seed + 10), noisePng(16, 16, u.seed + 20)];
    writeFileSync(join(dir, model), tankGlb({ images, mask, name: slug.toUpperCase() }));
    writeFileSync(join(dir, mask), noisePng(16, 16, u.seed + 50));
    const state = { conditions: [[]], model, animations: [], animationMode: 'loop', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [] };
    const visualStates = `visual-states/${u.id}.json`;
    writeFileSync(join(dir, visualStates), JSON.stringify({ schema: 'gen.visual-states/0', id: u.id, parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0, states: [state], transitions: [] }], warnings: [] }));
    bindings[u.id] = { visualStates };
  }
  writeFileSync(join(dir, 'bindings.json'), JSON.stringify({ schema: 'gen.skin-bindings/0', bindings }, null, 2));
  const list = units.map((u) => ({ id: u.id, label: u.label, faction: 'test', general: 'u2050.FactionTest', category: 'vehicle', kinds: ['vehicle'], variations: [] }));
  writeFileSync(join(dir, 'units.json'), JSON.stringify({ schema: 'gen.units/0', factions: [{ id: 'u2050.FactionTest', label: 'Test', faction: 'test', isBase: true, playable: true }], units: list }, null, 2));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({ schema: 'gen.pack/0', id: `u2050.${pack.replace(/^u2050-/, '')}`, kind: 'unit', version: '0.0.1', dependencies: [], generator: { name: 'test', version: '0' } }));
  return dir;
}
