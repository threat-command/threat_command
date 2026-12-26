// createSim: the world plus WP-A's built-in components (the three AI types) and group command handlers.
// Component factories from other work packages (body, physics, weapons ...) are passed in `config.factories`;
// a factory given there replaces the built-in of the same type.

import type { ComponentFactory, SimConfig, World } from '../contracts';
import { aiBasicFactory, aiTransportFactory } from '../ai/basic';
import { registerGroupHandlers } from '../ai/group';
import { aiJetFactory } from '../ai/heli';
import { createWorld } from './world';

export function builtinFactories(): ComponentFactory[] {
  return [aiBasicFactory, aiTransportFactory, aiJetFactory];
}

export function createSim(config: SimConfig): World {
  const given = config.factories ?? [];
  const taken = new Set(given.map((f) => f.type));
  const factories = [...builtinFactories().filter((f) => !taken.has(f.type)), ...given];
  const world = createWorld({ ...config, factories });
  registerGroupHandlers(world);
  return world;
}
