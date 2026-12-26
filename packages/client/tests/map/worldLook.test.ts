// The pure parts of the world look (Look milestone WP-C): scorch patches (BaseHeightMap::updateScorches), the snow box (W3DSnow.cpp), the sky box scale and the cloud slide wrap. Hand computed.
import { describe, expect, it } from 'vitest';
import { wrapOffset } from '../../src/map/clouds';
import { MAX_SCORCH_MARKS, SCORCH_LIFT, addScorchMark, scorchPatch, scorchSlot } from '../../src/map/scorchGeometry';
import type { ScorchMark } from '../../src/map/scorchGeometry';
import { SKY_BOX_HALF_EXTENT, skyBoxScale, skyEmissiveColor } from '../../src/map/sky';
import { snowFlake, snowGrid, snowHeightTraveled, snowPointPixels } from '../../src/map/snow';

describe('scorch marks', () => {
  const flat = (): number => 3;
  it('a mark of radius 10 at (100, 100) covers the 3 x 3 cell corners 90..110, lifted by 0.0625 over the ground', () => {
    const p = scorchPatch({ x: 100, y: 100, radius: 10, slot: 0 }, flat, [0, 0, 100, 100]);
    expect(p.positions.length / 3).toBe(9);
    expect(p.positions.slice(0, 3)).toEqual([90, 90, 3 + SCORCH_LIFT]);
    expect(p.positions.slice(-3)).toEqual([110, 110, 3 + SCORCH_LIFT]);
    // 2 x 2 cells, 6 indices each
    expect(p.indices).toHaveLength(24);
  });

  it('the texture coordinates centre the mark: u = (col * 1.5 + 0.5 + dx / (2 r)) / 4, so the centre of slot 0 is 0.125 and the edges 0 and 0.25', () => {
    const p = scorchPatch({ x: 100, y: 100, radius: 10, slot: 0 }, flat, [0, 0, 100, 100]);
    expect(p.uvs[0]).toBeCloseTo(0, 12); // x = 90
    expect(p.uvs[2]).toBeCloseTo(0.125, 12); // x = 100
    expect(p.uvs[4]).toBeCloseTo(0.25, 12); // x = 110
    // slot 4 is column 1, row 1: its centre is (1.5 + 0.5) / 4
    const q = scorchPatch({ x: 100, y: 100, radius: 10, slot: 4 }, flat, [0, 0, 100, 100]);
    expect(q.uvs[2]).toBeCloseTo(0.5, 12);
    expect(q.uvs[9]).toBeCloseTo(0.5, 12); // vertex 4 is the centre
  });

  it('is clipped to the playable bounds and follows the terrain heights', () => {
    const p = scorchPatch({ x: 5, y: 5, radius: 20, slot: 0 }, (x, y) => x + y, [0, 0, 100, 100]);
    expect(p.positions.slice(0, 3)).toEqual([0, 0, 0 + SCORCH_LIFT]);
    expect(p.positions[3 + 2]).toBeCloseTo(10 + SCORCH_LIFT, 12);
  });

  it('the cell diagonal follows the terrain flip flag', () => {
    const a = scorchPatch({ x: 100, y: 100, radius: 10, slot: 0 }, flat, [0, 0, 100, 100], () => false).indices.slice(0, 6);
    const b = scorchPatch({ x: 100, y: 100, radius: 10, slot: 0 }, flat, [0, 0, 100, 100], () => true).indices.slice(0, 6);
    expect(a).toEqual([0, 4, 3, 0, 1, 4]);
    expect(b).toEqual([1, 3, 0, 1, 4, 3]);
  });

  it('slots are EA\'s Scorches order', () => {
    expect(['scorch1', 'scorch2', 'scorch3', 'scorch4', 'shadowScorch'].map((k) => scorchSlot(k as 'scorch1'))).toEqual([0, 1, 2, 3, 4]);
  });

  it('a near duplicate is dropped and the oldest goes at 500 marks', () => {
    const marks: ScorchMark[] = [];
    expect(addScorchMark(marks, { x: 100, y: 100, radius: 20, slot: 0 })).toBe(true);
    expect(addScorchMark(marks, { x: 102, y: 101, radius: 21, slot: 0 })).toBe(false);
    expect(addScorchMark(marks, { x: 102, y: 101, radius: 21, slot: 1 })).toBe(true);
    expect(addScorchMark(marks, { x: 140, y: 100, radius: 20, slot: 0 })).toBe(true);
    const full: ScorchMark[] = Array.from({ length: MAX_SCORCH_MARKS }, (_, i) => ({ x: i * 100, y: 0, radius: 10, slot: 0 }));
    addScorchMark(full, { x: -500, y: 0, radius: 10, slot: 0 });
    expect(full).toHaveLength(MAX_SCORCH_MARKS);
    expect(full[0]!.x).toBe(100);
    expect(full.at(-1)!.x).toBe(-500);
  });
});

describe('the snow box (W3DSnow.cpp)', () => {
  it('the grid is a box of `box / spacing` flakes per side centred on the camera', () => {
    expect(snowGrid(1000, 2000, 200, 1)).toEqual({ originX: 900, originY: 1900, count: 200 });
    expect(snowGrid(1000.5, 2000, 200, 2)).toEqual({ originX: Math.floor(500.25 - 50), originY: 950, count: 100 });
  });

  it('the fall clock is time * velocity + fmod(camera z, box)', () => {
    expect(snowHeightTraveled(2, 4, 250, 200)).toBe(8 + 50);
    expect(snowHeightTraveled(0, 4, 100, 200)).toBe(100);
  });

  it('a flake falls from the ceiling, wraps over the box height and sways by amplitude * sin(h0 * frequency + cell)', () => {
    const p = { box: 200, spacing: 1, amplitude: 5, frequencyX: 0.05, frequencyY: 0.02, ceiling: 400, traveled: 60 };
    // start 30: h0 = 400 - (60 + 30) % 200 = 310
    const f = snowFlake(7, 9, 30, p);
    expect(f.z).toBe(310);
    expect(f.x).toBeCloseTo(7 + 5 * Math.sin(310 * 0.05 + 7), 12);
    expect(f.y).toBeCloseTo(9 + 5 * Math.sin(310 * 0.02 + 9), 12);
    // 150 later in the clock the flake has wrapped to the top part of the box
    expect(snowFlake(7, 9, 30, { ...p, traveled: 60 + 150 }).z).toBe(400 - ((60 + 150 + 30) % 200));
  });

  it('point sprites are sized like D3D point scaling with C = 1 and clamped', () => {
    expect(snowPointPixels(1080, 1, 270, 0, 64)).toBe(4);
    expect(snowPointPixels(1080, 1, 5, 0, 64)).toBe(64);
    expect(snowPointPixels(1080, 1, 1e6, 2, 64)).toBe(2);
  });
});

describe('the sky box', () => {
  it('is drawn at the document scale unless its corners would pass the far plane, then scaled down', () => {
    expect(skyBoxScale(8.4, 1_000_000)).toBe(8.4);
    const s = skyBoxScale(8.4, 8000);
    expect(s).toBeLessThan(8.4);
    expect(s * SKY_BOX_HALF_EXTENT * Math.sqrt(3)).toBeCloseTo(8000 * 0.9, 9);
  });
});

describe('the cloud slide', () => {
  it('wraps the offset into [-1, 1] as the game does', () => {
    expect(wrapOffset(0.5)).toBe(0.5);
    expect(wrapOffset(1.25)).toBeCloseTo(0.25, 12);
    expect(wrapOffset(-1.5)).toBeCloseTo(-0.5, 12);
    expect(wrapOffset(-0.02 * 3)).toBeCloseTo(-0.06, 12);
  });
});

describe('sky faces', () => {
  it('a textured face has no emissive colour of its own (Babylon adds the texture to it: white under a picture is white), a face with no picture is white', () => {
    expect(skyEmissiveColor(true)).toEqual([0, 0, 0]);
    expect(skyEmissiveColor(false)).toEqual([1, 1, 1]);
  });
});
