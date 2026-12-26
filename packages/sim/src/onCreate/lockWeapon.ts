// Owner: WP-C (Milestone 6). onCreate.lockWeapon (EA `LockWeaponCreate`, LockWeaponCreate.cpp:60-90; docs/components/veterancy-create.md): once the object is
// complete (`onBuildComplete`), its weapon choice is locked to `slotToLock` for good, so a weapon-set upgrade that adds another slot cannot
// make it switch.

import type { OnCreateLockWeaponConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter } from '../contracts';
import { moduleKey, weaponsOf } from '../combat/slots';

export const onCreateLockWeaponFactories: readonly ComponentFactory[] = [{
  type: 'onCreate.lockWeapon',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as OnCreateLockWeaponConfig;
    return {
      type: 'onCreate.lockWeapon',
      key: moduleKey(obj, ctx, 'onCreate.lockWeapon'),
      onBuildComplete(_c: Ctx): void {
        if (cfg.slotToLock !== undefined) weaponsOf(obj)?.lockSlot(cfg.slotToLock);
      },
      writeHash(_h: HashWriter): void {},
    };
  },
}];
