import { dataView, diag, readF32s } from './chunks';
import type { ReadCtx } from './chunks';
import { ANIM_CHANNEL, BIT_CHANNEL_VIS } from './ids';

/** Which component of a pivot's motion a channel drives. */
export type ChannelKind = 'x' | 'y' | 'z' | 'q' | 'euler';

/** A decoded motion channel. `sample` writes `vectorLen` floats at `out[at]`. */
export interface MotionChannel {
  readonly pivot: number;
  readonly kind: ChannelKind;
  readonly vectorLen: number;
  /** True when `frame` lies inside the data the channel stores. */
  covers(frame: number): boolean;
  sample(frame: number, out: Float32Array, at: number): void;
}

/** A decoded visibility channel. */
export interface BitChannel {
  readonly pivot: number;
  /** 1 = visible. */
  sample(frame: number): 0 | 1;
}

/** Map an `ANIM_CHANNEL_*` value (raw, timecoded or adaptive-delta numbering) to a kind. */
export function channelKind(type: number): ChannelKind | undefined {
  switch (type) {
    case ANIM_CHANNEL.X:
    case ANIM_CHANNEL.TIMECODED_X:
    case ANIM_CHANNEL.ADAPTIVEDELTA_X:
      return 'x';
    case ANIM_CHANNEL.Y:
    case ANIM_CHANNEL.TIMECODED_Y:
    case ANIM_CHANNEL.ADAPTIVEDELTA_Y:
      return 'y';
    case ANIM_CHANNEL.Z:
    case ANIM_CHANNEL.TIMECODED_Z:
    case ANIM_CHANNEL.ADAPTIVEDELTA_Z:
      return 'z';
    case ANIM_CHANNEL.Q:
    case ANIM_CHANNEL.TIMECODED_Q:
    case ANIM_CHANNEL.ADAPTIVEDELTA_Q:
      return 'q';
    case ANIM_CHANNEL.XR:
    case ANIM_CHANNEL.YR:
    case ANIM_CHANNEL.ZR:
      return 'euler';
    default:
      return undefined;
  }
}

/** What a channel yields outside its stored range: `MotionChannelClass::set_identity`. */
export function writeIdentity(kind: ChannelKind, vectorLen: number, out: Float32Array, at: number): void {
  for (let i = 0; i < vectorLen; i++) out[at + i] = 0;
  if (kind === 'q' && vectorLen === 4) out[at + 3] = 1;
}

const RAW_CHANNEL_HEADER = 12;

/**
 * `W3dAnimChannelStruct`: FirstFrame u16, LastFrame u16, VectorLen u16, Flags u16, Pivot u16,
 * pad u16, then (Last-First+1)*VectorLen floats. EA semantics (`MotionChannelClass::Get_Vector`):
 * frames outside [First, Last] are IDENTITY (0, or 0,0,0,1) -- they are NOT clamped to the end keys.
 */
export function parseRawChannel(bytes: Uint8Array, start: number, end: number, ctx: ReadCtx, at: number): MotionChannel | undefined {
  if (end - start < RAW_CHANNEL_HEADER) {
    diag(ctx, 'error', 'short-chunk', `animation channel at ${at} is ${end - start} bytes`, at);
    return undefined;
  }
  const dv = dataView(bytes);
  const first = dv.getUint16(start, true);
  const last = dv.getUint16(start + 2, true);
  const vectorLen = dv.getUint16(start + 4, true);
  const type = dv.getUint16(start + 6, true);
  const pivot = dv.getUint16(start + 8, true);
  const kind = channelKind(type);
  if (type > ANIM_CHANNEL.Q || kind === undefined) {
    diag(ctx, 'warning', 'unknown-channel-type', `animation channel at ${at} has type ${type}`, at);
    return undefined;
  }
  if (kind === 'euler') {
    diag(ctx, 'info', 'euler-channel-ignored', `euler channel (type ${type}) on pivot ${pivot} is not used by the engine`, at);
    return undefined;
  }
  const expectedLen = kind === 'q' ? 4 : 1;
  if (vectorLen !== expectedLen) {
    diag(ctx, 'warning', 'bad-vector-length', `channel type ${type} on pivot ${pivot} has vector length ${vectorLen}, expected ${expectedLen}`, at);
    return undefined;
  }
  if (last < first) {
    diag(ctx, 'warning', 'empty-channel', `channel on pivot ${pivot} spans frames ${first}..${last}`, at);
    return undefined;
  }
  const count = (last - first + 1) * vectorLen;
  if (end - start - RAW_CHANNEL_HEADER < count * 4) {
    diag(ctx, 'error', 'short-chunk', `channel on pivot ${pivot} needs ${count * 4} data bytes, chunk has ${end - start - RAW_CHANNEL_HEADER}`, at);
    return undefined;
  }
  const data = readF32s(dv, start + RAW_CHANNEL_HEADER, count);
  return {
    pivot,
    kind,
    vectorLen,
    covers: (frame) => frame >= first && frame <= last,
    sample(frame, out, o) {
      if (frame < first || frame > last) {
        writeIdentity(kind, vectorLen, out, o);
        return;
      }
      const base = (frame - first) * vectorLen;
      for (let i = 0; i < vectorLen; i++) out[o + i] = data[base + i] as number;
    },
  };
}

/**
 * `W3dBitChannelStruct`: FirstFrame u16, LastFrame u16, Flags u16, Pivot u16, DefaultVal u8,
 * then packed bits (LSB first). Outside [First, Last] the default value applies.
 */
export function parseRawBitChannel(bytes: Uint8Array, start: number, end: number, ctx: ReadCtx, at: number): BitChannel | undefined {
  const header = 9;
  if (end - start < header) {
    diag(ctx, 'error', 'short-chunk', `bit channel at ${at} is ${end - start} bytes`, at);
    return undefined;
  }
  const dv = dataView(bytes);
  const first = dv.getUint16(start, true);
  const last = dv.getUint16(start + 2, true);
  const pivot = dv.getUint16(start + 6, true);
  if (dv.getUint16(start + 4, true) !== BIT_CHANNEL_VIS) {
    diag(ctx, 'warning', 'unknown-channel-type', `bit channel on pivot ${pivot} is not a visibility channel`, at);
    return undefined;
  }
  const defaultVal = (bytes[start + 8] as number) !== 0 ? 1 : 0;
  if (last < first) {
    diag(ctx, 'warning', 'empty-channel', `bit channel on pivot ${pivot} spans frames ${first}..${last}`, at);
    return undefined;
  }
  const nbytes = (last - first + 1 + 7) >> 3;
  if (end - start - header < nbytes) {
    diag(ctx, 'error', 'short-chunk', `bit channel on pivot ${pivot} needs ${nbytes} data bytes, chunk has ${end - start - header}`, at);
    return undefined;
  }
  const bits = bytes.slice(start + header, start + header + nbytes);
  return {
    pivot,
    sample(frame) {
      if (frame < first || frame > last) return defaultVal;
      const bit = frame - first;
      return ((bits[bit >> 3] as number) >> (bit & 7)) & 1 ? 1 : 0;
    },
  };
}
