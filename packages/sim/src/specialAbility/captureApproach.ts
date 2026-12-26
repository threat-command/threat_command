// Where an infantry capturer stands before it takes a 2050 objective (docs/components/special-ability.md, docs/components/objective.md).
//
// The stock point (`goalFor` in index.ts) is on the line from the target through the capturer, at half the start range
// beyond the two bounding circles. In an open field it is fine. Against an objective built into a bay or beside a cliff it
// can fall on a cell no one can stand on: the pathfinder then leads the capturer to the closest reachable cell (a bay
// corner), where the walk ends out of range and the ability re-aims from the new position for ever. This helper is asked
// only for `infantryCaptureBuilding` against a structure carrying the real `objective` component (never a Zero Hour
// building, a Depot, scenery or the Levy's hold-to-claim), and only on the first approach. It reads the pathfinder's grid,
// footprint and zone query and changes none of it: a stand cell is usable when it is plain clear ground (not pinched, so
// the path keeps it instead of backing off a cell), the whole footprint lands on clear ground, the cell is inside the
// playable extent, and the cell is connected to the unit's own clear-ground zone.

import { PATH_CELL_CLEAR } from '../contracts';
import type { SimObject, Surface, Vec2, World } from '../contracts';
import { boundingCircleRadius } from '../combat/geom';
import { pathfinderOf } from '../construction/queries';
import type { LocomotionImpl } from '../move/locomotion';
import { CELL_SIZE, cellSurfaces, surfaceMask } from '../path/grid';
import type { PathGrid } from '../path/grid';
import { goalCellOf } from '../path/goalCells';

/**
 * Whether the unit's own surfaces can route from where it stands to `p` (a stopped walk's re-path test; no dynamic
 * claims). A unit standing on a cell its surfaces cannot enter (a wreck, rubble, a cliff the walk slid into) cannot
 * start a route at all: the real path request rejects its start cell, so this answers false even though the zone
 * query from that point to `p` succeeds.
 */
export function standPointReachable(world: World, unit: SimObject, p: Vec2): boolean {
  const pf = pathfinderOf(world);
  if (pf === null) return true; // a world without the pathfinder: no path can be blocked
  const surfaces = (unit.slots.locomotion as LocomotionImpl | undefined)?.surfaces ?? (['ground'] as readonly Surface[]);
  // The cell the path request starts from: the ground cell, or the bridge deck the unit stands on.
  const cx = pf.grid.cellX(unit.pos.x);
  const cy = pf.grid.cellY(unit.pos.y);
  let start = pf.grid.index(cx, cy);
  if (unit.pathLayer !== 0) {
    const onLayer = pf.grid.cellOn(unit.pathLayer, cx, cy);
    if (onLayer >= 0) start = onLayer;
  }
  if ((cellSurfaces(pf.grid.type[start] as number) & surfaceMask(surfaces)) === 0) return false;
  return pf.reachable(unit.pos, p, surfaces);
}

/**
 * Whether a point lies under an open bridge deck. A path request reads such a goal as "onto the deck" (`layerAt`, path/queue.ts), so a capturer sent there to take a structure on the ground
 * climbs the bridge and stands above it, never in range (Ashgrove's drone tower in an underpass).
 */
function underDeck(pf: NonNullable<ReturnType<typeof pathfinderOf>>, p: Vec2): boolean {
  return pf.layerAt(p.x, p.y) !== 0;
}

/**
 * The goal to give the capturer, or null when there is no stand point it can both use and reach. `radial` is the stock
 * point; it is returned unchanged when the walk will end on clear, connected ground inside the ability's at-rest range
 * (`range + restSlop`), so an open-field capture keeps its old goal and timing. Otherwise the nearest usable cell in
 * strict range (by straight-line distance from the unit, ties by cell index) is returned, which is deterministic.
 */
export function captureStandGoal(world: World, unit: SimObject, target: SimObject, range: number, restSlop: number, radial: Vec2): Vec2 | null {
  const pf = pathfinderOf(world);
  if (pf === null) return radial; // a world without the pathfinder: the stock walk, exactly as before
  const grid = pf.grid;
  const fp = pf.footprint(unit);
  const surfaces = (unit.slots.locomotion as LocomotionImpl | undefined)?.surfaces ?? (['ground'] as readonly Surface[]);
  const targetRadius = boundingCircleRadius(target.geometry);
  const unitRadius = boundingCircleRadius(unit.geometry);
  const stopOf = (cx: number, cy: number): Vec2 => ({ x: grid.worldX(cx, fp.center), y: grid.worldY(cy, fp.center) });
  const boundary = (p: Vec2): number => {
    const dx = p.x - target.pos.x;
    const dy = p.y - target.pos.y;
    const d = Math.sqrt(dx * dx + dy * dy) - targetRadius - unitRadius;
    return d > 0 ? d : 0;
  };
  /** Every cell of the mover's footprint is plain clear ground: no cliff, water, obstacle or impassable cell under it. */
  const footprintClear = (cx: number, cy: number): boolean => {
    const above = fp.radius + (fp.center ? 1 : 0);
    for (let i = cx - fp.radius; i < cx + above; i++) {
      for (let j = cy - fp.radius; j < cy + above; j++) {
        if (!grid.contains(i, j) || grid.type[grid.index(i, j)] !== PATH_CELL_CLEAR) return false;
      }
    }
    return true;
  };
  /** A cell the unit may stand its whole body on: plain clear ground under the footprint, inside the playable extent. */
  const standable = (cx: number, cy: number): boolean => {
    if (!grid.contains(cx, cy) || !grid.inLogical(cx, cy)) return false;
    return grid.type[grid.index(cx, cy)] === PATH_CELL_CLEAR && footprintClear(cx, cy);
  };
  // A pinched goal is given up one cell by `buildPath` (path/queue.ts): the unit would stop a cell short of it, which
  // can fall out of range, so a new stand cell must not be pinched.
  const usable = (cx: number, cy: number): boolean => standable(cx, cy) && grid.pinched[grid.index(cx, cy)] !== 1;
  const reachableFrom = (p: Vec2): boolean => pf.reachable(unit.pos, p, surfaces);
  /** A candidate cell is free of other units' standing and goal claims: `claimGoal` would otherwise shift it (`checkDestination`). */
  const unclaimed = (cx: number, cy: number): boolean => {
    const above = fp.radius + (fp.center ? 1 : 0);
    for (let i = cx - fp.radius; i < cx + above; i++) {
      for (let j = cy - fp.radius; j < cy + above; j++) {
        const c = grid.index(i, j);
        if ((grid.posUnit[c] as number) !== 0 && grid.posUnit[c] !== unit.id) return false;
        if ((grid.goalUnit[c] as number) !== 0 && grid.goalUnit[c] !== unit.id) return false;
      }
    }
    return true;
  };

  // The stock point stays when the stop the pathfinder will make for it is on clear, connected ground and inside the
  // range the ability accepts once the walk rests (the range plus one path cell). A pinched goal makes the path stop
  // one cell early (`buildPath`), so the cell it would stop on must pass the same test; when that parent is pinched
  // too the path keeps the goal and the goal's own stop was just checked.
  const radialCell = goalCellOf(grid, fp, radial.x, radial.y);
  if (standable(radialCell.cx, radialCell.cy) && !underDeck(pf, radial)) {
    const stop = stopOf(radialCell.cx, radialCell.cy);
    if (boundary(stop) <= range + restSlop && reachableFrom(stop)) {
      if (grid.pinched[grid.index(radialCell.cx, radialCell.cy)] !== 1) return radial;
      const back = backOffCell(grid, radialCell, grid.cellX(unit.pos.x), grid.cellY(unit.pos.y));
      // A pinched parent keeps the path on the goal (the goal's own stop was just checked).
      if (back === null || grid.pinched[grid.index(back.cx, back.cy)] === 1) return radial;
      if (standable(back.cx, back.cy)) {
        const backStop = stopOf(back.cx, back.cy);
        if (boundary(backStop) <= range + restSlop && reachableFrom(backStop)) return radial;
      }
      // The walk will end on the back-off cell and it is not usable: find one that is.
    }
  }

  // The nearest stand cell in strict range under the whole footprint, connected to the unit's ground and free of claims.
  const span = Math.ceil((targetRadius + unitRadius + range) / CELL_SIZE) + 2;
  const tcx = grid.cellX(target.pos.x);
  const tcy = grid.cellY(target.pos.y);
  let best: { cell: number; p: Vec2; d2: number } | null = null;
  for (let cy = tcy - span; cy <= tcy + span; cy++) {
    for (let cx = tcx - span; cx <= tcx + span; cx++) {
      if (!usable(cx, cy) || !unclaimed(cx, cy)) continue;
      const p = stopOf(cx, cy);
      if (boundary(p) > range || underDeck(pf, p)) continue;
      const dx = p.x - unit.pos.x;
      const dy = p.y - unit.pos.y;
      const d2 = dx * dx + dy * dy;
      const cell = grid.index(cx, cy);
      if (best !== null && (d2 > best.d2 || (d2 === best.d2 && cell >= best.cell))) continue;
      if (!reachableFrom(p)) continue;
      best = { cell, p, d2 };
    }
  }
  return best === null ? null : best.p;
}

/**
 * The cell `buildPath` gives a pinched goal up to: one step from the goal toward the unit, along the axis the straight
 * walk between the two is dominant in. Null when the unit is on the goal cell (no back-off).
 */
function backOffCell(grid: PathGrid, goal: { cx: number; cy: number }, unitCx: number, unitCy: number): { cx: number; cy: number } | null {
  const dx = goal.cx - unitCx;
  const dy = goal.cy - unitCy;
  if (dx === 0 && dy === 0) return null;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const cx = horizontal ? goal.cx - Math.sign(dx) : goal.cx;
  const cy = horizontal ? goal.cy : goal.cy - Math.sign(dy);
  return grid.contains(cx, cy) ? { cx, cy } : null;
}
