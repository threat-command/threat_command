// Reading and writing binary glTF (GLB 2.0) with nothing but the standard library: the ship step needs the JSON, the binary chunk and the images inside it, no more.
import { createHash } from 'node:crypto';

export interface GltfImage { name?: string; uri?: string; mimeType?: string; bufferView?: number }
export interface GltfMaterial {
  name?: string;
  normalTexture?: { index: number };
  emissiveTexture?: { index: number };
  occlusionTexture?: { index: number };
  pbrMetallicRoughness?: { baseColorTexture?: { index: number }; metallicRoughnessTexture?: { index: number } };
  extras?: { gen?: { teamMask?: string; windowMask?: string; teamColor?: string } & Record<string, unknown> };
  [k: string]: unknown;
}
export interface Gltf {
  asset: { version: string; [k: string]: unknown };
  images?: GltfImage[];
  textures?: { source?: number; sampler?: number; extensions?: Record<string, { source?: number }> }[];
  materials?: GltfMaterial[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; [k: string]: unknown }[];
  buffers?: { byteLength: number; uri?: string }[];
  nodes?: { name?: string; children?: number[]; mesh?: number; [k: string]: unknown }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  [k: string]: unknown;
}

export interface Glb { json: Gltf; bin: Uint8Array | null }

const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export function parseGlb(bytes: Uint8Array): Glb {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || dv.getUint32(0, true) !== MAGIC) throw new Error('not a binary glTF (missing "glTF" header)');
  if (dv.getUint32(4, true) !== 2) throw new Error(`unsupported glTF container version ${dv.getUint32(4, true)}`);
  let json: Gltf | null = null;
  let bin: Uint8Array | null = null;
  for (let off = 12; off + 8 <= bytes.byteLength;) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const body = bytes.subarray(off + 8, off + 8 + len);
    if (type === JSON_CHUNK && json === null) json = JSON.parse(new TextDecoder().decode(body)) as Gltf;
    else if (type === BIN_CHUNK && bin === null) bin = body;
    off += 8 + ((len + 3) & ~3);
  }
  if (json === null) throw new Error('the glTF has no JSON chunk');
  return { json, bin };
}

export function writeGlb(json: Gltf, bin: Uint8Array | null): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = (text.length + 3) & ~3;
  const binLen = bin === null ? 0 : (bin.length + 3) & ~3;
  const total = 12 + 8 + jsonLen + (bin === null ? 0 : 8 + binLen);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, JSON_CHUNK, true);
  out.set(text, 20);
  out.fill(0x20, 20 + text.length, 20 + jsonLen); // JSON pads with spaces
  if (bin !== null) {
    const at = 20 + jsonLen;
    dv.setUint32(at, binLen, true);
    dv.setUint32(at + 4, BIN_CHUNK, true);
    out.set(bin, at + 8); // BIN pads with zeros (the array starts zeroed)
  }
  return out;
}

export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

/** The bytes of an embedded image (a bufferView of the binary chunk). */
export function embeddedImage(glb: Glb, image: GltfImage): Uint8Array {
  if (image.bufferView === undefined || glb.bin === null) throw new Error(`image ${image.name ?? '?'} is not embedded in the binary chunk`);
  const bv = glb.json.bufferViews?.[image.bufferView];
  if (bv === undefined) throw new Error(`image ${image.name ?? '?'} names a missing bufferView`);
  return glb.bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
}

export type TextureClass = 'color' | 'normal' | 'attrib';

/**
 * Which kind of data each image holds, from how the materials use it (gltfpack's own three classes): base colour and emissive are `color`, the normal map is `normal`,
 * metallic-roughness and occlusion are `attrib`. An image two materials use differently takes the first class found (normal wins over color over attrib).
 */
export function imageClasses(json: Gltf): Map<number, TextureClass> {
  const rank: Record<TextureClass, number> = { normal: 0, color: 1, attrib: 2 };
  const out = new Map<number, TextureClass>();
  const note = (texIndex: number | undefined, cls: TextureClass): void => {
    if (texIndex === undefined) return;
    const tex = json.textures?.[texIndex];
    const src = tex?.source ?? tex?.extensions?.KHR_texture_basisu?.source;
    if (src === undefined) return;
    const prev = out.get(src);
    if (prev === undefined || rank[cls] < rank[prev]) out.set(src, cls);
  };
  for (const m of json.materials ?? []) {
    note(m.normalTexture?.index, 'normal');
    note(m.pbrMetallicRoughness?.baseColorTexture?.index, 'color');
    note(m.emissiveTexture?.index, 'color');
    note(m.pbrMetallicRoughness?.metallicRoughnessTexture?.index, 'attrib');
    note(m.occlusionTexture?.index, 'attrib');
  }
  return out;
}
