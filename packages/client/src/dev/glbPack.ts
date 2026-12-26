// A tiny glb + PNG packer used only by the in-code stub pack (src/dev/stubPack.ts).
// It exists so the viewer can be built and tested before the real converter (WP-B) exists.

type Json = Record<string, any>;
export type AccessorType = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
const COMPONENTS: Record<AccessorType, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export class GlbWriter {
  readonly json: Json = {
    asset: { version: '2.0', generator: 'gen-viewer-stub' },
    scene: 0,
    scenes: [{ nodes: [] as number[] }],
    nodes: [] as Json[],
    meshes: [] as Json[],
    materials: [] as Json[],
    accessors: [] as Json[],
    bufferViews: [] as Json[],
  };
  private readonly chunks: Uint8Array[] = [];
  private length = 0;

  /** Adds typed data as a bufferView + accessor and returns the accessor index. */
  accessor(data: Float32Array | Uint16Array | Uint32Array, type: AccessorType, target?: 'vertex' | 'index', minMax = false): number {
    const comps = COMPONENTS[type];
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.length += pad; }
    const view: Json = { buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength };
    if (target) view.target = target === 'vertex' ? 34962 : 34963;
    this.chunks.push(bytes);
    this.length += bytes.byteLength;
    this.json.bufferViews.push(view);
    const componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125;
    const acc: Json = { bufferView: this.json.bufferViews.length - 1, componentType, count: data.length / comps, type };
    if (minMax) {
      const min = new Array<number>(comps).fill(Infinity);
      const max = new Array<number>(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const c = i % comps;
        min[c] = Math.min(min[c] as number, data[i] as number);
        max[c] = Math.max(max[c] as number, data[i] as number);
      }
      acc.min = min; acc.max = max;
    }
    this.json.accessors.push(acc);
    return this.json.accessors.length - 1;
  }

  /** Adds a node, optionally as the child of `parent`; returns its index. A null parent makes it a scene root. */
  node(n: Json, parent: number | null): number {
    this.json.nodes.push(n);
    const idx = this.json.nodes.length - 1;
    if (parent === null) this.json.scenes[0].nodes.push(idx);
    else {
      const p = this.json.nodes[parent] as Json;
      (p.children ??= []).push(idx);
    }
    return idx;
  }

  toGlb(): Uint8Array {
    const json: Json = { ...this.json, buffers: [{ byteLength: this.length + ((4 - (this.length % 4)) % 4) }] };
    for (const key of ['meshes', 'materials', 'accessors', 'bufferViews', 'nodes'] as const) if ((json[key] as unknown[]).length === 0) delete json[key];
    for (const key of ['skins', 'animations', 'images', 'textures', 'samplers', 'extensionsUsed']) if (Array.isArray(json[key]) && (json[key] as unknown[]).length === 0) delete json[key];
    const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
    const binPad = (4 - (this.length % 4)) % 4;
    const jsonLen = jsonBytes.length + jsonPad;
    const binLen = this.length + binPad;
    const total = 12 + 8 + jsonLen + 8 + binLen;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4e4f534a, true);
    out.set(jsonBytes, 20);
    out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen);
    const binStart = 20 + jsonLen;
    dv.setUint32(binStart, binLen, true); dv.setUint32(binStart + 4, 0x004e4942, true);
    let o = binStart + 8;
    for (const c of this.chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}

/** An axis-aligned box as flat arrays. Centre (cx,cy,cz), full size (sx,sy,sz). Faces are CCW seen from outside. */
export function boxGeometry(sx: number, sy: number, sz: number, cx = 0, cy = 0, cz = 0): { positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint16Array } {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  // [normal, u axis, v axis] per face
  const faces: Array<[number[], number[], number[]]> = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const half = [hx, hy, hz];
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const [n, u, v] of faces) {
    const base = positions.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      for (let a = 0; a < 3; a++) positions.push((n[a] as number) * (half[a] as number) + (u[a] as number) * su * (half[a] as number) + (v[a] as number) * sv * (half[a] as number) + [cx, cy, cz][a]!);
      normals.push(...n);
      uvs.push((su + 1) / 2, 1 - (sv + 1) / 2);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint16Array(indices) };
}

// ── PNG (stored zlib, like the browser importer path) ────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (const v of bytes) { a = (a + v) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}

/** Encodes RGBA8 (row 0 = top) as a PNG with one stored deflate block per 65535 bytes. */
export function encodePngRgba(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const blocks = Math.ceil(raw.length / 65535);
  const z = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  z[0] = 0x78; z[1] = 0x01;
  let zo = 2;
  for (let i = 0; i < blocks; i++) {
    const part = raw.subarray(i * 65535, (i + 1) * 65535);
    z[zo++] = i === blocks - 1 ? 1 : 0;
    z[zo++] = part.length & 0xff; z[zo++] = part.length >> 8;
    z[zo++] = ~part.length & 0xff; z[zo++] = (~part.length >> 8) & 0xff;
    z.set(part, zo); zo += part.length;
  }
  new DataView(z.buffer).setUint32(zo, adler32(raw), false);
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, width, false); idv.setUint32(4, height, false);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
