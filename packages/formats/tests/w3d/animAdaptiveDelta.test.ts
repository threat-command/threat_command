import { describe, expect, it } from 'vitest';
import { ADAPTIVE_FILTER_TABLE, decodeAdaptiveDeltaFrames } from '../../src/w3d/animAdaptiveDelta';
import { ANIM_CHANNEL } from '../../src/w3d/ids';
import { readW3d } from '../../src/w3d/readW3d';
import { adaptiveDeltaChannelChunk, adaptiveDeltaChannelPayload, compressedAnimationChunk, w3dFile } from '../../src/testing/w3dBuilder';

/*
 * Hand derivation from motchan.cpp (AdaptiveDeltaMotionChannelClass::decompress):
 *
 *   data  = [VectorLen floats: frame 0] then, per group of 16 frames and per vector component,
 *           a 9-byte packet = 1 filter-index byte + 16 signed nibbles (low nibble first).
 *   frame f (>= 1) = frame f-1 + nibble(f-1) * filtertable[index] * Scale   (float32 arithmetic)
 *
 * filtertable[0..15] = 1e-8 .. 1e7; filtertable[16 + i] = 1 - sin(90deg * i / 240) for i in 0..239.
 */

describe('w3d adaptive-delta animation', () => {
  it('has the filter table of the source: powers of ten, then 1 - sin(90deg * i/240)', () => {
    const decades = [1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1, 1, 10, 100, 1000, 10000, 100000, 1000000, 10000000];
    decades.forEach((v, i) => expect(Math.abs((ADAPTIVE_FILTER_TABLE[i] as number) / v - 1)).toBeLessThan(1e-6));
    expect(ADAPTIVE_FILTER_TABLE[8]).toBe(1);
    expect(ADAPTIVE_FILTER_TABLE).toHaveLength(256);
    // generated part: index 16 is i=0 -> 1 - sin(0) = 1 exactly; an off-by-one table starts below 1
    expect(ADAPTIVE_FILTER_TABLE[16]).toBe(1);
    // i = 120: 1 - sin(45deg) = 1 - 0.70710678 = 0.29289322
    expect(ADAPTIVE_FILTER_TABLE[16 + 120]).toBeCloseTo(0.29289322, 6);
    // i = 60: 1 - sin(22.5deg) = 1 - 0.38268343 = 0.61731657
    expect(ADAPTIVE_FILTER_TABLE[16 + 60]).toBeCloseTo(0.61731657, 6);
    // last entry, i = 239: 1 - cos(0.375deg) = 2.14183e-5 (small-angle series, derived by hand)
    expect(ADAPTIVE_FILTER_TABLE[255]).toBeCloseTo(2.14183e-5, 9);
  });

  const nibbles = (first: number[]) => [...first, ...new Array(16 - first.length).fill(0)];

  it('accumulates signed nibbles scaled by table[index] * Scale (single component, two groups)', () => {
    // base 10, Scale 2. Group 0 uses filter index 8 (table = 1.0): nibbles 1, 2, -1, -8, then zeros.
    //   f1 = 10 + 1*2 = 12, f2 = 12 + 2*2 = 16, f3 = 16 - 1*2 = 14, f4 = 14 - 8*2 = -2, f5..f16 = -2
    // Group 1 (frames 17..32) uses filter index 7 (table = 0.1): nibbles 5, -3, 7.
    //   f17 = -2 + 5*0.1*2 = -1, f18 = -1 - 3*0.2 = -1.6, f19 = -1.6 + 7*0.2 = -0.2
    const payload = adaptiveDeltaChannelPayload({
      numFrames: 20,
      pivot: 1,
      type: ANIM_CHANNEL.ADAPTIVEDELTA_X,
      vectorLen: 1,
      scale: 2,
      base: [10],
      groups: [[{ filter: 8, nibbles: nibbles([1, 2, -1, -8]) }], [{ filter: 7, nibbles: nibbles([5, -3, 7]) }]],
    });
    const frames = decodeAdaptiveDeltaFrames(payload, 20, 1, 2);
    const expected = [10, 12, 16, 14, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -1, -1.6, -0.2];
    expect(frames).toHaveLength(20);
    expected.forEach((v, f) => expect(frames[f]).toBeCloseTo(v, 5));
  });

  it('sign-extends nibbles: 8 is -8, 15 is -1, 7 is +7', () => {
    const payload = adaptiveDeltaChannelPayload({
      numFrames: 4,
      pivot: 1,
      type: ANIM_CHANNEL.ADAPTIVEDELTA_X,
      vectorLen: 1,
      scale: 1,
      base: [0],
      groups: [[{ filter: 8, nibbles: nibbles([8, 15, 7]) }]],
    });
    expect(Array.from(decodeAdaptiveDeltaFrames(payload, 4, 1, 1))).toEqual([0, -8, -9, -2]);
  });

  it('lays packets out component-major inside each 16-frame group', () => {
    // two components: base [100, 200]; group 0 holds packet(component 0) then packet(component 1)
    const payload = adaptiveDeltaChannelPayload({
      numFrames: 3,
      pivot: 1,
      type: ANIM_CHANNEL.ADAPTIVEDELTA_Q,
      vectorLen: 2,
      scale: 1,
      base: [100, 200],
      groups: [
        [
          { filter: 8, nibbles: nibbles([-2, 1]) }, // component 0: 98, 99
          { filter: 9, nibbles: nibbles([3, 3]) }, // component 1 uses table[9] = 10: 230, 260
        ],
      ],
    });
    const frames = decodeAdaptiveDeltaFrames(payload, 3, 2, 1);
    expect(Array.from(frames)).toEqual([100, 200, 98, 230, 99, 260]);
  });

  it('is read from a compressed (flavor 1) animation chunk into a dense translation track', () => {
    const payload = adaptiveDeltaChannelPayload({
      numFrames: 4,
      pivot: 2,
      type: ANIM_CHANNEL.ADAPTIVEDELTA_Y,
      vectorLen: 1,
      scale: 0.5,
      base: [1],
      groups: [[{ filter: 8, nibbles: nibbles([2, 2, -4]) }]],
    });
    const file = readW3d(
      w3dFile(compressedAnimationChunk({ name: 'AD', hierarchyName: 'H', numFrames: 4, frameRate: 30, flavor: 1, channels: [adaptiveDeltaChannelChunk(payload)] })),
      'ad.w3d',
    );
    expect(file.diagnostics).toEqual([]);
    const anim = file.animations[0]!;
    expect(anim.encoding).toBe('adaptiveDelta');
    const t = anim.tracks[0]!;
    expect(t.pivot).toBe(2);
    // y: 1, 1+2*0.5=2, 3, 3-4*0.5=1
    expect(Array.from({ length: 4 }, (_, f) => t.values[f * 3 + 1])).toEqual([1, 2, 3, 1]);
  });

  it('rejects a channel whose opcode stream is shorter than its frame count needs', () => {
    const payload = adaptiveDeltaChannelPayload({
      numFrames: 40, // needs 3 groups
      pivot: 1,
      type: ANIM_CHANNEL.ADAPTIVEDELTA_X,
      vectorLen: 1,
      scale: 1,
      base: [0],
      groups: [[{ filter: 8, nibbles: nibbles([1]) }]], // only 1 group present
    });
    const file = readW3d(
      w3dFile(compressedAnimationChunk({ name: 'AD', hierarchyName: 'H', numFrames: 40, frameRate: 30, flavor: 1, channels: [adaptiveDeltaChannelChunk(payload)] })),
      'ad.w3d',
    );
    expect(file.animations[0]!.tracks).toHaveLength(0);
    expect(file.diagnostics.map((d) => d.code)).toEqual(['short-chunk']);
  });
});
