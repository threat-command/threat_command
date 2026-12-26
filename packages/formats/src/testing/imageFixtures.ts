/** Synthetic TGA / DDS builders for tests. Pure functions over plain numbers; no EA data. */

function le16(v: number): number[] {
  return [v & 255, (v >> 8) & 255];
}
function le32(v: number): number[] {
  return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
}

export interface TgaSpec {
  width: number;
  height: number;
  /** 1 colour-mapped, 2 truecolour, 3 grey, 9/10/11 RLE forms. */
  type: number;
  bpp: number;
  /** Image-descriptor byte: 0x20 = top-left origin, 0x10 = right-to-left, low 4 bits = alpha depth. */
  descriptor?: number;
  /** Raw (already encoded) pixel bytes, e.g. BGR(A) triples in file order, or RLE packets. */
  pixels: number[];
  /** Colour map for type 1/9: entry size in bits and the raw bytes. */
  colourMap?: { entryBits: number; entries: number; bytes: number[] };
  idLength?: number;
}

export function buildTga(s: TgaSpec): Uint8Array {
  const cm = s.colourMap;
  const header = [
    s.idLength ?? 0,
    cm ? 1 : 0,
    s.type,
    ...le16(0),
    ...le16(cm?.entries ?? 0),
    cm?.entryBits ?? 0,
    ...le16(0),
    ...le16(0),
    ...le16(s.width),
    ...le16(s.height),
    s.bpp,
    s.descriptor ?? 0,
  ];
  return Uint8Array.from([...header, ...new Array<number>(s.idLength ?? 0).fill(0), ...(cm?.bytes ?? []), ...s.pixels]);
}

export interface DdsSpec {
  width: number;
  height: number;
  /** FourCC such as 'DXT1', or undefined for an uncompressed masked format. */
  fourcc?: string;
  /** Uncompressed layout. */
  rgb?: { bpp: number; r: number; g: number; b: number; a?: number; luminance?: boolean };
  /** Pixel / block data for mip 0, followed by any extra mips the caller wants. */
  data: number[];
  mipCount?: number;
  caps2?: number;
  depth?: number;
}

export function buildDds(s: DdsSpec): Uint8Array {
  const fourcc = s.fourcc ? s.fourcc.split('').map((c) => c.charCodeAt(0)) : [0, 0, 0, 0];
  const rgb = s.rgb;
  let pfFlags = 0;
  if (s.fourcc) pfFlags = 0x4;
  else if (rgb) pfFlags = (rgb.luminance ? 0x20000 : 0x40) | (rgb.a ? 0x1 : 0);
  const header = [
    ...le32(0x20534444),
    ...le32(124),
    ...le32(0x1007 | 0x20000), // CAPS | HEIGHT | WIDTH | PIXELFORMAT | MIPMAPCOUNT
    ...le32(s.height),
    ...le32(s.width),
    ...le32(0),
    ...le32(s.depth ?? 0),
    ...le32(s.mipCount ?? 1),
    ...new Array<number>(44).fill(0),
    // DDS_PIXELFORMAT
    ...le32(32),
    ...le32(pfFlags),
    ...fourcc,
    ...le32(rgb?.bpp ?? 0),
    ...le32(rgb?.r ?? 0),
    ...le32(rgb?.g ?? 0),
    ...le32(rgb?.b ?? 0),
    ...le32(rgb?.a ?? 0),
    // caps, caps2, caps3, caps4, reserved2
    ...le32(0x1000),
    ...le32(s.caps2 ?? 0),
    ...le32(0),
    ...le32(0),
    ...le32(0),
  ];
  return Uint8Array.from([...header, ...s.data]);
}

/** Encode r,g,b (0-255) as RGB565, rounding down like the decoder's expansion expects. */
export function rgb565(r: number, g: number, b: number): number {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}

/** One 8-byte DXT1 colour block from two 565 endpoints and 16 two-bit indices (row-major, texel 0 in the low bits). */
export function dxtColourBlock(c0: number, c1: number, indices: number[]): number[] {
  let bits = 0;
  for (let i = 0; i < 16; i++) bits |= ((indices[i] ?? 0) & 3) << (2 * i);
  return [...le16(c0), ...le16(c1), ...le32(bits >>> 0)];
}
