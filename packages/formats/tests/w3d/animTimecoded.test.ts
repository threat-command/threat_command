import { describe, expect, it } from 'vitest';
import { ANIM_CHANNEL } from '../../src/w3d/ids';
import { readW3d } from '../../src/w3d/readW3d';
import { compressedAnimationChunk, timecodedBitChannelChunk, timecodedChannelChunk, w3dFile } from '../../src/testing/w3dBuilder';

function read(numFrames: number, channels: Uint8Array[], bitChannels: Uint8Array[] = []) {
  const file = readW3d(w3dFile(compressedAnimationChunk({ name: 'A', hierarchyName: 'H', numFrames, frameRate: 30, flavor: 0, channels, bitChannels })), 'c.w3d');
  expect(file.diagnostics).toEqual([]);
  expect(file.animations).toHaveLength(1);
  return file.animations[0]!;
}

const xs = (anim: ReturnType<typeof read>) => Array.from({ length: anim.numFrames }, (_, f) => anim.tracks[0]!.values[f * 3]);

describe('w3d timecoded animation channels', () => {
  it('lerps between keys: t=0 -> 0 and t=10 -> 10 gives frame 5 = 5', () => {
    const anim = read(11, [
      timecodedChannelChunk({
        pivot: 1,
        type: ANIM_CHANNEL.TIMECODED_X,
        keys: [
          { time: 0, values: [0] },
          { time: 10, values: [10] },
        ],
      }),
    ]);
    expect(anim.encoding).toBe('timecoded');
    expect(anim.fullName).toBe('H.A');
    expect(xs(anim)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('holds the previous key until a key with the binary-movement flag: frame 5 = 0', () => {
    const anim = read(11, [
      timecodedChannelChunk({
        pivot: 1,
        type: ANIM_CHANNEL.TIMECODED_X,
        keys: [
          { time: 0, values: [0] },
          { time: 10, binary: true, values: [10] },
        ],
      }),
    ]);
    expect(xs(anim)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10]);
  });

  it('accepts the raw X/Y/Z/Q type numbers inside a compressed chunk and holds the last key', () => {
    const anim = read(6, [
      timecodedChannelChunk({ pivot: 2, type: ANIM_CHANNEL.Y, keys: [{ time: 0, values: [4] }, { time: 2, values: [8] }] }),
    ]);
    const t = anim.tracks[0]!;
    expect(t.kind).toBe('translation');
    expect(Array.from({ length: 6 }, (_, f) => t.values[f * 3 + 1])).toEqual([4, 6, 8, 8, 8, 8]);
    expect(Array.from({ length: 6 }, (_, f) => t.values[f * 3])).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('slerps quaternions: the midpoint of identity and 90 degrees about Z is 45 degrees about Z', () => {
    const s = Math.SQRT1_2;
    const anim = read(11, [
      timecodedChannelChunk({
        pivot: 1,
        type: ANIM_CHANNEL.TIMECODED_Q,
        keys: [
          { time: 0, values: [0, 0, 0, 1] },
          { time: 10, values: [0, 0, s, s] },
        ],
      }),
    ]);
    const t = anim.tracks[0]!;
    expect(t.kind).toBe('rotation');
    const q5 = Array.from(t.values.slice(5 * 4, 5 * 4 + 4));
    const half = (Math.PI / 4) / 2; // 45 degrees about Z -> z = sin(22.5deg), w = cos(22.5deg)
    expect(q5[0]).toBeCloseTo(0, 6);
    expect(q5[1]).toBeCloseTo(0, 6);
    expect(q5[2]).toBeCloseTo(Math.sin(half), 6);
    expect(q5[3]).toBeCloseTo(Math.cos(half), 6);
    // endpoints are exact
    expect(Array.from(t.values.slice(0, 4))).toEqual([0, 0, 0, 1]);
    expect(t.values[10 * 4 + 2]).toBeCloseTo(s, 6);
  });

  it('takes the short arc: a key stored as the negated quaternion still gives the 45 degree midpoint', () => {
    const s = Math.SQRT1_2;
    const anim = read(11, [
      timecodedChannelChunk({
        pivot: 1,
        type: ANIM_CHANNEL.TIMECODED_Q,
        keys: [
          { time: 0, values: [0, 0, 0, 1] },
          { time: 10, values: [0, 0, -s, -s] }, // same rotation as +s,+s
        ],
      }),
    ]);
    const q5 = anim.tracks[0]!.values.slice(5 * 4, 5 * 4 + 4);
    const half = (Math.PI / 4) / 2;
    expect(q5[2]).toBeCloseTo(Math.sin(half), 6);
    expect(q5[3]).toBeCloseTo(Math.cos(half), 6);
  });

  it('decodes timecoded visibility: the MSB is the visible bit, the last key at or before the frame wins', () => {
    const anim = read(10, [], [
      timecodedBitChannelChunk({
        pivot: 3,
        keys: [
          { time: 0, visible: true },
          { time: 4, visible: false },
          { time: 8, visible: true },
        ],
      }),
    ]);
    expect(anim.visibility).toHaveLength(1);
    expect(anim.visibility[0]!.pivot).toBe(3);
    expect(Array.from(anim.visibility[0]!.visible)).toEqual([1, 1, 1, 1, 0, 0, 0, 0, 1, 1]);
  });

  it('clamps frames before the first key to the first key', () => {
    const anim = read(5, [
      timecodedChannelChunk({ pivot: 1, type: ANIM_CHANNEL.TIMECODED_X, keys: [{ time: 2, values: [7] }, { time: 4, values: [9] }] }),
    ]);
    expect(xs(anim)).toEqual([7, 7, 7, 8, 9]);
  });
});
