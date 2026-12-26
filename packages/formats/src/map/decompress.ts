// EA's compression wrapper (CompressionManager::getCompressionType / decompressData): a 4-byte tag, a u32 LE
// uncompressed size, then the payload. Files with no recognised tag are stored as-is.
import { refpackDecode, RefPackError } from '../compress/refpack';
import { inflateZlib } from '../image/pngRaw';
import { MapFormatError, type RawMap } from './types';

const UNSUPPORTED = new Set(['NOX\0', 'EAB\0', 'EAH\0']);

export async function decompressEa(bytes: Uint8Array): Promise<{ data: Uint8Array; compression: RawMap['compression'] }> {
  // EA: fewer than 8 bytes is never treated as compressed.
  if (bytes.length < 8) return { data: bytes, compression: 'none' };
  const tag = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  const declared = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  let compression: RawMap['compression'];
  if (tag === 'EAR\0') compression = 'refpack';
  else if (/^ZL[1-9]\0$/.test(tag)) compression = 'zlib';
  else if (UNSUPPORTED.has(tag)) throw new MapFormatError(`unsupported compression '${tag.slice(0, 3)}'`, 0);
  else return { data: bytes, compression: 'none' };

  let data: Uint8Array;
  try {
    data = compression === 'refpack' ? refpackDecode(bytes, 8).data : await inflateZlib(bytes.subarray(8));
  } catch (e) {
    if (e instanceof MapFormatError) throw e;
    const at = e instanceof RefPackError ? e.offset : 8;
    throw new MapFormatError(`${compression} decompression failed: ${(e as Error).message}`, at);
  }
  // EA would silently fall back to the raw bytes here; we report instead of guessing.
  if (data.length !== declared) throw new MapFormatError(`${compression} decompressed to ${data.length} bytes but the wrapper declares ${declared}`, 4);
  return { data, compression };
}
