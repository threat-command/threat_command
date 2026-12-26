// The shroud texture bytes (Milestone 6 plan 7.4 item 2): clear 255, fogged the fog level, shrouded 0.
import { describe, expect, it } from 'vitest';
import type { ShroudGrid } from '@threat-command/sim';
import { DEFAULT_FOG_LEVEL, rgba, shroudBytes, shroudLevelAt, shroudMapping } from '../../src/render/shroudTexture';

const grid = (cells: number[], cellsX = 3, cellsY = 2): ShroudGrid => ({ cellsX, cellsY, cellSize: 40, cells: Uint8Array.from(cells) });

describe('shroudBytes', () => {
  it('maps clear to 255, fogged to the fog level (stock FogAlpha 127) and shrouded to 0, cell by cell', () => {
    expect(DEFAULT_FOG_LEVEL).toBe(127);
    expect([...shroudBytes(grid([0, 1, 2, 2, 1, 0]))]).toEqual([255, 127, 0, 0, 127, 255]);
  });

  it('takes the fog level from the game data and clamps it to a byte', () => {
    expect([...shroudBytes(grid([1, 1, 1, 1, 1, 1]), 80)]).toEqual([80, 80, 80, 80, 80, 80]);
    expect(shroudBytes(grid([1, 0, 0, 0, 0, 0]), 999)[0]).toBe(255);
    expect(shroudBytes(grid([1, 0, 0, 0, 0, 0]), -4)[0]).toBe(0);
  });

  it('is a fresh array of the grid\'s size', () => {
    const g = grid([0, 0, 0, 0, 0, 0]);
    const a = shroudBytes(g);
    expect(a).toHaveLength(6);
    a[0] = 1;
    expect(shroudBytes(g)[0]).toBe(255);
  });
});

describe('shroudMapping', () => {
  it('scales world units to texture coordinates and carries the origin: 3 x 2 cells of 40 is 120 x 80', () => {
    const m = shroudMapping(grid([0, 0, 0, 0, 0, 0]));
    expect(m[0]).toBeCloseTo(1 / 120, 12);
    expect(m[1]).toBeCloseTo(1 / 80, 12);
    expect([m[2], m[3]]).toEqual([0, 0]);
    expect(shroudMapping(grid([0, 0, 0, 0, 0, 0]), { x: 10, y: 20 }).slice(2)).toEqual([10, 20]);
  });
});

describe('shroudLevelAt', () => {
  it('reads the cell under a world point, row-major from the south-west; off the map is dark', () => {
    const g = grid([0, 1, 2, 2, 1, 0]);
    const b = shroudBytes(g);
    expect(shroudLevelAt(b, g, 5, 5)).toBe(255);
    expect(shroudLevelAt(b, g, 45, 5)).toBe(127);
    expect(shroudLevelAt(b, g, 100, 5)).toBe(0);
    expect(shroudLevelAt(b, g, 5, 45)).toBe(0); // row 1, column 0
    expect(shroudLevelAt(b, g, 100, 45)).toBe(255);
    expect(shroudLevelAt(b, g, -1, 5)).toBe(0);
    expect(shroudLevelAt(b, g, 5, 81)).toBe(0);
  });
});

describe('rgba', () => {
  it('repeats each byte in four channels, so a row of any width uploads aligned', () => {
    expect([...rgba(Uint8Array.from([255, 127, 0]))]).toEqual([255, 255, 255, 255, 127, 127, 127, 127, 0, 0, 0, 0]);
    expect(rgba(new Uint8Array(51 * 68))).toHaveLength(51 * 68 * 4);
  });
});
