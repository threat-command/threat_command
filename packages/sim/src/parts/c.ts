// Owner: WP-C (OCL runtime, containers, crates, healing; replaces the `ocl` service via `services`). Phase 0 wires the stubs; fill the modules named below, not this file's shape.
// Registered services replace the world's phase 0 defaults; `bind` registers command handlers and AI behaviours.

import type { SimContent } from '../contracts';
import { containFactories, registerContain } from '../contain';
import { crateFactories, registerCrates } from '../crates';
import { oclFactories } from '../ocl';
import { healFactories, registerHeal } from '../heal';
import type { PartsFragment } from './index';

export function partsC(_content: SimContent): PartsFragment {
  return {
    factories: [...oclFactories, ...containFactories, ...crateFactories, ...healFactories],
    services: {},
    bind(world) {
      registerContain(world);
      registerCrates(world);
      registerHeal(world);
    },
  };
}
