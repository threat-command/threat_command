// Owner: WP-C. `container.transport`, `container.overlord`, `container.helix` and the `enter` / `exit` AI behaviours (plan 6.10,
// docs/components/contain.md, overlord-contain.md). `parts/c.ts` imports `containFactories` and `registerContain`.
// `registerContain` runs once with the finished world (from `EngineParts.bind`) and registers the `enter` and `exit` behaviours.
// The `enter`, `evacuate` and `exit` COMMANDS are WP-A's handlers (`commands/handlers.ts`): one handler per command, gated by the
// single `buttonStatus` verdict (decision M5-D1); they reach this module through `ai.enter`, `ContainSlot.evacuate` and `exitOne`.

import type { ComponentFactory, World } from '../contracts';
import { enterBehaviourFactory } from './enter';
import { exitBehaviourFactory } from './exit';
import { containHelixFactory, containOverlordFactory, containTransportFactory } from './open';

export type { OpenContainSlot } from './types';
export { containedMayFire } from './fire';
export { canEnterNonContainer, enteringTarget, isCollider } from './enter';

export const containFactories: readonly ComponentFactory[] = [containTransportFactory, containOverlordFactory, containHelixFactory];

export function registerContain(world: World): void {
  world.registerAiBehaviour('enter', enterBehaviourFactory);
  world.registerAiBehaviour('exit', exitBehaviourFactory);
}
