// A road takes the terrain's baked vertex light, as EA's road buffer does (W3DRoadBuffer.cpp 353: `getStaticDiffuse(x, y)`). Roads used to be drawn with a fixed 0.86 grey, so on a night map they stayed
// the light tan of day while the ground beside them went dark blue (frame f05, Tournament City).
import { describe, expect, it } from 'vitest';
import { terrainLighting, terrainVertexColors } from '@threat-command/client/map/lighting';
import { roadVertexColors } from '@threat-command/client/map/roadLayer';
import type { HeightGrid } from '@threat-command/client/map/placement';

const light = (ambient: [number, number, number], diffuse: [number, number, number]) => terrainLighting([
  { ambient, diffuse, direction: [0, 0, -1] },
  { ambient: [0, 0, 0], diffuse: [0, 0, 0], direction: [0, 0, -1] },
  { ambient: [0, 0, 0], diffuse: [0, 0, 0], direction: [0, 0, -1] },
]);
const DAY = light([0.4, 0.35, 0.3], [0.5, 0.45, 0.4]);
const NIGHT = light([0.1, 0.1, 0.2], [0.05, 0.05, 0.1]);

/** A 5 x 5 grid with a 1 cell border, sloping up to the east (so the samples differ: the edges see half the slope): sample (i, j) is at world ((i - 1) * 10, (j - 1) * 10). */
const heights = new Uint8Array(25);
for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) heights[j * 5 + i] = i * 40;
const grid: HeightGrid = { samplesX: 5, samplesY: 5, border: 1, heights };

describe('road vertex light', () => {
  it('is the terrain\'s own baked light at the sample nearest the vertex', () => {
    const colors = roadVertexColors([-10, 0, 5, 10, 20, 5, 4.9, 5.1, 5, 26, 0, 5], grid, DAY);
    const baked = terrainVertexColors(grid.heights, 5, 5, DAY);
    const at = (i: number, j: number): number[] => Array.from(baked.slice((j * 5 + i) * 4, (j * 5 + i) * 4 + 4));
    expect(at(0, 1)).not.toEqual(at(2, 3)); // the edge sample and an interior one differ, so the lookups below tell them apart
    expect(Array.from(colors.slice(0, 4))).toEqual(at(0, 1)); // (-10, 0) is sample (0, 1)
    expect(Array.from(colors.slice(4, 8))).toEqual(at(2, 3)); // (10, 20)
    expect(Array.from(colors.slice(8, 12))).toEqual(at(1, 2)); // (4.9, 5.1): x / 10 + 0.5 = 0.99 floors to 0, y to 1
    expect(Array.from(colors.slice(12, 16))).toEqual(at(4, 1)); // (26, 0): x / 10 + 0.5 = 3.1 is the east edge sample, not the interior one 2.6 would give
  });

  it('is darker on a night map than on a day map (the roads follow the time of day)', () => {
    const day = roadVertexColors([20, 20, 5], grid, DAY);
    const night = roadVertexColors([20, 20, 5], grid, NIGHT);
    for (let c = 0; c < 3; c++) expect(night[c] as number, `channel ${c}`).toBeLessThan((day[c] as number) * 0.6);
  });

  it('keeps the terrain\'s tint: a night road is blue, not grey', () => {
    const night = roadVertexColors([20, 20, 5], grid, NIGHT);
    expect(night[2] as number).toBeGreaterThan((night[0] as number) * 1.4);
  });

  it('clamps a vertex outside the grid to its edge', () => {
    const colors = roadVertexColors([-500, -500, 5, 5000, 5000, 5], grid, DAY);
    const baked = terrainVertexColors(grid.heights, 5, 5, DAY);
    expect(Array.from(colors.slice(0, 4))).toEqual(Array.from(baked.slice(0, 4)));
    expect(Array.from(colors.slice(4, 8))).toEqual(Array.from(baked.slice(24 * 4, 24 * 4 + 4)));
  });
});
