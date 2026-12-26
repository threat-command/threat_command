// Owner: WP-C (Milestone 6). Ground module types: fire, crush, horde, propaganda, healing containers, create-time modules.

import type { SimContent } from '../contracts';
import { autoFindHealingFactories } from '../ai/autoFindHealing';
import { healContainFactories } from '../contain/heal';
import { crushFactories } from '../crush';
import { fireFactories } from '../fire';
import { hordeFactories } from '../horde';
import { onCreateLockWeaponFactories } from '../onCreate/lockWeapon';
import { onCreateVeterancyFactories } from '../onCreate/veterancy';
import { propagandaFactories } from '../propaganda';
import type { PartsFragment } from './index';

export function partsM6C(_content: SimContent): PartsFragment {
  return {
    factories: [
      ...fireFactories, ...crushFactories, ...hordeFactories, ...propagandaFactories, ...healContainFactories, ...autoFindHealingFactories,
      ...onCreateVeterancyFactories, ...onCreateLockWeaponFactories,
    ],
  };
}
