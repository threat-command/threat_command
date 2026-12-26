// Owner: WP-C. `autoHeal` and `baseRegenerate` (plan 6.11, docs/components/auto-heal.md, base-regenerate.md).
// `parts/c.ts` imports `healFactories` and `registerHeal`. `registerHeal` runs once with the finished world and registers nothing at the world level.

import type { ComponentFactory, World } from '../contracts';
import { autoHealFactory } from './autoHeal';
import { baseRegenerateFactory } from './baseRegenerate';

export const healFactories: readonly ComponentFactory[] = [autoHealFactory, baseRegenerateFactory];

export function registerHeal(_world: World): void {}
