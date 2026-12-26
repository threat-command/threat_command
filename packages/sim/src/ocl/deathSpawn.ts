// Owner: WP-C. death.spawn (EA `CreateObjectDie`, CreateObjectDie.cpp:75-126): on a death the die filter accepts, run the
// object's creation list centred on the dying object; with `transferPreviousHealth` the first created object takes over
// the damage the dying one had when it died. Spec: docs/components/ocl.md R16-R18.

import type { DeathSpawnConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter } from '../contracts';
import { DAMAGE_UNRESISTABLE, makeDamageInfo } from '../combat/damage';
import { isDieApplicable } from '../combat/death/common';
import { bodyOf, moduleKey } from '../combat/slots';

export const deathSpawnFactory: ComponentFactory = {
  type: 'death.spawn',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as DeathSpawnConfig;
    return {
      type: 'death.spawn',
      key: moduleKey(obj, ctx, 'death.spawn'),
      onDie(c: Ctx, info: DeathInfo): void {
        if (cfg.ocl === null || !isDieApplicable(cfg, c.self, info.damage)) return;
        const self = c.self;
        const created = c.world.services.ocl.run(cfg.ocl, {
          source: self, pos: { x: self.pos.x, y: self.pos.y, z: self.pos.z }, yaw: self.yaw, owner: self.owner,
          ...(info.killer === null ? {} : { target: info.killer }),
        });
        const first = created[0] === undefined ? undefined : c.world.get(created[0]);
        if (first === undefined || !cfg.transferPreviousHealth) return;
        const oldBody = bodyOf(self);
        const newBody = bodyOf(first);
        if (oldBody === undefined || newBody === undefined) return;
        // The health the dying object had before the blow that killed it: what the blow removed is `lastDamage.clipped`.
        const previous = oldBody.health > 0 ? oldBody.health : oldBody.lastDamage.clipped;
        const amount = oldBody.maxHealth - previous;
        if (amount > 0) newBody.attemptDamage(makeDamageInfo({ source: info.killer, sourcePlayer: info.damage.sourcePlayer, damageType: DAMAGE_UNRESISTABLE, amount }));
      },
      writeHash(_h: HashWriter): void {},
    };
  },
};
