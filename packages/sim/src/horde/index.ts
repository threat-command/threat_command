// Owner: WP-C (Milestone 6). `horde` and the Nationalism / Fanaticism weapon bonuses (EA's morale evaluation). Spec: docs/components/horde.md.
// Registered by `parts/m6c.ts`.

import type { ComponentFactory } from '../contracts';
import { hordeFactory } from './horde';

export { evaluateMoraleBonus, hordeViewOf } from './horde';
export type { HordeView } from './horde';
export const hordeFactories: readonly ComponentFactory[] = [hordeFactory];
