// `ai.supplyTruck`, `ai.chinook`, `onCreate.supplyCenter`, `onCreate.supplyWarehouse` (plan 6.7, docs/components/supply-truck.md,
// chinook.md, resource-gathering.md). `parts/b.ts` imports `supplyFactories` and `registerSupply`.

import type { Component, ComponentFactory, World } from '../contracts';
import { aiChinookFactory, landBehaviourFactory } from './chinook';
import { aiSupplyTruckFactory } from './truck';
import { withState } from '../persist/registry';

/** EA `SupplyCenterCreate`: the center joins its owner's resource manager when it is built (`onBuildComplete`, which map and scenario objects also get). */
export const onCreateSupplyCenterFactory: ComponentFactory = {
  type: 'onCreate.supplyCenter',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    const st = {
      /** Registered with its owner's resource manager (so an owner change moves the registration, and an unfinished centre has none to move). */
      joined: false,
    };
    return withState({
      type: 'onCreate.supplyCenter',
      key: 'onCreate.supplyCenter',
      onBuildComplete() {
        st.joined = true;
        ctx.world.services.resources.addCenter(obj.owner, obj);
      },
      onOwnerChanged(_c, from, to) {
        if (!st.joined) return;
        ctx.world.services.resources.removeCenter(from, obj);
        ctx.world.services.resources.addCenter(to, obj);
      },
      onDie() {
        ctx.world.services.resources.removeCenter(obj.owner, obj);
      },
      writeHash() {},
    }, st);
  },
};

/** EA `SupplyWarehouseCreate`: a warehouse is known to every player from the moment it exists. */
export const onCreateSupplyWarehouseFactory: ComponentFactory = {
  type: 'onCreate.supplyWarehouse',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return {
      type: 'onCreate.supplyWarehouse',
      key: 'onCreate.supplyWarehouse',
      onCreate() {
        ctx.world.services.resources.addWarehouse(obj);
      },
      onDie() {
        ctx.world.services.resources.removeWarehouse(obj);
      },
      writeHash() {},
    };
  },
};

export const supplyFactories: readonly ComponentFactory[] = [aiSupplyTruckFactory, aiChinookFactory, onCreateSupplyCenterFactory, onCreateSupplyWarehouseFactory];

/** The `land` behaviour a container waits for before a Chinook's riders leave (docking commands are registered by `ai/dock`). */
export function registerSupply(world: World): void {
  world.registerAiBehaviour('land', landBehaviourFactory);
}
