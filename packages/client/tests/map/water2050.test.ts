// The 2050 water look's pure parts (src/map/water2050.ts): the flow from a river's course, the surface mesh from the map's water and the terrain, the surface texture, and
// reading rivers.json beside a map. Expected values are worked out by hand here, never from the constants they pin.
import { describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import { buildWater2050Mesh, FlowField, parseRivers, riverSpeed, waterSurfaceTexels, type RiverCourse } from '../../src/map/water2050';
import { readRivers } from '../../src/map/terrainInput';

const course = (centerline: [number, number][], width = 100, closed = false): RiverCourse => ({ water: 'w01', centerline, width, closed });

describe('FlowField: rivers run along their centre line, in its order', () => {
  it('a river drawn west to east flows east, at 900 / width mid-stream', () => {
    const f = new FlowField([course([[0, 0], [400, 0], [800, 0]])]).at(500, 0);
    expect(f[0]).toBeCloseTo(9, 6);
    expect(f[1]).toBeCloseTo(0, 6);
  });

  it('the same river drawn east to west flows west', () => {
    const f = new FlowField([course([[800, 0], [400, 0], [0, 0]])]).at(500, 0);
    expect(f[0]).toBeCloseTo(-9, 6);
    expect(f[1]).toBeCloseTo(0, 6);
  });

  it('a river drawn south to north flows north', () => {
    const f = new FlowField([course([[0, 0], [0, 800]])]).at(0, 300);
    expect(f[0]).toBeCloseTo(0, 6);
    expect(f[1]).toBeCloseTo(9, 6);
  });

  it('slower toward the banks: half way to the bank of a 100-wide river is 0.75 of mid-stream; at the bank 0.35', () => {
    const field = new FlowField([course([[0, 0], [800, 0]])]);
    expect(field.at(400, 25)[0]).toBeCloseTo(6.75, 6);
    expect(field.at(400, -50)[0]).toBeCloseTo(3.15, 6);
  });

  it('a narrow river runs faster, a wide one slower, within 4..12', () => {
    expect(riverSpeed(60)).toBe(12);   // 15, capped
    expect(riverSpeed(90)).toBe(10);
    expect(riverSpeed(150)).toBe(6);
    expect(riverSpeed(300)).toBe(4);   // 3, floored
  });

  it('far from any river, and on a map with none, the surface drifts with the wind (0.88, 0.66)', () => {
    const far = new FlowField([course([[0, 0], [800, 0]])]).at(400, 500);
    expect(far[0]).toBeCloseTo(0.88, 6);
    expect(far[1]).toBeCloseTo(0.66, 6);
    const none = new FlowField([]).at(10, 10);
    expect(none[0]).toBeCloseTo(0.88, 6);
    expect(none[1]).toBeCloseTo(0.66, 6);
  });

  it('a counter-clockwise ring river flows north on its east side and south on its west side', () => {
    const ring: [number, number][] = [];
    for (let i = 0; i < 32; i++) { const a = (i / 32) * 2 * Math.PI; ring.push([1000 + 500 * Math.cos(a), 1000 + 500 * Math.sin(a)]); }
    const field = new FlowField([course(ring, 100, true)]);
    const east = field.at(1500, 1000);
    expect(east[1]).toBeGreaterThan(8.9);
    expect(Math.abs(east[0])).toBeLessThan(0.1);
    const west = field.at(500, 1000);
    expect(west[1]).toBeLessThan(-8.9);
    // closed: the joint between the last point and the first has no seam either (the first point is at angle 0, east)
    const seam = field.at(1500, 1001);
    expect(seam[1]).toBeGreaterThan(8.9);
  });

  it('turns smoothly at a joint of the centre line (the bisector at the corner, not one segment or the other)', () => {
    const f = new FlowField([course([[0, 0], [400, 0], [400, 400]])]).at(400, 0);
    expect(f[0]).toBeCloseTo(9 * Math.SQRT1_2, 5);
    expect(f[1]).toBeCloseTo(9 * Math.SQRT1_2, 5);
  });

  it('the reaches of one river that carry the same course count once', () => {
    const c = course([[0, 0], [800, 0]]);
    expect(new FlowField([c, { ...c, water: 'w03' }, { ...c, water: 'w05' }]).courseCount).toBe(1);
  });
});

describe('buildWater2050Mesh: whole cells where a water polygon has ground below the water', () => {
  // 21 x 21 samples, no border: cells 10 units, world 0..200. Ground at 100 (byte 160); a basin at 40 (byte 64) over samples 5..15; a 3 x 3 island at 100 in its middle (samples 9..11);
  // and a pit at 40 in the far corner (samples 0..1, 19..20) that no polygon covers.
  const S = 21;
  const heights = new Uint8Array(S * S).fill(160);
  const set = (i0: number, i1: number, j0: number, j1: number, v: number): void => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) heights[j * S + i] = v; };
  set(5, 15, 5, 15, 64);
  set(9, 11, 9, 11, 160);
  set(0, 1, 19, 20, 64);
  const lake = { points: [[45, 45, 60], [155, 45, 60], [155, 155, 60], [45, 155, 60]], height: 60 };
  const grid = { samplesX: S, samplesY: S, border: 0 };

  it('covers the basin around the island and nothing else: 12 x 12 cells touch the basin, 4 lie inside the island', () => {
    const m = buildWater2050Mesh({ areas: [lake], heights, grid, courses: [] });
    expect(m.cells).toBe(140);
    expect(m.indices.length).toBe(140 * 6);
    let minX = Infinity; let maxX = -Infinity;
    for (let v = 0; v < m.positions.length / 3; v++) {
      const x = m.positions[v * 3]!; const y = m.positions[v * 3 + 1]!;
      expect(m.positions[v * 3 + 2]).toBe(60);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      expect(x < 30 && y > 170).toBe(false); // the pit has no water
    }
    expect([minX, maxX]).toEqual([40, 160]);
    // the island's middle sample (100, 100) is a corner of no drawn cell... its neighbours (90..110) are corners of the cells around it
    const corner = (x: number, y: number): boolean => { for (let v = 0; v < m.positions.length / 3; v++) if (m.positions[v * 3] === x && m.positions[v * 3 + 1] === y) return true; return false; };
    expect(corner(100, 100)).toBe(false);
    expect(corner(90, 90)).toBe(true);
  });

  it('shares corner vertices: 140 cells use 12 x 12 + 1 rows of corners less the island middle', () => {
    const m = buildWater2050Mesh({ areas: [lake], heights, grid, courses: [] });
    // corners of cells 4..15 in each axis are samples 4..16: 13 x 13 = 169, less the one at (10, 10) that only island cells touch
    expect(m.positions.length / 3).toBe(168);
  });

  it('a polygon over the pit fills the pit (its 4 cells) and leaves the basin dry', () => {
    const pit = { points: [[0, 180, 60], [20, 180, 60], [20, 200, 60], [0, 200, 60]], height: 60 };
    const m = buildWater2050Mesh({ areas: [pit], heights, grid, courses: [] });
    expect(m.cells).toBe(4);
    for (let v = 0; v < m.positions.length / 3; v++) { expect(m.positions[v * 3]).toBeLessThanOrEqual(20); expect(m.positions[v * 3 + 1]).toBeGreaterThanOrEqual(180); }
  });

  it('grows the polygon by two cells: a polygon two cells short of the basin\'s edge on every side still reaches it', () => {
    // 64..136 holds the centres of cells 6..13; grown by two, 4..15, the whole basin (without the growth: 8 x 8 cells less the island's 4 = 60)
    const short = { points: [[64, 64, 60], [136, 64, 60], [136, 136, 60], [64, 136, 60]], height: 60 };
    expect(buildWater2050Mesh({ areas: [short], heights, grid, courses: [] }).cells).toBe(140);
  });

  it('puts the flow on every vertex: east along a west-to-east river', () => {
    const m = buildWater2050Mesh({ areas: [lake], heights, grid, courses: [course([[0, 100], [200, 100]])] });
    expect(m.flow.length).toBe((m.positions.length / 3) * 2);
    for (let v = 0; v < m.positions.length / 3; v++) {
      if (Math.abs(m.positions[v * 3 + 1]! - 100) <= 10) { expect(m.flow[v * 2]).toBeGreaterThan(8); expect(Math.abs(m.flow[v * 2 + 1]!)).toBeLessThan(1e-6); }
    }
  });
});

describe('waterSurfaceTexels', () => {
  const n = 64;
  const tex = waterSurfaceTexels(n, 7);
  const ch = (c: number, i: number, j: number): number => tex[((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 4 + c]!;
  const corr = (a: number[], b: number[]): number => {
    const ma = a.reduce((s, v) => s + v, 0) / a.length; const mb = b.reduce((s, v) => s + v, 0) / b.length;
    let sab = 0; let saa = 0; let sbb = 0;
    for (let k = 0; k < a.length; k++) { sab += (a[k]! - ma) * (b[k]! - mb); saa += (a[k]! - ma) ** 2; sbb += (b[k]! - mb) ** 2; }
    return sab / Math.sqrt(saa * sbb);
  };

  it('R and G are the slopes of the height in A: dh/dx (along a row) and dh/dy (down the rows), same sign', () => {
    const r: number[] = []; const g: number[] = []; const dx: number[] = []; const dy: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      r.push(ch(0, i, j)); g.push(ch(1, i, j));
      dx.push(ch(3, i + 1, j) - ch(3, i - 1, j)); dy.push(ch(3, i, j + 1) - ch(3, i, j - 1));
    }
    expect(corr(r, dx)).toBeGreaterThan(0.8);
    expect(corr(g, dy)).toBeGreaterThan(0.8);
    expect(Math.abs(corr(r, dy))).toBeLessThan(0.3);
  });

  it('tiles: across the wrap the slope changes no more than between any two neighbours', () => {
    let wrap = 0; let inner = 0;
    for (let j = 0; j < n; j++) { wrap += Math.abs(ch(0, 0, j) - ch(0, n - 1, j)); inner += Math.abs(ch(0, n / 2, j) - ch(0, n / 2 - 1, j)); }
    expect(wrap / inner).toBeLessThan(1.5);
    expect(wrap / inner).toBeGreaterThan(0.5);
  });

  it('flat on average (slopes centred on 127.5), the same bytes for the same seed, other bytes for another', () => {
    let sr = 0; let sg = 0;
    for (let p = 0; p < n * n; p++) { sr += tex[p * 4]!; sg += tex[p * 4 + 1]!; }
    expect(Math.abs(sr / (n * n) - 127.5)).toBeLessThan(2);
    expect(Math.abs(sg / (n * n) - 127.5)).toBeLessThan(2);
    expect(Array.from(waterSurfaceTexels(32, 11))).toEqual(Array.from(waterSurfaceTexels(32, 11).slice()));
    expect(Array.from(waterSurfaceTexels(32, 12))).not.toEqual(Array.from(waterSurfaceTexels(32, 11)));
  });
});

describe('rivers.json', () => {
  const doc = { schema: 'gen.map-rivers/0', rivers: [{ water: 'w01', centerline: [[0, 1600], [57.1, 1593.1], [114.3, 1586.5]], width: 91.5, closed: false }] };

  it('parses gen.map-rivers/0 and ignores anything else', () => {
    expect(parseRivers(doc)).toEqual([{ water: 'w01', centerline: [[0, 1600], [57.1, 1593.1], [114.3, 1586.5]], width: 91.5, closed: false }]);
    expect(parseRivers({ ...doc, schema: 'gen.map-rivers/9' })).toEqual([]);
    expect(parseRivers({ schema: 'gen.map-rivers/0', rivers: [{ water: 'w01', centerline: [[0, 0]], width: 10, closed: false }] })).toEqual([]);
    expect(parseRivers(null)).toEqual([]);
  });

  it('is read from beside the map (the height image\'s folder); a map without one has none', async () => {
    const maps = new MemoryPackSource({ 'maps/m7/height.png': Uint8Array.of(1), 'maps/m7/rivers.json': new TextEncoder().encode(JSON.stringify(doc)) });
    expect((await readRivers(maps, 'maps/m7/height.png'))?.[0]?.width).toBe(91.5);
    expect(await readRivers(maps, 'maps/other/height.png')).toBeNull();
  });
});
