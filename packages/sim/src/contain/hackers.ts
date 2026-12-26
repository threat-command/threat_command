// Owner: Null Directive pilot P4 (docs/components/hack-power.md). `container.hackers`: the main building's hacker slots. A transport-mode `OpenContain` with the hacker kind filter and the capacity of its
// config (15), whose riders are immune while inside: `processDamageToContained` does nothing (so neither the building taking damage nor its death hurts them) and `Body.attemptDamage`
// refuses any damage to an object whose container reports `ridersImmune` (`combat/body.ts`). When the building dies the riders are put out alive, as any container does with
// `damagePercentToUnits` 0. A rider in the open is an ordinary unit.

import type { Component, ComponentFactory, CreateContext } from '../contracts';
import { moduleKey } from '../combat/slots';
import { OpenContain } from './open';
import type { RuntimeConfig } from './open';
import { persistClasses } from '../persist/registry';

export class HackerContain extends OpenContain {
  ridersImmune(): boolean {
    return true;
  }

  /** No damage reaches a hacker inside, from any source. */
  processDamageToContained(): void {}
}

export const containHackersFactory: ComponentFactory = {
  type: 'container.hackers',
  phase: 'final',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx: CreateContext): Component {
    const c = new HackerContain('container.hackers', moduleKey(obj, ctx, 'container.hackers'), 'transport', obj, config as RuntimeConfig, ctx.world);
    obj.slots.contain = c;
    return c;
  },
};

export const hackersContainFactories: readonly ComponentFactory[] = [containHackersFactory];

persistClasses(HackerContain);
