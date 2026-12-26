const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

// Not TextEncoder/TextDecoder: @threat-command/formats compiles without the DOM or Node typings.
function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

function utf8Decode(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i++] as number;
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | ((b[i++] as number) & 63));
    else if (c < 0xf0) {
      s += String.fromCharCode(((c & 15) << 12) | (((b[i] as number) & 63) << 6) | ((b[i + 1] as number) & 63));
      i += 2;
    } else {
      const cp = ((c & 7) << 18) | (((b[i] as number) & 63) << 12) | (((b[i + 1] as number) & 63) << 6) | ((b[i + 2] as number) & 63);
      i += 3;
      s += String.fromCodePoint(cp);
    }
  }
  return s;
}

/** Pack a JSON document and an optional binary buffer into a GLB container (version 2). */
export function packGlb(json: string, bin: Uint8Array | null): Uint8Array {
  const jsonBytes = utf8Encode(json);
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const jsonLen = jsonBytes.length + jsonPad;
  const binLen = bin ? bin.length + ((4 - (bin.length % 4)) % 4) : 0;
  const total = 12 + 8 + jsonLen + (bin ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen); // JSON padding is spaces
  if (bin) {
    const o = 20 + jsonLen;
    dv.setUint32(o, binLen, true);
    dv.setUint32(o + 4, CHUNK_BIN, true);
    out.set(bin, o + 8); // binary padding stays zero
  }
  return out;
}

export interface ParsedGlb {
  readonly json: unknown;
  readonly bin: Uint8Array | null;
}

/** Split a GLB into its JSON document and binary chunk. Throws `Error` on a malformed container. */
export function parseGlb(bytes: Uint8Array): ParsedGlb {
  if (bytes.length < 20) throw new Error('glb: shorter than a header');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('glb: bad magic');
  if (dv.getUint32(4, true) !== 2) throw new Error('glb: unsupported version');
  if (dv.getUint32(8, true) !== bytes.length) throw new Error('glb: length field does not match the byte length');
  let json: unknown;
  let bin: Uint8Array | null = null;
  let o = 12;
  while (o + 8 <= bytes.length) {
    const len = dv.getUint32(o, true);
    const type = dv.getUint32(o + 4, true);
    if (len % 4 !== 0) throw new Error(`glb: chunk at ${o} is not 4-byte aligned`);
    if (o + 8 + len > bytes.length) throw new Error(`glb: chunk at ${o} overruns the file`);
    if (type === CHUNK_JSON) json = JSON.parse(utf8Decode(bytes.subarray(o + 8, o + 8 + len)));
    else if (type === CHUNK_BIN) bin = bytes.subarray(o + 8, o + 8 + len);
    o += 8 + len;
  }
  if (json === undefined) throw new Error('glb: no JSON chunk');
  return { json, bin };
}
