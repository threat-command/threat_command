import { packGlb } from './glb';

export type AccessorType = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';

// Plain glTF 2.0 JSON shapes (subset); `extras` allowed. Indices refer to builder-assigned ids.
// Widened (never narrowed) from the phase-0 contract: texture-info extensions, extra material textures.
export interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  matrix?: number[];
  extensions?: Record<string, unknown>;
  extras?: Record<string, unknown>;
}
export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
  extras?: Record<string, unknown>;
}
export interface GltfMesh {
  name?: string;
  primitives: GltfPrimitive[];
  extras?: Record<string, unknown>;
}
export interface GltfTextureInfo {
  index: number;
  texCoord?: number;
  extensions?: Record<string, unknown>;
}
export interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: {
    baseColorFactor?: [number, number, number, number];
    baseColorTexture?: GltfTextureInfo;
    metallicFactor?: number;
    roughnessFactor?: number;
  };
  emissiveFactor?: [number, number, number];
  emissiveTexture?: GltfTextureInfo;
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff?: number;
  doubleSided?: boolean;
  extensions?: Record<string, unknown>;
  extras?: Record<string, unknown>;
}
export interface GltfAnimChannel {
  sampler: number;
  target: { node: number; path: 'translation' | 'rotation' | 'scale' | 'weights' };
}
export interface GltfAnimSampler {
  /** accessor id of keyframe times */
  input: number;
  /** accessor id of keyframe values */
  output: number;
  interpolation?: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
}

type AccessorData = Float32Array | Uint32Array | Uint16Array | Uint8Array;

const COMPONENTS: Record<AccessorType, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** Shortest decimal that round-trips through float32, as a double: keeps JSON short and deterministic. */
function r32(x: number): number {
  const f = Math.fround(x);
  if (!Number.isFinite(f) || f === 0) return f === 0 ? 0 : f;
  for (let p = 1; p <= 9; p++) {
    const candidate = Number(f.toPrecision(p));
    if (Math.fround(candidate) === f) return candidate;
  }
  return f;
}
const r32s = <T extends number[]>(a: T): T => a.map(r32) as T;

function componentType(data: AccessorData): number {
  if (data instanceof Float32Array) return 5126;
  if (data instanceof Uint32Array) return 5125;
  if (data instanceof Uint16Array) return 5123;
  return 5121;
}

function toLittleEndianBytes(data: AccessorData): Uint8Array {
  if (LITTLE_ENDIAN || data instanceof Uint8Array) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const out = new Uint8Array(data.byteLength);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < data.length; i++) {
    if (data instanceof Float32Array) dv.setFloat32(i * 4, data[i] as number, true);
    else if (data instanceof Uint32Array) dv.setUint32(i * 4, data[i] as number, true);
    else dv.setUint16(i * 2, data[i] as number, true);
  }
  return out;
}

/** Copy `src` keeping only keys in `order`, in that order, dropping undefined values. */
function pick(src: object, order: readonly string[], map?: Record<string, (v: never) => unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const s = src as Record<string, unknown>;
  for (const k of order) {
    const v = s[k];
    if (v === undefined) continue;
    const f = map?.[k];
    out[k] = f ? f(v as never) : v;
  }
  return out;
}

function canonTextureInfo(t: GltfTextureInfo): Record<string, unknown> {
  return pick(t, ['index', 'texCoord', 'extensions']);
}

interface BufferViewRec {
  byteOffset: number;
  byteLength: number;
  target?: number;
}

/**
 * Minimal glTF 2.0 writer. All binary data goes into one buffer, one bufferView per accessor or
 * embedded image, each 4-byte aligned. `toGlb()` is deterministic: fixed top-level key order, fixed
 * per-object key order, float32-rounded numbers, and no timestamps.
 */
export class GltfBuilder {
  private readonly generator: string;
  private readonly binParts: Uint8Array[] = [];
  private binLength = 0;
  private readonly bufferViews: BufferViewRec[] = [];
  private readonly accessors: Record<string, unknown>[] = [];
  private readonly nodes: Record<string, unknown>[] = [];
  private readonly meshes: Record<string, unknown>[] = [];
  private readonly materials: Record<string, unknown>[] = [];
  private readonly skins: Record<string, unknown>[] = [];
  private readonly images: Record<string, unknown>[] = [];
  private readonly samplers: Record<string, unknown>[] = [];
  private readonly textures: Record<string, unknown>[] = [];
  private readonly animations: Record<string, unknown>[] = [];
  private readonly scenes: Record<string, unknown>[] = [];
  private readonly extensionsUsed: string[] = [];
  private readonly extensionsRequired: string[] = [];

  constructor(opts: { generator: string }) {
    this.generator = opts.generator;
  }

  private addView(bytes: Uint8Array, target?: number): number {
    const pad = (4 - (this.binLength % 4)) % 4;
    if (pad) {
      this.binParts.push(new Uint8Array(pad));
      this.binLength += pad;
    }
    const rec: BufferViewRec = { byteOffset: this.binLength, byteLength: bytes.length };
    if (target !== undefined) rec.target = target;
    this.binParts.push(bytes);
    this.binLength += bytes.length;
    this.bufferViews.push(rec);
    return this.bufferViews.length - 1;
  }

  accessor(data: AccessorData, type: AccessorType, opts?: { normalized?: boolean; target?: 'vertex' | 'index'; minMax?: boolean }): number {
    const n = COMPONENTS[type];
    if (data.length === 0 || data.length % n !== 0) throw new RangeError(`accessor: ${data.length} values do not form whole ${type} elements`);
    const count = data.length / n;
    const target = opts?.target === 'vertex' ? TARGET_ARRAY_BUFFER : opts?.target === 'index' ? TARGET_ELEMENT_ARRAY_BUFFER : undefined;
    const view = this.addView(toLittleEndianBytes(data), target);
    const rec: Record<string, unknown> = { bufferView: view, componentType: componentType(data), count, type };
    if (opts?.normalized) rec.normalized = true;
    if (opts?.minMax) {
      const min: number[] = new Array(n).fill(Infinity);
      const max: number[] = new Array(n).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const c = i % n;
        const v = data[i] as number;
        if (v < (min[c] as number)) min[c] = v;
        if (v > (max[c] as number)) max[c] = v;
      }
      const float = data instanceof Float32Array;
      rec.max = float ? r32s(max) : max;
      rec.min = float ? r32s(min) : min;
    }
    this.accessors.push(rec);
    return this.accessors.length - 1;
  }

  node(n: GltfNode): number {
    this.nodes.push(
      pick(n, ['name', 'children', 'mesh', 'skin', 'translation', 'rotation', 'scale', 'matrix', 'extensions', 'extras'], {
        children: (v: number[]) => [...v],
        translation: r32s,
        rotation: r32s,
        scale: r32s,
        matrix: r32s,
      }),
    );
    return this.nodes.length - 1;
  }

  addChild(parent: number, child: number): void {
    const p = this.nodes[parent];
    if (!p) throw new RangeError(`addChild: no node ${parent}`);
    if (!this.nodes[child]) throw new RangeError(`addChild: no node ${child}`);
    const list = (p.children as number[] | undefined) ?? [];
    list.push(child);
    p.children = list;
  }

  scene(roots: number[], name?: string): number {
    const rec: Record<string, unknown> = {};
    if (name !== undefined) rec.name = name;
    rec.nodes = [...roots];
    this.scenes.push(rec);
    return this.scenes.length - 1;
  }

  mesh(m: GltfMesh): number {
    this.meshes.push(
      pick(m, ['name', 'primitives', 'extras'], {
        primitives: (ps: GltfPrimitive[]) => ps.map((p) => pick(p, ['attributes', 'indices', 'material', 'mode', 'extras'], { attributes: (a: Record<string, number>) => ({ ...a }) })),
      }),
    );
    return this.meshes.length - 1;
  }

  material(m: GltfMaterial): number {
    const pbr = m.pbrMetallicRoughness;
    this.materials.push(
      pick(m, ['name', 'pbrMetallicRoughness', 'emissiveTexture', 'emissiveFactor', 'alphaMode', 'alphaCutoff', 'doubleSided', 'extensions', 'extras'], {
        pbrMetallicRoughness: () =>
          pick(pbr as object, ['baseColorFactor', 'baseColorTexture', 'metallicFactor', 'roughnessFactor'], {
            baseColorFactor: r32s,
            baseColorTexture: canonTextureInfo,
            metallicFactor: r32,
            roughnessFactor: r32,
          }),
        emissiveTexture: canonTextureInfo,
        emissiveFactor: r32s,
        alphaCutoff: r32,
      }),
    );
    return this.materials.length - 1;
  }

  skin(s: { joints: number[]; inverseBindMatrices: number; skeleton?: number; name?: string }): number {
    this.skins.push(pick(s, ['name', 'inverseBindMatrices', 'skeleton', 'joints'], { joints: (j: number[]) => [...j] }));
    return this.skins.length - 1;
  }

  imageUri(uri: string, mimeType: 'image/png'): number {
    this.images.push({ uri, mimeType });
    return this.images.length - 1;
  }

  imageBytes(bytes: Uint8Array, mimeType: 'image/png'): number {
    const view = this.addView(bytes);
    this.images.push({ bufferView: view, mimeType });
    return this.images.length - 1;
  }

  sampler(s: { magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }): number {
    this.samplers.push(pick(s, ['magFilter', 'minFilter', 'wrapS', 'wrapT']));
    return this.samplers.length - 1;
  }

  texture(t: { source: number; sampler?: number }): number {
    this.textures.push(pick(t, ['sampler', 'source']));
    return this.textures.length - 1;
  }

  animation(a: { name: string; channels: GltfAnimChannel[]; samplers: GltfAnimSampler[] }): number {
    this.animations.push({
      name: a.name,
      channels: a.channels.map((c) => ({ sampler: c.sampler, target: { node: c.target.node, path: c.target.path } })),
      samplers: a.samplers.map((s) => pick(s, ['input', 'interpolation', 'output'])),
    });
    return this.animations.length - 1;
  }

  useExtension(name: string, required = false): void {
    if (!this.extensionsUsed.includes(name)) this.extensionsUsed.push(name);
    if (required && !this.extensionsRequired.includes(name)) this.extensionsRequired.push(name);
  }

  /** Deterministic: fixed key order, 4-byte alignment, float32 rounding. */
  toGlb(): Uint8Array {
    const doc: Record<string, unknown> = { asset: { version: '2.0', generator: this.generator } };
    if (this.extensionsUsed.length) doc.extensionsUsed = this.extensionsUsed;
    if (this.extensionsRequired.length) doc.extensionsRequired = this.extensionsRequired;
    if (this.scenes.length) doc.scene = 0;
    const lists: [string, Record<string, unknown>[]][] = [
      ['scenes', this.scenes],
      ['nodes', this.nodes],
      ['meshes', this.meshes],
      ['skins', this.skins],
      ['materials', this.materials],
      ['textures', this.textures],
      ['images', this.images],
      ['samplers', this.samplers],
      ['animations', this.animations],
      ['accessors', this.accessors],
    ];
    for (const [key, list] of lists) if (list.length) doc[key] = list;
    let bin: Uint8Array | null = null;
    if (this.bufferViews.length) {
      doc.bufferViews = this.bufferViews.map((v) => {
        const o: Record<string, unknown> = { buffer: 0, byteOffset: v.byteOffset, byteLength: v.byteLength };
        if (v.target !== undefined) o.target = v.target;
        return o;
      });
      const padded = this.binLength + ((4 - (this.binLength % 4)) % 4);
      bin = new Uint8Array(padded);
      let o = 0;
      for (const part of this.binParts) {
        bin.set(part, o);
        o += part.length;
      }
      doc.buffers = [{ byteLength: padded }];
    }
    return packGlb(JSON.stringify(doc), bin);
  }
}
