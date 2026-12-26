import { describe, expect, it } from 'vitest';
import { riverMesh, shoreOpacity, standingWaterQuads, trapezoidMesh, type Pt3 } from '../../src/map/waterGeometry';

describe('shoreOpacity', () => {
  it('rises linearly with depth and stops at MinOpacity (gate-map values 0.6 and 8)', () => {
    expect(shoreOpacity(0, 8, 0.6)).toBe(0);
    expect(shoreOpacity(2, 8, 0.6)).toBeCloseTo(2 / 4.8, 9);
    expect(shoreOpacity(2.88, 8, 0.6)).toBeCloseTo(0.6, 9);
    expect(shoreOpacity(10, 8, 0.6)).toBe(0.6);
  });
  it('uses the stock values (1.0 and 3.0) as depth / 3', () => {
    expect(shoreOpacity(1.5, 3, 1)).toBeCloseTo(0.5, 9);
    expect(shoreOpacity(6, 3, 1)).toBe(1);
  });
  it('is zero over land (negative depth) and null when the soft edge is off', () => {
    expect(shoreOpacity(-4, 3, 1)).toBe(0);
    expect(shoreOpacity(5, 0, 1)).toBeNull();
  });
});

describe('standingWaterQuads', () => {
  const p = (n: number): Pt3 => [n, n, 7];
  it('draws a four point polygon as one quad (p3, p2, p1, p0)', () => {
    const pts = [p(0), p(1), p(2), p(3)];
    expect(standingWaterQuads(pts)).toEqual([[p(3), p(2), p(1), p(0)]]);
  });
  it('fans six points into two quads sharing p0', () => {
    const pts = [p(0), p(1), p(2), p(3), p(4), p(5)];
    expect(standingWaterQuads(pts)).toEqual([[p(3), p(2), p(1), p(0)], [p(5), p(4), p(3), p(0)]]);
  });
  it('repeats the last point when an odd polygon runs out', () => {
    const pts = [p(0), p(1), p(2), p(3), p(4)];
    expect(standingWaterQuads(pts)).toEqual([[p(3), p(2), p(1), p(0)], [p(4), p(4), p(3), p(0)]]);
  });
  it('draws nothing for two points or fewer', () => {
    expect(standingWaterQuads([p(0), p(1)])).toEqual([]);
  });
});

describe('trapezoidMesh', () => {
  it('subdivides an 80x80 square into 2x2 cells with the corners where the quad has them', () => {
    const quad: [Pt3, Pt3, Pt3, Pt3] = [[0, 0, 5], [80, 0, 5], [80, 80, 5], [0, 80, 5]];
    const m = trapezoidMesh(quad);
    expect(m.positions.length).toBe(9 * 3);
    expect(m.indices.length).toBe(4 * 6);
    expect(Array.from(m.positions.slice(0, 3))).toEqual([0, 0, 5]);        // (0,0) = quad[0]
    expect(Array.from(m.positions.slice(6, 9))).toEqual([80, 0, 5]);       // (uCount,0) = quad[1]
    expect(Array.from(m.positions.slice(24, 27))).toEqual([80, 80, 5]);    // (uCount,vCount) = quad[2]
    expect(Array.from(m.positions.slice(18, 21))).toEqual([0, 80, 5]);     // (0,vCount) = quad[3]
    expect(Array.from(m.positions.slice(12, 15))).toEqual([40, 40, 5]);    // centre
  });
  it('caps the subdivision at 50 and keeps at least one cell', () => {
    const big = trapezoidMesh([[0, 0, 0], [100000, 0, 0], [100000, 100000, 0], [0, 100000, 0]]);
    expect(big.positions.length).toBe(51 * 51 * 3);
    const tiny = trapezoidMesh([[0, 0, 0], [5, 0, 0], [5, 5, 0], [0, 5, 0]]);
    expect(tiny.positions.length).toBe(4 * 3);
    expect(tiny.indices.length).toBe(6);
  });
});

describe('riverMesh', () => {
  // a U-shaped bank list: left bank going up, right bank coming back down
  const pts: Pt3[] = [[0, 0, 3], [0, 10, 3], [0, 20, 3], [10, 20, 3], [10, 10, 3], [10, 0, 3]];
  it('pairs the points outwards from the river start and sets the texture scale', () => {
    const m = riverMesh(pts, 2)!;
    // pair i = (point[start + 1 + i], point[start - i]), wrapping
    expect(Array.from(m.positions)).toEqual([10, 20, 3, 0, 20, 3, /**/ 10, 10, 3, 0, 10, 3, /**/ 10, 0, 3, 0, 0, 3]);
    expect(Array.from(m.across)).toEqual([0.5, 0, 0.5, 0, 0.5, 0]);
    expect(Array.from(m.row)).toEqual([0, 0, 1, 1, 2, 2]);
    expect(Array.from(m.indices)).toEqual([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
    // segments are all 10 long: total 50, end segment 10, river length 25 - 10, repeat 1.5 over 2 rectangles
    expect(m.vScale).toBeCloseTo(0.75, 9);
  });
  it('wraps the index past the end of the list', () => {
    const m = riverMesh(pts, 4)!;
    expect(Array.from(m.positions.slice(0, 6))).toEqual([10, 0, 3, 10, 10, 3]); // point[5], point[4]
    expect(Array.from(m.positions.slice(6, 12))).toEqual([0, 0, 3, 10, 20, 3]);   // point[0], point[3]
  });
  it('gives nothing when the start is at the end or the polygon is too small', () => {
    expect(riverMesh(pts, 5)).toBeNull();
    expect(riverMesh(pts.slice(0, 3), 0)).toBeNull();
  });
});
