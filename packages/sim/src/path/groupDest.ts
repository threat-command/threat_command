// Group destinations (plan 7.6; EA `AIGroup::groupMoveToPosition` + `computeIndividualDestination`).
//
// A group move gives every member its own destination around the clicked point:
//  1. the members are ordered nearest-to-goal first (ties by id), so the units that arrive first get the best cells;
//  2. the group "centre" is the position of the first (nearest) member;
//  3. each member keeps its offset from that centre, capped at 6 times its bounding radius, around the goal;
//  4. the offset destination is adjusted outward in EA's square spiral to a cell the member may claim (not
//     another unit's goal, not a cliff or obstacle, reachable), tightened toward the goal, and claimed.
// Claiming the goal footprint is what keeps two members from picking the same cell.
//
// Not ported (deferred, plan 7.8): formations that keep relative offsets en route, `tighten`, scatter, waypoint
// queues, and EA's convoy columns for large vehicle groups (`friend_moveVehicleToPos`).

import type { SimObject, Vec2 } from '../contracts';
import { boundingCircleRadius } from './goalCells';
import type { PathfinderImpl } from './queue';

/** Longest offset from the group centre, in bounding radii (EA `computeIndividualDestination`). */
export const GROUP_OFFSET_RADII = 6;

export interface GroupOrder {
  obj: SimObject;
  /** The claimed destination (world position of the goal cell). */
  dest: Vec2;
}

/**
 * Plans and claims destinations for `units` heading to `goal`. Units that cannot move on the ground are
 * skipped by the caller. Returns the orders in the order they were assigned.
 */
export function planGroupDestinations(pf: PathfinderImpl, units: readonly SimObject[], goal: Vec2): GroupOrder[] {
  const sorted = [...units].sort((a, b) => {
    const da = (a.pos.x - goal.x) * (a.pos.x - goal.x) + (a.pos.y - goal.y) * (a.pos.y - goal.y);
    const db = (b.pos.x - goal.x) * (b.pos.x - goal.x) + (b.pos.y - goal.y) * (b.pos.y - goal.y);
    return da !== db ? da - db : a.id - b.id;
  });
  for (const u of sorted) pf.releaseGoal(u);
  const out: GroupOrder[] = [];
  if (sorted.length === 0) return out;
  const centre = { x: (sorted[0] as SimObject).pos.x, y: (sorted[0] as SimObject).pos.y };
  for (const u of sorted) {
    let vx = u.pos.x - centre.x;
    let vy = u.pos.y - centre.y;
    let length = Math.sqrt(vx * vx + vy * vy);
    const cap = GROUP_OFFSET_RADII * boundingCircleRadius(u.geometry);
    if (length > cap) length = cap;
    const norm = Math.sqrt(vx * vx + vy * vy);
    if (norm > 0) {
      vx = (vx / norm) * length;
      vy = (vy / norm) * length;
    } else {
      vx = 0;
      vy = 0;
    }
    const dest = pf.claimGoalNear(u, { x: goal.x + vx, y: goal.y + vy }, goal);
    out.push({ obj: u, dest });
  }
  return out;
}
