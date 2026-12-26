// The importer writes PNGs with stored (uncompressed) deflate blocks in a browser, because its deflate hook is synchronous and a browser has none. A player's install would then be
// several times the size of the CLI's. The install pass recompresses each PNG on its way into the store with the browser's own `CompressionStream('deflate')` (a zlib stream, which
// is what a PNG IDAT holds). The pixels are identical; only the compressed bytes differ. A PNG that is not in the importer's stored form is returned untouched.

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(a: Uint8Array, b: Uint8Array): number {
  let c = 0xffffffff;
  for (const p of [a, b]) for (let i = 0; i < p.length; i++) c = (CRC_TABLE[(c ^ (p[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The data of a zlib stream made only of stored blocks, or null when it is anything else. */
export function unstore(z: Uint8Array): Uint8Array | null {
  if (z.length < 6 || ((z[0] as number) & 0x0f) !== 8) return null;
  const parts: Uint8Array[] = [];
  let o = 2;
  let total = 0;
  for (;;) {
    if (o + 5 > z.length) return null;
    const head = z[o] as number;
    if ((head & 6) !== 0) return null; // not a stored block
    const len = (z[o + 1] as number) | ((z[o + 2] as number) << 8);
    const nlen = (z[o + 3] as number) | ((z[o + 4] as number) << 8);
    if ((~len & 0xffff) !== nlen || o + 5 + len > z.length) return null;
    parts.push(z.subarray(o + 5, o + 5 + len));
    total += len;
    o += 5 + len;
    if (head & 1) break;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function deflateZlib(raw: Uint8Array): Promise<Uint8Array> {
  const CS = (globalThis as { CompressionStream?: new (format: string) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> } }).CompressionStream;
  if (CS === undefined) throw new Error('no CompressionStream');
  const cs = new CS('deflate');
  const writer = cs.writable.getWriter();
  void writer.write(raw).then(() => writer.close());
  return new Uint8Array(await new Response(cs.readable as ReadableStream).arrayBuffer());
}

function chunkBytes(type: Uint8Array, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, payload.length, false);
  out.set(type, 4);
  out.set(payload, 8);
  dv.setUint32(8 + payload.length, crc32(type, payload), false);
  return out;
}

export async function recompressPng(png: Uint8Array): Promise<Uint8Array> {
  if (png.length < 20 || !SIGNATURE.every((b, i) => png[i] === b)) return png;
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const before: Uint8Array[] = [];
  const after: Uint8Array[] = [];
  const idat: Uint8Array[] = [];
  let o = 8;
  while (o + 12 <= png.length) {
    const len = dv.getUint32(o, false);
    if (o + 12 + len > png.length) return png;
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const whole = png.subarray(o, o + 12 + len);
    if (type === 'IDAT') idat.push(png.subarray(o + 8, o + 8 + len));
    else (idat.length === 0 ? before : after).push(whole);
    o += 12 + len;
  }
  if (idat.length === 0) return png;
  const joined = new Uint8Array(idat.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of idat) { joined.set(p, at); at += p.length; }
  const raw = unstore(joined);
  if (raw === null) return png;
  const packed = await deflateZlib(raw);
  if (packed.length >= joined.length) return png;
  const parts = [new Uint8Array(SIGNATURE), ...before, chunkBytes(new Uint8Array([73, 68, 65, 84]), packed), ...after];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
