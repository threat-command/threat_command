// Owner: WP-C (Milestone 6). `squish` and the crusher level on the collide pass. Spec: docs/components/squish.md. Registered by `parts/m6c.ts`.

import type { ComponentFactory } from '../contracts';
import { squishFactory } from './squish';

export { bodyTouches, canCrushOrSquish, crusherLevelOf, setCrusherLevelOverride } from './squish';
export const crushFactories: readonly ComponentFactory[] = [squishFactory];
