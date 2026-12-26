// PNG codec for the engine's own data images (grey, grey+alpha, RGB, RGBA at 8 or 16 bits).
// Browser-safe: DecompressionStream for inflate, no fs/Buffer.
import { crc32 } from '../binary/crc32';
import { zlibStored, type Deflate } from './png';

export interface RawImage { width: number; height: number; channels: 1 | 2 | 3 | 4; bitDepth: 8 | 16; data: Uint8Array | Uint16Array /* row 0 = top */ }

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
/** PNG colour type for a channel count (no palette). */
const COLOUR_TYPE: Record<number, number> = { 1: 0, 2: 4, 3: 2, 4: 6 };
const CHANNELS_FOR_TYPE: Record<number, 1 | 2 | 3 | 4> = { 0: 1, 4: 2, 2: 3, 6: 4 };

function pngChunk(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, payload.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  dv.setUint32(8 + payload.length, crc32(out.subarray(4, 8 + payload.length)), false);
  return out;
}

/** Deterministic, filter 0 per row. 16-bit samples are written big-endian. */
export function encodePngRaw(img: RawImage, opts?: { deflate?: Deflate }): Uint8Array {
  const { width, height, channels, bitDepth, data } = img;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new RangeError(`png: bad size ${width}x${height}`);
  if (channels !== 1 && channels !== 2 && channels !== 3 && channels !== 4) throw new RangeError(`png: bad channel count ${channels}`);
  if (bitDepth !== 8 && bitDepth !== 16) throw new RangeError(`png: bad bit depth ${bitDepth}`);
  if (bitDepth === 8 ? !(data instanceof Uint8Array) : !(data instanceof Uint16Array)) {
    throw new RangeError(`png: bit depth ${bitDepth} needs ${bitDepth === 8 ? 'Uint8Array' : 'Uint16Array'} data`);
  }
  const samplesPerRow = width * channels;
  if (data.length !== samplesPerRow * height) throw new RangeError(`png: ${width}x${height}x${channels} needs ${samplesPerRow * height} samples, got ${data.length}`);
  const bytesPerSample = bitDepth / 8;
  const rowBytes = samplesPerRow * bytesPerSample;
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const dst = y * (rowBytes + 1);
    raw[dst] = 0; // filter: None
    const src = y * samplesPerRow;
    if (bitDepth === 8) {
      raw.set((data as Uint8Array).subarray(src, src + samplesPerRow), dst + 1);
    } else {
      for (let i = 0; i < samplesPerRow; i++) {
        const v = (data as Uint16Array)[src + i]!;
        raw[dst + 1 + i * 2] = v >> 8;
        raw[dst + 2 + i * 2] = v & 0xff;
      }
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = bitDepth;
  ihdr[9] = COLOUR_TYPE[channels]!;
  const deflate = opts?.deflate ?? zlibStored;
  const parts = [SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflate(raw)), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Inflate a zlib (RFC 1950) stream with the web-standard DecompressionStream. */
export async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  const Ctor = (globalThis as unknown as { DecompressionStream?: new (format: string) => { readable: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } }; writable: { getWriter(): { write(b: Uint8Array): Promise<void>; close(): Promise<void> } } } }).DecompressionStream;
  if (!Ctor) throw new Error('inflateZlib: DecompressionStream is not available in this environment');
  const ds = new Ctor('deflate');
  const writer = ds.writable.getWriter();
  // Do not await the writes before reading: the stream's back-pressure would deadlock. Errors surface on the read side.
  void writer.write(bytes).then(() => writer.close()).catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** All five filter types, non-interlaced, grey / grey+alpha / RGB / RGBA at 8 or 16 bits. Anything else is rejected. */
export async function decodePng(bytes: Uint8Array): Promise<RawImage> {
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) throw new Error('png: bad signature');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colourType = -1;
  let sawIhdr = false;
  let sawIend = false;
  const idat: Uint8Array[] = [];
  while (pos < bytes.length && !sawIend) {
    if (pos + 12 > bytes.length) throw new Error(`png: truncated chunk header at ${pos}`);
    const len = dv.getUint32(pos, false);
    if (pos + 12 + len > bytes.length) throw new Error(`png: chunk at ${pos} overruns the file`);
    const type = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
    const payload = bytes.subarray(pos + 8, pos + 8 + len);
    const stored = dv.getUint32(pos + 8 + len, false);
    if (crc32(bytes.subarray(pos + 4, pos + 8 + len)) !== stored) throw new Error(`png: CRC mismatch in ${type} chunk at ${pos}`);
    if (type === 'IHDR') {
      if (len !== 13) throw new Error('png: bad IHDR length');
      width = dv.getUint32(pos + 8, false);
      height = dv.getUint32(pos + 12, false);
      bitDepth = payload[8]!;
      colourType = payload[9]!;
      if (payload[10] !== 0 || payload[11] !== 0) throw new Error('png: unknown compression/filter method');
      if (payload[12] !== 0) throw new Error('png: interlaced images are not supported');
      sawIhdr = true;
    } else if (type === 'IDAT') {
      idat.push(payload);
    } else if (type === 'IEND') {
      sawIend = true;
    }
    pos += 12 + len;
  }
  if (!sawIhdr) throw new Error('png: missing IHDR');
  if (width <= 0 || height <= 0) throw new Error(`png: bad size ${width}x${height}`);
  const channels = CHANNELS_FOR_TYPE[colourType];
  if (!channels) throw new Error(`png: unsupported colour type ${colourType}`);
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error(`png: unsupported bit depth ${bitDepth}`);
  if (idat.length === 0) throw new Error('png: missing IDAT');
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  let jo = 0;
  for (const c of idat) {
    joined.set(c, jo);
    jo += c.length;
  }
  const raw = await inflateZlib(joined);
  const bpp = (channels * bitDepth) / 8; // bytes per pixel (>= 1)
  const rowBytes = width * bpp;
  if (raw.length !== height * (rowBytes + 1)) throw new Error(`png: inflated ${raw.length} bytes, expected ${height * (rowBytes + 1)}`);
  const px = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)]!;
    const src = y * (rowBytes + 1) + 1;
    const dst = y * rowBytes;
    const up = dst - rowBytes;
    const head = Math.min(bpp, rowBytes);
    // One loop a filter type, the type chosen once a row: a 4096 x 4096 mask is 16.7 million bytes, and a switch and four bounds tests a byte kept the main thread busy for
    // a quarter of a second each time a unit type with such a mask first appeared.
    switch (filter) {
      case 0:
        px.set(raw.subarray(src, src + rowBytes), dst);
        break;
      case 1:
        for (let i = 0; i < head; i++) px[dst + i] = raw[src + i]!;
        for (let i = head; i < rowBytes; i++) px[dst + i] = (raw[src + i]! + px[dst + i - bpp]!) & 0xff;
        break;
      case 2:
        if (y === 0) px.set(raw.subarray(src, src + rowBytes), dst);
        else for (let i = 0; i < rowBytes; i++) px[dst + i] = (raw[src + i]! + px[up + i]!) & 0xff;
        break;
      case 3:
        for (let i = 0; i < head; i++) px[dst + i] = (raw[src + i]! + (y > 0 ? px[up + i]! >> 1 : 0)) & 0xff;
        if (y === 0) for (let i = head; i < rowBytes; i++) px[dst + i] = (raw[src + i]! + (px[dst + i - bpp]! >> 1)) & 0xff;
        else for (let i = head; i < rowBytes; i++) px[dst + i] = (raw[src + i]! + ((px[dst + i - bpp]! + px[up + i]!) >> 1)) & 0xff;
        break;
      case 4:
        for (let i = 0; i < head; i++) px[dst + i] = (raw[src + i]! + (y > 0 ? px[up + i]! : 0)) & 0xff; // a = c = 0: Paeth picks b
        if (y === 0) for (let i = head; i < rowBytes; i++) px[dst + i] = (raw[src + i]! + px[dst + i - bpp]!) & 0xff; // b = c = 0: Paeth picks a
        else for (let i = head; i < rowBytes; i++) px[dst + i] = (raw[src + i]! + paeth(px[dst + i - bpp]!, px[up + i]!, px[up + i - bpp]!)) & 0xff;
        break;
      default: throw new Error(`png: bad filter type ${filter} on row ${y}`);
    }
  }
  if (bitDepth === 8) return { width, height, channels, bitDepth: 8, data: px };
  const out = new Uint16Array(width * height * channels);
  for (let i = 0; i < out.length; i++) out[i] = (px[i * 2]! << 8) | px[i * 2 + 1]!;
  return { width, height, channels, bitDepth: 16, data: out };
}
