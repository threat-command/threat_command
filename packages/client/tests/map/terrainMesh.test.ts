import { describe, expect, it } from 'vitest';
import { buildTerrainPatches, cellIndices, samplePosition, PATCH_CELLS } from '../../src/map/terrainMesh';

const spec3 = { samplesX: 3, samplesY: 3, border: 1 };
const colors = (n: number): Float32Array => Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 1 : (i >> 2) / 255));

describe('samplePosition', () => {
  it('puts sample (border, border) at the world origin and scales height by 0.625', () => {
    expect(samplePosition(spec3, 1, 1, 0)).toEqual([0, 0, 0]);
    expect(samplePosition(spec3, 0, 2, 16)).toEqual([-10, 10, 10]);
    expect(samplePosition({ samplesX: 100, samplesY: 100, border: 35 }, 99, 0, 255)).toEqual([640, -350, 159.375]);
  });
});

describe('cellIndices', () => {
  it('splits on diagonal 0-2 unless flipped, then on 1-3', () => {
    expect(cellIndices(10, 11, 21, 20, false)).toEqual([10, 11, 21, 10, 21, 20]);
    expect(cellIndices(10, 11, 21, 20, true)).toEqual([11, 21, 20, 11, 20, 10]);
  });
});

describe('buildTerrainPatches', () => {
  // south-first 3x3 heights: row j=0 first
  const heights = Uint8Array.from([0, 8, 0, 16, 32, 16, 0, 8, 0]);

  it('lays out shared vertices at the literal positions', () => {
    const [p] = buildTerrainPatches(spec3, heights, new Uint8Array(4), colors(9));
    expect(p!.cellsX).toBe(2);
    expect(p!.cellsY).toBe(2);
    expect(Array.from(p!.positions.slice(0, 9))).toEqual([-10, -10, 0, 0, -10, 5, 10, -10, 0]);
    // centre vertex (i=1, j=1): height 32 -> 20
    expect(Array.from(p!.positions.slice(12, 15))).toEqual([0, 0, 20]);
    expect(p!.positions.length).toBe(27);
    expect(p!.min).toEqual([-10, -10, 0]);
    expect(p!.max).toEqual([10, 10, 20]);
  });

  it('orders the triangles on diagonal 0-2 for a plain cell and 1-3 for a flagged one', () => {
    const plain = buildTerrainPatches(spec3, heights, new Uint8Array(4), colors(9))[0]!;
    expect(Array.from(plain.indices.slice(0, 6))).toEqual([0, 1, 4, 0, 4, 3]); // cell (0,0)
    expect(Array.from(plain.indices.slice(6, 12))).toEqual([1, 2, 5, 1, 5, 4]); // cell (1,0)

    const flips = Uint8Array.from([1, 0, 0, 1]); // cells (0,0) and (1,1), south-first
    const flipped = buildTerrainPatches(spec3, heights, flips, colors(9))[0]!;
    expect(Array.from(flipped.indices.slice(0, 6))).toEqual([1, 4, 3, 1, 3, 0]);
    expect(Array.from(flipped.indices.slice(6, 12))).toEqual([1, 2, 5, 1, 5, 4]);
    expect(Array.from(flipped.indices.slice(18, 24))).toEqual([5, 8, 7, 5, 7, 4]); // cell (1,1): v0=4, v1=5, v2=8, v3=7
  });

  it('copies the per-sample colours into each patch vertex', () => {
    const p = buildTerrainPatches(spec3, heights, new Uint8Array(4), colors(9))[0]!;
    expect(p.colors[4 * 4]).toBeCloseTo(4 / 255, 6); // centre sample is sample index 4
    expect(p.colors[4 * 4 + 3]).toBe(1);
  });

  it('splits a wide grid into patches of 64 cells, each with its own vertices', () => {
    expect(PATCH_CELLS).toBe(64);
    const spec = { samplesX: 131, samplesY: 3, border: 0 };
    const patches = buildTerrainPatches(spec, new Uint8Array(131 * 3), new Uint8Array(130 * 2), colors(131 * 3));
    expect(patches.map((p) => [p.cellX0, p.cellY0, p.cellsX, p.cellsY])).toEqual([[0, 0, 64, 2], [64, 0, 64, 2], [128, 0, 2, 2]]);
    expect(Array.from(patches[1]!.positions.slice(0, 3))).toEqual([640, 0, 0]);
    expect(patches[1]!.positions.length).toBe(65 * 3 * 3);
    expect(patches[2]!.max).toEqual([1300, 20, 0]);
    expect(patches[1]!.indices.length).toBe(64 * 2 * 6);
  });

  it('rejects arrays of the wrong size', () => {
    expect(() => buildTerrainPatches(spec3, new Uint8Array(8), new Uint8Array(4), colors(9))).toThrow(RangeError);
    expect(() => buildTerrainPatches(spec3, heights, new Uint8Array(3), colors(9))).toThrow(RangeError);
    expect(() => buildTerrainPatches(spec3, heights, new Uint8Array(4), colors(8))).toThrow(RangeError);
  });
});
