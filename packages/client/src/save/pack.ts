// Save/load stage 2: the packing of a full-state checkpoint inside a save document (docs/formats/save.md `sim.state`). The checkpoint is JSON (the sim worker makes it);
// a save keeps it gzip-compressed and base64-encoded, so the document stays one JSON file (the library's `save.json`, the `.tcsave` export). Browser-safe: the standard
// `CompressionStream` / `DecompressionStream` (also in Node 18 and later).

/** The most a gunzip may produce (a real save is far under: a Tournament City checkpoint is about 33 MB of JSON); a crafted file that inflates past it is refused, not decompressed. */
export const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;

/** Gunzips `bytes`, reading the stream in chunks and cancelling it once the output passes `max`. */
async function inflate(bytes: Uint8Array, max: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new SaveFormatError('this save is too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

import { SaveFormatError } from './format';

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

function toBase64(b: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < b.length; i += CHUNK) s += String.fromCharCode(...b.subarray(i, i + CHUNK));
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** JSON text to gzip + base64, with the sizes a save records (`bytes`: the UTF-8 JSON, `packed`: the gzip). */
export async function packCheckpoint(json: string): Promise<{ data: string; bytes: number; packed: number }> {
  const raw = new TextEncoder().encode(json);
  const gz = await pipe(raw, new CompressionStream('gzip'));
  return { data: toBase64(gz), bytes: raw.length, packed: gz.length };
}

/** The JSON text of a packed checkpoint. Throws on data that is not gzip + base64. */
export async function unpackCheckpoint(data: string, max = MAX_UNPACKED_BYTES): Promise<string> {
  const raw = await inflate(fromBase64(data), max);
  return new TextDecoder().decode(raw);
}

/** Bytes to gzip + base64 (a save keeps a map's source this way, apps/game/src/save/mapSource.ts). */
export async function packBytes(bytes: Uint8Array): Promise<string> {
  return toBase64(await pipe(bytes, new CompressionStream('gzip')));
}

/** The bytes of `packBytes` data. Throws on data that is not gzip + base64. */
export async function unpackBytes(data: string, max = MAX_UNPACKED_BYTES): Promise<Uint8Array> {
  return inflate(fromBase64(data), max);
}

/** Whether the bytes start with the gzip magic (`1f 8b`). A stored save is gzip, a save from before gzip storage is plain JSON text (which starts with `{`). */
export const isGzip = (b: Uint8Array): boolean => b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b;

/** The gzip of a save document's UTF-8 JSON (`saves/<id>/save.json`, the `.tcsave` file). */
export async function gzipText(text: string): Promise<Uint8Array> {
  return pipe(new TextEncoder().encode(text), new CompressionStream('gzip'));
}

/** The bytes of a stored save or `.tcsave` file as JSON bytes: gunzipped when gzip, as they are when plain JSON. Throws on a gzip body that is damaged. */
export async function gunzipIfGzip(bytes: Uint8Array, max = MAX_UNPACKED_BYTES): Promise<Uint8Array> {
  return isGzip(bytes) ? inflate(bytes, max) : bytes;
}
