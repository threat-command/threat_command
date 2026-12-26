// What "stacked" means in the 2050 stacking tests (solar.io, 2026-12-12: "Multiple units should not occupy the exact same spot ... when an enemy fires they all get damage at the same time").
// A pair is stacked when the two come to rest closer than their bodies allow, read from their geometry:
//  - in the air (higher than 20 above the ground): closer than the two half-lengths added, about one body width (a Mantis is 40 long, so two must be 40 apart);
//  - on the ground: closer than three quarters of the two half-widths added (a Levy is 10 wide each side: under 15 apart is one standing in another).
import type { SimObject } from '../../src';

export const inAir = (o: SimObject): boolean => o.pos.z > 20;

/** The smallest centre distance two objects may have before they count as stacked. */
export function clearance(a: SimObject, b: SimObject): number {
  if (inAir(a) || inAir(b)) return a.geometry.majorRadius + b.geometry.majorRadius;
  return 0.75 * (a.geometry.minorRadius + b.geometry.minorRadius);
}

export interface StackedPair { a: number; b: number; distance: number; allowed: number }

/** Every pair of `objs` that is stacked, as ids and the distance against the one it should keep. */
export function stackedPairs(objs: readonly SimObject[]): StackedPair[] {
  const out: StackedPair[] = [];
  for (let i = 0; i < objs.length; i++) {
    for (let j = i + 1; j < objs.length; j++) {
      const a = objs[i] as SimObject;
      const b = objs[j] as SimObject;
      const distance = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
      const allowed = clearance(a, b);
      if (distance < allowed) out.push({ a: a.id, b: b.id, distance: Math.round(distance * 10) / 10, allowed });
    }
  }
  return out;
}
