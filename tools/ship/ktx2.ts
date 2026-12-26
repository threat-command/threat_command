// The few KTX2 header fields the ship step and its tests need: which Basis codec a texture was encoded with, and its size. KTX2 spec: https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html
export type Ktx2Codec = 'etc1s' | 'uastc';

export interface Ktx2Info {
  codec: Ktx2Codec;
  /** 0 none, 1 BasisLZ, 2 Zstandard, 3 ZLIB */
  supercompression: number;
  width: number;
  height: number;
  levels: number;
  /** Colour model of the data format descriptor: 163 ETC1S, 166 UASTC. */
  colorModel: number;
}

const IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

export function ktx2Info(bytes: Uint8Array): Ktx2Info {
  if (bytes.length < 80 || IDENTIFIER.some((b, i) => bytes[i] !== b)) throw new Error('not a KTX2 file (bad identifier)');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dfdOffset = dv.getUint32(48, true);
  // the data format descriptor: 4 bytes total size, then the basic block: vendor/type (4), version/size (4), colorModel (1)
  const colorModel = bytes[dfdOffset + 12] ?? 0;
  if (colorModel !== 163 && colorModel !== 166) throw new Error(`KTX2 colour model ${colorModel} is neither ETC1S (163) nor UASTC (166)`);
  return {
    codec: colorModel === 163 ? 'etc1s' : 'uastc',
    supercompression: dv.getUint32(44, true),
    width: dv.getUint32(20, true),
    height: dv.getUint32(24, true),
    levels: dv.getUint32(40, true),
    colorModel,
  };
}
