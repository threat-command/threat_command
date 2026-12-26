// EA `PartitionManager::findPositionAround` and `tryPosition` (PartitionManager.cpp:3709-3961), docs/components/find-position.md.
// Returns a position in the ring [minRadius, maxRadius] around `center` that passes the options' checks, or null.
//
// The search walks rings 5 units apart from `minRadius` out to `maxRadius`. On each ring it tries the start angle, then
// alternately one angle step to the left and to the right of it, until half the circle's worth of samples are done on each
// side. A sample is rejected on a height jump over `maxZDelta`, a cliff or impassable cell, water (unless the surfaces say
// otherwise), overlap with any object (a probe sphere of radius 5), or an unreachable position for `pathableFrom`.
// Angle spacing, sample counts and positions use float32 arithmetic as the C++ does (`Real` is a float).

import type { FindPositionOptions, Geometry, SimObject, Surface, Vec3, World } from '../contracts';
import { boundingSphereRadius } from './geometry';
import { PATH_CELL_CLEAR, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_TYPE_MASK } from '../contracts';
import { geomCollides } from '../construction/geom';
import { cellTypeAt, groundHeight, pathfinderOf, terrainOf } from '../construction/queries';
import { hasStatus } from '../core/status';
import { cos, sin } from '../move/trig';

const f = Math.fround;
const TWO_PI = f(2 * Math.PI);
/** Distance between rings (`ringSpacing`, PartitionManager.cpp:3877). */
export const RING_SPACING = 5;
/** Radius of the probe sphere tried at each sample (`GEOMETRY_SPHERE` 5, PartitionManager.cpp:3791). */
export const PROBE_RADIUS = 5;

const PROBE = { shape: 'sphere', majorRadius: PROBE_RADIUS, minorRadius: PROBE_RADIUS, height: PROBE_RADIUS } as const;

/** Objects a probe at (x, y) overlaps: not destroyed, not contained, with collisions on. */
function overlapsAnything(world: World, x: number, y: number, ignore: number, source: SimObject | undefined, probe: Geometry = PROBE): boolean {
  const near = world.services.partition.inRange({ x, y, z: 0 }, boundingSphereRadius(probe), 'boundingCircle2d', (o) => o.id !== ignore && o !== source);
  for (const o of near) {
    if (hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'noCollisions') || o.containedBy !== null) continue;
    if (geomCollides(x, y, probe, 0, o.pos.x, o.pos.y, o.geometry, o.yaw)) return true;
  }
  return false;
}

function tryPosition(world: World, center: Vec3, dist: number, angle: number, opts: FindPositionOptions, maxZDelta: number): Vec3 | null {
  const surfaces: readonly Surface[] = opts.surfaces ?? ['ground'];
  const x = f(f(dist * cos(angle)) + center.x);
  const y = f(f(dist * sin(angle)) + center.y);
  const z = groundHeight(world, x, y);
  if (Math.abs(z - center.z) > maxZDelta) return null;

  const cell = cellTypeAt(world, x, y);
  const wantsWater = surfaces.includes('water') && !surfaces.includes('ground');
  const ignoresTerrain = surfaces.includes('air');
  if (!ignoresTerrain) {
    if (cell === PATH_CELL_CLIFF || cell === PATH_CELL_IMPASSABLE) return null; // isCliffCell; impassable (PartitionManager.cpp:3743-3757)
    if (cell === null && pathfinderOf(world) !== null) return null; // off the grid: EA has no cell there
    if (opts.clearCellsOnly === true && cell !== null && (cell & PATH_CELL_TYPE_MASK) !== PATH_CELL_CLEAR) return null; // 2050: a ground unit is set down on plain ground only
    const underwater = terrainOf(world)?.isUnderWater(x, y) ?? false;
    if (wantsWater ? !underwater : underwater && !surfaces.includes('water')) return null;
  }
  if (opts.noObjectOverlap !== false && overlapsAnything(world, x, y, opts.ignore ?? 0, opts.pathableFrom, opts.probe)) return null;
  if (opts.avoid !== undefined) {
    for (const a of opts.avoid) if ((x - a.x) * (x - a.x) + (y - a.y) * (y - a.y) < a.reach * a.reach) return null;
  }

  const from = opts.pathableFrom;
  if (from !== undefined) {
    const pf = pathfinderOf(world);
    if (pf !== null && from.slots.ai !== undefined && !pf.reachable({ x: from.pos.x, y: from.pos.y }, { x, y }, surfaces)) return null;
    if (pf !== null && opts.arriveWithin !== undefined) {
      const to = pf.adjustDestination(from, { x, y });
      if ((to.x - x) * (to.x - x) + (to.y - y) * (to.y - y) > opts.arriveWithin * opts.arriveWithin) return null;
    }
  }
  return { x, y, z };
}

/**
 * `maxZDelta` is not part of the contract's options; the callers that need it (dozer approach: 10) pass it through the
 * second form below. The default, like EA's, is "any height difference".
 */
export function findPositionAround(world: World, center: Vec3, opts: FindPositionOptions): Vec3 | null {
  return findPositionAroundZ(world, center, opts, 1e10);
}

/** `findPositionAround` with EA's `maxZDelta` option. */
export function findPositionAroundZ(world: World, center: Vec3, opts: FindPositionOptions, maxZDelta: number): Vec3 | null {
  const ext = world.map.fullExtent;
  // A goal off the map is a scripted setup: use the center as it is (PartitionManager.cpp:3900).
  if (center.x < ext.lo.x || center.x > ext.hi.x || center.y < ext.lo.y || center.y > ext.hi.y) return { x: center.x, y: center.y, z: center.z };

  const start = opts.startAngle === undefined || opts.startAngle === 'random' ? f(world.rng.real(0, TWO_PI)) : f(opts.startAngle);
  for (let dist = opts.minRadius; dist <= opts.maxRadius; dist = f(dist + RING_SPACING)) {
    // More samples on larger rings, so the arc between neighbours stays about the same.
    const angleSpacing = dist === opts.minRadius ? TWO_PI : f(f(RING_SPACING / f(dist + 1)) * f(TWO_PI / 6));
    const samples = Math.ceil(f(f(TWO_PI / angleSpacing) / 2));
    for (let i = 0; i < samples; i++) {
      const left = tryPosition(world, center, dist, f(start + f(angleSpacing * i)), opts, maxZDelta);
      if (left !== null) return left;
      if (i !== 0) {
        const right = tryPosition(world, center, dist, f(start - f(angleSpacing * i)), opts, maxZDelta);
        if (right !== null) return right;
      }
    }
  }
  return null;
}

