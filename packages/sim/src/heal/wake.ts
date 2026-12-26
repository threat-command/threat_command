// Owner: WP-C. Shared by the healing modules. EA `setWakeFrame(UPDATE_SLEEP(n))` SETS the next update (later or earlier than
// the current one); `World.wake` and `wakeIn` only ever bring it forward, so a module that re-arms its timer writes the slot itself.

import type { Component, SimObject, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { bodyOf } from '../combat/slots';
import { hasStatus } from '../core/status';

/** Sets the component's next update to `ticks` from now (>= 1), replacing any earlier schedule. */
export function setWake(world: World, obj: SimObject, component: Component, ticks: number): void {
  const i = obj.components.indexOf(component);
  if (i >= 0) obj.nextCallTick[i] = world.tick + ticks;
}

/** Puts the component to sleep until something wakes it. */
export function sleepForever(obj: SimObject, component: Component): void {
  const i = obj.components.indexOf(component);
  if (i >= 0) obj.nextCallTick[i] = SLEEP_FOREVER;
}

/** EA `isEffectivelyDead`: dying, destroyed, or out of health. */
export function effectivelyDead(obj: SimObject): boolean {
  const body = bodyOf(obj);
  return (body !== undefined && body.kind !== 'inactive' && body.health <= 0) || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed');
}

/** `isAnyKindOf(required)` (an empty list is "every kind") and not `isAnyKindOf(forbidden)`. */
export function kindsAllow(obj: SimObject, required: readonly string[], forbidden: readonly string[]): boolean {
  const kinds = obj.template.kinds;
  if (required.length > 0 && !required.some((k) => kinds.includes(k))) return false;
  return !forbidden.some((k) => kinds.includes(k));
}
