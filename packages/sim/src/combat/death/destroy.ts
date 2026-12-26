// Owner: WP-C. death.destroy: removes the object when it dies (EA DestroyDie.cpp:41). Spec: docs/components/death.md

import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter } from '../../contracts';
import type { CombatRuntime } from '../runtime';
import { moduleKey } from '../slots';
import { isDieApplicable } from './common';
import type { DieMuxConfig } from './common';

export type DestroyDieConfig = DieMuxConfig;

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function destroyFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'death.destroy',
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const cfg = (config ?? {}) as DestroyDieConfig;
      return {
        type: 'death.destroy',
        key: moduleKey(obj, ctx, 'death.destroy'),
        onDie(c: Ctx, info: DeathInfo): void {
          if (isDieApplicable(cfg, c.self, info.damage)) c.world.destroy(c.self.id);
        },
        writeHash(_h: HashWriter): void {},
      };
    },
  };
}
