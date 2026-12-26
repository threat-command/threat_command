// Structure footprints in the pathfinder (WP-B; plan 6.5, decision M5-D7): add and remove obstacles, recompute the zones, and make
// units that follow a path through a new obstacle plan again. docs/components/construction.md, pathfinder.md.

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import type { PathfinderImpl } from '../../src/path/queue';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const pf = (b: BWorld): PathfinderImpl => b.world.services.pathfinder as PathfinderImpl;

describe('obstacle cells', () => {
  it('addObstacle marks the footprint (cells whose centers the footprint covers) and removeObstacle frees exactly those', () => {
    const b = bWorld();
    const hut = b.place('fx.Hut', 1, 400, 400);
    const p = pf(b);
    expect(p.isObstacleCell(40, 40)).toBe(false);
    p.addObstacle(hut);
    // the 40 x 40 hut covers cells 38..41 in x and 38..42 in y (EA's raster samples the top edge)
    for (const [cx, cy] of [[38, 38], [41, 38], [38, 42], [41, 42], [40, 40]] as const) expect(p.isObstacleCell(cx, cy), `${cx},${cy}`).toBe(true);
    for (const [cx, cy] of [[37, 40], [42, 40], [40, 37], [40, 43]] as const) expect(p.isObstacleCell(cx, cy), `${cx},${cy}`).toBe(false);
    p.removeObstacle(hut);
    expect(p.isObstacleCell(40, 40)).toBe(false);
    expect(p.isObstacleCell(38, 38)).toBe(false);
  });

  it('a structure that is destroyed gives its cells back', () => {
    const b = bWorld();
    const hut = b.place('fx.Hut', 1, 400, 400);
    b.run(1); // registered by the build assistant's sweep
    expect(pf(b).isObstacleCell(40, 40)).toBe(true);
    b.world.destroy(hut.id);
    b.run(2);
    expect(pf(b).isObstacleCell(40, 40)).toBe(false);
  });

  it('structures register at the end of the tick they appear in; a construction site does so at once', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    b.place('fx.PowerPlant', 1, 100, 100);
    b.place('fx.Hut', 1, 700, 400);
    expect(pf(b).isObstacleCell(70, 40)).toBe(false);
    b.run(1);
    expect(pf(b).isObstacleCell(70, 40)).toBe(true);
    b.world.enqueue({ type: 'build', player: 1, objects: [d.id], template: 'fx.Barracks', pos: { x: 400, y: 300 }, yaw: 0 });
    b.world.step();
    expect(pf(b).isObstacleCell(40, 30)).toBe(true);
  });

  it('a wall of structures splits the zones: nothing is reachable across it until a piece is removed', () => {
    const b = bWorld({ cells: [60, 40] });
    const wall: SimObject[] = [];
    for (let y = 20; y < 400; y += 40) wall.push(b.place('fx.Hut', 1, 300, y));
    b.run(1);
    const p = pf(b);
    expect(p.reachable({ x: 100, y: 200 }, { x: 500, y: 200 }, ['ground'])).toBe(false);
    expect(p.reachable({ x: 100, y: 200 }, { x: 200, y: 300 }, ['ground'])).toBe(true);
    b.world.destroy((wall[5] as SimObject).id);
    b.run(2);
    expect(p.reachable({ x: 100, y: 200 }, { x: 500, y: 200 }, ['ground'])).toBe(true);
  });
});

describe('a site placed across a path (mutation 13: footprint added only at completion)', () => {
  /** A tank drives east along y = 400; the site goes down on its route at tick `at`. Returns the closest the tank gets to the site's center. */
  function drive(at: number, complete: boolean) {
    const b = bWorld({ cells: [140, 80] });
    const tank = b.place('fx.Tank', 1, 100, 400);
    b.world.enqueue({ type: 'move', player: 1, objects: [tank.id], to: { x: 1200, y: 400 } });
    let inside = 0;
    for (let t = 0; t < 900; t++) {
      b.run(1);
      if (t === at) b.place('fx.BChinaCenter', 1, 600, 400, complete ? undefined : { complete: false, percent: 5 });
      // the center is 104 x 94; the tank's body must stay out of it
      if (t > at && Math.abs(tank.pos.x - 600) < 52 && Math.abs(tank.pos.y - 400) < 47) inside++;
    }
    return { tank, inside };
  }

  it('the tank plans again and goes round: it reaches its goal and never enters the footprint', () => {
    const { tank, inside } = drive(30, true);
    expect(inside).toBe(0);
    expect(Math.hypot(tank.pos.x - 1200, tank.pos.y - 400)).toBeLessThan(30);
  });

  it('the same for an unfinished site, which is an obstacle from the moment it is placed', () => {
    const { tank, inside } = drive(30, false);
    expect(inside).toBe(0);
    expect(Math.hypot(tank.pos.x - 1200, tank.pos.y - 400)).toBeLessThan(30);
  });

  it('a unit whose path is nowhere near the new site does not plan again', () => {
    const b = bWorld({ cells: [140, 80] });
    const tank = b.place('fx.Tank', 1, 100, 700);
    b.world.enqueue({ type: 'move', player: 1, objects: [tank.id], to: { x: 1200, y: 700 } });
    b.run(30);
    const path = (tank.slots.locomotion as unknown as { currentPath(): { length: number } | null }).currentPath();
    b.place('fx.BChinaCenter', 1, 600, 200);
    b.run(1);
    expect((tank.slots.locomotion as unknown as { currentPath(): unknown }).currentPath()).toBe(path);
  });

  it('a unit that is only passing at the edge of the site\'s clearance is not rerouted either', () => {
    const b = bWorld({ cells: [140, 80] });
    const tank = b.place('fx.Tank', 1, 100, 700);
    b.world.enqueue({ type: 'move', player: 1, objects: [tank.id], to: { x: 1200, y: 700 } });
    b.run(30);
    const loco = tank.slots.locomotion as unknown as { currentPath(): unknown; repath(reach: (x: number, y: number) => boolean): boolean };
    const before = loco.currentPath();
    expect(loco.repath(() => false)).toBe(false); // nothing within reach
    expect(loco.currentPath()).toBe(before);
    expect(loco.repath(() => true)).toBe(true); // everything within reach
    expect(loco.currentPath()).toBeNull(); // waiting for the new path
  });
});
