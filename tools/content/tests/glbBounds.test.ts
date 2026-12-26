// glbExtent on a skinned mesh (2050 look pass): glTF ignores a skinned mesh's own node transform and places its vertices by joint world times inverse bind matrix. The 2050
// infantry were measured through the node transform, 2.26 times too tall, and drew at 45 percent of their intended size.
import { describe, expect, it } from 'vitest';
import { glbExtent, loadMeshoptDecoder, skinMatrixSpread } from '../lib/glbBounds';

/** A one-triangle .glb whose mesh node is scaled by `meshScale`; with `skin`, it is skinned to one joint scaled by `jointScale` (inverse bind: identity, stored plain). */
function glb(opts: { meshScale: number; skin: boolean; jointScale: number }): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]);
  const ibm = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const bin = new Uint8Array(positions.byteLength + ibm.byteLength);
  bin.set(new Uint8Array(positions.buffer), 0);
  bin.set(new Uint8Array(ibm.buffer), positions.byteLength);
  const s = opts.meshScale;
  const j = opts.jointScale;
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0, scale: [s, s, s], ...(opts.skin ? { skin: 0 } : {}) }, { name: 'Joint', scale: [j, j, j] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    ...(opts.skin ? { skins: [{ joints: [1], inverseBindMatrices: 1 }] } : {}),
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }, { buffer: 0, byteOffset: positions.byteLength, byteLength: ibm.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }, { bufferView: 1, componentType: 5126, count: 1, type: 'MAT4' }],
  };
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  const pad = (n: number): number => (4 - (n % 4)) % 4;
  json = Uint8Array.from([...json, ...new Array<number>(pad(json.length)).fill(0x20)]);
  const total = 12 + 8 + json.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, json.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(json, 20);
  const at = 20 + json.length;
  dv.setUint32(at, bin.length, true); dv.setUint32(at + 4, 0x004e4942, true); out.set(bin, at + 8);
  return out;
}

describe('glbExtent', () => {
  it('an ordinary mesh takes its node transform', () => {
    expect(glbExtent(glb({ meshScale: 10, skin: false, jointScale: 2 }))).toEqual([10, 10, 10]);
  });
  it('a skinned mesh ignores its node transform and takes its joint\'s (joint world times inverse bind)', () => {
    expect(glbExtent(glb({ meshScale: 10, skin: true, jointScale: 2 }))).toEqual([2, 2, 2]);
    expect(skinMatrixSpread(glb({ meshScale: 10, skin: true, jointScale: 2 }))).toBe(0);
  });
  it('the vendored meshopt decoder loads in Node', async () => {
    const d = await loadMeshoptDecoder();
    expect(typeof d.decodeGltfBuffer).toBe('function');
  });
});
