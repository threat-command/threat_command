// Time of day (Look milestone WP-C): the object light rig from the map's lights, the infantry light scale, and the cloud shadows being off at night (mutation C-2).
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK_LOD } from '../../src/look/contracts';
import { cloudShadowsOn, infantryLightScale, objectLightRig } from '../../src/map/timeOfDay';

const light = (ambient: [number, number, number], diffuse: [number, number, number], direction: [number, number, number]) => ({ ambient, diffuse, direction });

describe('objectLightRig', () => {
  const lights = [
    light([0.2, 0.3, 0.4], [1, 0.5, 0.25], [-0.5, 0.25, -0.75]),
    light([9, 9, 9], [0.1, 0.2, 0.3], [0, 0, -1]),
    light([9, 9, 9], [0, 0, 0], [1, 0, 0]),
  ];

  it('takes the ambient of light 0 only and each light\'s own diffuse', () => {
    const r = objectLightRig(lights);
    expect(r.ambient).toEqual([0.2, 0.3, 0.4]);
    expect(r.lights.map((l) => l.diffuse)).toEqual([[1, 0.5, 0.25], [0.1, 0.2, 0.3], [0, 0, 0]]);
  });

  it('turns EA lightPos (x, y, z-up) into the Babylon travel direction (x, z, -y)', () => {
    const r = objectLightRig(lights);
    expect(r.lights[0]!.direction).toEqual([-0.5, -0.75, -0.25]);
    // a light shining straight down in the sim travels straight down in the scene
    expect(r.lights[1]!.direction).toEqual([0, -1, -0]);
  });

  it('scales ambient and diffuse by the factor (the infantry rig)', () => {
    const r = objectLightRig(lights, 2);
    expect(r.ambient).toEqual([0.4, 0.6, 0.8]);
    expect(r.lights[0]!.diffuse).toEqual([2, 1, 0.5]);
    // the direction is not scaled
    expect(r.lights[0]!.direction).toEqual([-0.5, -0.75, -0.25]);
  });

  it('a map with no lights is dark rather than failing', () => {
    expect(objectLightRig([])).toEqual({ ambient: [0, 0, 0], lights: [] });
  });
});

describe('infantryLightScale', () => {
  const env = { infantryLightScale: { morning: 1, afternoon: 1, evening: 2, night: 2 } };
  it('is x2 at evening and night and 1 by day, as GameData.ini has it (200f and 100f)', () => {
    expect(infantryLightScale(env, 'morning')).toBe(1);
    expect(infantryLightScale(env, 'afternoon')).toBe(1);
    expect(infantryLightScale(env, 'evening')).toBe(2);
    expect(infantryLightScale(env, 'night')).toBe(2);
  });
  it('is 1 with no environment document', () => {
    expect(infantryLightScale(null, 'night')).toBe(1);
  });
});

describe('cloudShadowsOn', () => {
  it('shows on afternoon maps and not at night (C-2)', () => {
    expect(cloudShadowsOn('afternoon', DEFAULT_LOOK_LOD)).toBe(true);
    expect(cloudShadowsOn('morning', DEFAULT_LOOK_LOD)).toBe(true);
    expect(cloudShadowsOn('evening', DEFAULT_LOOK_LOD)).toBe(true);
    expect(cloudShadowsOn('night', DEFAULT_LOOK_LOD)).toBe(false);
  });
  it('follows the detail preset: Low has no cloud map, by day or night', () => {
    expect(cloudShadowsOn('afternoon', { useCloudMap: false })).toBe(false);
    expect(cloudShadowsOn('night', { useCloudMap: false })).toBe(false);
  });
  it('a skin that does not turn it off at night keeps it on', () => {
    expect(cloudShadowsOn('night', DEFAULT_LOOK_LOD, false)).toBe(true);
  });
});
