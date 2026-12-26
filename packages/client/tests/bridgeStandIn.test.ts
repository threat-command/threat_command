// The procedural bridge of a template with no model (docs/plans/map-props-art.md 3): a deck from end to end, the width of the template, rails inside the outer 4 units (where the sim's
// walkable deck stops), abutments reaching below the deck to the banks.
import { describe, expect, it } from 'vitest';
import { STAND_IN_ABUTMENT, STAND_IN_SEGMENT, standInBridge } from '../src/map/bridgeLayer';

describe('the stand-in bridge', () => {
  const g = standInBridge({ x: 100, y: 200, z: 12 }, { x: 100, y: 350, z: 12 }, 60); // 150 long: abutments 25 + 2 segments of 50 + 25
  const xs = (): number[] => g.positions.filter((_, i) => i % 3 === 0);
  const ys = (): number[] => g.positions.filter((_, i) => i % 3 === 1);
  const zs = (): number[] => g.positions.filter((_, i) => i % 3 === 2);

  it('spans from end to end and the width of the template, level at the height of its ends', () => {
    expect(Math.abs(Math.min(...ys()) - 200)).toBeLessThan(1); // the end posts stand 0.8 out
    expect(Math.abs(Math.max(...ys()) - 350)).toBeLessThan(1);
    expect(Math.min(...xs())).toBeCloseTo(70, 3);
    expect(Math.max(...xs())).toBeCloseTo(130, 3);
    // the deck top (road surface at +0.4, strip at +0.55) is at the ends' height; rails reach 8 above
    expect(Math.max(...zs())).toBeGreaterThan(12 + 8);
    expect(g.positions.filter((_, i) => i % 3 === 2 && Math.abs((g.positions[i] as number) - 12.55) < 1e-6).length).toBeGreaterThan(0);
  });

  it('the abutments stand 22 below the deck on the banks, the span between them only 4', () => {
    expect(Math.min(...zs())).toBeCloseTo(12 - 22, 3);
    const mid = g.positions.map((_, i) => i).filter((i) => i % 3 === 1 && (g.positions[i] as number) > 240 && (g.positions[i] as number) < 310).map((i) => g.positions[i + 1] as number);
    expect(Math.min(...mid)).toBeGreaterThan(12 - 4.01);
  });

  it('the rails sit inside the outer 4 units of each side, so the walkable deck of the sim stays clear', () => {
    const rail = g.positions.map((_, i) => i).filter((i) => i % 3 === 2 && (g.positions[i] as number) > 12 + 7.9 && (g.positions[i] as number) < 12 + 8.1).map((i) => g.positions[i - 2] as number);
    expect(rail.length).toBeGreaterThan(0);
    for (const x of rail) expect(Math.abs(x - 100)).toBeGreaterThanOrEqual(26);
  });

  it('is made of whole kit pieces and every index is a valid triangle with a unit normal', () => {
    expect(STAND_IN_ABUTMENT).toBe(25);
    expect(STAND_IN_SEGMENT).toBe(50);
    expect(g.indices.length % 3).toBe(0);
    expect(Math.max(...g.indices)).toBeLessThan(g.positions.length / 3);
    for (let i = 0; i < g.normals.length; i += 3) expect(Math.hypot(g.normals[i]!, g.normals[i + 1]!, g.normals[i + 2]!)).toBeCloseTo(1, 5);
  });
});
