// The deck of a 2050 airfield (docs/plans/2050-generals-build.md section 7, slice F2). A Zero Hour airfield lies on the ground, so an aircraft parked on it stands at terrain height.
// A 2050 airfield's model has a deck standing above its own origin, and the aircraft must rest on top of it: `ParkingDef.deckHeight` (written only by 2050 data) is that height. The deck is
// a flat plane at the airfield's own height plus `deckHeight` over the airfield's footprint. `parkingPlace` puts every point of the airfield's geometry on that plane, and the physics of
// an aircraft (`move/physics.ts`) takes the plane for the ground while the aircraft is over the footprint at or near the plane's height, so it neither sinks through the deck nor is
// reported as flying while it stands on it. An airfield with no `deckHeight` (every Zero Hour airfield) has no deck: nothing here answers for it.
// The snapshot flag "airborne", which the client draws the aircraft by, comes from the same physics, so the picture and the sim agree on where the aircraft stands.

import type { SimObject, World } from '../contracts';
import { standHeight } from '../bridge/stand';
import { hasStatus } from '../core/status';
import { cos, sin } from '../math/dmath';

/** An aircraft over the deck up to this far below its plane is taken to stand on it (a landing that touches down a hair low must not pass under the deck). */
export const DECK_CATCH = 5;

/** The height of `airfield`'s deck plane, or null when it has none. */
export function deckPlane(airfield: SimObject): number | null {
  const h = airfield.template.parking?.deckHeight;
  return h === undefined ? null : airfield.pos.z + h;
}

/** Whether (x, y) lies over the footprint of `airfield` (a box of the airfield's own radii, turned by its heading). */
export function overDeck(airfield: SimObject, x: number, y: number): boolean {
  const dx = x - airfield.pos.x;
  const dy = y - airfield.pos.y;
  const c = cos(airfield.yaw);
  const s = sin(airfield.yaw);
  const g = airfield.geometry;
  return Math.abs(dx * c + dy * s) <= g.majorRadius && Math.abs(-dx * s + dy * c) <= g.minorRadius;
}

/** The deck plane of `airfield` under `obj`, or null: no deck, `obj` is not over it, or it is more than `DECK_CATCH` below the plane. */
export function deckUnder(airfield: SimObject, obj: SimObject): number | null {
  const plane = deckPlane(airfield);
  if (plane === null || obj.pos.z < plane - DECK_CATCH || !overDeck(airfield, obj.pos.x, obj.pos.y)) return null;
  return plane;
}

/**
 * The deck an aircraft stands on: the one of the airfield that produced it (an aircraft that goes to another airfield takes that one as its producer), while that airfield stands.
 * Null for everything with no such airfield: every Zero Hour aircraft, and every 2050 aircraft that is away from its field.
 */
export function deckSurface(world: World, obj: SimObject): number | null {
  const id = obj.producer;
  if (id === null || id === 0) return null;
  const airfield = world.get(id);
  if (airfield === undefined || airfield.template.parking?.deckHeight === undefined) return null;
  if (hasStatus(airfield.status, 'destroyed') || hasStatus(airfield.status, 'dying')) return null;
  return deckUnder(airfield, obj);
}

/** The height `obj` rests at where the ground (terrain or bridge deck) is `ground`: the deck it is over when that stands higher, else `ground`. Only an aircraft can be over a deck. */
export function restHeight(world: World, obj: SimObject, ground: number): number {
  if (!obj.template.kinds.includes('aircraft')) return ground;
  const deck = deckSurface(world, obj);
  return deck !== null && deck > ground ? deck : ground;
}

/** An aircraft this far above its deck plane or less is standing or rolling on it; any higher it is flying (a climb-out, a landing approach, a hover). */
const DECK_STANDING = 0.5;

/**
 * The deck is going (the airfield was sold or removed: `World.destroy`; its destruction kills the aircraft on it first): every aircraft that stands or rolls on it comes down to the
 * ground under it at once, with its vertical speed cleared, and its physics is woken. `deckSurface` is null from then on, so it is an ordinary grounded aircraft: it can take off
 * from the ground and go to another airfield. (Left to fall, a parked aircraft would take about 25 ticks, but one that is taxiing is held at a terminal speed of 0.14 a tick by the
 * taxi friction and would hang over the ground for seconds, and a resting aircraft's physics sleeps, so without a wake it would hang at deck height for good.) An aircraft above the
 * deck, flying, is left to the flight logic: it never rests on the missing deck. Call it while the airfield object is still in the world.
 */
export function dropDeck(world: World, airfield: SimObject): void {
  const plane = deckPlane(airfield);
  if (plane === null) return;
  for (const o of world.objects()) {
    const physics = o.components.find((c) => c.type === 'physics');
    if (o.producer !== airfield.id || physics === undefined || o.slots.physics === undefined || !o.template.kinds.includes('aircraft')) continue;
    if (deckUnder(airfield, o) === null) continue;
    if (o.pos.z <= plane + DECK_STANDING) {
      o.pos.z = standHeight(world.services.terrain, o.pos.x, o.pos.y, o.pathLayer);
      o.slots.physics.velocity.z = 0;
    }
    world.wake(o, physics);
  }
}
