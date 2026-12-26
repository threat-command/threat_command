import { decodeDxt, dxtLevelBytes } from './dxt';
import type { DxtFormat } from './dxt';
import { ImageDecodeError } from './types';
import type { RgbaImage } from './types';

const DDS_MAGIC = 0x20534444; // 'DDS '
const HEADER_SIZE = 128;
const DDPF_ALPHAPIXELS = 0x1;
const DDPF_FOURCC = 0x4;
const DDPF_RGB = 0x40;
const DDPF_LUMINANCE = 0x20000;
const DDSCAPS2_CUBEMAP = 0x200;
const DDSCAPS2_VOLUME = 0x200000;

const FOURCC: Record<number, DxtFormat> = {
  0x31545844: 'dxt1',
  0x32545844: 'dxt3', // DXT2 (premultiplied): same layout as DXT3
  0x33545844: 'dxt3',
  0x34545844: 'dxt5', // DXT4 (premultiplied): same layout as DXT5
  0x35545844: 'dxt5',
};

function fourccName(v: number): string {
  return String.fromCharCode(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
}

/** Position and width of the set bits of a channel mask; undefined for a zero mask. */
function maskInfo(mask: number): { shift: number; max: number } | undefined {
  if (mask === 0) return undefined;
  let shift = 0;
  while (((mask >>> shift) & 1) === 0) shift++;
  let bits = 0;
  while (shift + bits < 32 && ((mask >>> (shift + bits)) & 1) === 1) bits++;
  return { shift, max: 2 ** bits - 1 };
}

/**
 * Decode mip level 0 of a DDS file. Supports DXT1/3/5 (and DXT2/4 as their non-premultiplied
 * layouts) and uncompressed 8/16/24/32-bit RGB(A) or luminance described by bit masks.
 * Cube maps, volume textures and DX10-extended headers throw `ImageDecodeError`.
 */
export function decodeDds(bytes: Uint8Array): RgbaImage {
  if (bytes.length < HEADER_SIZE) throw new ImageDecodeError(`dds: ${bytes.length} bytes is shorter than the header`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== DDS_MAGIC) throw new ImageDecodeError('dds: bad magic');
  if (dv.getUint32(4, true) !== 124) throw new ImageDecodeError('dds: bad header size');
  const height = dv.getUint32(12, true);
  const width = dv.getUint32(16, true);
  const depth = dv.getUint32(24, true);
  const pfFlags = dv.getUint32(80, true);
  const fourcc = dv.getUint32(84, true);
  const bpp = dv.getUint32(88, true);
  const caps2 = dv.getUint32(112, true);
  if (width === 0 || height === 0 || width > 16384 || height > 16384) throw new ImageDecodeError(`dds: bad size ${width}x${height}`);
  if (caps2 & DDSCAPS2_CUBEMAP) throw new ImageDecodeError('dds: cube maps are not supported');
  if ((caps2 & DDSCAPS2_VOLUME) !== 0 || depth > 1) throw new ImageDecodeError('dds: volume textures are not supported');

  if (pfFlags & DDPF_FOURCC) {
    if (fourcc === 0x30315844) throw new ImageDecodeError('dds: DX10 extended headers are not supported');
    const format = FOURCC[fourcc];
    if (!format) throw new ImageDecodeError(`dds: unsupported FourCC '${fourccName(fourcc)}'`);
    const need = dxtLevelBytes(format, width, height);
    if (bytes.length - HEADER_SIZE < need) throw new ImageDecodeError(`dds: ${format} ${width}x${height} needs ${need} bytes of data, file has ${bytes.length - HEADER_SIZE}`);
    return decodeDxt(format, bytes.subarray(HEADER_SIZE, HEADER_SIZE + need), width, height);
  }

  if (!(pfFlags & (DDPF_RGB | DDPF_LUMINANCE))) throw new ImageDecodeError(`dds: unsupported pixel format flags 0x${pfFlags.toString(16)}`);
  if (bpp !== 8 && bpp !== 16 && bpp !== 24 && bpp !== 32) throw new ImageDecodeError(`dds: unsupported bit count ${bpp}`);
  const stride = bpp >> 3;
  const need = width * height * stride;
  if (bytes.length - HEADER_SIZE < need) throw new ImageDecodeError(`dds: ${width}x${height}x${bpp} needs ${need} bytes of data, file has ${bytes.length - HEADER_SIZE}`);
  const r = maskInfo(dv.getUint32(92, true));
  const g = maskInfo(dv.getUint32(96, true));
  const b = maskInfo(dv.getUint32(100, true));
  const a = pfFlags & DDPF_ALPHAPIXELS ? maskInfo(dv.getUint32(104, true)) : undefined;
  const luminance = (pfFlags & DDPF_LUMINANCE) !== 0;
  if (!r) throw new ImageDecodeError('dds: missing red/luminance mask');
  const out = new Uint8Array(width * height * 4);
  const scale = (v: number, max: number) => Math.round((v * 255) / max);
  for (let i = 0; i < width * height; i++) {
    const o = HEADER_SIZE + i * stride;
    let v = 0;
    for (let k = stride - 1; k >= 0; k--) v = v * 256 + (bytes[o + k] as number);
    const rv = scale((Math.floor(v / 2 ** r.shift)) % (r.max + 1), r.max);
    out[i * 4] = rv;
    out[i * 4 + 1] = luminance || !g ? rv : scale(Math.floor(v / 2 ** g.shift) % (g.max + 1), g.max);
    out[i * 4 + 2] = luminance || !b ? rv : scale(Math.floor(v / 2 ** b.shift) % (b.max + 1), b.max);
    out[i * 4 + 3] = a ? scale(Math.floor(v / 2 ** a.shift) % (a.max + 1), a.max) : 255;
  }
  return { width, height, data: out };
}
