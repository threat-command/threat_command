import { channelKind } from './animRaw';
import type { MotionChannel } from './animRaw';
import { dataView, diag } from './chunks';
import type { ReadCtx } from './chunks';

const FILTER_TABLE_SIZE = 256;
const FILTER_TABLE_GEN_START = 16;
const FILTER_TABLE_GEN_SIZE = FILTER_TABLE_SIZE - FILTER_TABLE_GEN_START;

/**
 * `filtertable` of `motchan.cpp`: entries 0..15 are literal powers of ten (1e-8 .. 1e7); entries
 * 16..255 are generated at runtime as `1 - sin(90deg * i / 240)` for i = 0..239.
 */
export const ADAPTIVE_FILTER_TABLE: Float32Array = (() => {
  const t = new Float32Array(FILTER_TABLE_SIZE);
  for (let i = 0; i < FILTER_TABLE_GEN_START; i++) t[i] = Math.fround(10 ** (i - 8));
  for (let i = 0; i < FILTER_TABLE_GEN_SIZE; i++) {
    t[i + FILTER_TABLE_GEN_START] = Math.fround(1 - Math.sin((Math.PI / 2) * (i / FILTER_TABLE_GEN_SIZE)));
  }
  return t;
})();

const AD_HEADER = 12;
const PACKET_SIZE = 9;

/**
 * Decode every frame of one adaptive-delta channel (`AdaptiveDeltaMotionChannelClass::decompress`).
 *
 * Layout after the 12-byte header: `vectorLen` floats (frame 0), then groups of 16 frames. Each
 * group holds, per vector component, a 9-byte packet: a filter-table index byte followed by 16
 * signed nibbles (low nibble first). Frame f >= 1 adds `nibble * table[index] * scale` to frame f-1,
 * in float32 arithmetic.
 */
export function decodeAdaptiveDeltaFrames(data: Uint8Array, numFrames: number, vectorLen: number, scale: number): Float32Array {
  const dv = dataView(data);
  const out = new Float32Array(numFrames * vectorLen);
  const base = AD_HEADER;
  const packets = base + 4 * vectorLen;
  const fscale = Math.fround(scale);
  for (let vi = 0; vi < vectorLen; vi++) {
    let last = Math.fround(dv.getFloat32(base + 4 * vi, true));
    if (numFrames > 0) out[vi] = last;
    for (let f = 1; f < numFrames; f++) {
      const group = (f - 1) >> 4;
      const fi = (f - 1) & 15;
      const packet = packets + PACKET_SIZE * vectorLen * group + PACKET_SIZE * vi;
      const filter = Math.fround((ADAPTIVE_FILTER_TABLE[data[packet] as number] as number) * fscale);
      const byte = data[packet + 1 + (fi >> 1)] as number;
      let factor = (fi & 1 ? byte >> 4 : byte) & 0xf;
      if (factor & 0x8) factor -= 16;
      last = Math.fround(last + Math.fround(factor * filter));
      out[f * vectorLen + vi] = last;
    }
  }
  return out;
}

/**
 * `W3dAdaptiveDeltaAnimChannelStruct`: NumFrames u32, Pivot u16, VectorLen u8, Flags u8, Scale f32,
 * then the opcode stream. No stock file uses this flavor; the decoder follows the source only.
 */
export function parseAdaptiveDeltaChannel(bytes: Uint8Array, start: number, end: number, ctx: ReadCtx, at: number): MotionChannel | undefined {
  if (end - start < AD_HEADER) {
    diag(ctx, 'error', 'short-chunk', `adaptive-delta channel at ${at} is ${end - start} bytes`, at);
    return undefined;
  }
  const dv = dataView(bytes);
  const numFrames = dv.getUint32(start, true);
  const pivot = dv.getUint16(start + 4, true);
  const vectorLen = bytes[start + 6] as number;
  const type = bytes[start + 7] as number;
  const scale = dv.getFloat32(start + 8, true);
  const kind = channelKind(type);
  if (kind === undefined || kind === 'euler' || vectorLen !== (kind === 'q' ? 4 : 1)) {
    diag(ctx, 'warning', 'unknown-channel-type', `adaptive-delta channel on pivot ${pivot}: type ${type}, vector length ${vectorLen}`, at);
    return undefined;
  }
  const groups = Math.ceil(Math.max(0, numFrames - 1) / 16);
  const need = 4 * vectorLen + groups * vectorLen * PACKET_SIZE;
  if (numFrames === 0 || end - start - AD_HEADER < need) {
    diag(ctx, 'error', 'short-chunk', `adaptive-delta channel on pivot ${pivot}: ${numFrames} frames need ${need} bytes, chunk has ${end - start - AD_HEADER}`, at);
    return undefined;
  }
  const frames = decodeAdaptiveDeltaFrames(bytes.subarray(start, end), numFrames, vectorLen, scale);
  return {
    pivot,
    kind,
    vectorLen,
    covers: () => true,
    sample(frame, out, o) {
      // getframe(): frames past the end clamp to the last frame.
      const f = Math.min(frame, numFrames - 1);
      for (let i = 0; i < vectorLen; i++) out[o + i] = frames[f * vectorLen + i] as number;
    },
  };
}
