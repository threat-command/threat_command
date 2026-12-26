import { describe, expect, it } from 'vitest';
import { ANIM_CHANNEL } from '../../src/w3d/ids';
import { readW3d } from '../../src/w3d/readW3d';
import { animationChunk, chunk, concat, w3dFile } from '../../src/testing/w3dBuilder';
import { W3D_CHUNK } from '../../src/w3d/ids';

function read(spec: Parameters<typeof animationChunk>[0]) {
  const file = readW3d(w3dFile(animationChunk(spec)), 'a.w3d');
  expect(file.animations).toHaveLength(1);
  return { file, anim: file.animations[0]! };
}

describe('w3d raw animation channels', () => {
  it('gives IDENTITY outside [FirstFrame, LastFrame] -- it does not clamp to the end keys', () => {
    // X translation on pivot 2 stored for frames 3..5 only, in a 10-frame animation
    const { file, anim } = read({
      name: 'A',
      hierarchyName: 'H',
      numFrames: 10,
      frameRate: 30,
      channels: [{ pivot: 2, type: ANIM_CHANNEL.X, firstFrame: 3, lastFrame: 5, values: [1, 2, 3] }],
    });
    expect(file.diagnostics).toEqual([]);
    expect(anim.encoding).toBe('raw');
    expect(anim.fullName).toBe('H.A');
    expect(anim.numFrames).toBe(10);
    expect(anim.frameRate).toBe(30);
    expect(anim.tracks).toHaveLength(1);
    const t = anim.tracks[0]!;
    expect(t.pivot).toBe(2);
    expect(t.kind).toBe('translation');
    const xs = Array.from({ length: 10 }, (_, f) => t.values[f * 3]);
    expect(xs).toEqual([0, 0, 0, 1, 2, 3, 0, 0, 0, 0]);
    // y and z have no channel: zero everywhere
    expect(Array.from({ length: 10 }, (_, f) => t.values[f * 3 + 1])).toEqual(new Array(10).fill(0));
    expect(Array.from({ length: 10 }, (_, f) => t.values[f * 3 + 2])).toEqual(new Array(10).fill(0));
    expect(Array.from(t.defined)).toEqual([0, 0, 0, 1, 1, 1, 0, 0, 0, 0]);
  });

  it('merges X, Y and Z channels into one translation track with per-channel ranges', () => {
    const { anim } = read({
      name: 'A',
      hierarchyName: 'H',
      numFrames: 4,
      frameRate: 15,
      channels: [
        { pivot: 1, type: ANIM_CHANNEL.X, firstFrame: 0, lastFrame: 3, values: [10, 11, 12, 13] },
        { pivot: 1, type: ANIM_CHANNEL.Z, firstFrame: 1, lastFrame: 2, values: [-1, -2] },
      ],
    });
    expect(anim.tracks).toHaveLength(1);
    const t = anim.tracks[0]!;
    expect(Array.from(t.values)).toEqual([10, 0, 0, 11, 0, -1, 12, 0, -2, 13, 0, 0]);
    expect(Array.from(t.defined)).toEqual([1, 1, 1, 1]);
  });

  it('gives the identity quaternion (0,0,0,1) outside a rotation channel range', () => {
    const q90 = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
    const { anim } = read({
      name: 'A',
      hierarchyName: 'H',
      numFrames: 4,
      frameRate: 30,
      channels: [{ pivot: 3, type: ANIM_CHANNEL.Q, firstFrame: 1, lastFrame: 2, values: [...q90, ...q90] }],
    });
    const t = anim.tracks.find((x) => x.kind === 'rotation')!;
    expect(t.pivot).toBe(3);
    const q = (f: number) => Array.from(t.values.slice(f * 4, f * 4 + 4));
    expect(q(0)).toEqual([0, 0, 0, 1]);
    expect(q(1)[2]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(q(1)[3]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(q(3)).toEqual([0, 0, 0, 1]);
  });

  it('decodes visibility bit channels LSB first, with the default outside the range', () => {
    // 9 bits cross a byte boundary: frames 2..10
    const bits = [1, 0, 0, 1, 1, 1, 0, 1, 0] as (0 | 1)[];
    const { anim } = read({
      name: 'A',
      hierarchyName: 'H',
      numFrames: 12,
      frameRate: 30,
      bitChannels: [{ pivot: 4, firstFrame: 2, lastFrame: 10, defaultVal: 1, bits }],
    });
    expect(anim.visibility).toHaveLength(1);
    expect(anim.visibility[0]!.pivot).toBe(4);
    expect(Array.from(anim.visibility[0]!.visible)).toEqual([1, 1, ...bits, 1]);
    const off = read({
      name: 'A',
      hierarchyName: 'H',
      numFrames: 6,
      frameRate: 30,
      bitChannels: [{ pivot: 1, firstFrame: 1, lastFrame: 2, defaultVal: 0, bits: [1, 1] }],
    });
    expect(Array.from(off.anim.visibility[0]!.visible)).toEqual([0, 1, 1, 0, 0, 0]);
  });

  it('ignores euler channels with an info diagnostic, and a later channel of the same type replaces the earlier one', () => {
    const { file, anim } = read({
      name: 'A',
      hierarchyName: 'H',
      numFrames: 2,
      frameRate: 30,
      channels: [
        { pivot: 1, type: ANIM_CHANNEL.XR, firstFrame: 0, lastFrame: 1, values: [0.1, 0.2] },
        { pivot: 1, type: ANIM_CHANNEL.X, firstFrame: 0, lastFrame: 1, values: [5, 6] },
        { pivot: 1, type: ANIM_CHANNEL.X, firstFrame: 0, lastFrame: 1, values: [7, 8] },
      ],
    });
    expect(file.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'euler-channel-ignored']]);
    expect(anim.tracks).toHaveLength(1);
    expect(Array.from(anim.tracks[0]!.values)).toEqual([7, 0, 0, 8, 0, 0]);
  });

  it('reports a channel whose data does not fit its chunk and keeps the animation', () => {
    const header = animationChunk({ name: 'A', hierarchyName: 'H', numFrames: 4, frameRate: 30 });
    // splice a too-short channel into the animation wrapper by building it manually
    const short = chunk(W3D_CHUNK.ANIMATION_CHANNEL, concat(Uint8Array.of(0, 0, 3, 0, 1, 0, 0, 0, 1, 0, 0, 0), new Uint8Array(8)));
    const body = header.subarray(8);
    const wrapperBytes = new Uint8Array(8 + body.length + short.length);
    const dv = new DataView(wrapperBytes.buffer);
    dv.setUint32(0, W3D_CHUNK.ANIMATION, true);
    dv.setUint32(4, ((body.length + short.length) | 0x80000000) >>> 0, true);
    wrapperBytes.set(body, 8);
    wrapperBytes.set(short, 8 + body.length);
    const file = readW3d(wrapperBytes, 'a.w3d');
    expect(file.animations).toHaveLength(1);
    expect(file.animations[0]!.tracks).toHaveLength(0);
    expect(file.diagnostics.map((d) => d.code)).toEqual(['short-chunk']);
  });

  it('rejects an animation with zero frames', () => {
    const file = readW3d(w3dFile(animationChunk({ name: 'A', hierarchyName: 'H', numFrames: 0, frameRate: 30, channels: [rawChannelSpec()] })), 'a.w3d');
    expect(file.animations).toHaveLength(0);
    expect(file.diagnostics.map((d) => d.code)).toContain('bad-frame-count');
  });
});

function rawChannelSpec() {
  return { pivot: 1, type: ANIM_CHANNEL.X, firstFrame: 0, lastFrame: 0, values: [1] };
}
