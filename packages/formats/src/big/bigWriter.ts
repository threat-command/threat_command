import { encodeUtf8 } from '../binary/text';
import { ByteWriter } from '../binary/writer';


/**
 * Builds a .big archive in memory. Names are stored with '\' separators like the game's own
 * archives; files keep the given order. Header: signature, archive size (LE), entry count (BE),
 * first-file offset (BE), then the table (see bigReader.ts).
 */
export function writeBig(
  files: ReadonlyArray<{ path: string; data: Uint8Array | string }>,
  opts?: { signature?: 'BIGF' | 'BIG4' },
): Uint8Array {
  const entries = files.map((f) => ({
    name: encodeUtf8(f.path.replace(/\//g, '\\')),
    data: typeof f.data === 'string' ? encodeUtf8(f.data) : f.data,
  }));
  let headerSize = 16;
  for (const e of entries) headerSize += 4 + 4 + e.name.length + 1;
  let total = headerSize;
  for (const e of entries) total += e.data.length;

  const w = new ByteWriter(total);
  w.ascii(opts?.signature ?? 'BIGF').u32le(total).u32be(entries.length).u32be(headerSize);
  let dataAt = headerSize;
  for (const e of entries) {
    w.u32be(dataAt).u32be(e.data.length).bytes(e.name).u8(0);
    dataAt += e.data.length;
  }
  for (const e of entries) w.bytes(e.data);
  return w.toUint8Array();
}
