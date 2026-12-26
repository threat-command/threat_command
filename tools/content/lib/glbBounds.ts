// The axis-aligned size of a .glb's meshes in the model's own units (metres by the unit asset contract), with every node transform applied, from the POSITION accessors'
// min and max alone (no vertex buffer is decoded, so a meshopt-compressed shipped model reads as cheaply as a source one). The result is [x, y, z] in glTF space: y is up, and by
// the contract's frame F (the -90 degrees about X on the root) the model's length is x and its width is z.
//
// A skinned mesh is the exception glTF makes: its own node transform is ignored, and each vertex is placed by its joints (joint world matrix times inverse bind matrix). Reading it
// like an ordinary mesh measured the 2050 infantry 2.26 times taller than they draw (a Levy 7.47 instead of 3.30), and the bindings' scale, fitted to that, drew every soldier at
// 45 percent of the intended size (2050 look pass, 2026-10-21). So a skinned primitive's corners go through the skin matrix of its first joint instead; in the bind pose every
// joint's matrix is the same (checked: `skinMatrixSpread`), so one joint stands for all. That needs the inverse bind matrices, which a shipped model stores meshopt-compressed:
// pass a ready `MeshoptDecoder` (`loadMeshoptDecoder`) for those.
type Vec3 = [number, number, number];
export interface GltfNode { children?: number[]; mesh?: number; skin?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }
interface MeshoptExt { buffer: number; byteOffset?: number; byteLength: number; byteStride: number; mode: string; count: number; filter?: string }
export interface Gltf {
  scene?: number; scenes?: { nodes?: number[] }[]; nodes?: GltfNode[];
  meshes?: { primitives: { attributes: Record<string, number> }[] }[];
  accessors?: { min?: number[]; max?: number[]; bufferView?: number; byteOffset?: number; count?: number }[];
  skins?: { joints: number[]; inverseBindMatrices?: number }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; extensions?: { EXT_meshopt_compression?: MeshoptExt } }[];
}

/** The part of meshoptimizer's `MeshoptDecoder` this file uses. */
export interface MeshoptDecoderLike {
  decodeGltfBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array, mode: string, filter?: string): void;
}

/** The meshopt decoder the game vendors (`packages/client/vendor/decoders/meshopt_decoder.js`), loaded in Node and ready. */
export async function loadMeshoptDecoder(): Promise<MeshoptDecoderLike> {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../packages/client/vendor/decoders/meshopt_decoder.js', import.meta.url), 'utf8');
  // the file is a UMD script that assigns `self.MeshoptDecoder` when there is no module system; run it as one
  const decoder = new Function('self', `${src}\n;return MeshoptDecoder;`)({}) as MeshoptDecoderLike & { ready: Promise<void> };
  await decoder.ready;
  return decoder;
}

/** Column-major 4x4, as glTF stores `matrix`. */
export type Mat = number[];
const IDENTITY: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}

function localMatrix(n: GltfNode): Mat {
  if (n.matrix !== undefined) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const r00 = 1 - 2 * (y! * y! + z! * z!), r01 = 2 * (x! * y! - z! * w!), r02 = 2 * (x! * z! + y! * w!);
  const r10 = 2 * (x! * y! + z! * w!), r11 = 1 - 2 * (x! * x! + z! * z!), r12 = 2 * (y! * z! - x! * w!);
  const r20 = 2 * (x! * z! - y! * w!), r21 = 2 * (y! * z! + x! * w!), r22 = 1 - 2 * (x! * x! + y! * y!);
  return [r00 * sx!, r10 * sx!, r20 * sx!, 0, r01 * sy!, r11 * sy!, r21 * sy!, 0, r02 * sz!, r12 * sz!, r22 * sz!, 0, tx!, ty!, tz!, 1];
}

/** The JSON chunk of a .glb. */
export function glbJson(bytes: Uint8Array): Gltf {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as Gltf;
}

/** The binary chunk of a .glb (empty when it has none). */
export function glbBin(bytes: Uint8Array): Uint8Array {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const at = 20 + jsonLen;
  if (at + 8 > bytes.byteLength) return new Uint8Array(0);
  return bytes.subarray(at + 8, at + 8 + dv.getUint32(at, true));
}

/** The inverse bind matrices of a skin, decoded (meshopt-compressed or plain); identity for a skin that has none. */
export function inverseBindMatrices(g: Gltf, bin: Uint8Array, skin: number, meshopt: MeshoptDecoderLike | undefined): Mat[] {
  const s = g.skins![skin]!;
  if (s.inverseBindMatrices === undefined) return s.joints.map(() => IDENTITY);
  const acc = g.accessors![s.inverseBindMatrices]!;
  const view = g.bufferViews![acc.bufferView!]!;
  const ext = view.extensions?.EXT_meshopt_compression;
  let raw: Uint8Array;
  if (ext !== undefined) {
    if (meshopt === undefined) throw new Error('a skinned model with meshopt-compressed inverse bind matrices needs a MeshoptDecoder');
    raw = new Uint8Array(ext.count * ext.byteStride);
    meshopt.decodeGltfBuffer(raw, ext.count, ext.byteStride, bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength), ext.mode, ext.filter ?? 'NONE');
  } else {
    raw = bin.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  }
  const f = new Float32Array(raw.buffer, raw.byteOffset + (acc.byteOffset ?? 0), s.joints.length * 16);
  return s.joints.map((_, k) => Array.from(f.subarray(k * 16, k * 16 + 16)));
}

/** World matrix of every node reachable from the scene's roots. */
export function worldMatrices(g: Gltf): Mat[] {
  const nodes = g.nodes ?? [];
  const out: Mat[] = [];
  const walk = (i: number, parent: Mat): void => {
    const m = multiply(parent, localMatrix(nodes[i]!));
    out[i] = m;
    for (const c of nodes[i]!.children ?? []) walk(c, m);
  };
  for (const r of g.scenes?.[g.scene ?? 0]?.nodes ?? []) walk(r, IDENTITY);
  return out;
}

/** The skin matrices (joint world times inverse bind) of one skin, one per joint. */
export function skinMatrices(g: Gltf, world: Mat[], bin: Uint8Array, skin: number, meshopt: MeshoptDecoderLike | undefined): Mat[] {
  const ibm = inverseBindMatrices(g, bin, skin, meshopt);
  return g.skins![skin]!.joints.map((j, k) => multiply(world[j] ?? IDENTITY, ibm[k]!));
}

/** The largest difference between any joint's skin matrix and the first one's, over every skin: 0 for a model in its bind pose. */
export function skinMatrixSpread(bytes: Uint8Array, meshopt?: MeshoptDecoderLike): number {
  const g = glbJson(bytes);
  const world = worldMatrices(g);
  const bin = glbBin(bytes);
  let spread = 0;
  for (let s = 0; s < (g.skins ?? []).length; s++) {
    const ms = skinMatrices(g, world, bin, s, meshopt);
    for (const m of ms) for (let i = 0; i < 16; i++) spread = Math.max(spread, Math.abs(m[i]! - ms[0]![i]!));
  }
  return spread;
}

export function glbExtent(bytes: Uint8Array, meshopt?: MeshoptDecoderLike): Vec3 {
  const g = glbJson(bytes);
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  const nodes = g.nodes ?? [];
  const world = worldMatrices(g);
  const bin = glbBin(bytes);
  const skinned = new Map<number, Mat>();
  nodes.forEach((n, i) => {
    if (n.mesh === undefined || world[i] === undefined) return;
    // a skinned mesh ignores its own node transform: the first joint's skin matrix places it (all joints agree in the bind pose)
    let m = world[i]!;
    if (n.skin !== undefined) {
      if (!skinned.has(n.skin)) skinned.set(n.skin, skinMatrices(g, world, bin, n.skin, meshopt)[0] ?? IDENTITY);
      m = skinned.get(n.skin)!;
    }
    for (const prim of g.meshes![n.mesh]!.primitives) {
      const a = g.accessors![prim.attributes['POSITION']!]!;
      if (a.min === undefined || a.max === undefined) continue;
      for (let corner = 0; corner < 8; corner++) {
        const p = [corner & 1 ? a.min[0]! : a.max[0]!, corner & 2 ? a.min[1]! : a.max[1]!, corner & 4 ? a.min[2]! : a.max[2]!];
        for (let axis = 0; axis < 3; axis++) {
          const v = m[axis]! * p[0]! + m[4 + axis]! * p[1]! + m[8 + axis]! * p[2]! + m[12 + axis]!;
          if (v < lo[axis]!) lo[axis] = v;
          if (v > hi[axis]!) hi[axis] = v;
        }
      }
    }
  });
  if (!Number.isFinite(lo[0])) throw new Error('the model has no mesh');
  return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
}

export const COMPONENT: Record<number, { bytes: number; read: (dv: DataView, at: number) => number; norm: number }> = {
  5120: { bytes: 1, read: (dv, at) => dv.getInt8(at), norm: 127 },
  5121: { bytes: 1, read: (dv, at) => dv.getUint8(at), norm: 255 },
  5122: { bytes: 2, read: (dv, at) => dv.getInt16(at, true), norm: 32767 },
  5123: { bytes: 2, read: (dv, at) => dv.getUint16(at, true), norm: 65535 },
  5126: { bytes: 4, read: (dv, at) => dv.getFloat32(at, true), norm: 1 },
};

/** The bytes of one buffer view, meshopt-decoded when it is compressed. */
export function viewBytes(g: Gltf, bin: Uint8Array, view: number, meshopt: MeshoptDecoderLike | undefined): Uint8Array {
  const v = g.bufferViews![view]!;
  const ext = v.extensions?.EXT_meshopt_compression;
  if (ext === undefined) return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  if (meshopt === undefined) throw new Error('a meshopt-compressed model needs a MeshoptDecoder');
  const raw = new Uint8Array(ext.count * ext.byteStride);
  meshopt.decodeGltfBuffer(raw, ext.count, ext.byteStride, bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength), ext.mode, ext.filter ?? 'NONE');
  return raw;
}

/** The convex hull (counter-clockwise, no repeated first point) of 2D points: Andrew's monotone chain. */
export function convexHull2D(points: readonly (readonly [number, number])[]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p.map(([x, y]) => [x, y]);
  const cross = (o: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop(); lower.push([q[0], q[1]]); }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]!; while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop(); upper.push([q[0], q[1]]); }
  lower.pop(); upper.pop();
  return [...lower, ...upper];
}

/**
 * The top-down silhouette of a .glb's meshes: the convex hull of every vertex's (x, z) in glTF space, in the model's own units, with every node transform applied. The 2050
 * footprints are fitted to it (`tools/content/fit-footprints.ts`): the accessor min and max `glbExtent` reads are the box of a model that may stand turned, so they over-state
 * the size of a turned building. Needs a `MeshoptDecoder` for a shipped model (its positions are meshopt-compressed and quantised). Skinned meshes are skipped.
 */
export function glbHull(bytes: Uint8Array, meshopt?: MeshoptDecoderLike): [number, number][] {
  const g = glbJson(bytes);
  const world = worldMatrices(g);
  const bin = glbBin(bytes);
  const pts: [number, number][] = [];
  (g.nodes ?? []).forEach((n, i) => {
    if (n.mesh === undefined || world[i] === undefined || n.skin !== undefined) return;
    const m = world[i]!;
    for (const prim of g.meshes![n.mesh]!.primitives) {
      const a = g.accessors![prim.attributes['POSITION']!]! as { bufferView?: number; byteOffset?: number; count?: number; componentType?: number; normalized?: boolean };
      const c = COMPONENT[a.componentType ?? 5126]!;
      const view = g.bufferViews![a.bufferView!]! as { byteStride?: number };
      const raw = viewBytes(g, bin, a.bufferView!, meshopt);
      const stride = view.byteStride ?? c.bytes * 3;
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const k = a.normalized === true ? 1 / c.norm : 1;
      for (let v = 0; v < (a.count ?? 0); v++) {
        const at = (a.byteOffset ?? 0) + v * stride;
        const px = c.read(dv, at) * k, py = c.read(dv, at + c.bytes) * k, pz = c.read(dv, at + 2 * c.bytes) * k;
        pts.push([m[0]! * px + m[4]! * py + m[8]! * pz + m[12]!, m[2]! * px + m[6]! * py + m[10]! * pz + m[14]!]);
      }
    }
  });
  if (pts.length === 0) throw new Error('the model has no mesh');
  return convexHull2D(pts);
}
