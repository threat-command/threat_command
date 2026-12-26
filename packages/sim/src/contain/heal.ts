// Owner: WP-C (Milestone 6). `container.heal` (EA `HealContain`, HealContain.cpp:62-100; docs/components/heal-contain.md): a barracks that heals
// the infantry inside over `timeForFullHeal` and lets each out through its exit path at full health. It is the OpenContain machinery of
// `open.ts` in `heal` mode (capacity, allowed kinds and relations, exit paths, evacuation, death). Registered by `parts/m6c.ts`.

import type { ComponentFactory } from '../contracts';
import { containHealFactory } from './open';

export const healContainFactories: readonly ComponentFactory[] = [containHealFactory];
