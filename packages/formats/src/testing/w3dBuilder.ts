/**
 * Synthetic W3D builders for tests. Everything here writes the on-disk layout of EA's `w3d_file.h`
 * from plain numbers, so no EA bytes are needed anywhere. Used by WP-B tests and by the pipeline test.
 */
import { ANIM_CHANNEL, W3D_CHUNK } from '../w3d/ids';

// ---------------------------------------------------------------------------------------------
// byte-level writer

class ByteOut {
  private bytes: number[] = [];
  u8(v: number): this {
    this.bytes.push(v & 255);
    return this;
  }
  u16(v: number): this {
    return this.u8(v).u8(v >> 8);
  }
  u32(v: number): this {
    return this.u8(v).u8(v >>> 8).u8(v >>> 16).u8(v >>> 24);
  }
  i32(v: number): this {
    return this.u32(v >>> 0);
  }
  f32(v: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, v, true);
    for (const x of b) this.bytes.push(x);
    return this;
  }
  /** Fixed-width NUL-padded latin1 string. */
  fixed(s: string, width: number): this {
    for (let i = 0; i < width; i++) this.u8(i < s.length ? s.charCodeAt(i) : 0);
    return this;
  }
  /** NUL-terminated string. */
  cstr(s: string): this {
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i));
    return this.u8(0);
  }
  raw(b: ArrayLike<number>): this {
    for (let i = 0; i < b.length; i++) this.u8(b[i] as number);
    return this;
  }
  done(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** A data chunk: id, size, payload. */
export function chunk(id: number, payload: Uint8Array): Uint8Array {
  return concat(new ByteOut().u32(id).u32(payload.length).done(), payload);
}

/** A wrapper chunk (size MSB set) containing other chunks. */
export function wrapper(id: number, children: Uint8Array[]): Uint8Array {
  const body = concat(...children);
  return concat(new ByteOut().u32(id).u32((body.length | 0x80000000) >>> 0).done(), body);
}

/** A whole file is just its top-level chunks back to back. */
export function w3dFile(...chunks: Uint8Array[]): Uint8Array {
  return concat(...chunks);
}

// ---------------------------------------------------------------------------------------------
// meshes

export interface ShaderSpec {
  depthCompare?: number;
  depthMask?: number;
  destBlend?: number;
  priGradient?: number;
  secGradient?: number;
  srcBlend?: number;
  texturing?: number;
  detailColorFunc?: number;
  detailAlphaFunc?: number;
  alphaTest?: number;
}

/** Opaque, textured (src ONE, dst ZERO). */
export const SHADER_OPAQUE: ShaderSpec = { srcBlend: 1, destBlend: 0, texturing: 1 };
/** Opaque with alpha test (reference 0x60). */
export const SHADER_ALPHATEST: ShaderSpec = { srcBlend: 1, destBlend: 0, texturing: 1, alphaTest: 1 };
/** SRC_ALPHA / ONE_MINUS_SRC_ALPHA. */
export const SHADER_BLEND: ShaderSpec = { srcBlend: 2, destBlend: 5, texturing: 1, depthMask: 0 };
/** ONE / ONE, depth write off. */
export const SHADER_ADD: ShaderSpec = { srcBlend: 1, destBlend: 1, texturing: 1, depthMask: 0 };

export function shaderBytes(s: ShaderSpec): Uint8Array {
  return new ByteOut()
    .u8(s.depthCompare ?? 3)
    .u8(s.depthMask ?? 1)
    .u8(0) // ColorMask (obsolete)
    .u8(s.destBlend ?? 0)
    .u8(0) // FogFunc (obsolete)
    .u8(s.priGradient ?? 1)
    .u8(s.secGradient ?? 0)
    .u8(s.srcBlend ?? 1)
    .u8(s.texturing ?? 0)
    .u8(s.detailColorFunc ?? 0)
    .u8(s.detailAlphaFunc ?? 0)
    .u8(0) // ShaderPreset (obsolete)
    .u8(s.alphaTest ?? 0)
    .u8(0) // PostDetailColorFunc
    .u8(0) // PostDetailAlphaFunc
    .u8(0)
    .done();
}

export interface VertexMaterialSpec {
  name?: string;
  attributes?: number;
  diffuse?: [number, number, number];
  emissive?: [number, number, number];
  opacity?: number;
  mapperArgs0?: string;
}

function vertexMaterialChunk(v: VertexMaterialSpec): Uint8Array {
  const rgb = (c: readonly number[]) => new ByteOut().u8(c[0] ?? 0).u8(c[1] ?? 0).u8(c[2] ?? 0).u8(0).done();
  const info = concat(
    new ByteOut().u32(v.attributes ?? 0).done(),
    rgb([255, 255, 255]),
    rgb(v.diffuse ?? [255, 255, 255]),
    rgb([0, 0, 0]),
    rgb(v.emissive ?? [0, 0, 0]),
    new ByteOut().f32(1).f32(v.opacity ?? 1).f32(0).done(),
  );
  const children = [chunk(W3D_CHUNK.VERTEX_MATERIAL_NAME, new ByteOut().cstr(v.name ?? 'vm').done()), chunk(W3D_CHUNK.VERTEX_MATERIAL_INFO, info)];
  if (v.mapperArgs0 !== undefined) children.push(chunk(W3D_CHUNK.VERTEX_MAPPER_ARGS0, new ByteOut().cstr(v.mapperArgs0).done()));
  return wrapper(W3D_CHUNK.VERTEX_MATERIAL, children);
}

export interface TextureSpec {
  name: string;
  /** `W3dTextureInfoStruct.Attributes` (e.g. clamp bits). Omit for no info chunk. */
  attributes?: number;
}

export interface StageSpec {
  textureIds: number[];
  texcoords?: number[];
}
export interface PassSpec {
  vertexMaterialIds?: number[];
  shaderIds?: number[];
  /** RGBA bytes per vertex */
  dcg?: number[];
  stages?: StageSpec[];
}

export interface MeshSpec {
  name: string;
  container?: string;
  /** Extra attribute bits (HIDDEN 0x1000, TWO_SIDED 0x2000, GEOMETRY_TYPE_SKIN 0x20000). */
  attributes?: number;
  /** x y z per vertex */
  positions: number[];
  normals?: number[];
  /** 3 vertex indices per triangle */
  triangles: number[];
  /** 3 floats per triangle; defaults to zeros */
  triangleNormals?: number[];
  /** bone index per vertex: written as vertex influences */
  vertexBones?: number[];
  shaders?: ShaderSpec[];
  vertexMaterials?: VertexMaterialSpec[];
  textures?: TextureSpec[];
  passes?: PassSpec[];
  /** Extra raw sub-chunks appended inside the mesh wrapper (for unknown-chunk tests). */
  extraChunks?: Uint8Array[];
}

export function meshChunk(m: MeshSpec): Uint8Array {
  const nv = m.positions.length / 3;
  const nt = m.triangles.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) {
      const v = m.positions[i * 3 + k] as number;
      if (v < (min[k] as number)) min[k] = v;
      if (v > (max[k] as number)) max[k] = v;
    }
  }
  if (nv === 0) min.fill(0), max.fill(0);
  const header = new ByteOut()
    .u32(0x00040002) // version 4.2
    .u32(m.attributes ?? 0)
    .fixed(m.name, 16)
    .fixed(m.container ?? '', 16)
    .u32(nt)
    .u32(nv)
    .u32(m.vertexMaterials?.length ?? 0)
    .u32(0) // damage stages
    .i32(0) // sort level
    .u32(0) // prelit version
    .u32(0) // future counts
    .u32(0x1f) // vertex channels
    .u32(1) // face channels
    .f32(min[0] as number)
    .f32(min[1] as number)
    .f32(min[2] as number)
    .f32(max[0] as number)
    .f32(max[1] as number)
    .f32(max[2] as number)
    .f32(0)
    .f32(0)
    .f32(0)
    .f32(0)
    .done();

  const children: Uint8Array[] = [chunk(W3D_CHUNK.MESH_HEADER3, header)];
  const vec = (a: number[]) => {
    const o = new ByteOut();
    for (const v of a) o.f32(v);
    return o.done();
  };
  children.push(chunk(W3D_CHUNK.VERTICES, vec(m.positions)));
  children.push(chunk(W3D_CHUNK.VERTEX_NORMALS, vec(m.normals ?? new Array<number>(m.positions.length).fill(0))));
  if (m.vertexBones) {
    const o = new ByteOut();
    for (const b of m.vertexBones) o.u16(b).raw([0, 0, 0, 0, 0, 0]);
    children.push(chunk(W3D_CHUNK.VERTEX_INFLUENCES, o.done()));
  }
  const tri = new ByteOut();
  for (let t = 0; t < nt; t++) {
    tri.u32(m.triangles[t * 3] as number).u32(m.triangles[t * 3 + 1] as number).u32(m.triangles[t * 3 + 2] as number);
    tri.u32(0);
    for (let k = 0; k < 3; k++) tri.f32(m.triangleNormals?.[t * 3 + k] ?? 0);
    tri.f32(0);
  }
  children.push(chunk(W3D_CHUNK.TRIANGLES, tri.done()));

  const shaders = m.shaders ?? [];
  const vms = m.vertexMaterials ?? [];
  const textures = m.textures ?? [];
  const passes = m.passes ?? [];
  if (passes.length || shaders.length || vms.length || textures.length) {
    children.push(chunk(W3D_CHUNK.MATERIAL_INFO, new ByteOut().u32(passes.length).u32(vms.length).u32(shaders.length).u32(textures.length).done()));
  }
  if (shaders.length) children.push(chunk(W3D_CHUNK.SHADERS, concat(...shaders.map(shaderBytes))));
  if (vms.length) children.push(wrapper(W3D_CHUNK.VERTEX_MATERIALS, vms.map(vertexMaterialChunk)));
  if (textures.length) {
    children.push(
      wrapper(
        W3D_CHUNK.TEXTURES,
        textures.map((t) => {
          const parts = [chunk(W3D_CHUNK.TEXTURE_NAME, new ByteOut().cstr(t.name).done())];
          if (t.attributes !== undefined) parts.push(chunk(W3D_CHUNK.TEXTURE_INFO, new ByteOut().u16(t.attributes).u16(0).u32(1).f32(0).done()));
          return wrapper(W3D_CHUNK.TEXTURE, parts);
        }),
      ),
    );
  }
  for (const p of passes) {
    const parts: Uint8Array[] = [];
    const u32s = (a: number[]) => {
      const o = new ByteOut();
      for (const v of a) o.u32(v);
      return o.done();
    };
    if (p.vertexMaterialIds) parts.push(chunk(W3D_CHUNK.VERTEX_MATERIAL_IDS, u32s(p.vertexMaterialIds)));
    if (p.shaderIds) parts.push(chunk(W3D_CHUNK.SHADER_IDS, u32s(p.shaderIds)));
    if (p.dcg) parts.push(chunk(W3D_CHUNK.DCG, Uint8Array.from(p.dcg)));
    for (const s of p.stages ?? []) {
      const sp = [chunk(W3D_CHUNK.TEXTURE_IDS, u32s(s.textureIds))];
      if (s.texcoords) sp.push(chunk(W3D_CHUNK.STAGE_TEXCOORDS, vec(s.texcoords)));
      parts.push(wrapper(W3D_CHUNK.TEXTURE_STAGE, sp));
    }
    children.push(wrapper(W3D_CHUNK.MATERIAL_PASS, parts));
  }
  children.push(...(m.extraChunks ?? []));
  return wrapper(W3D_CHUNK.MESH, children);
}

// ---------------------------------------------------------------------------------------------
// hierarchy, hlod, box

export interface PivotSpec {
  name: string;
  /** -1 for the root */
  parent: number;
  translation?: [number, number, number];
  /** x y z w */
  rotation?: [number, number, number, number];
}

export function hierarchyChunk(h: { name: string; pivots: PivotSpec[] }): Uint8Array {
  const header = new ByteOut().u32(0x00040001).fixed(h.name, 16).u32(h.pivots.length).f32(0).f32(0).f32(0).done();
  const pivots = new ByteOut();
  for (const p of h.pivots) {
    pivots.fixed(p.name, 16).u32(p.parent < 0 ? 0xffffffff : p.parent);
    for (const v of p.translation ?? [0, 0, 0]) pivots.f32(v);
    pivots.f32(0).f32(0).f32(0);
    for (const v of p.rotation ?? [0, 0, 0, 1]) pivots.f32(v);
  }
  return wrapper(W3D_CHUNK.HIERARCHY, [chunk(W3D_CHUNK.HIERARCHY_HEADER, header), chunk(W3D_CHUNK.PIVOTS, pivots.done())]);
}

export interface HlodSpec {
  name: string;
  hierarchyName: string;
  lods: { maxScreenSize?: number; subObjects: { boneIndex: number; name: string }[] }[];
}

export function hlodChunk(h: HlodSpec): Uint8Array {
  const header = new ByteOut().u32(0x00010000).u32(h.lods.length).fixed(h.name, 16).fixed(h.hierarchyName, 16).done();
  const children = [chunk(W3D_CHUNK.HLOD_HEADER, header)];
  for (const lod of h.lods) {
    const parts = [chunk(W3D_CHUNK.HLOD_SUB_OBJECT_ARRAY_HEADER, new ByteOut().u32(lod.subObjects.length).f32(lod.maxScreenSize ?? 0).done())];
    for (const s of lod.subObjects) parts.push(chunk(W3D_CHUNK.HLOD_SUB_OBJECT, new ByteOut().u32(s.boneIndex).fixed(s.name, 32).done()));
    children.push(wrapper(W3D_CHUNK.HLOD_LOD_ARRAY, parts));
  }
  return wrapper(W3D_CHUNK.HLOD, children);
}

export function boxChunk(b: { name: string; center?: [number, number, number]; extent?: [number, number, number] }): Uint8Array {
  const o = new ByteOut().u32(0x00010000).u32(0).fixed(b.name, 32).u8(255).u8(255).u8(0).u8(0);
  for (const v of b.center ?? [0, 0, 0]) o.f32(v);
  for (const v of b.extent ?? [1, 1, 1]) o.f32(v);
  return chunk(W3D_CHUNK.BOX, o.done());
}

// ---------------------------------------------------------------------------------------------
// animations

export interface RawChannelSpec {
  pivot: number;
  /** ANIM_CHANNEL_X/Y/Z (vector length 1) or ANIM_CHANNEL_Q (4) */
  type: number;
  firstFrame: number;
  lastFrame: number;
  /** (lastFrame-firstFrame+1) * vectorLen floats */
  values: number[];
}

export interface RawBitChannelSpec {
  pivot: number;
  firstFrame: number;
  lastFrame: number;
  defaultVal: 0 | 1;
  /** one entry per frame firstFrame..lastFrame */
  bits: (0 | 1)[];
}

export interface AnimSpec {
  name: string;
  hierarchyName: string;
  numFrames: number;
  frameRate: number;
  channels?: RawChannelSpec[];
  bitChannels?: RawBitChannelSpec[];
}

export function rawChannelChunk(c: RawChannelSpec): Uint8Array {
  const vectorLen = c.type === ANIM_CHANNEL.Q ? 4 : 1;
  const o = new ByteOut().u16(c.firstFrame).u16(c.lastFrame).u16(vectorLen).u16(c.type).u16(c.pivot).u16(0);
  for (const v of c.values) o.f32(v);
  return chunk(W3D_CHUNK.ANIMATION_CHANNEL, o.done());
}

export function rawBitChannelChunk(c: RawBitChannelSpec): Uint8Array {
  const o = new ByteOut().u16(c.firstFrame).u16(c.lastFrame).u16(0).u16(c.pivot).u8(c.defaultVal);
  const bytes = new Array<number>(Math.ceil(c.bits.length / 8)).fill(0);
  c.bits.forEach((b, i) => {
    if (b) bytes[i >> 3] = (bytes[i >> 3] as number) | (1 << (i & 7));
  });
  o.raw(bytes);
  return chunk(W3D_CHUNK.BIT_CHANNEL, o.done());
}

export function animationChunk(a: AnimSpec): Uint8Array {
  const header = new ByteOut().u32(0x00040001).fixed(a.name, 16).fixed(a.hierarchyName, 16).u32(a.numFrames).u32(a.frameRate).done();
  return wrapper(W3D_CHUNK.ANIMATION, [
    chunk(W3D_CHUNK.ANIMATION_HEADER, header),
    ...(a.channels ?? []).map(rawChannelChunk),
    ...(a.bitChannels ?? []).map(rawBitChannelChunk),
  ]);
}

export interface TimecodedChannelSpec {
  pivot: number;
  type: number;
  keys: { time: number; /** MSB flag: step into this key */ binary?: boolean; values: number[] }[];
}
export interface TimecodedBitChannelSpec {
  pivot: number;
  defaultVal?: 0 | 1;
  keys: { time: number; visible: boolean }[];
}

export function timecodedChannelChunk(c: TimecodedChannelSpec): Uint8Array {
  const vectorLen = c.type === ANIM_CHANNEL.Q || c.type === ANIM_CHANNEL.TIMECODED_Q ? 4 : 1;
  const o = new ByteOut().u32(c.keys.length).u16(c.pivot).u8(vectorLen).u8(c.type);
  for (const k of c.keys) {
    o.u32(((k.binary ? 0x80000000 : 0) | k.time) >>> 0);
    for (const v of k.values) o.f32(v);
  }
  return chunk(W3D_CHUNK.COMPRESSED_ANIMATION_CHANNEL, o.done());
}

export function timecodedBitChannelChunk(c: TimecodedBitChannelSpec): Uint8Array {
  const o = new ByteOut().u32(c.keys.length).u16(c.pivot).u8(0).u8(c.defaultVal ?? 1);
  for (const k of c.keys) o.u32(((k.visible ? 0x80000000 : 0) | k.time) >>> 0);
  return chunk(W3D_CHUNK.COMPRESSED_BIT_CHANNEL, o.done());
}

/** Adaptive-delta channel payload (without the chunk header), for decoder tests. */
export function adaptiveDeltaChannelPayload(c: {
  numFrames: number;
  pivot: number;
  type: number;
  vectorLen: number;
  scale: number;
  /** frame-0 value per vector component */
  base: number[];
  /** per 16-frame group, per component: filter index + 16 signed nibbles (-8..7) */
  groups: { filter: number; nibbles: number[] }[][];
}): Uint8Array {
  const o = new ByteOut().u32(c.numFrames).u16(c.pivot).u8(c.vectorLen).u8(c.type).f32(c.scale);
  for (const b of c.base) o.f32(b);
  for (const g of c.groups) {
    for (const packet of g) {
      o.u8(packet.filter);
      for (let i = 0; i < 8; i++) {
        const lo = (packet.nibbles[i * 2] ?? 0) & 15;
        const hi = (packet.nibbles[i * 2 + 1] ?? 0) & 15;
        o.u8(lo | (hi << 4));
      }
    }
  }
  return o.done();
}

export function adaptiveDeltaChannelChunk(payload: Uint8Array): Uint8Array {
  return chunk(W3D_CHUNK.COMPRESSED_ANIMATION_CHANNEL, payload);
}

/** `flavor`: 0 timecoded, 1 adaptive delta. */
export function compressedAnimationChunk(a: {
  name: string;
  hierarchyName: string;
  numFrames: number;
  frameRate: number;
  flavor: 0 | 1;
  channels: Uint8Array[];
  bitChannels?: Uint8Array[];
}): Uint8Array {
  const header = new ByteOut().u32(0x00000001).fixed(a.name, 16).fixed(a.hierarchyName, 16).u32(a.numFrames).u16(a.frameRate).u16(a.flavor).done();
  return wrapper(W3D_CHUNK.COMPRESSED_ANIMATION, [chunk(W3D_CHUNK.COMPRESSED_ANIMATION_HEADER, header), ...a.channels, ...(a.bitChannels ?? [])]);
}

// ---------------------------------------------------------------------------------------------
// ready-made small models, shared with the pipeline test

/**
 * A complete tiny model file: a 3-pivot hierarchy (ROOTTRANSFORM -> BODY -> TURRET), a rigid
 * mesh on BODY and an optional animation rotating TURRET. Contains no EA data.
 */
export function simpleModelFile(name: string, opts?: { textureName?: string; withAnimation?: boolean }): Uint8Array {
  const upper = name.toUpperCase();
  const tex = opts?.textureName ?? `${upper}.TGA`;
  const parts: Uint8Array[] = [
    hierarchyChunk({
      name: `${upper}_SKL`,
      pivots: [
        { name: 'ROOTTRANSFORM', parent: -1 },
        { name: 'BODY', parent: 0, translation: [0, 0, 1] },
        { name: 'TURRET', parent: 1, translation: [0, 0, 1] },
      ],
    }),
    meshChunk({
      name: 'BODYMESH',
      container: upper,
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
      triangles: [0, 1, 2],
      triangleNormals: [0, 0, 1],
      shaders: [SHADER_OPAQUE],
      vertexMaterials: [{ name: 'vm0' }],
      textures: [{ name: tex }],
      passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
    }),
    hlodChunk({ name: upper, hierarchyName: `${upper}_SKL`, lods: [{ subObjects: [{ boneIndex: 1, name: `${upper}.BODYMESH` }] }] }),
  ];
  if (opts?.withAnimation) {
    parts.push(
      animationChunk({
        name: upper,
        hierarchyName: `${upper}_SKL`,
        numFrames: 3,
        frameRate: 30,
        channels: [{ pivot: 2, type: ANIM_CHANNEL.Q, firstFrame: 0, lastFrame: 2, values: [0, 0, 0, 1, 0, 0, 0.3826834, 0.9238795, 0, 0, 0.7071068, 0.7071068] }],
      }),
    );
  }
  return w3dFile(...parts);
}
