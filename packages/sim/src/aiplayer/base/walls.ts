// Wall segments of the 2050 skirmish AI (docs/components/skirmish-ai.md, build-order key `walls`). A player lays a wall (Argent's segment, Kiln's, the Fray tank trap) with the builder's ordinary
// `build` command, one segment per order, so the AI does the same: a priority entry per segment, built by the planner like a front defence. Only the spot is new.
//
// Where: on the circle of the front defences (the base radius plus `baseDefenseExtraDistance` from the centre, towards the Center path or, with no path, the enemy), but NOT at the front
// itself. The defences fan out from the path's direction, and the base's own army, harvesters and builders use that direction to leave. The segments go to the left and right of it, first beside
// the defences' fan, each side a short row of touching segments turned along the circle, so a few pieces stand there as a screen and nothing is closed. A spot is rejected when
//   - it is not legal to build there (terrain, an overlap);
//   - it is within `WALL_PATH_CLEARANCE` of the base's own approach: the line from the base centre to each of its paths (Center, Flank, Backdoor) and the paths themselves;
//   - it is within `WALL_DOCK_CLEARANCE` of a supply source or one of the side's supply centres (where its harvesters go);
//   - another wall entry of the template already stands on it.
// Pure of state: the caller says which spots are taken, the segment number is the first free spot in the order left, right, left, right, outward from the front. No random draw.

import type { TemplateDef, Vec2 } from '../../contracts';
import { PI, atan2, cos, sin } from '../../math/dmath';
import { boundingCircleRadius } from '../../spatial/geometry';
import { isAlive } from '../objects';
import type { AiPlayer } from '../player';
import { closestOnPath, walkPath } from '../world';

/** The first segment stands this many radians from the direction of the front, so it is beside the defences and not on the way out. */
export const WALL_START_ANGLE = 0.45;
/** Segments sit this many of their own bounding radii apart along the circle (2 is touching). */
const WALL_SPACING_RADII = 2.2;
/** No segment beyond this angle from the front (a quarter turn). */
const WALL_MAX_ANGLE = PI / 2;
/** A segment is at least this far from the base's own paths (world units). */
export const WALL_PATH_CLEARANCE = 120;
/** And this far from a supply centre or a supply source of the side. */
export const WALL_DOCK_CLEARANCE = 160;

const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** Squared distance from `p` to the segment `a`-`b`. */
function segmentDist2(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist2(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dist2(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** The base's own approaches as polylines: from the centre to where each of its paths starts, then along the path. */
function approaches(ai: AiPlayer, center: Vec2, startIndex: number): Vec2[][] {
  const out: Vec2[][] = [];
  for (const base of ['Center', 'Flank', 'Backdoor']) {
    const label = `${base}${startIndex + 1}`;
    const first = closestOnPath(ai.w, label, center);
    if (first === undefined) continue;
    out.push([{ x: center.x, y: center.y }, ...walkPath(ai.w, first)]);
  }
  return out;
}

/**
 * The next free wall spot, or null when none is left within a quarter turn of the front. `taken` are the spots of the wall entries that already exist (pending or built).
 */
export function wallSpot(ai: AiPlayer, center: Vec2, radius: number, startIndex: number, template: TemplateDef, taken: readonly Vec2[]): { pos: Vec2; yaw: number } | null {
  // the direction of the front, as the base defences take it: the Center path's nearest waypoint, else the enemy's structures
  let goal: Vec2 = { x: center.x, y: center.y };
  const way = closestOnPath(ai.w, `Center${startIndex + 1}`, goal);
  if (way !== undefined) goal = { x: way.pos.x, y: way.pos.y };
  else {
    const c = ai.enemy.structureCenter(ai.enemy.current());
    if (c === null) return null;
    goal = c;
  }
  let ox = goal.x - center.x;
  let oy = goal.y - center.y;
  const len = Math.sqrt(ox * ox + oy * oy);
  if (len === 0) return null;
  ox /= len;
  oy /= len;
  const distance = radius + ai.gd.baseDefenseExtraDistance;
  const step = (2 * PI * (boundingCircleRadius(template.geometry) * WALL_SPACING_RADII)) / (2 * PI * distance);
  const paths = approaches(ai, center, startIndex);
  // where its harvesters go: the supply sources (neutral docks) and its own supply centres
  const docks = ai.w.objects().filter((o) => isAlive(o) && (o.template.kinds.includes('supplySource') || (o.owner === ai.player && (o.template.kinds.includes('cashGenerator') || o.template.kinds.includes('fsSupplyCenter') || o.template.components.some((c) => c.type === 'dock.supplyCenter')))));
  const pathClear = WALL_PATH_CLEARANCE * WALL_PATH_CLEARANCE;
  const dockClear = WALL_DOCK_CLEARANCE * WALL_DOCK_CLEARANCE;
  for (let j = 0; ; j++) {
    const angle = (j % 2 === 0 ? 1 : -1) * (WALL_START_ANGLE + (j >> 1) * step);
    if (Math.abs(angle) > WALL_MAX_ANGLE) return null;
    const s = sin(angle);
    const c = cos(angle);
    const pos = { x: center.x + (ox * c - oy * s) * distance, y: center.y + (oy * c + ox * s) * distance };
    if (taken.some((t) => dist2(t, pos) < 1)) continue;
    if (paths.some((poly) => poly.some((p, i) => dist2(p, pos) < pathClear || (i > 0 && segmentDist2(pos, poly[i - 1] as Vec2, p) < pathClear)))) continue;
    if (docks.some((d) => dist2(d.pos, pos) < dockClear)) continue;
    // turned along the circle: the segment's long side lies across the radial direction at this spot (a box's major radius runs along its facing; a template whose minor side is the longer one is turned a quarter back)
    const g = template.geometry;
    const yaw = atan2(pos.y - center.y, pos.x - center.x) + (g.shape === 'box' && g.minorRadius > g.majorRadius ? 0 : PI / 2);
    if (ai.w.queries.isLegalToBuild(null, template.id, pos, yaw, ['terrain', 'noOverlap']) !== 'ok') continue;
    return { pos, yaw };
  }
}
