import { describe, expect, it } from 'vitest';
import type { LightV0 } from '@threat-command/packs';
import { doTheLight, terrainLighting, terrainNormal, terrainVertexColors, waterColor, type TerrainLighting } from '../../src/map/lighting';

const light = (ambient: [number, number, number], diffuse: [number, number, number], direction: [number, number, number]): LightV0 => ({ ambient, diffuse, direction });

describe('terrainNormal', () => {
  it('is straight up on flat ground', () => {
    const n = terrainNormal(new Uint8Array(9), 3, 3, 1, 1);
    expect(n.map((v) => v + 0)).toEqual([0, 0, 1]);
  });
  it('tilts away from a slope that rises to the east (central difference)', () => {
    // heights rise 16 per sample in x: dz = 0.625 * 32 = 20 over a 20-unit span -> 45 degrees
    const h = new Uint8Array([0, 16, 32, 0, 16, 32, 0, 16, 32]);
    const n = terrainNormal(h, 3, 3, 1, 1);
    expect(n[0]).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(n[1]).toBeCloseTo(0, 6);
    expect(n[2]).toBeCloseTo(Math.SQRT1_2, 6);
  });
  it('uses a one-sided difference with the same divisor at the map edge', () => {
    const h = new Uint8Array([0, 16, 32, 0, 16, 32, 0, 16, 32]);
    const n = terrainNormal(h, 3, 3, 0, 1);
    // dz = 0.625 * 16 = 10 over the full 20 divisor
    expect(n[0]).toBeCloseTo(-200 / Math.hypot(200, 400), 6);
    expect(n[2]).toBeCloseTo(400 / Math.hypot(200, 400), 6);
  });
});

describe('doTheLight', () => {
  it('takes ambient from terrain light 0 only', () => {
    const l = terrainLighting([
      light([0.1, 0.2, 0.3], [1, 1, 1], [0, 0, 1]),   // faces away: shade 0
      light([0.5, 0.5, 0.5], [1, 1, 1], [0, 0, 1]),
      light([0.5, 0.5, 0.5], [1, 1, 1], [0, 0, 1]),
    ]);
    // 0.1 * 255 = 25.5, 0.2 * 255 = 51, 0.3 * 255 = 76.5, truncated
    expect(doTheLight([0, 0, 1], l)).toEqual([25, 51, 76]);
  });
  it('adds clamp(dot(-lightPos, n), 0, 1) * diffuse per light and clamps the channel to 1', () => {
    const l = terrainLighting([light([0.5, 0, 0], [0.9, 0.5, 0.1], [0, 0, -1])]);
    // shade 1: r = 0.5 + 0.9 -> clamped to 1; g = 0.5 -> 127.5 -> 127; b = 0.1 -> 25.5 -> 25
    expect(doTheLight([0, 0, 1], l)).toEqual([255, 127, 25]);
  });
  it('does not normalise the light direction, so a long vector saturates the shade at 1', () => {
    const l = terrainLighting([light([0, 0, 0], [0.25, 0.5, 0.75], [0, 0, -3])]);
    expect(doTheLight([0, 0, 1], l)).toEqual([63, 127, 191]);
  });
  it('gives no diffuse to a surface facing away from the light', () => {
    const l = terrainLighting([light([0.2, 0.2, 0.2], [1, 1, 1], [0, 0, 1])]);
    expect(doTheLight([0, 0, 1], l)).toEqual([51, 51, 51]);
  });
  it('sums the diffuse of all three lights', () => {
    const l = terrainLighting([
      light([0, 0, 0], [0.25, 0.25, 0.25], [0, 0, -1]),
      light([0, 0, 0], [0.25, 0.25, 0.25], [0, 0, -1]),
      light([0, 0, 0], [0.25, 0.25, 0.25], [0, 0, -1]),
    ]);
    expect(doTheLight([0, 0, 1], l)).toEqual([191, 191, 191]);
  });
});

describe('terrainVertexColors', () => {
  const stub = terrainLighting([light([0.3, 0.3, 0.3], [0.7, 0.7, 0.7], [-0.8, 0, -0.6])]);
  it('colours flat ground with the quantised byte value', () => {
    const c = terrainVertexColors(new Uint8Array(9), 3, 3, stub);
    expect(c.length).toBe(36);
    // 0.3 + 0.6 * 0.7 = 0.72 -> 183.6 -> 183
    for (let i = 0; i < 9; i++) {
      expect(c[i * 4]).toBeCloseTo(183 / 255, 6);
      expect(c[i * 4 + 3]).toBe(1);
    }
  });
  it('shades a slope tilted away from the light ray darker than one tilted toward it', () => {
    const rising = new Uint8Array([0, 100, 200, 0, 100, 200, 0, 100, 200]); // rises to the east: its normal tilts west, away from the ray (0.8, 0, 0.6)
    const falling = new Uint8Array([200, 100, 0, 200, 100, 0, 200, 100, 0]);
    const a = terrainVertexColors(rising, 3, 3, stub)[4 * 4]!;
    const b = terrainVertexColors(falling, 3, 3, stub)[4 * 4]!;
    expect(a).toBeLessThan(b);
  });
});

describe('waterColor', () => {
  const lighting: TerrainLighting = terrainLighting([
    light([0.3, 0.3, 0.3], [0.7, 0.7, 0.7], [-0.8, 0, -0.6]),
    light([0, 0, 0], [1, 1, 1], [0, 0, 0.5]), // points up: contributes nothing
    light([0, 0, 0], [0.1, 0.1, 0.1], [0, 0, -1]),
  ]);
  it('white StandingWaterColor uses ambient plus -lightPos.z * diffuse times the set diffuse', () => {
    // 0.3 + 0.6 * 0.7 + 1 * 0.1 = 0.82; * 0.5 = 0.41 -> 104.55 -> 104
    expect(waterColor(lighting, [0.5, 0.5, 0.5], [1, 1, 1])).toEqual([104, 104, 104]);
  });
  it('another colour is used as is, truncated to bytes', () => {
    expect(waterColor(lighting, [0.5, 0.5, 0.5], [0.5, 0.25, 1])).toEqual([127, 63, 255]);
  });
  it('black means unlit (white)', () => {
    expect(waterColor(lighting, [0.5, 0.5, 0.5], [0, 0, 0])).toEqual([255, 255, 255]);
  });
});
