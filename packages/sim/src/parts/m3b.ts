// Milestone 3b parts: bridges (the bridge, tower and scaffold modules) and trains (the railroad module). Like the M6b fragments, a factory is registered only for content that
// configures its type: a gen.rules/4 pack imported before this milestone names these types with an empty config, and registering them would add inert components to those objects.

import type { ComponentFactory, SimContent } from '../contracts';
import { bridgeFactories } from '../bridge';
import { railroadFactories } from '../train';
import type { PartsFragment } from './index';

type Rec = Record<string, unknown>;

function anyConfigured(content: SimContent, type: string, usable: (config: Rec) => boolean): boolean {
  return content.templates.some((t) => t.components.some((c) => c.type === type && typeof c.config === 'object' && c.config !== null && usable(c.config as unknown as Rec)));
}

export function partsM3b(content: SimContent): PartsFragment {
  const factories: ComponentFactory[] = [];
  // `bridgeTower` and `bridgeScaffold` have no config of their own: they follow the bridge module
  if (anyConfigured(content, 'bridge', (c) => typeof c.lateralScaffoldSpeedPerTick === 'number')) factories.push(...bridgeFactories);
  if (anyConfigured(content, 'ai.railroad', (c) => typeof c.speedMax === 'number')) factories.push(...railroadFactories);
  return { factories };
}
