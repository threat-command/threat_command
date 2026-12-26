// Hiding the scenery under a cleared footprint (event `clearedForConstruction`, decision M5-D6). Pure geometry.
import { describe, expect, it } from 'vitest';
import { hideInstance, insideFootprint, instancesInside } from '../../src/map/footprint';
import type { Footprint } from '../../src/map/footprint';

const f = (over: Partial<Footprint> = {}): Footprint => ({ center: { x: 100, y: 200 }, halfX: 30, halfY: 10, yaw: 0, ...over });

describe('insideFootprint', () => {
  it('is a rectangle: 30 along x and 10 along y when the yaw is 0', () => {
    expect(insideFootprint(f(), 129, 200)).toBe(true);
    expect(insideFootprint(f(), 131, 200)).toBe(false);
    expect(insideFootprint(f(), 100, 209)).toBe(true);
    expect(insideFootprint(f(), 100, 211)).toBe(false);
  });
  it('turns with the yaw: a quarter turn swaps the axes', () => {
    const q = f({ yaw: Math.PI / 2 });
    expect(insideFootprint(q, 100, 229)).toBe(true);
    expect(insideFootprint(q, 129, 200)).toBe(false);
    expect(insideFootprint(q, 109, 200)).toBe(true);
  });
  it('a margin widens it on every side', () => {
    expect(insideFootprint(f(), 133, 200)).toBe(false);
    expect(insideFootprint(f(), 133, 200, 4)).toBe(true);
  });
  it('a 45 degree footprint contains its own diagonal corner and not the unrotated corner', () => {
    const d = f({ halfX: 20, halfY: 5, yaw: Math.PI / 4 });
    expect(insideFootprint(d, 100 + 14, 200 + 14)).toBe(true);
    expect(insideFootprint(d, 100 + 19, 200 + 4)).toBe(false);
  });
});

describe('instancesInside and hideInstance', () => {
  it('lists the indices of the instances standing in it, in order', () => {
    const xy = [100, 200, 500, 500, 120, 205, 90, 190, 100, 260];
    expect(instancesInside(f(), xy)).toEqual([0, 2, 3]);
    expect(instancesInside(f(), xy, 60)).toEqual([0, 2, 3, 4]);
    expect(instancesInside(f(), [])).toEqual([]);
  });
  it('hiding collapses one 16-float matrix and leaves its neighbours', () => {
    const m = new Float32Array(48).fill(7);
    hideInstance(m, 1);
    expect([...m.slice(0, 16)].every((v) => v === 7)).toBe(true);
    expect([...m.slice(16, 32)].every((v) => v === 0)).toBe(true);
    expect([...m.slice(32)].every((v) => v === 7)).toBe(true);
  });
});
