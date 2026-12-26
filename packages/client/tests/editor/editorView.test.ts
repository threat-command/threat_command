// The pure parts of the editor's view (docs/plans/maps-2050.md MK-8): the partial terrain update gives what a full build gives, the overlays colour what the model says, and the decal
// and water geometry are right. The Babylon layers that draw them are proven in the browser (the walkthrough).
import { describe, expect, it } from 'vitest';
import { terrainLighting, terrainVertexColors, terrainVertexColorsInto } from '../../src/map/lighting';
import { buildTerrainPatch, buildTerrainPatches, PATCH_CELLS } from '../../src/map/terrainMesh';
import { densify, ringPoints, triangulate, trianglesArea } from '../../src/editor/geometry';
import type { P2 } from '../../src/editor/geometry';
import { buildableCells, buildabilityColors, fairnessColors, overlayColors, passabilityColors, sampleClasses, PASS_COLORS } from '../../src/editor/overlayColors';
import type { OverlayInput } from '../../src/editor/overlayColors';

const LIGHT = { ambient: [0.45, 0.45, 0.5] as [number, number, number], diffuse: [0.8, 0.78, 0.7] as [number, number, number], direction: [-0.5, 0.4, -0.76] as [number, number, number] };
const lighting = terrainLighting([LIGHT, LIGHT, LIGHT]);

function grid(n: number): { sx: number; heights: Uint8Array } {
  const sx = n + 1;
  const heights = new Uint8Array(sx * sx);
  for (let j = 0; j < sx; j++) for (let i = 0; i < sx; i++) heights[j * sx + i] = 40 + ((i * 7 + j * 13) % 9);
  return { sx, heights };
}

describe('partial terrain update (TerrainView.updateRegion)', () => {
  const N = 150; // cells: three patches across, so a patch boundary lies inside the map
  const { sx, heights } = grid(N);
  const spec = { samplesX: sx, samplesY: sx, border: 10 };
  const flips = new Uint8Array(N * N);

  it('vertex light recomputed for the box grown by one equals a full recompute', () => {
    const colors = terrainVertexColors(heights, sx, sx, lighting);
    const next = heights.slice();
    const box = { x0: 60, y0: 62, x1: 70, y1: 66 };
    for (let j = box.y0; j <= box.y1; j++) for (let i = box.x0; i <= box.x1; i++) next[j * sx + i] += 30;
    terrainVertexColorsInto(colors, next, sx, sx, lighting, { x0: box.x0 - 1, y0: box.y0 - 1, x1: box.x1 + 1, y1: box.y1 + 1 });
    expect(colors).toEqual(terrainVertexColors(next, sx, sx, lighting));
  });

  it('a ring of one is needed: recomputing only the box leaves the neighbours lit as before', () => {
    const colors = terrainVertexColors(heights, sx, sx, lighting);
    const next = heights.slice();
    const box = { x0: 60, y0: 62, x1: 70, y1: 66 };
    for (let j = box.y0; j <= box.y1; j++) for (let i = box.x0; i <= box.x1; i++) next[j * sx + i] += 30;
    terrainVertexColorsInto(colors, next, sx, sx, lighting, box);
    expect(colors).not.toEqual(terrainVertexColors(next, sx, sx, lighting));
  });

  it('a patch built alone equals the same patch from the whole build', () => {
    const colors = terrainVertexColors(heights, sx, sx, lighting);
    const all = buildTerrainPatches(spec, heights, flips, colors);
    expect(all.length).toBe(9);
    for (const p of all) {
      const one = buildTerrainPatch(spec, heights, flips, colors, p.cellX0, p.cellY0, p.cellsX, p.cellsY);
      expect(one.positions).toEqual(p.positions);
      expect(one.colors).toEqual(p.colors);
      expect(one.indices).toEqual(p.indices);
      expect(one.min).toEqual(p.min);
      expect(one.max).toEqual(p.max);
    }
    expect(PATCH_CELLS).toBe(64);
  });

  it('after an edit, rebuilding just the touched patches equals a whole new build', () => {
    const colors = terrainVertexColors(heights, sx, sx, lighting);
    const patches = buildTerrainPatches(spec, heights, flips, colors);
    const next = heights.slice();
    const box = { x0: 60, y0: 62, x1: 70, y1: 66 };
    for (let j = box.y0; j <= box.y1; j++) for (let i = box.x0; i <= box.x1; i++) next[j * sx + i] += 30;
    terrainVertexColorsInto(colors, next, sx, sx, lighting, { x0: box.x0 - 1, y0: box.y0 - 1, x1: box.x1 + 1, y1: box.y1 + 1 });
    const touched: number[] = [];
    const cells = { x0: box.x0 - 2, y0: box.y0 - 2, x1: box.x1 + 1, y1: box.y1 + 1 };
    patches.forEach((p, n) => {
      if (p.cellX0 > cells.x1 || p.cellX0 + p.cellsX - 1 < cells.x0 || p.cellY0 > cells.y1 || p.cellY0 + p.cellsY - 1 < cells.y0) return;
      patches[n] = buildTerrainPatch(spec, next, flips, colors, p.cellX0, p.cellY0, p.cellsX, p.cellsY);
      touched.push(n);
    });
    // the box sits on the corner where four patches meet, so all four are touched, and only those
    expect(touched).toEqual([0, 1, 3, 4]);
    expect(patches).toEqual(buildTerrainPatches(spec, next, flips, terrainVertexColors(next, sx, sx, lighting)));
  });
});

describe('geometry', () => {
  it('ringPoints is closed, has the same count for either shape, and sits on the shape', () => {
    const c = ringPoints('circle', [100, 200], 50);
    const s = ringPoints('square', [100, 200], 50);
    expect(c.length).toBe(97);
    expect(s.length).toBe(97);
    expect(c[0]).toEqual(c[96]);
    expect(s[0]).toEqual(s[96]);
    for (const [x, y] of c) expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(50, 6);
    for (const [x, y] of s) expect(Math.max(Math.abs(x - 100), Math.abs(y - 200))).toBeCloseTo(50, 6);
  });

  it('densify keeps the corners and no segment longer than the step', () => {
    const pts: P2[] = [[0, 0], [100, 0], [100, 30]];
    const d = densify(pts, 20);
    expect(d[0]).toEqual([0, 0]);
    expect(d.at(-1)).toEqual([100, 30]);
    expect(d).toContainEqual([100, 0]);
    for (let i = 1; i < d.length; i++) expect(Math.hypot(d[i]![0] - d[i - 1]![0], d[i]![1] - d[i - 1]![1])).toBeLessThanOrEqual(20.0001);
    const closed = densify([[0, 0], [10, 0], [10, 10]], 4, true);
    expect(closed.at(-1)).toEqual([0, 0]);
  });

  it('triangulate covers a concave polygon exactly, either winding, and gives nothing for a line', () => {
    const l: P2[] = [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]]; // an L: area 40*10 + 10*30 = 700
    expect(trianglesArea(l, triangulate(l))).toBeCloseTo(700, 6);
    const rev = [...l].reverse();
    expect(trianglesArea(rev, triangulate(rev))).toBeCloseTo(700, 6);
    expect(triangulate(l).length).toBe((l.length - 2) * 3);
    expect(triangulate([[0, 0], [10, 0], [20, 0]])).toEqual([]);
    expect(triangulate([[0, 0], [1, 1]])).toEqual([]);
  });
});

describe('overlays', () => {
  const sx = 6;
  const cx = sx - 1;
  const base = (): OverlayInput => ({ samplesX: sx, samplesY: sx, border: 1, classes: new Uint8Array(cx * cx), heights: new Uint8Array(sx * sx).fill(50), starts: [[0, 0], [40, 40]] });

  it('passability: a cliff cell tints the four samples around it, forced-block wins over a cliff', () => {
    const o = base();
    o.classes[2 * cx + 2] = 1; // cliff
    o.classes[2 * cx + 3] = 2; // forced block, next to it
    const c = passabilityColors(o);
    const at = (i: number, j: number): number[] => Array.from(c.slice((j * sx + i) * 4, (j * sx + i) * 4 + 4));
    expect(at(2, 2)).toEqual(Array.from(Float32Array.from(PASS_COLORS[1]!)));
    expect(at(3, 2)).toEqual(Array.from(Float32Array.from(PASS_COLORS[2]!))); // shared by the cliff cell and the forced one: the forced one wins
    expect(at(4, 3)).toEqual(Array.from(Float32Array.from(PASS_COLORS[2]!)));
    expect(at(0, 0)).toEqual([0, 0, 0, 0]);
    expect(sampleClasses(o.classes, sx, sx)[2 * sx + 3]).toBe(2);
  });

  it('buildability: steep or blocked cells are tinted, flat open ground is left clear', () => {
    const o = base();
    o.heights[1 * sx + 1] = 90; // a spike: the cells around it are too steep
    const ok = buildableCells(o);
    expect(ok[0]).toBe(0);
    expect(ok[1 * cx + 1]).toBe(0);
    expect(ok[3 * cx + 3]).toBe(1);
    const c = buildabilityColors(o);
    expect(c[(1 * sx + 1) * 4 + 3]).toBeGreaterThan(0);
    expect(c[(4 * sx + 4) * 4 + 3]).toBe(0);
    o.classes[3 * cx + 3] = 2;
    expect(buildableCells(o)[3 * cx + 3]).toBe(0);
  });

  it('fairness: each sample takes the tint of the nearest start', () => {
    const o = { ...base(), samplesX: 20, samplesY: 20, border: 0, classes: new Uint8Array(19 * 19), heights: new Uint8Array(400), starts: [[0, 0], [190, 190]] as [number, number][] };
    const c = fairnessColors(o);
    const px = (i: number, j: number): number[] => Array.from(c.slice((j * 20 + i) * 4, (j * 20 + i) * 4 + 3));
    expect(px(1, 1)).not.toEqual(px(18, 18));
    expect(px(1, 1)).toEqual(px(2, 1));
    expect(fairnessColors({ ...o, starts: [] }).every((v) => v === 0)).toBe(true);
  });

  it('overlayColors is null for none and an RGBA per sample otherwise', () => {
    expect(overlayColors('none', base())).toBeNull();
    for (const m of ['passability', 'buildability', 'fairness'] as const) expect(overlayColors(m, base())?.length).toBe(sx * sx * 4);
  });
});
