import { parseAdaptiveDeltaChannel } from './animAdaptiveDelta';
import { parseRawBitChannel, parseRawChannel } from './animRaw';
import type { BitChannel, MotionChannel } from './animRaw';
import { parseTimecodedBitChannel, parseTimecodedChannel } from './animTimecoded';
import { dataView, diag, readCString, walkChunks } from './chunks';
import type { ChunkView, ReadCtx } from './chunks';
import { readHierarchy } from './hierarchy';
import { readBox, readHlod } from './hlod';
import { ANIM_FLAVOR_ADAPTIVE_DELTA, ANIM_FLAVOR_TIMECODED, W3D_CHUNK } from './ids';
import { readMesh } from './mesh';
import type { W3dAnimation, W3dFile, W3dTrack, W3dVisibilityTrack } from './types';

/** Upper bound on frames per animation; a larger value means a corrupt header. */
const MAX_FRAMES = 1 << 20;

/**
 * Parse a W3D file. Never throws on bad data: problems become diagnostics, and a chunk that
 * overruns its parent stops that level's walk (`truncatedAt` records where) while everything
 * parsed before it is kept.
 */
export function readW3d(bytes: Uint8Array, fileName: string): W3dFile {
  const ctx: ReadCtx = { diagnostics: [] };
  const file: W3dFile = { fileName, meshes: [], hierarchies: [], animations: [], hlods: [], boxes: [], diagnostics: ctx.diagnostics };
  try {
    for (const chunk of walkChunks(bytes, 0, bytes.length, ctx)) {
      switch (chunk.id) {
        case W3D_CHUNK.MESH: {
          const m = readMesh(bytes, chunk, ctx);
          if (m) file.meshes.push(m);
          break;
        }
        case W3D_CHUNK.HIERARCHY: {
          const h = readHierarchy(bytes, chunk, ctx);
          if (h) file.hierarchies.push(h);
          break;
        }
        case W3D_CHUNK.ANIMATION:
        case W3D_CHUNK.COMPRESSED_ANIMATION: {
          const a = readAnimation(bytes, chunk, ctx);
          if (a) file.animations.push(a);
          break;
        }
        case W3D_CHUNK.HLOD: {
          const h = readHlod(bytes, chunk, ctx);
          if (h) file.hlods.push(h);
          break;
        }
        case W3D_CHUNK.BOX: {
          const b = readBox(bytes, chunk, ctx);
          if (b) file.boxes.push(b);
          break;
        }
        case W3D_CHUNK.EMITTER:
          diag(ctx, 'info', 'emitter-skipped', `particle emitter at ${chunk.offset} is not converted`, chunk.offset);
          break;
        default:
          diag(ctx, 'warning', 'unsupported-chunk', `top-level chunk 0x${chunk.id.toString(16)} at ${chunk.offset}`, chunk.offset);
      }
    }
  } catch (e) {
    // Defensive: the parsers are written not to throw, but a corrupt file must never take the batch down.
    diag(ctx, 'error', 'reader-exception', `unexpected error while reading ${fileName}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (ctx.truncatedAt !== undefined) file.truncatedAt = ctx.truncatedAt;
  return file;
}

interface PivotChannels {
  x?: MotionChannel;
  y?: MotionChannel;
  z?: MotionChannel;
  q?: MotionChannel;
}

function readAnimation(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dAnimation | undefined {
  const compressed = chunk.id === W3D_CHUNK.COMPRESSED_ANIMATION;
  const headerId = compressed ? W3D_CHUNK.COMPRESSED_ANIMATION_HEADER : W3D_CHUNK.ANIMATION_HEADER;
  const channelId = compressed ? W3D_CHUNK.COMPRESSED_ANIMATION_CHANNEL : W3D_CHUNK.ANIMATION_CHANNEL;
  const bitId = compressed ? W3D_CHUNK.COMPRESSED_BIT_CHANNEL : W3D_CHUNK.BIT_CHANNEL;
  const children = walkChunks(bytes, chunk.start, chunk.end, ctx);
  const header = children.find((c) => c.id === headerId);
  if (!header || header.end - header.start < 44) {
    diag(ctx, 'error', 'missing-animation-header', `animation at ${chunk.offset} has no usable header`, chunk.offset);
    return undefined;
  }
  const dv = dataView(bytes);
  const h = header.start;
  const name = readCString(bytes, h + 4, 16);
  const hierarchyName = readCString(bytes, h + 20, 16);
  const numFrames = dv.getUint32(h + 36, true);
  // Raw: FrameRate u32. Compressed: FrameRate u16 then Flavor u16.
  const frameRate = compressed ? dv.getUint16(h + 40, true) : dv.getUint32(h + 40, true);
  const flavor = compressed ? dv.getUint16(h + 42, true) : -1;
  const fullName = `${hierarchyName}.${name}`;
  if (numFrames === 0 || numFrames > MAX_FRAMES) {
    diag(ctx, 'error', 'bad-frame-count', `${fullName}: ${numFrames} frames`, header.offset);
    return undefined;
  }
  if (compressed && flavor !== ANIM_FLAVOR_TIMECODED && flavor !== ANIM_FLAVOR_ADAPTIVE_DELTA) {
    diag(ctx, 'error', 'unknown-flavor', `${fullName}: compressed flavor ${flavor}`, header.offset);
    return undefined;
  }
  const encoding: W3dAnimation['encoding'] = !compressed ? 'raw' : flavor === ANIM_FLAVOR_TIMECODED ? 'timecoded' : 'adaptiveDelta';

  const byPivot = new Map<number, PivotChannels>();
  const bits = new Map<number, BitChannel>();
  for (const c of children) {
    if (c.id === headerId) continue;
    if (c.id === channelId) {
      let ch: MotionChannel | undefined;
      if (!compressed) ch = parseRawChannel(bytes, c.start, c.end, ctx, c.offset);
      else if (flavor === ANIM_FLAVOR_TIMECODED) ch = parseTimecodedChannel(bytes, c.start, c.end, ctx, c.offset);
      else ch = parseAdaptiveDeltaChannel(bytes, c.start, c.end, ctx, c.offset);
      if (!ch || ch.kind === 'euler') continue;
      const slot = byPivot.get(ch.pivot) ?? {};
      slot[ch.kind] = ch; // like EA's add_channel, a later channel of the same type replaces the earlier one
      byPivot.set(ch.pivot, slot);
    } else if (c.id === bitId) {
      const bc = compressed ? parseTimecodedBitChannel(bytes, c.start, c.end, ctx, c.offset) : parseRawBitChannel(bytes, c.start, c.end, ctx, c.offset);
      if (bc) bits.set(bc.pivot, bc);
    } else {
      diag(ctx, 'warning', 'unsupported-chunk', `animation ${fullName}: chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
    }
  }

  const tracks: W3dTrack[] = [];
  const visibility: W3dVisibilityTrack[] = [];
  const tmp = new Float32Array(4);
  for (const pivot of [...byPivot.keys()].sort((a, b) => a - b)) {
    const ch = byPivot.get(pivot) as PivotChannels;
    if (ch.x || ch.y || ch.z) {
      const values = new Float32Array(numFrames * 3);
      const defined = new Uint8Array(numFrames);
      for (let f = 0; f < numFrames; f++) {
        const axes: (MotionChannel | undefined)[] = [ch.x, ch.y, ch.z];
        for (let a = 0; a < 3; a++) {
          const c = axes[a];
          if (!c) continue;
          c.sample(f, tmp, 0);
          values[f * 3 + a] = tmp[0] as number;
          if (c.covers(f)) defined[f] = 1;
        }
      }
      tracks.push({ pivot, kind: 'translation', values, defined });
    }
    if (ch.q) {
      const values = new Float32Array(numFrames * 4);
      const defined = new Uint8Array(numFrames);
      for (let f = 0; f < numFrames; f++) {
        ch.q.sample(f, values, f * 4);
        if (ch.q.covers(f)) defined[f] = 1;
      }
      tracks.push({ pivot, kind: 'rotation', values, defined });
    }
  }
  for (const pivot of [...bits.keys()].sort((a, b) => a - b)) {
    const bc = bits.get(pivot) as BitChannel;
    const visible = new Uint8Array(numFrames);
    for (let f = 0; f < numFrames; f++) visible[f] = bc.sample(f);
    visibility.push({ pivot, visible });
  }
  return { name, hierarchyName, fullName, numFrames, frameRate, encoding, tracks, visibility };
}
