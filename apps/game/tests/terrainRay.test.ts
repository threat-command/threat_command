// Pointing at hilly ground: the view ray meets the terrain surface, not the y = 0 plane.
import { describe, expect, it } from 'vitest';
import { rayTerrain } from '../src/input/terrainRay';

// scene point (x, y, z) is the sim point (x, -z) at height y
const flat0 = (): number => 0;
const slope = (x: number): number => 0.5 * x; // rises east: 0.5 per unit

describe('rayTerrain', () => {
  it('on flat ground matches the plane intersection', () => {
    // camera 100 up at x = 0 looking down and east at 45 degrees: lands at x = 100
    const hit = rayTerrain({ origin: [0, 100, 0], direction: [1, -1, 0] }, flat0)!;
    expect(hit.x).toBeCloseTo(100, 3);
    expect(hit.y).toBeCloseTo(0, 6);
    expect(hit.z).toBe(0);
  });

  it('on a slope lands on the surface: the point is higher and nearer than the plane hit', () => {
    // the ray y = 100 - x meets the slope z = 0.5 x at x = 66.67 (z = 33.33), not at x = 100
    const hit = rayTerrain({ origin: [0, 100, 0], direction: [1, -1, 0] }, (x) => slope(x))!;
    expect(hit.x).toBeCloseTo(200 / 3, 2);
    expect(hit.z).toBeCloseTo(100 / 3, 2);
  });

  it('maps scene z to sim -y', () => {
    const hit = rayTerrain({ origin: [10, 50, -20], direction: [0, -1, -1] }, flat0)!;
    expect(hit.x).toBeCloseTo(10, 6);
    expect(hit.y).toBeCloseTo(20 + 50, 3); // moving to scene -z is moving to sim +y
  });

  it('is null above the horizon, past the range, or from under the ground', () => {
    expect(rayTerrain({ origin: [0, 100, 0], direction: [1, 0.2, 0] }, flat0)).toBeNull();
    expect(rayTerrain({ origin: [0, 100, 0], direction: [1, -0.001, 0] }, flat0, 500)).toBeNull();
    expect(rayTerrain({ origin: [0, -5, 0], direction: [1, -1, 0] }, flat0)).toBeNull();
  });
});
