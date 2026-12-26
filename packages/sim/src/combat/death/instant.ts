// Owner: WP-C. death.instant: effects, then the object is removed at once (EA InstantDeathBehavior.cpp:94).
// Spec: docs/components/death.md

import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter } from '../../contracts';
import type { CombatRuntime } from '../runtime';
import { moduleKey } from '../slots';
import { claimDeath, isDieApplicable, runPhase } from './common';
import type { DieMuxConfig, PhaseEffects } from './common';
import { withState } from '../../persist/registry';

export interface InstantDeathConfig extends DieMuxConfig, PhaseEffects {}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function instantFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'death.instant',
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const cfg = (config ?? {}) as InstantDeathConfig;
      const st = {
        handled: false,
      };
      return withState({
        type: 'death.instant',
        key: moduleKey(obj, ctx, 'death.instant'),
        onDie(c: Ctx, info: DeathInfo): void {
          if (!isDieApplicable(cfg, c.self, info.damage)) return;
          if (!claimDeath(c.self)) return; // another die module already handled this death
          st.handled = true;
          runPhase(c.world, rt, c.self, cfg);
          c.world.destroy(c.self.id);
        },
        writeHash(h: HashWriter): void {
          h.bool(st.handled);
        },
      }, st);
    },
  };
}
