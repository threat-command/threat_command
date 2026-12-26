// Owner: 2050 (FI-7 slice V, docs/components/vision-hook.md). `visionHook`: puts its object on the vision service's 2050-only hook list (vision/hook2050.ts), which the service reads each step.
//
//   blind  the object is the Blind power's sight helper: while it stands, an object with the `blinded` status looks with `blind` times its shroud-clearing range.
//   band   the object is a Smoke Line segment: no player's lookers clear the cells within `band` of it while it stands, so anything inside is hidden from every other player.
//
// The component holds no state: the registration is derived (made when the object is created, which a checkpoint load repeats, and taken out when it dies), and what the service does with it
// is read from the objects each step. A world whose content has no `visionHook` registers nothing, so the vision step runs as it always did.

import type { VisionHookConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, World } from '../contracts';
import { persistClasses } from '../persist/registry';
import { registerVisionHook, unregisterVisionHook } from '../vision/hook2050';
import { moduleKey } from './slots';

export class VisionHook implements Component {
  readonly type = 'visionHook';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: VisionHookConfig, private readonly world: World) {}

  onCreate(_ctx: Ctx): void {
    registerVisionHook(this.world, { obj: this.obj, blind: this.cfg.blind ?? null, band: this.cfg.band ?? null });
  }

  onDie(): void {
    unregisterVisionHook(this.world, this.obj);
  }

  onDestroy(_ctx: Ctx): void {
    unregisterVisionHook(this.world, this.obj);
  }

  writeHash(_h: HashWriter): void { /* stateless: the registration is derived from the object */ }
}

export const visionHookFactory: ComponentFactory = {
  type: 'visionHook',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new VisionHook(moduleKey(obj, ctx, 'visionHook'), obj, config as VisionHookConfig, ctx.world);
  },
};

export const visionHookFactories: readonly ComponentFactory[] = [visionHookFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It holds no state of its own; the registration is made again by onCreate.
persistClasses(VisionHook);
