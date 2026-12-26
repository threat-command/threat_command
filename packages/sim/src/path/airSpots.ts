// Holding spots for aircraft (2050 only): the air layer's counterpart of the pathfinder's goal claim (`claimGoal`, which spreads ground units over distinct cells). A ground unit
// ordered to a point already held by another is moved to a free cell next to it; an aircraft flies straight to the point, so a group sent to one place, or a rally point several
// aircraft come out to, left every one of them on the same spot and a shot or a splash then hit them all at once. Here an aircraft asks for a spot near the goal that no other own
// aircraft holds, and takes the nearest free one on a hexagonal lattice around the goal: the first aircraft gets the goal itself, the next ones the ring around it.
//
// A spot is held by an aircraft when it is that aircraft's goal (its locomotion's goal, so one still on its way holds the spot it is flying to) or, with no goal, where it hangs. The
// state is read from the objects each time, so nothing is added to the hash or the save. Zero Hour aircraft are never touched: the 2050 prefix gates it, as in `ai/retaliate.ts`.

import type { SimObject, Vec2, World } from '../contracts';
import { hasStatus } from '../core/status';
import { atan2 } from '../math/dmath';
import type { LocomotionImpl } from '../move/locomotion';

/** How far apart two holding spots are, in body widths (the sum of the two aircraft's half-lengths): with a margin, so an aircraft that settles a few units off its spot is still clear. */
export const SPOT_CLEARANCE = 1.4;
/** Lattice rings searched around the goal before the goal itself is used after all (a crowd of 200 aircraft). */
const MAX_RINGS = 8;
/** How far off a lattice spot an aircraft may hang and still count as holding it (a hover settles a few units off). */
const KEEP_TOLERANCE = 24;
/** Speed, in units per tick, under which an aircraft counts as hanging at its spot rather than flying to one. */
const HOVER_SPEED = 0.3;
const HALF_SQRT3 = Math.sqrt(3) / 2;

/** A 2050 aircraft that players move about (not a missile or an effect): the units whose spots are kept apart. */
export function isHoldingAircraft(o: SimObject): boolean {
  const kinds = o.template.kinds;
  return o.template.id.startsWith('u2050.') && kinds.includes('aircraft') && kinds.includes('selectable');
}

/**
 * How much room the aircraft takes up at its spot: its half-length for one that hovers; a wing cannot hover and holds a spot by circling it (`move/wings.ts`), so its room is the
 * circle it flies, and two jets given spots nearer than two circles would still cross each other's path.
 */
function reach(o: SimObject): number {
  const body = Math.max(o.geometry.majorRadius, o.geometry.minorRadius);
  const def = (o.slots.locomotion as LocomotionImpl | undefined)?.locomotor?.def;
  return def !== undefined && def.appearance === 'wings' ? body + def.circlingRadius : body;
}

const isWing = (o: SimObject): boolean => (o.slots.locomotion as LocomotionImpl | undefined)?.locomotor?.def.appearance === 'wings';

/** Where `o` holds: its locomotion's goal when it has one, else where it hangs. */
function heldSpot(o: SimObject): Vec2 {
  const goal = (o.slots.locomotion as LocomotionImpl | undefined)?.goalPos?.();
  return goal ?? { x: o.pos.x, y: o.pos.y };
}

/** Lattice offsets in units of the spacing, nearest the origin first (ties by angle, then by index), so the same crowd always fills the same spots. */
const LATTICE: readonly { i: number; j: number; x: number; y: number; r2: number; a: number }[] = (() => {
  const out: { i: number; j: number; x: number; y: number; r2: number; a: number }[] = [];
  for (let j = -MAX_RINGS; j <= MAX_RINGS; j++) {
    for (let i = -MAX_RINGS; i <= MAX_RINGS; i++) {
      if (Math.abs(i + j) > MAX_RINGS) continue; // the hexagon of MAX_RINGS rings
      const x = i + j / 2;
      const y = j * HALF_SQRT3;
      out.push({ i, j, x, y, r2: Math.round((x * x + y * y) * 1e6), a: atan2(y, x) });
    }
  }
  return out.sort((p, q) => p.r2 - q.r2 || p.a - q.a || p.j - q.j || p.i - q.i);
})();

/** The spot `unit` should fly to for `goal`: `goal` itself when it is free (or the unit is not a 2050 aircraft), else the nearest free lattice spot around it. */
export function claimAirSpot(world: World, unit: SimObject, goal: Vec2): Vec2 {
  if (!isHoldingAircraft(unit)) return goal;
  const rivals: { at: Vec2; width: number }[] = [];
  for (const o of world.objects()) {
    if (o === unit || o.owner !== unit.owner || o.containedBy !== null || !isHoldingAircraft(o)) continue;
    if (hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')) continue;
    rivals.push({ at: heldSpot(o), width: reach(o) });
  }
  if (rivals.length === 0) return goal;
  const mine = reach(unit);
  const ext = world.map.fullExtent;
  const free = (x: number, y: number, clearance = SPOT_CLEARANCE): boolean => {
    for (const r of rivals) {
      const need = (mine + r.width) * clearance;
      if ((x - r.at.x) * (x - r.at.x) + (y - r.at.y) * (y - r.at.y) < need * need) return false;
    }
    return true;
  };
  const spacing = 2 * mine * SPOT_CLEARANCE;
  // An aircraft that already holds a spot of this point's lattice keeps it, so the order given again (a player clicking the same place twice, a whole group re-ordered) moves
  // nobody. It holds the spot where it hangs (a hover settles a dozen units off the spot it was sent to, and it stays there: the order is to where it already is) or, still
  // flying, the one it is flying to. A wing circles, so where it is says nothing. The place kept is tested only for not overlapping the others (a neighbour hangs a little
  // off its own spot, so the full clearance would fail it).
  const held: Vec2[] = [];
  const tolerance = Math.min(0.4 * spacing, KEEP_TOLERANCE);
  // Only an aircraft that has stopped holds anything: one on its way passes over the spots of every lattice, and an order that stops it first (`holdPosition`) leaves no goal to read.
  const v = unit.slots.physics?.velocity;
  if (v === undefined || v.x * v.x + v.y * v.y <= HOVER_SPEED * HOVER_SPEED) {
    if (!isWing(unit)) held.push({ x: unit.pos.x, y: unit.pos.y });
    const goalNow = (unit.slots.locomotion as LocomotionImpl | undefined)?.goalPos?.();
    if (goalNow !== undefined && goalNow !== null) held.push(goalNow);
  }
  // The crowd fills the lattice nearest the goal first, so a spot it holds is one of the first few: an aircraft hovering far away that happens to lie within the tolerance of some outer
  // lattice spot (an airfield pad 580 from the rally point did, 2026-12-13) holds nothing of this point's, and must fly there.
  const reachable = Math.min(LATTICE.length, 2 * rivals.length + 6);
  for (const h of held) {
    if (h.x < ext.lo.x || h.x > ext.hi.x || h.y < ext.lo.y || h.y > ext.hi.y || !free(h.x, h.y, 1)) continue;
    for (let k = 0; k < reachable; k++) {
      const p = LATTICE[k]!;
      const dx = goal.x + p.x * spacing - h.x;
      const dy = goal.y + p.y * spacing - h.y;
      if (dx * dx + dy * dy <= tolerance * tolerance) return { x: h.x, y: h.y };
    }
  }
  for (const p of LATTICE) {
    const x = goal.x + p.x * spacing;
    const y = goal.y + p.y * spacing;
    if (x < ext.lo.x || x > ext.hi.x || y < ext.lo.y || y > ext.hi.y) continue;
    if (free(x, y)) return { x, y };
  }
  return goal;
}
