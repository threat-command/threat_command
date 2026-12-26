// 2050 target choice by threat (docs/decisions.md, "2050 units fight back", rule A). Wherever a 2050 unit picks a target for itself (idle acquisition, the attack-move scan, the guard
// scan, a re-pick while engaged) it ranks the candidates by tier, then by distance, then by id:
//   tier 0: armed and able to attack the seeker (it has a weapon that can target the seeker);
//   tier 1: armed, but not able to attack the seeker;
//   tier 2: everything else (an unarmed structure, a hauler, a scout without a weapon).
// A seeker that cannot move (a structure, any unit without a locomotion) only considers what one of its weapons can fire on now, minimum range included, so a defence never holds a target it
// cannot shoot while a shootable one is in range. Zero Hour and the test-native ruleset never come here (`is2050`).
import type { SimObject, Target, Vec3, World } from '../contracts';
import { hypot } from '../math/dmath';
import { boundingCircleRadius } from '../spatial/geometry';
import { weaponsOf } from './slots';

export type ThreatTier = 0 | 1 | 2;

/** The 2050 game's units (ids `u2050.*`; the same test the locomotion uses). Every behaviour of this rule set is gated by it, so Zero Hour and the test-native ruleset play as before. */
export const is2050 = (o: SimObject): boolean => o.template.id.startsWith('u2050.');

/** 2050 (rule C): how far a unit closes on a shooter to fight back, and so how far past its weapon's reach it follows one before it lets go. */
export const FIGHT_BACK_CHASE = 60;

const targetOf = (o: SimObject): Target => ({ kind: 'object', id: o.id });

/** How dangerous `candidate` is to `seeker`: 0 armed and able to attack it, 1 armed but unable to, 2 not armed. */
export function threatTier(seeker: SimObject, candidate: SimObject): ThreatTier {
  const weapons = weaponsOf(candidate);
  if (weapons === undefined) return 2;
  if (weapons.chooseFor(targetOf(seeker)) !== null) return 0;
  return weapons.maxRange() > 0 ? 1 : 2;
}

/** A unit that cannot move: a structure, or anything without a locomotion. */
export function cannotMove(seeker: SimObject): boolean {
  return seeker.slots.locomotion === undefined;
}

/** One of the seeker's weapons can fire on `target` from where the seeker stands, minimum range included. */
export function canFireNow(seeker: SimObject, target: SimObject): boolean {
  const weapons = weaponsOf(seeker);
  if (weapons === undefined) return false;
  const slot = weapons.chooseFor(targetOf(target));
  return slot !== null && weapons.inRange(slot, targetOf(target));
}

/**
 * Distance the seeker would have to close to fire on `target`: the gap between the two bounding circles minus the range of the weapon it would use, 0 when already in range (the
 * probe's measure). `null` when no weapon of the seeker can hit the target.
 */
export function closingDistance(seeker: SimObject, target: SimObject): number | null {
  const weapons = weaponsOf(seeker);
  if (weapons === undefined) return null;
  const slot = weapons.chooseFor(targetOf(target));
  if (slot === null) return null;
  const edge = hypot(target.pos.x - seeker.pos.x, target.pos.y - seeker.pos.y) - boundingCircleRadius(seeker.geometry) - boundingCircleRadius(target.geometry);
  return Math.max(0, edge - weapons.rangeOf(slot));
}

/**
 * The best of `candidates` (already sorted by distance, then id: what `Partition.inRange` returns) for a 2050 `seeker`: the first tier 0, else the first tier 1, else the first tier 2. A
 * seeker that cannot move skips what it cannot fire on now. `null` when nothing is left.
 */
export function rankThreat(seeker: SimObject, candidates: readonly SimObject[]): SimObject | null {
  const fixed = cannotMove(seeker);
  let tier1: SimObject | null = null;
  let tier2: SimObject | null = null;
  for (const c of candidates) {
    if (fixed && !canFireNow(seeker, c)) continue;
    const tier = threatTier(seeker, c);
    if (tier === 0) return c;
    if (tier === 1) tier1 ??= c;
    else tier2 ??= c;
  }
  return tier1 ?? tier2;
}

/**
 * A guard's scan: the nearest enemy that passes `filter` within `radius` of `pos` (`partition.closest`, at the cost it always had) for every seeker but a 2050 unit, which lists the
 * candidates and ranks them by threat.
 */
export function scanFor(world: World, seeker: SimObject, pos: Vec3, radius: number, filter: (o: SimObject) => boolean): SimObject | null {
  const partition = world.services.partition;
  return is2050(seeker) ? rankThreat(seeker, partition.inRange(pos, radius, 'center2d', filter)) : partition.closest(pos, radius, 'center2d', filter);
}
