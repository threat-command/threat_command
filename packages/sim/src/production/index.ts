// Owner: WP-A. Production: the queue component, the three exit modules and their command-set slots (plan 6.4).
// `parts/a.ts` imports `productionFactories` and `registerProduction`.

import type { ComponentFactory, World } from '../contracts';
import { defaultExitFactory, queueExitFactory, supplyCenterExitFactory } from './exits';
import { productionFactory } from './production';

export const productionFactories: readonly ComponentFactory[] = [productionFactory, defaultExitFactory, queueExitFactory, supplyCenterExitFactory];

/** Production has no commands of its own: `commands/` drives the slots. */
export function registerProduction(_world: World): void {}

export { DOOR_COUNT_MAX, DOOR_NONE_NEEDED, exitOf, productionOf } from './runtime';
export type { ExitRuntime, ProductionRuntime } from './runtime';
export { isProductionConfig } from './production';
