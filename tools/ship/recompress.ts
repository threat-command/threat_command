// Lossless re-packing of the shipped KTX2 textures. gltfpack writes each mip level as a Zstandard frame at a low level; the same level data packed at level 19 is smaller, and the
// decoder hands the GPU the very same bytes. Levels are the only thing touched: header, data format descriptor, key/value data and level order stay as they were.
import { promisify } from 'node:util';
import { constants, zstdCompress, zstdDecompressSync } from 'node:zlib';

const compress = promisify(zstdCompress);

/** Zstandard level of shipped texture levels. 19 is the highest that needs no large window; 22 gained nothing on 2048 px levels. */
export const KTX2_ZSTD_LEVEL = 19;

const ZSTD = 2;
const LEVEL_INDEX = 80;

/** The texture with its levels packed at `level`; the input itself when it is not Zstandard-supercompressed or would not get smaller. */
export async function recompressKtx2(bytes: Uint8Array, level = KTX2_ZSTD_LEVEL): Promise<Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < LEVEL_INDEX || dv.getUint32(44, true) !== ZSTD) return bytes;
  const count = Math.max(1, dv.getUint32(40, true));
  const levels: { at: number; offset: number; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    const at = LEVEL_INDEX + 24 * i;
    const offset = Number(dv.getBigUint64(at, true));
    const length = Number(dv.getBigUint64(at + 8, true));
    const old = bytes.subarray(offset, offset + length);
    const raw = zstdDecompressSync(old);
    if (raw.length !== Number(dv.getBigUint64(at + 16, true))) throw new Error(`KTX2 level ${i} does not decompress to its stated size`);
    const packed = await compress(raw, { params: { [constants.ZSTD_c_compressionLevel]: level } });
    levels.push({ at, offset, data: packed.length < old.length ? new Uint8Array(packed) : old });
  }
  // the level data is the last thing in the file, smallest mip first; it is written back in that order with no padding (none is required for supercompressed data)
  const order = [...levels].sort((a, b) => a.offset - b.offset);
  const start = order[0]?.offset ?? bytes.byteLength;
  const total = start + levels.reduce((a, l) => a + l.data.length, 0);
  if (total >= bytes.byteLength) return bytes;
  const out = new Uint8Array(total);
  out.set(bytes.subarray(0, start));
  const od = new DataView(out.buffer);
  let at = start;
  for (const l of order) {
    out.set(l.data, at);
    od.setBigUint64(l.at, BigInt(at), true);
    od.setBigUint64(l.at + 8, BigInt(l.data.length), true);
    at += l.data.length;
  }
  return out;
}
