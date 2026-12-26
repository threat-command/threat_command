// A map object's own `scale` (MapPlacement.scale, MapV4 objects[].scale): the sim object's geometry is the template's times the scale, from the moment it exists, so the footprint the pathfinder
// stamps, the spatial index and every reader of `obj.geometry` agree with what the client draws at that scale.
import { describe, expect, it } from 'vitest';
import type { MapPlacement } from '../../src';
import { spawnMapObjects } from '../../src';
import type { PathfinderImpl } from '../../src/path/queue';
import { scaledGeometry } from '../../src/core/objects';
import { skirmishMap } from '../fixtures/skirmish';
import { c6World } from '../fixtures/c6World';

const place = (template: string, x: number, y: number, scale?: number): MapPlacement => ({ template, pos: { x, y, z: 0 }, yaw: 0, owner: null, ...(scale === undefined ? {} : { scale }) });
const STRUCTURE = 'fx.SupplyCenter';

function spawn(scale?: number) {
  const w = c6World();
  const report = spawnMapObjects(w.world, { ...skirmishMap(), placements: [place(STRUCTURE, 400, 400, scale)] });
  w.world.step(); // the footprint is stamped in the first tick (scheduler step 5b)
  return { w, obj: w.world.get(report.created[0]!)! };
}

/** How many pathfinder cells around the spot are obstacles. */
const obstacleCells = (w: ReturnType<typeof c6World>): number => {
  const pf = w.world.services.pathfinder as PathfinderImpl;
  let n = 0;
  for (let x = 250; x <= 550; x += 10) for (let y = 250; y <= 550; y += 10) {
    const g = pf.grid;
    if (pf.isObstacleCell(Math.floor((x - g.originX) / 10), Math.floor((y - g.originY) / 10))) n++;
  }
  return n;
};

describe('a map object with a scale', () => {
  it('SC1: its geometry (both radii and the height) is the template\'s times the scale; the shape stays', () => {
    const plain = spawn().obj.geometry;
    const big = spawn(2).obj.geometry;
    expect(big.shape).toBe(plain.shape);
    expect(big.majorRadius).toBe(plain.majorRadius * 2);
    expect(big.minorRadius).toBe(plain.minorRadius * 2);
    expect(big.height).toBe(plain.height * 2);
  });

  it('SC2: the template itself is not changed (a second object without a scale has the template\'s geometry)', () => {
    const w = c6World();
    const report = spawnMapObjects(w.world, { ...skirmishMap(), placements: [place(STRUCTURE, 400, 400, 3), place(STRUCTURE, 700, 700)] });
    const [a, b] = report.created.map((id) => w.world.get(id)!);
    expect(a!.geometry.majorRadius).toBe(b!.geometry.majorRadius * 3);
    expect(b!.geometry).toEqual(b!.template.geometry);
    expect(a!.template.geometry).toEqual(b!.template.geometry);
  });

  it('SC3: the footprint the pathfinder stamps grows with it (a scaled building blocks what it looks like it blocks)', () => {
    const small = obstacleCells(spawn().w);
    const big = obstacleCells(spawn(2).w);
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small * 2);
  });

  it('SC4: the scale is clamped to 0.5 to 3; a missing, NaN or 1 scale is the template\'s own', () => {
    const g = { shape: 'box' as const, majorRadius: 10, minorRadius: 8, height: 20 };
    expect(scaledGeometry(g, 40)).toEqual({ shape: 'box', majorRadius: 30, minorRadius: 24, height: 60 });
    expect(scaledGeometry(g, 0.01)).toEqual({ shape: 'box', majorRadius: 5, minorRadius: 4, height: 10 });
    for (const s of [undefined, 1, Number.NaN]) expect(scaledGeometry(g, s)).toEqual(g);
    expect(scaledGeometry(g)).not.toBe(g);
  });

  it('SC5: a checkpoint restores the scaled geometry (a saved game keeps the building the size it was made)', () => {
    const { w, obj } = spawn(2);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = c6World();
    b.world.restore(saved as never);
    const back = b.world.get(obj.id)!;
    expect(back.geometry).toEqual(obj.geometry);
    expect(back.geometry.majorRadius).toBe(obj.template.geometry.majorRadius * 2);
  });
});
