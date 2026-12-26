// Component registry (plan 5.2). Real (phase 0 kernel); owner: WP-A.

import type { ComponentFactory, ComponentRegistry } from '../contracts';

export function createRegistry(factories: readonly ComponentFactory[] = []): ComponentRegistry {
  // persist: setup - component factories, registered while the world is set up
  const byType = new Map<string, ComponentFactory>();
  const registry: ComponentRegistry = {
    register(factory: ComponentFactory): void {
      if (byType.has(factory.type)) throw new Error(`component type "${factory.type}" is already registered`);
      byType.set(factory.type, factory);
    },
    get: (type) => byType.get(type),
    types: () => [...byType.keys()],
  };
  for (const f of factories) registry.register(f);
  return registry;
}
