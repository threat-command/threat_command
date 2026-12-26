// Group commands (plan 5.4, 7.6; EA `AIGroup.cpp`). A multi-object order is dispatched to the units nearest the goal
// first, ties broken by id, so goal cells are claimed outward from the goal in a reproducible order (the
// pathfinder's `claimGoal` spreads them; the shared-path optimisation is WP-B's). Order of issue is the only
// thing the group layer decides.

import type { Command, ObjectId, SimObject, Vec2, World } from '../contracts';
import { PATROL_POINT_LIMIT } from '../contracts';
import { actionButton } from '../commands/availability';
import { hasBit } from '../core/status';
import { boundingCircleRadius } from '../spatial/geometry';
import { dist2dSq } from '../math/vec';
import { disabledBit } from '@threat-command/packs/sim';

/** The command's objects that are still alive, nearest to `to` first (ties by id). */
export function sortedByDistance(world: World, ids: readonly ObjectId[], to: Vec2): SimObject[] {
  const objs: SimObject[] = [];
  for (const id of ids) {
    const o = world.get(id);
    if (o !== undefined) objs.push(o);
  }
  return objs.sort((a, b) => {
    const da = dist2dSq(a.pos.x, a.pos.y, to.x, to.y);
    const db = dist2dSq(b.pos.x, b.pos.y, to.x, to.y);
    return da !== db ? da - db : a.id - b.id;
  });
}

/**
 * EA `AIGroup::groupScatter` (AIGroup.cpp:1762). The centre is the mean position of the members that are not held and have an AI (EA `getMinMaxAndCenter`). Each
 * member that is not held, not immobile and has an AI moves to a point four bounding-circle radii further from the centre, the farthest member first. A scatter
 * is a plain order: it clears the queue of each unit it moves.
 */
function scatterGroup(world: World, ids: readonly ObjectId[]): void {
  const members: SimObject[] = [];
  for (const id of ids) {
    const o = world.get(id);
    if (o !== undefined) members.push(o);
  }
  const heldUnit = (o: SimObject): boolean => hasBit(o.disabled, disabledBit('held'));
  let cx = 0;
  let cy = 0;
  let count = 0;
  for (const o of members) {
    if (heldUnit(o) || o.slots.ai === undefined) continue; // EA: a held occupant does not count, nor does a unit without AI
    cx += o.pos.x;
    cy += o.pos.y;
    count++;
  }
  if (count === 0) return;
  cx /= count;
  cy /= count;
  // EA: sorted far to near from the centre (`ITER_SORTED_FAR_TO_NEAR`); ties by id, so the order is reproducible
  const movers = members
    .filter((o) => !heldUnit(o) && !o.template.kinds.includes('immobile') && o.slots.ai !== undefined)
    .sort((a, b) => {
      const da = dist2dSq(a.pos.x, a.pos.y, cx, cy);
      const db = dist2dSq(b.pos.x, b.pos.y, cx, cy);
      return da !== db ? db - da : a.id - b.id;
    });
  let centreX = cx;
  for (const o of movers) {
    centreX -= 0.01; // EA `center.x -= 0.01f` before each unit: units standing on the centre do not all pick the same way
    const dx = o.pos.x - centreX;
    const dy = o.pos.y - cy;
    const len = Math.sqrt(dx * dx + dy * dy);
    const reach = 4 * boundingCircleRadius(o.geometry);
    const to: Vec2 = { x: o.pos.x + (len > 0 ? (dx / len) * reach : 0), y: o.pos.y + (len > 0 ? (dy / len) * reach : 0) };
    o.slots.ai?.clearQueue?.();
    o.slots.ai?.moveTo(to);
  }
}

export function registerGroupHandlers(world: World): void {
  // A Shift order (`queue: true`) joins the unit's queue; a plain one clears it first (EA `doMoveTo`).
  world.registerCommandHandler('move', (w: World, c: Command) => {
    if (c.type !== 'move') return;
    for (const o of sortedByDistance(w, c.objects, c.to)) {
      if (c.queue === true) o.slots.ai?.queueOrder?.({ kind: 'move', to: c.to });
      else {
        o.slots.ai?.clearQueue?.();
        o.slots.ai?.moveTo(c.to);
      }
    }
  });
  world.registerCommandHandler('attackMove', (w: World, c: Command) => {
    if (c.type !== 'attackMove') return;
    for (const o of sortedByDistance(w, c.objects, c.to)) {
      if (c.queue === true) o.slots.ai?.queueOrder?.({ kind: 'attackMove', to: c.to });
      else {
        o.slots.ai?.clearQueue?.();
        o.slots.ai?.attackMove(c.to);
      }
    }
  });
  world.registerCommandHandler('patrol', (w: World, c: Command) => {
    if (c.type !== 'patrol') return;
    const points = c.points.slice(0, PATROL_POINT_LIMIT);
    const first = points[0];
    if (first === undefined) return;
    for (const o of sortedByDistance(w, c.objects, first)) o.slots.ai?.patrol?.(points);
  });
  world.registerCommandHandler('scatter', (w: World, c: Command) => {
    if (c.type === 'scatter') scatterGroup(w, c.objects);
  });
  world.registerCommandHandler('guardPosition', (w: World, c: Command) => {
    if (c.type !== 'guardPosition') return;
    for (const o of sortedByDistance(w, c.objects, c.at)) o.slots.ai?.guardPosition(c.at, c.mode);
  });
  world.registerCommandHandler('guardZone', (w: World, c: Command) => {
    if (c.type !== 'guardZone' || !(c.radius > 0)) return;
    // only an object whose command set carries a Guard Area button (the content's rule for a military unit) takes the order; the rest of a mixed selection ignores it
    for (const o of sortedByDistance(w, c.objects, c.at)) if (actionButton(w, o, 'guardZone') !== undefined) o.slots.ai?.guardZone?.(c.at, c.radius);
  });
}
