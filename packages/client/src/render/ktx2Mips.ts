// A KTX2 file without its largest mip level, made from the file itself: no re-encoding and no second pack. KTX2 stores the levels smallest first, so level 0 is the file's tail and
// dropping it is a shorter copy with the level index moved up one, one level fewer and half the size. Only Basis UASTC files (vkFormat 0, stored or zstd): ETC1S keeps per-image
// tables that would need rewriting.

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
const HEADER = 80;
const ENTRY = 24;

/** Textures at least this long on their longer side have a level to spare (textureBytes.ts `textureTier`). */
export const DROP_MIN_SIDE = 2048;

/** `bytes` as a KTX2 file of half the side, or null when this file is not one to shorten (too small, one level, not UASTC). */
export function dropTopMip(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < HEADER + 2 * ENTRY || IDENTIFIER.some((b, i) => bytes[i] !== b)) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vkFormat = v.getUint32(12, true), width = v.getUint32(20, true), height = v.getUint32(24, true), depth = v.getUint32(28, true), levels = v.getUint32(40, true), scheme = v.getUint32(44, true);
  if (vkFormat !== 0 || (scheme !== 0 && scheme !== 2) || depth !== 0 || levels < 2 || Math.max(width, height) < DROP_MIN_SIDE || width % 8 !== 0 || height % 8 !== 0) return null;
  const top = Number(v.getBigUint64(HEADER, true)), length = Number(v.getBigUint64(HEADER + 8, true));
  if (top + length !== bytes.length) return null; // level 0 is not the tail
  const out = bytes.slice(0, top);
  out.copyWithin(HEADER, HEADER + ENTRY, HEADER + levels * ENTRY);
  out.fill(0, HEADER + (levels - 1) * ENTRY, HEADER + levels * ENTRY);
  const o = new DataView(out.buffer);
  o.setUint32(20, width / 2, true);
  o.setUint32(24, height / 2, true);
  o.setUint32(40, levels - 1, true);
  return out;
}

/** The width in a KTX2 header. */
export const ktx2Width = (bytes: Uint8Array): number => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(20, true);
