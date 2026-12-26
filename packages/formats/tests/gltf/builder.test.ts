import { describe, expect, it } from 'vitest';
import { GltfBuilder } from '../../src/gltf/builder';
import { packGlb, parseGlb } from '../../src/gltf/glb';
import { mat4FromTRS, mat4Identity, mat4Invert, mat4Multiply, mat4TransformPoint, quatMultiply, quatRotate } from '../../src/gltf/math';

function sample(): GltfBuilder {
  const b = new GltfBuilder({ generator: 'test' });
  const pos = b.accessor(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 2, 0.1]), 'VEC3', { target: 'vertex', minMax: true });
  const idx = b.accessor(Uint16Array.from([0, 1, 2]), 'SCALAR', { target: 'index' });
  const material = b.material({ pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.3, 1], metallicFactor: 0, roughnessFactor: 1 }, alphaMode: 'MASK', alphaCutoff: 0.376 });
  const mesh = b.mesh({ name: 'tri', primitives: [{ attributes: { POSITION: pos }, indices: idx, material }] });
  const root = b.node({ name: 'root', rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] });
  const child = b.node({ name: 'child', mesh, translation: [1, 2, 3] });
  b.addChild(root, child);
  b.scene([root], 'scene');
  return b;
}

describe('GltfBuilder', () => {
  it('writes a valid GLB container: magic, version 2, total length, 4-byte aligned chunks', () => {
    const glb = sample().toGlb();
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x46546c67);
    expect(dv.getUint32(4, true)).toBe(2);
    expect(dv.getUint32(8, true)).toBe(glb.length);
    let o = 12;
    const types: number[] = [];
    while (o < glb.length) {
      const len = dv.getUint32(o, true);
      expect(len % 4).toBe(0);
      types.push(dv.getUint32(o + 4, true));
      o += 8 + len;
    }
    expect(o).toBe(glb.length);
    expect(types).toEqual([0x4e4f534a, 0x004e4942]); // JSON then BIN
    expect(glb.length % 4).toBe(0);
  });

  it('emits JSON with min/max on POSITION, the node tree, material and scene', () => {
    const { json, bin } = parseGlb(sample().toGlb());
    const j = json as Record<string, any>;
    expect(j.asset).toEqual({ version: '2.0', generator: 'test' });
    expect(j.scene).toBe(0);
    expect(j.scenes).toEqual([{ name: 'scene', nodes: [0] }]);
    const pos = j.accessors[0];
    expect(pos).toMatchObject({ componentType: 5126, count: 3, type: 'VEC3' });
    expect(pos.min).toEqual([0, 0, 0]);
    expect(pos.max).toEqual([1, 2, expect.closeTo(0.1, 6)]);
    expect(j.accessors[1]).toMatchObject({ componentType: 5123, count: 3, type: 'SCALAR' });
    expect(j.bufferViews[0]).toMatchObject({ buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 });
    expect(j.bufferViews[1]).toMatchObject({ byteLength: 6, target: 34963 });
    // every view starts on a 4-byte boundary even though the index data is 6 bytes long
    for (const v of j.bufferViews) expect(v.byteOffset % 4).toBe(0);
    expect(j.buffers[0].byteLength).toBe(bin!.length);
    expect(j.nodes[0].children).toEqual([1]);
    expect(j.nodes[1]).toMatchObject({ name: 'child', mesh: 0, translation: [1, 2, 3] });
    expect(j.materials[0]).toEqual({ pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.3, 1], metallicFactor: 0, roughnessFactor: 1 }, alphaMode: 'MASK', alphaCutoff: 0.376 });
    // the binary chunk really holds the vertex floats
    const floats = new Float32Array(bin!.buffer.slice(bin!.byteOffset, bin!.byteOffset + 36));
    expect(Array.from(floats.slice(3, 6))).toEqual([1, 0, 0]);
  });

  it('is byte-identical across two builds', () => {
    expect(Array.from(sample().toGlb())).toEqual(Array.from(sample().toGlb()));
  });

  it('writes float32-rounded numbers as short decimals, not 0.30000001192092896', () => {
    const glb = sample().toGlb();
    const text = new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true)));
    expect(text).toContain('"baseColorFactor":[0.1,0.2,0.3,1]');
    expect(text).toContain('"alphaCutoff":0.376');
    expect(text).not.toContain('0.30000001');
  });

  it('records extensions, images, samplers, textures, skins and animations', () => {
    const b = new GltfBuilder({ generator: 'test' });
    b.useExtension('KHR_materials_unlit');
    b.useExtension('KHR_materials_unlit');
    b.useExtension('EXT_required', true);
    const img = b.imageUri('../textures/a.png', 'image/png');
    const emb = b.imageBytes(Uint8Array.of(1, 2, 3), 'image/png');
    const s = b.sampler({ magFilter: 9729, wrapS: 33071 });
    const t = b.texture({ source: img, sampler: s });
    b.texture({ source: emb });
    const j0 = b.node({ name: 'j0' });
    const ibm = b.accessor(new Float32Array(16), 'MAT4');
    b.skin({ joints: [j0], inverseBindMatrices: ibm, skeleton: j0 });
    const times = b.accessor(Float32Array.from([0, 1]), 'SCALAR', { minMax: true });
    const vals = b.accessor(Float32Array.from([0, 0, 0, 1, 1, 1]), 'VEC3');
    b.animation({ name: 'move', channels: [{ sampler: 0, target: { node: j0, path: 'translation' } }], samplers: [{ input: times, output: vals, interpolation: 'LINEAR' }] });
    b.scene([j0]);
    const j = parseGlb(b.toGlb()).json as Record<string, any>;
    expect(j.extensionsUsed).toEqual(['KHR_materials_unlit', 'EXT_required']);
    expect(j.extensionsRequired).toEqual(['EXT_required']);
    expect(j.images[0]).toEqual({ uri: '../textures/a.png', mimeType: 'image/png' });
    expect(j.images[1]).toMatchObject({ bufferView: expect.any(Number), mimeType: 'image/png' });
    expect(j.samplers[0]).toEqual({ magFilter: 9729, wrapS: 33071 });
    expect(j.textures).toEqual([{ sampler: 0, source: 0 }, { source: 1 }]);
    expect(t).toBe(0);
    expect(j.skins[0]).toEqual({ inverseBindMatrices: 0, skeleton: 0, joints: [0] });
    expect(j.animations[0].name).toBe('move');
    expect(j.accessors[1]).toMatchObject({ min: [0], max: [1] });
    // the embedded image view has no vertex/index target
    expect(j.bufferViews[j.images[1].bufferView].target).toBeUndefined();
  });

  it('omits the BIN chunk and buffers when there is no binary data', () => {
    const b = new GltfBuilder({ generator: 'test' });
    b.scene([b.node({ name: 'empty' })]);
    const { json, bin } = parseGlb(b.toGlb());
    expect(bin).toBeNull();
    expect((json as Record<string, unknown>).buffers).toBeUndefined();
  });

  it('rejects empty or ragged accessor data and bad child links', () => {
    const b = new GltfBuilder({ generator: 'test' });
    expect(() => b.accessor(new Float32Array(0), 'VEC3')).toThrow(RangeError);
    expect(() => b.accessor(new Float32Array(4), 'VEC3')).toThrow(RangeError);
    const n = b.node({});
    expect(() => b.addChild(n, 99)).toThrow(RangeError);
    expect(() => b.addChild(99, n)).toThrow(RangeError);
  });

  it('packGlb pads JSON with spaces and BIN with zeros; parseGlb rejects corrupt containers', () => {
    const glb = packGlb('{"a":1}', Uint8Array.of(1, 2, 3));
    expect(glb.length % 4).toBe(0);
    const parsed = parseGlb(glb);
    expect(parsed.json).toEqual({ a: 1 });
    expect(Array.from(parsed.bin!)).toEqual([1, 2, 3, 0]);
    const bad = glb.slice();
    bad[8] += 4;
    expect(() => parseGlb(bad)).toThrow(/length/);
    expect(() => parseGlb(Uint8Array.from({ length: 30 }, () => 1))).toThrow(/magic/);
  });

  it('round-trips non-ASCII names through UTF-8', () => {
    const b = new GltfBuilder({ generator: 'test' });
    b.scene([b.node({ name: 'café 中 😀' })]);
    expect(((parseGlb(b.toGlb()).json as any).nodes[0]).name).toBe('café 中 😀');
  });
});

describe('gltf math', () => {
  it('composes and inverts TRS matrices (column-major, T*R*S)', () => {
    const q = [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const; // 90 degrees about Z
    const m = mat4FromTRS([1, 2, 3], q, [2, 2, 2]);
    // point (1,0,0): scale -> (2,0,0), rotate 90deg about Z -> (0,2,0), translate -> (1,4,3)
    const p = mat4TransformPoint(m, [1, 0, 0]);
    expect(p[0]).toBeCloseTo(1, 12);
    expect(p[1]).toBeCloseTo(4, 12);
    expect(p[2]).toBeCloseTo(3, 12);
    const back = mat4Multiply(mat4Invert(m), m);
    const id = mat4Identity();
    for (let i = 0; i < 16; i++) expect(back[i]).toBeCloseTo(id[i]!, 12);
  });

  it('multiplies quaternions as "b first, then a" and rotates vectors', () => {
    const rx90 = [Math.SQRT1_2, 0, 0, Math.SQRT1_2] as const;
    const rz90 = [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const;
    // (rz * rx) applied to +Y: rx first -> +Z, then rz leaves +Z -> +Z
    const a = quatRotate(quatMultiply(rz90, rx90), [0, 1, 0]);
    expect(a[0]).toBeCloseTo(0, 12);
    expect(a[1]).toBeCloseTo(0, 12);
    expect(a[2]).toBeCloseTo(1, 12);
    // (rx * rz) applied to +Y: rz first -> -X, then rx leaves -X -> -X
    const b = quatRotate(quatMultiply(rx90, rz90), [0, 1, 0]);
    expect(b[0]).toBeCloseTo(-1, 12);
    expect(b[1]).toBeCloseTo(0, 12);
    expect(b[2]).toBeCloseTo(0, 12);
  });
});
