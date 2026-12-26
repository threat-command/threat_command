// Owner: WP-C (Milestone 6). `propagandaTower` (heal and weapon-bonus pulses within a radius; the Subliminal Messaging upgrade).
// Spec: docs/components/propaganda-tower.md. Registered by `parts/m6c.ts`.

import type { ComponentFactory } from '../contracts';
import { propagandaTowerFactory } from './tower';

export const propagandaFactories: readonly ComponentFactory[] = [propagandaTowerFactory];
