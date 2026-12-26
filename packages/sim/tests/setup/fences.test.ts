// Fences as pathfinder obstacles (GameLogic.cpp:1864, AIPathfind.cpp:4007-4138 `classifyFence`); docs/components/fences.md. Fixture: `fx.zC6.Fence`, 60 long, 2 thick,
// FenceXOffset 0, so the strip starts at the object's position and runs along its heading (yaw 0 is east): placed at (400, 400) the walked points are
// x = 400, 405 ... 455 on y = 401 (the top-left corner is half the thickness, 1, to the left of the position), which fall in cells x 40..45, y 40.
import { describe, expect, it } from 'vitest';
import type { MapPlacement } from '../../src';
import { spawnMapObjects } from '../../src';
import type { PathfinderImpl } from '../../src/path/queue';
import { skirmishMap } from '../fixtures/skirmish';
import { c6World } from '../fixtures/c6World';

const place = (template: string, x: number, y: number, yaw = 0): MapPlacement => ({ template, pos: { x, y, z: 0 }, yaw, owner: null });
const pf = (w: ReturnType<typeof c6World>): PathfinderImpl => w.world.services.pathfinder as PathfinderImpl;

function withFence(extra: readonly MapPlacement[] = []) {
  const w = c6World();
  const map = { ...skirmishMap(), placements: [place('fx.zC6.Fence', 400, 400), ...extra] };
  const report = spawnMapObjects(w.world, map);
  return { w, report };
}

/** Grid cell of a world point, as the pathfinder numbers them. */
const cellOf = (w: ReturnType<typeof c6World>, x: number, y: number): [number, number] => {
  const g = pf(w).grid;
  return [Math.floor((x - g.originX) / 10), Math.floor((y - g.originY) / 10)];
};

describe('fences', () => {
  it('FE1: a placed fence is created as an object and counted as a fence', () => {
    const { w, report } = withFence();
    expect(report.byKind).toEqual({ fence: 1 });
    expect(report.created).toHaveLength(1);
    expect(w.world.get(report.created[0]!)!.template.id).toBe('fx.zC6.Fence');
  });

  it('FE2: its strip becomes obstacle cells: x 400..455 on the row of y = 401, and nothing else (GEN-C-FE1)', () => {
    const { w } = withFence();
    const marked: [number, number][] = [];
    for (let x = 380; x <= 480; x += 10) for (let y = 380; y <= 430; y += 10) {
      const c = cellOf(w, x + 0.1, y + 0.1);
      if (pf(w).isObstacleCell(c[0], c[1])) marked.push([x, y]);
    }
    expect(marked).toEqual([[400, 400], [410, 400], [420, 400], [430, 400], [440, 400], [450, 400]]);
  });

  it('FE3: a unit sent across the fence goes around it (mutation 24: the path would run straight through)', () => {
    const { w } = withFence();
    const tank = w.make('fx.zC6.Light', 1, 430, 340);
    const res = pf(w).findPathNow(tank, { x: 430, y: 470 }, { surfaces: ['ground'], mode: 'move' });
    expect(res).not.toBeNull();
    const xs = res!.nodes.map((n) => n.x);
    // it must leave the fence's x range [400, 460) somewhere on the way
    expect(xs.some((x) => x < 396 || x > 464)).toBe(true);
    // and never cross the fence line inside that range
    for (let i = 1; i < res!.nodes.length; i++) {
      const a = res!.nodes[i - 1]!;
      const b = res!.nodes[i]!;
      if ((a.y - 401) * (b.y - 401) < 0) {
        const t = (401 - a.y) / (b.y - a.y);
        const x = a.x + t * (b.x - a.x);
        expect(x < 396 || x > 464, `crosses the fence line at x = ${x}`).toBe(true);
      }
    }
  });

  it('FE4: destroying the fence frees the cells and the straight path', () => {
    const { w, report } = withFence();
    const tank = w.make('fx.zC6.Light', 1, 430, 340);
    w.world.destroy(report.created[0]!);
    w.step(2);
    const [cx, cy] = cellOf(w, 430, 401);
    expect(pf(w).isObstacleCell(cx, cy)).toBe(false);
    const res = pf(w).findPathNow(tank, { x: 430, y: 470 }, { surfaces: ['ground'], mode: 'move' });
    expect(res!.nodes.every((n) => n.x >= 396 && n.x <= 464)).toBe(true);
  });

  it('FE5: a defensive wall with a fence width is a structure, not a fence (it takes the footprint route)', () => {
    const w = c6World();
    const map = { ...skirmishMap(), placements: [place('fx.zC6.DefenseWall', 400, 400)] };
    const report = spawnMapObjects(w.world, map);
    expect(report.byKind).toEqual({ structure: 1 });
  });

  it('FE6: a rotated fence runs along its heading: yaw 90 degrees puts the strip on x = 399, y 400..455', () => {
    const w = c6World();
    const map = { ...skirmishMap(), placements: [place('fx.zC6.Fence', 400, 400, Math.PI / 2)] };
    spawnMapObjects(w.world, map);
    const marked: [number, number][] = [];
    for (let x = 380; x <= 430; x += 10) for (let y = 380; y <= 480; y += 10) {
      const c = cellOf(w, x + 0.1, y + 0.1);
      if (pf(w).isObstacleCell(c[0], c[1])) marked.push([x, y]);
    }
    expect(marked.length).toBe(6);
    expect(new Set(marked.map((m) => m[0])).size).toBe(1);
    expect(marked.map((m) => m[1])).toEqual([400, 410, 420, 430, 440, 450]);
  });
});
