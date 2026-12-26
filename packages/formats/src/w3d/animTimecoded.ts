import { channelKind } from './animRaw';
import type { BitChannel, MotionChannel } from './animRaw';
import { dataView, diag, readF32s } from './chunks';
import type { ReadCtx } from './chunks';
import { BIT_CHANNEL_VIS, W3D_TIMECODED_BINARY_MOVEMENT_FLAG } from './ids';

/** Shortest-arc spherical interpolation of two quaternions (x y z w) stored at `a[ai..]`, `b[bi..]`. */
export function slerpQuat(out: Float32Array, o: number, a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number, t: number): void {
  let bx = b[bi] as number;
  let by = b[bi + 1] as number;
  let bz = b[bi + 2] as number;
  let bw = b[bi + 3] as number;
  const ax = a[ai] as number;
  const ay = a[ai + 1] as number;
  const az = a[ai + 2] as number;
  const aw = a[ai + 3] as number;
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let s0: number;
  let s1: number;
  if (1 - cos < 1e-12) {
    s0 = 1 - t;
    s1 = t;
  } else {
    const theta = Math.acos(cos);
    const sin = Math.sin(theta);
    s0 = Math.sin((1 - t) * theta) / sin;
    s1 = Math.sin(t * theta) / sin;
  }
  out[o] = s0 * ax + s1 * bx;
  out[o + 1] = s0 * ay + s1 * by;
  out[o + 2] = s0 * az + s1 * bz;
  out[o + 3] = s0 * aw + s1 * bw;
}

const TC_HEADER = 8;

/**
 * `W3dTimeCodedAnimChannelStruct`: NumTimeCodes u32, Pivot u16, VectorLen u8, Flags u8, then
 * NumTimeCodes packets of (timecode u32, VectorLen floats). The MSB of a timecode marks a binary
 * (non-interpolated) movement INTO that key: the value stays at the previous key until the key's
 * time is reached (`TimeCodedMotionChannelClass::Get_Vector`).
 */
export function parseTimecodedChannel(bytes: Uint8Array, start: number, end: number, ctx: ReadCtx, at: number): MotionChannel | undefined {
  if (end - start < TC_HEADER) {
    diag(ctx, 'error', 'short-chunk', `timecoded channel at ${at} is ${end - start} bytes`, at);
    return undefined;
  }
  const dv = dataView(bytes);
  const numKeys = dv.getUint32(start, true);
  const pivot = dv.getUint16(start + 4, true);
  const vectorLen = bytes[start + 6] as number;
  const type = bytes[start + 7] as number;
  const kind = channelKind(type);
  if (kind === undefined || kind === 'euler') {
    diag(ctx, 'warning', 'unknown-channel-type', `timecoded channel on pivot ${pivot} has type ${type}`, at);
    return undefined;
  }
  if (vectorLen !== (kind === 'q' ? 4 : 1)) {
    diag(ctx, 'warning', 'bad-vector-length', `timecoded channel on pivot ${pivot} has vector length ${vectorLen}`, at);
    return undefined;
  }
  const packet = vectorLen + 1;
  if (numKeys === 0 || (end - start - TC_HEADER) / 4 < numKeys * packet) {
    diag(ctx, 'error', 'short-chunk', `timecoded channel on pivot ${pivot}: ${numKeys} keys do not fit in ${end - start - TC_HEADER} bytes`, at);
    return undefined;
  }
  const times = new Uint32Array(numKeys);
  const values = new Float32Array(numKeys * vectorLen);
  for (let k = 0; k < numKeys; k++) {
    const o = start + TC_HEADER + k * packet * 4;
    times[k] = dv.getUint32(o, true);
    const v = readF32s(dv, o + 4, vectorLen);
    values.set(v, k * vectorLen);
  }
  const maskedTime = (k: number) => (times[k] as number) & ~W3D_TIMECODED_BINARY_MOVEMENT_FLAG & 0x7fffffff;
  const last = numKeys - 1;
  return {
    pivot,
    kind,
    vectorLen,
    // A timecoded channel defines every frame (the last key holds).
    covers: () => true,
    sample(frame, out, o) {
      // Last key whose time <= frame. Before the first key we clamp to the first key.
      let idx = 0;
      let lo = 0;
      let hi = last;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (maskedTime(mid) <= frame) {
          idx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (idx === last || frame < maskedTime(0) || ((times[idx + 1] as number) & W3D_TIMECODED_BINARY_MOVEMENT_FLAG) !== 0) {
        for (let i = 0; i < vectorLen; i++) out[o + i] = values[idx * vectorLen + i] as number;
        return;
      }
      const t1 = maskedTime(idx);
      const t2 = maskedTime(idx + 1);
      const ratio = (frame - t1) / (t2 - t1);
      if (kind === 'q') {
        slerpQuat(out, o, values, idx * 4, values, (idx + 1) * 4, ratio);
      } else {
        for (let i = 0; i < vectorLen; i++) {
          const a = values[idx * vectorLen + i] as number;
          const b = values[(idx + 1) * vectorLen + i] as number;
          out[o + i] = a + (b - a) * ratio;
        }
      }
    },
  };
}

/**
 * `W3dTimeCodedBitChannelStruct`: NumTimeCodes u32, Pivot u16, Flags u8, DefaultVal u8, then
 * NumTimeCodes u32 where the MSB is the visibility bit and the low 31 bits the frame
 * (`TimeCodedBitChannelClass::Get_Bit`: last key with time <= frame; before the first key, the first key).
 */
export function parseTimecodedBitChannel(bytes: Uint8Array, start: number, end: number, ctx: ReadCtx, at: number): BitChannel | undefined {
  if (end - start < TC_HEADER) {
    diag(ctx, 'error', 'short-chunk', `timecoded bit channel at ${at} is ${end - start} bytes`, at);
    return undefined;
  }
  const dv = dataView(bytes);
  const numKeys = dv.getUint32(start, true);
  const pivot = dv.getUint16(start + 4, true);
  if ((bytes[start + 6] as number) !== BIT_CHANNEL_VIS) {
    diag(ctx, 'warning', 'unknown-channel-type', `timecoded bit channel on pivot ${pivot} is not a visibility channel`, at);
    return undefined;
  }
  if (numKeys === 0 || (end - start - TC_HEADER) / 4 < numKeys) {
    diag(ctx, 'error', 'short-chunk', `timecoded bit channel on pivot ${pivot}: ${numKeys} keys do not fit`, at);
    return undefined;
  }
  const keys = new Uint32Array(numKeys);
  for (let k = 0; k < numKeys; k++) keys[k] = dv.getUint32(start + TC_HEADER + k * 4, true);
  return {
    pivot,
    sample(frame) {
      let idx = 0;
      let lo = 0;
      let hi = numKeys - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (((keys[mid] as number) & 0x7fffffff) <= frame) {
          idx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return ((keys[idx] as number) & 0x80000000) !== 0 ? 1 : 0;
    },
  };
}
