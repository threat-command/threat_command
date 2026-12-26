// Owner: WP-D (Milestone 6). Vision and victory are services the world builds itself (`vision/index.ts`, `victory/index.ts`); this fragment carries the
// stealth hook and anything else D needs registered. The client and `apps/game` call the sim directly, not through the world.

import type { SimContent } from '../contracts';
import { stealthFactories } from '../vision/stealth';
import type { PartsFragment } from './index';

export function partsM6D(_content: SimContent): PartsFragment {
  return { factories: [...stealthFactories] };
}
