// Owner: WP-C. `death.dropCrate` and `crate.money`, `crate.veterancy`, `crate.unit` on the collide pass (plan 6.11, docs/components/crates.md).
// `parts/c.ts` imports `crateFactories` and `registerCrates`. `registerCrates` runs once with the finished world and registers nothing at the world level.

import type { ComponentFactory, World } from '../contracts';
import { crateMoneyFactory, crateUnitFactory, crateVeterancyFactory } from './collide';
import { deathDropCrateFactory } from './dropCrate';

export const crateFactories: readonly ComponentFactory[] = [deathDropCrateFactory, crateMoneyFactory, crateVeterancyFactory, crateUnitFactory];

export function registerCrates(_world: World): void {}
