import { describe, expect, it } from 'vitest';
import { flat } from '../../src';

describe('synthetic.flat', () => {
  it('has cells + 1 samples per axis, a 10-unit cell, and the playable extent', () => {
    const m = flat(80, 60, 5);
    expect(m.cellSize).toBe(10);
    expect(m.samples).toEqual({ x: 81, y: 61 });
    expect(m.extent).toEqual({ lo: { x: 0, y: 0 }, hi: { x: 800, y: 600 } });
    expect(m.fullExtent).toEqual(m.extent);
  });

  it('is flat at the given height, has no cliffs, water, placements or waypoints', () => {
    const m = flat(4, 3, 12.5);
    for (const [i, j] of [[0, 0], [4, 3], [2, 1]] as const) expect(m.height(i, j)).toBe(12.5);
    expect(m.cliff(1, 1)).toBe(false);
    expect([m.water, m.placements, m.waypoints].map((a) => a.length)).toEqual([0, 0, 0]);
  });

  it('rejects empty or fractional sizes', () => {
    expect(() => flat(0, 5)).toThrow(/positive integers/);
    expect(() => flat(2.5, 5)).toThrow(/positive integers/);
  });

});
