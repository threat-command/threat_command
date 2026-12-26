// Owner: WP-A. The WP-A-internal views of the `production` and `productionExit.*` slots: the contract types
// (`ProductionSlot`, `ExitSlot`) plus the few queries the command layer and the exits need. Types and tiny guards
// only, so `commands/` and `production/` can both import it without a cycle.

import type { ExitSlot, ProductionSlot, SimObject, Vec3 } from '../contracts';

/** Door index meaning "this exit needs no door" (EA `DOOR_NONE_NEEDED`). `reserveDoor` returns `null` for EA's `DOOR_NONE_AVAILABLE`. */
export const DOOR_NONE_NEEDED = -1;
/** Doors a production module animates (EA `DOOR_COUNT_MAX`). */
export const DOOR_COUNT_MAX = 4;

export interface ProductionRuntime extends ProductionSlot {
  /** `MaxQueueEntries`. */
  readonly maxQueue: number;
  isUpgradeQueued(upgrade: string): boolean;
  /** Entries of unit type `template` in the queue (EA `countUnitTypeInQueue`). */
  countUnitInQueue(template: string): number;
}

export interface ExitRuntime extends ExitSlot {
  /** World position a new unit is created at (EA `unitCreatePoint` through the producer's transform, on the ground). */
  createPoint(): Vec3;
}

export function productionOf(obj: SimObject): ProductionRuntime | undefined {
  const slot = obj.slots.production as ProductionRuntime | undefined;
  return slot !== undefined && 'maxQueue' in slot ? slot : undefined;
}

export function exitOf(obj: SimObject): ExitRuntime | undefined {
  const slot = obj.slots.exit as ExitRuntime | undefined;
  return slot !== undefined && 'createPoint' in slot ? slot : undefined;
}
