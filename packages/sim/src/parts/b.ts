// Owner: WP-B (construction, dozer, docks, supply; replaces the build assistant and resource manager services via `services`). Phase 0 wires the stubs; fill the modules named below, not this file's shape.
// Registered services replace the world's phase 0 defaults; `bind` registers command handlers and AI behaviours.

import type { SimContent } from '../contracts';
import { dockBehaviourFactories, registerDockBehaviours } from '../ai/dock';
import { dozerFactories } from '../ai/dozer';
import { dockFactories, registerDocks } from '../dock';
import { registerSupply, supplyFactories } from '../supply';
import type { PartsFragment } from './index';

export function partsB(_content: SimContent): PartsFragment {
  return {
    factories: [...dozerFactories, ...dockBehaviourFactories, ...dockFactories, ...supplyFactories],
    services: {},
    bind(world) {
      registerDockBehaviours(world);
      registerDocks(world);
      registerSupply(world);
    },
  };
}
