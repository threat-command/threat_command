// EA `ActionManager::canTransferSuppliesAt` (ActionManager.cpp:211-300): whether a supply truck may unload at, or load from,
// a dock. This is a question of legality, not of the dock being busy (`isClearToApproach` is the resource manager's).

import type { SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import type { SupplyTruckImpl } from './truck';

export function canTransferSuppliesAt(world: World, obj: SimObject, dest: SimObject): boolean {
  if (hasStatus(dest.status, 'dying') || hasStatus(dest.status, 'destroyed')) return false;
  if (hasStatus(obj.status, 'underConstruction') || hasStatus(dest.status, 'underConstruction')) return false;
  if (hasStatus(dest.status, 'sold')) return false; // nothing is transferred at a building being sold
  const truck = obj.slots.supplyTruck as SupplyTruckImpl | undefined;
  const dock = dest.slots.dock;
  if (truck === undefined || obj.slots.ai === undefined || dock === undefined) return false;
  if (dock.kind === 'supplyWarehouse') {
    if ((dock.boxesStored?.() ?? 0) === 0 || world.relationship(obj.owner, dest.owner) === 'enemies') return false;
  } else if (dock.kind === 'supplyCenter') {
    // the center must belong to the same player, not merely an ally (you would be funding your allies)
    if (truck.boxes() === 0 || dest.owner !== obj.owner) return false;
  } else {
    return false;
  }
  return truck.isAvailableForSupplying();
}
