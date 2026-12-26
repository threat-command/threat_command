import type { W3dDiagnostic } from './types';

/** Shared state for one `readW3d` call. */
export interface ReadCtx {
  readonly diagnostics: W3dDiagnostic[];
  /** Offset of the first chunk header that overran its parent (or the file). */
  truncatedAt?: number;
}

/** A located chunk. `start..end` is the payload; `offset` is the 8-byte header. */
export interface ChunkView {
  readonly id: number;
  readonly offset: number;
  readonly start: number;
  readonly end: number;
}

export function diag(ctx: ReadCtx, severity: W3dDiagnostic['severity'], code: string, message: string, offset?: number): void {
  ctx.diagnostics.push(offset === undefined ? { severity, code, message } : { severity, code, message, offset });
}

export function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * List the sibling chunks in `[start, end)`. Never throws: a chunk whose declared size runs past
 * `end` (or a trailing partial header) yields a diagnostic, sets `ctx.truncatedAt`, and stops the
 * walk, keeping every chunk before it. The MSB of a size field marks a wrapper chunk and is masked.
 */
export function walkChunks(bytes: Uint8Array, start: number, end: number, ctx: ReadCtx): ChunkView[] {
  const dv = dataView(bytes);
  const out: ChunkView[] = [];
  let pos = start;
  while (pos < end) {
    if (end - pos < 8) {
      overrun(ctx, pos, `chunk header at ${pos} is cut off (${end - pos} bytes left)`);
      break;
    }
    const id = dv.getUint32(pos, true);
    const size = dv.getUint32(pos + 4, true) & 0x7fffffff;
    const payload = pos + 8;
    if (payload + size > end) {
      overrun(ctx, pos, `chunk 0x${id.toString(16)} at ${pos} declares ${size} bytes but only ${end - payload} remain`);
      break;
    }
    out.push({ id, offset: pos, start: payload, end: payload + size });
    pos = payload + size;
  }
  return out;
}

function overrun(ctx: ReadCtx, offset: number, message: string): void {
  diag(ctx, 'error', 'chunk-overrun', message, offset);
  if (ctx.truncatedAt === undefined) ctx.truncatedAt = offset;
}

/** NUL-terminated (or fixed-width) latin1 string. Only NULs are trimmed; tabs and spaces survive. */
export function readCString(bytes: Uint8Array, start: number, maxLen: number): string {
  let s = '';
  const stop = Math.min(bytes.length, start + maxLen);
  for (let i = start; i < stop; i++) {
    const c = bytes[i] as number;
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

export function readF32s(dv: DataView, offset: number, count: number): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = dv.getFloat32(offset + i * 4, true);
  return out;
}

export function readU32s(dv: DataView, offset: number, count: number): Uint32Array {
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) out[i] = dv.getUint32(offset + i * 4, true);
  return out;
}
