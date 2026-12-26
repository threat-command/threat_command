// Owner: WP-C. The gate on a contained unit's weapons (EA `Object::isAbleToAttack`, Object.cpp:3189): a unit inside a container
// attacks only if its container allows passengers to fire (docs/components/contain.md R34). The combat code asks here.

import type { SimObject, World } from '../contracts';
import type { OpenContainSlot } from './types';

/** True when `obj` may use its weapons now: it is not contained, or its container lets it. */
export function containedMayFire(world: World, obj: SimObject): boolean {
  if (obj.containedBy === null) return true;
  const container = world.get(obj.containedBy);
  const contain = container?.slots.contain as OpenContainSlot | undefined;
  if (contain === undefined) return true; // contained by something without a contain module: nothing to ask
  return contain.passengerMayFire(obj);
}
