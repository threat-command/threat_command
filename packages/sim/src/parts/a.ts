// Owner: WP-A (economy, commands, production, upgrades, power). Phase 0 wires the stubs; fill the modules named below, not this file's shape.
// Registered services replace the world's phase 0 defaults; `bind` registers command handlers and AI behaviours.

import type { SimContent } from '../contracts';
import { commandsFactories, registerCommands } from '../commands';
import { powerFactories, registerPower } from '../power';
import { productionFactories, registerProduction } from '../production';
import { registerUpgrades, upgradeFactories } from '../upgrades';
import type { PartsFragment } from './index';

export function partsA(_content: SimContent): PartsFragment {
  return {
    factories: [...commandsFactories, ...productionFactories, ...upgradeFactories, ...powerFactories],
    services: {},
    bind(world) {
      registerCommands(world);
      registerProduction(world);
      registerUpgrades(world);
      registerPower(world);
    },
  };
}
