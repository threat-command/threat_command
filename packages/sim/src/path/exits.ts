// Whether a building placed at a spot would cut a ground factory off from open ground. An exit lane (`factoryExitWidth`) only keeps the door itself clear: buildings just past
// it can still close a pocket round the lane and hold every new unit at home. The 2050 AI's base builder asks this of each spot it considers.

import type { Geometry, PlayerIndex, TemplateDef, Vec2, World } from '../contracts';
import { PATH_CELL_CLEAR, PATH_CELL_RUBBLE } from '../contracts';
import { pathfinderOf } from '../construction/queries';
import { cos, sin } from '../move/trig';
import { footprintCells, insertObstacle } from './classify';
import { CELL_SIZE, type PathGrid } from './grid';

/** Cells each way from a factory: a unit that walks this far out of the door is out of the base's clutter. A factory farther than this from the site is not asked about. */
const OPEN_REACH = 40;
/** How far past the door a way out is looked for when the template has no exit lane. */
const MIN_DOOR_REACH = 30;

interface Door { geometry: Geometry; exit: number; x: number; y: number; yaw: number }

const isGroundFactory = (t: TemplateDef): boolean => t.kinds.includes('fsBarracks') || t.kinds.includes('fsWarFactory');

/** True when a unit can walk from the door (the first open cell out along the facing) to `OPEN_REACH` cells from the factory. */
function wayOut(grid: PathGrid, door: Door): boolean {
  const open = (i: number): boolean => grid.type[i] === PATH_CELL_CLEAR || grid.type[i] === PATH_CELL_RUBBLE;
  const hx = grid.cellX(door.x);
  const hy = grid.cellY(door.y);
  let start = -1;
  const reach = door.geometry.majorRadius + Math.max(door.exit, MIN_DOOR_REACH);
  for (let d = door.geometry.majorRadius + CELL_SIZE / 2; d <= reach && start < 0; d += CELL_SIZE / 2) {
    const i = grid.index(grid.cellX(door.x + cos(door.yaw) * d), grid.cellY(door.y + sin(door.yaw) * d));
    if (open(i)) start = i;
  }
  if (start < 0) return false;
  const seen = new Set<number>([start]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head] as number;
    const cx = grid.cxOf(i);
    const cy = grid.cyOf(i);
    if (Math.abs(cx - hx) >= OPEN_REACH || Math.abs(cy - hy) >= OPEN_REACH) return true;
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as const) {
      if (!grid.contains(nx, ny)) continue;
      const n = grid.index(nx, ny);
      if (seen.has(n) || !open(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return false;
}

/** Runs `fn` with `cells` marked as a building's footprint (and the pathfinder's repair round it), then puts the grid back exactly. */
function withObstacle<T>(grid: PathGrid, cells: readonly number[], fn: () => T): T {
  let loX = grid.cols;
  let loY = grid.rows;
  let hiX = 0;
  let hiY = 0;
  for (const i of cells) {
    loX = Math.min(loX, grid.cxOf(i));
    hiX = Math.max(hiX, grid.cxOf(i));
    loY = Math.min(loY, grid.cyOf(i));
    hiY = Math.max(hiY, grid.cyOf(i));
  }
  // `insertObstacle` writes the footprint and repairs 2 cells round it
  const saved: [number, number, number, number][] = [];
  for (let cy = Math.max(loY - 2, 0); cy <= Math.min(hiY + 2, grid.rows - 1); cy++) {
    for (let cx = Math.max(loX - 2, 0); cx <= Math.min(hiX + 2, grid.cols - 1); cx++) {
      const i = grid.index(cx, cy);
      saved.push([i, grid.type[i] as number, grid.obstacle[i] as number, grid.pinched[i] as number]);
    }
  }
  insertObstacle(grid, -1, cells);
  try {
    return fn();
  } finally {
    for (const [i, type, obstacle, pinched] of saved) {
      grid.type[i] = type;
      grid.obstacle[i] = obstacle;
      grid.pinched[i] = pinched;
    }
  }
}

/**
 * Whether `owner` can put `template` at `pos` and still walk units out of every ground factory near it (the new one included). A factory that is already shut in does not count:
 * building elsewhere does not make it worse. Changes nothing.
 */
export function keepsExitsOpen(world: World, owner: PlayerIndex, template: TemplateDef, pos: Vec2, yaw: number): boolean {
  const grid = pathfinderOf(world)?.grid;
  if (grid === undefined) return true;
  const near = (p: Vec2): boolean => Math.abs(p.x - pos.x) < OPEN_REACH * CELL_SIZE && Math.abs(p.y - pos.y) < OPEN_REACH * CELL_SIZE;
  const standing: Door[] = world.objects()
    .filter((o) => o.owner === owner && isGroundFactory(o.template) && near(o.pos))
    .map((o) => ({ geometry: o.geometry, exit: o.template.factoryExitWidth, x: o.pos.x, y: o.pos.y, yaw: o.yaw }))
    .filter((door) => wayOut(grid, door));
  const made: Door[] = isGroundFactory(template) ? [{ geometry: template.geometry, exit: template.factoryExitWidth, x: pos.x, y: pos.y, yaw }] : [];
  const doors: readonly Door[] = [...standing, ...made];
  if (doors.length === 0) return true;
  const cells = footprintCells(grid, template.geometry, { x: pos.x, y: pos.y, z: 0 }, yaw, world.gameData.symmetricFootprints);
  return withObstacle(grid, cells, () => doors.every((door) => wayOut(grid, door)));
}
