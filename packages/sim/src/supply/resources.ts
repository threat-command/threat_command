// EA `ResourceGatheringManager` (ResourceGatheringManager.cpp; plan 3.5, 6.7, docs/components/resource-gathering.md).
// It knows the map's supply warehouses (registered once, for every player) and each player's supply centers, and answers the two
// questions a truck asks: the best warehouse to load at and the best center to unload at. "Best" is the lowest squared 3D distance
// between the truck's and the dock's centers among docks that accept it; a dock the player sent the truck to wins when it is usable.

import type { HashWriter, ObjectId, PlayerIndex, ResourceManager, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { canTransferSuppliesAt } from './transfer';
import type { SupplyTruckImpl } from './truck';
import { withState } from '../persist/registry';

const NEVER = Number.POSITIVE_INFINITY;

/** `computeRelativeCost`: infinity for a dock the truck cannot use now, else the squared 3D distance (a smaller number is a better dock). */
function cost(world: World, truck: SimObject, dest: SimObject): { cost: number; dist2: number } {
  if (!canTransferSuppliesAt(world, truck, dest)) return { cost: NEVER, dist2: NEVER };
  if (!(dest.slots.dock?.isClearToApproach(truck) ?? false)) return { cost: NEVER, dist2: NEVER };
  const dx = dest.pos.x - truck.pos.x;
  const dy = dest.pos.y - truck.pos.y;
  const dz = dest.pos.z - truck.pos.z;
  const d2 = dx * dx + dy * dy + dz * dz;
  return { cost: d2, dist2: d2 };
}

export function createResourceManager(world: World): ResourceManager {
  const st = {
    /** Warehouses are global (registered with every player's manager in EA, so one list serves all). */
    warehouses: [] as ObjectId[],
    centers: new Map<PlayerIndex, ObjectId[]>(),
  };

  const listOf = (p: PlayerIndex): ObjectId[] => {
    let l = st.centers.get(p);
    if (l === undefined) {
      l = [];
      st.centers.set(p, l);
    }
    return l;
  };
  const alive = (id: ObjectId): SimObject | undefined => {
    const o = world.get(id);
    return o === undefined || hasStatus(o.status, 'destroyed') ? undefined : o;
  };

  return withState({
    addWarehouse(o): void {
      st.warehouses.push(o.id);
    },
    removeWarehouse(o): void {
      st.warehouses = st.warehouses.filter((id) => id !== o.id);
    },
    addCenter(p, o): void {
      listOf(p).push(o.id);
    },
    removeCenter(p, o): void {
      st.centers.set(p, listOf(p).filter((id) => id !== o.id));
    },

    bestWarehouse(truck): SimObject | null {
      const slot = truck.slots?.supplyTruck as SupplyTruckImpl | undefined;
      if (slot === undefined || truck.slots.ai === undefined) return null; // only something with a supply truck AI asks
      // a dock the player chose wins if it is a usable warehouse
      if (slot.preferredDock !== null) {
        const preferred = alive(slot.preferredDock);
        if (preferred?.slots.dock?.kind === 'supplyWarehouse' && cost(world, truck, preferred).cost !== NEVER) return preferred;
      }
      const scan = slot.warehouseScanDistance();
      const maxDist2 = scan * scan;
      let best: SimObject | null = null;
      let bestCost = NEVER;
      st.warehouses = st.warehouses.filter((id) => alive(id) !== undefined);
      for (const id of st.warehouses) {
        const w = alive(id) as SimObject;
        const c = cost(world, truck, w);
        if (c.cost < bestCost && c.dist2 < maxDist2) {
          best = w;
          bestCost = c.cost;
        }
      }
      return best;
    },

    bestCenter(truck): SimObject | null {
      const slot = truck.slots?.supplyTruck as SupplyTruckImpl | undefined;
      if (slot === undefined || truck.slots.ai === undefined) return null;
      if (slot.preferredDock !== null) {
        const preferred = alive(slot.preferredDock);
        if (preferred?.slots.dock?.kind === 'supplyCenter' && cost(world, truck, preferred).cost !== NEVER) return preferred;
      }
      const list = listOf(truck.owner).filter((id) => alive(id) !== undefined);
      st.centers.set(truck.owner, list);
      let best: SimObject | null = null;
      let bestCost = NEVER;
      for (const id of list) {
        const c = alive(id) as SimObject;
        const k = cost(world, truck, c).cost;
        if (k < bestCost) {
          best = c;
          bestCost = k;
        }
      }
      return best;
    },

    writeHash(h: HashWriter): void {
      if (st.warehouses.length === 0 && [...st.centers.values()].every((l) => l.length === 0)) return; // an empty manager hashes as nothing, as the phase 0 stub did
      h.u32(st.warehouses.length);
      for (const id of st.warehouses) h.u32(id);
      const players = [...st.centers.keys()].sort((a, b) => a - b);
      h.u32(players.length);
      for (const p of players) {
        const list = st.centers.get(p) as ObjectId[];
        h.u32(p);
        h.u32(list.length);
        for (const id of list) h.u32(id);
      }
    },
  }, st);
}

