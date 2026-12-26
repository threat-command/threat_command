// Owner: WP-A (A2) (Milestone 6b). The Spectre Gunship and its deployment module (`airstrike/spectre.ts`).
// Engine types this file registers: `spectreGunship`, `spectreGunshipDeployment`. Spec: docs/components/spectre.md.

import type { ComponentFactory } from '../contracts';
import { spectreGunshipDeploymentFactory, spectreGunshipFactory } from './spectre';

export { spectreOf } from './spectre';
export type { GunshipStatus, SpectreHandle } from './spectre';

export const airstrikeFactories: readonly ComponentFactory[] = [spectreGunshipFactory, spectreGunshipDeploymentFactory];
